import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { vLoanStatus } from "./schema";
import { assertDate, overlaps, requireAdmin, requireUser, todayUTC } from "./lib";

const MAX_LOAN_DAYS = 30;
const LIMIT = 200; // ponytail: capped lists; paginate when a user has hundreds of loans

// ---------- writes ----------

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    assertDate(startDate);
    assertDate(endDate);
    if (startDate < todayUTC()) throw new ConvexError("Start date can't be in the past.");
    if (endDate < startDate) throw new ConvexError("End date must be on or after the start date.");
    const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
    if (days > MAX_LOAN_DAYS) throw new ConvexError(`Loans can be at most ${MAX_LOAN_DAYS} days.`);

    const tool = await ctx.db.get("tools", toolId);
    if (!tool || !tool.active) throw new ConvexError("Tool not found.");
    if (tool.ownerId === me._id) throw new ConvexError("You can't borrow your own tool.");
    await assertNoClash(ctx, toolId, { startDate, endDate });

    const loanId = await ctx.db.insert("loans", {
      toolId,
      borrowerId: me._id,
      ownerId: tool.ownerId, // copied so later checks are a field compare, not a join
      startDate,
      endDate,
      status: "pending",
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.notify.loanEvent, { loanId, status: "pending" });
    return loanId;
  },
});

export const approve = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await loadForActor(ctx, loanId, "owner", "pending");
    // Mutations are serializable transactions: two approvals racing for the same dates
    // can't both pass this check, Convex retries the loser and it then sees the clash.
    await assertNoClash(ctx, loan.toolId, loan);
    await setStatus(ctx, loan, "approved");
    return null;
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await loadForActor(ctx, loanId, "owner", "pending");
    await setStatus(ctx, loan, "declined");
    return null;
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await loadForActor(ctx, loanId, "borrower", "pending");
    await setStatus(ctx, loan, "cancelled");
    return null;
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await loadForActor(ctx, loanId, "owner", "approved");
    await setStatus(ctx, loan, "returned");
    return null;
  },
});

// The single authorization point for loan actions: right person, right state.
async function loadForActor(
  ctx: QueryCtx,
  loanId: Id<"loans">,
  actor: "owner" | "borrower",
  expected: Doc<"loans">["status"],
) {
  const me = await requireUser(ctx);
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) throw new ConvexError("Request not found.");
  const allowed = actor === "owner" ? loan.ownerId : loan.borrowerId;
  if (allowed !== me._id) throw new ConvexError("You can't act on this request.");
  if (loan.status !== expected) throw new ConvexError(`This request is ${loan.status}, not ${expected}.`);
  return loan;
}

// Every status change goes through here, so every change notifies (only if the transaction commits).
export async function setStatus(ctx: MutationCtx, loan: Doc<"loans">, status: Doc<"loans">["status"]) {
  await ctx.db.patch("loans", loan._id, { status, updatedAt: Date.now() });
  await ctx.scheduler.runAfter(0, internal.notify.loanEvent, { loanId: loan._id, status });
}

async function assertNoClash(ctx: QueryCtx, toolId: Id<"tools">, range: { startDate: string; endDate: string }) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(100);
  if (approved.some((l) => overlaps(l, range))) {
    throw new ConvexError("The tool is already lent out for some of those dates.");
  }
}

// ---------- reads ----------

const vLoanView = v.object({
  _id: v.id("loans"),
  toolName: v.string(),
  borrowerName: v.string(),
  ownerName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  status: vLoanStatus,
  overdue: v.boolean(),
  // Bonus: latest automation activity (notification or reminder) for this loan.
  lastEvent: v.union(
    v.null(),
    v.object({
      type: v.union(v.literal("request_notified"), v.literal("reminder_sent")),
      status: v.union(v.literal("sent"), v.literal("failed")),
      at: v.number(),
    }),
  ),
});

async function toView(ctx: QueryCtx, l: Doc<"loans">) {
  const [tool, borrower, owner, event] = await Promise.all([
    ctx.db.get("tools", l.toolId),
    ctx.db.get("users", l.borrowerId),
    ctx.db.get("users", l.ownerId),
    ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", l._id))
      .order("desc")
      .first(),
  ]);
  return {
    _id: l._id,
    toolName: tool?.name ?? "Removed tool",
    borrowerName: borrower?.name ?? "Unknown",
    ownerName: owner?.name ?? "Unknown",
    startDate: l.startDate,
    endDate: l.endDate,
    status: l.status,
    overdue: l.status === "approved" && l.endDate < todayUTC(),
    // No `detail`: failure reasons are operator info, kept in the dashboard.
    lastEvent: event && { type: event.type, status: event.status, at: event._creationTime },
  };
}

// "My requests": loans where I'm the borrower.
export const myRequests = query({
  args: {},
  returns: v.array(vLoanView),
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(LIMIT);
    return await Promise.all(loans.map((l) => toView(ctx, l)));
  },
});

// "Incoming requests": loans on tools I own.
export const incoming = query({
  args: {},
  returns: v.array(vLoanView),
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(LIMIT);
    return await Promise.all(loans.map((l) => toView(ctx, l)));
  },
});

// Admin: every loan, newest first.
export const all = query({
  args: {},
  returns: v.array(vLoanView),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(LIMIT);
    return await Promise.all(loans.map((l) => toView(ctx, l)));
  },
});
