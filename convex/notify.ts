import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { vLoanStatus } from "./schema";
import { signHeaders } from "./hmac";

// Workflow 1: a loan was created or changed status -> tell the right person via n8n.
// Mutations can't call fetch (they must stay retryable without side effects), so they
// schedule this action, which runs only if the mutation's transaction commits.

const RECIPIENT = {
  pending: "owner", // new request -> the lender decides
  cancelled: "owner",
  approved: "borrower",
  declined: "borrower",
  returned: "borrower",
} as const;

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = [0, 30_000, 120_000]; // backoff before attempt 2 and 3

// The minimal payload: what n8n needs to write one message, nothing more.
// No descriptions, no other user's email, no internal user ids.
export const payloadFor = internalQuery({
  args: { loanId: v.id("loans"), status: vLoanStatus },
  returns: v.union(
    v.null(),
    v.object({
      event: v.string(),
      loanId: v.id("loans"),
      status: vLoanStatus,
      recipient: v.object({ email: v.string(), name: v.string(), role: v.union(v.literal("owner"), v.literal("borrower")) }),
      toolName: v.string(),
      startDate: v.string(),
      endDate: v.string(),
    }),
  ),
  handler: async (ctx, { loanId, status }) => {
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) return null;
    const recipientRole = RECIPIENT[status];
    const [tool, recipient] = await Promise.all([
      ctx.db.get("tools", loan.toolId),
      ctx.db.get("users", recipientRole === "owner" ? loan.ownerId : loan.borrowerId),
    ]);
    if (!recipient?.email) return null;
    return {
      event: status === "pending" ? "loan.requested" : `loan.${status}`,
      loanId,
      status,
      recipient: { email: recipient.email, name: recipient.name, role: recipientRole },
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const isSent = internalQuery({
  args: { idempotencyKey: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { idempotencyKey }) => {
    const ev = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey))
      .unique();
    return ev?.status === "sent";
  },
});

// Upsert by idempotency key: a retry updates the same row instead of adding another.
export const record = internalMutation({
  args: {
    loanId: v.id("loans"),
    type: v.union(v.literal("request_notified"), v.literal("reminder_sent")),
    idempotencyKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  },
  returns: v.union(v.literal("inserted"), v.literal("updated"), v.literal("duplicate")),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (!existing) {
      await ctx.db.insert("automationEvents", args);
      return "inserted";
    }
    if (existing.status === "sent") return "duplicate"; // never downgrade or double-count a success
    await ctx.db.patch("automationEvents", existing._id, { status: args.status, detail: args.detail });
    return "updated";
  },
});

export const loanEvent = internalAction({
  args: { loanId: v.id("loans"), status: vLoanStatus, attempt: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { loanId, status, attempt = 1 }) => {
    // One notification per loan per status; status changes are one-way, so this is unique.
    const idempotencyKey = `notify:${loanId}:${status}`;
    const base = { loanId, type: "request_notified" as const, idempotencyKey };
    if (await ctx.runQuery(internal.notify.isSent, { idempotencyKey })) return null;

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.notify.record, { ...base, status: "failed", detail: "n8n webhook not configured" });
      return null;
    }
    const payload = await ctx.runQuery(internal.notify.payloadFor, { loanId, status });
    if (!payload) {
      await ctx.runMutation(internal.notify.record, { ...base, status: "failed", detail: "recipient has no email" });
      return null;
    }

    // Sign the exact string we send; the receiver verifies these bytes, not re-serialized JSON.
    const body = JSON.stringify({ ...payload, idempotencyKey });
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await signHeaders(secret, body)) },
        body,
      });
      if (!res.ok) throw new Error(`n8n responded ${res.status}`);
      await ctx.runMutation(internal.notify.record, { ...base, status: "sent" });
      console.log(`[notify] ${idempotencyKey} sent (attempt ${attempt})`);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      const final = attempt >= MAX_ATTEMPTS;
      console.error(`[notify] ${idempotencyKey} attempt ${attempt} failed: ${reason}${final ? " (giving up)" : ""}`);
      await ctx.runMutation(internal.notify.record, {
        ...base,
        status: "failed",
        detail: `attempt ${attempt}/${MAX_ATTEMPTS}: ${reason}`,
      });
      if (!final) {
        await ctx.scheduler.runAfter(RETRY_DELAY_MS[attempt], internal.notify.loanEvent, { loanId, status, attempt: attempt + 1 });
      }
    }
    return null;
  },
});
