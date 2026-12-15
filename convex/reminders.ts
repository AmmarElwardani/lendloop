import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { todayUTC } from "./lib";

// Workflow 2: n8n pulls overdue loans daily, reminds borrowers, and writes the result back.

export const reminderKey = (loanId: string, date: string) => `reminder:${loanId}:${date}`;

// Overdue = approved and the end date has passed. Loans already reminded today are skipped,
// so a second cron run on the same day returns nothing new.
export const overdue = internalQuery({
  args: {},
  returns: v.object({
    date: v.string(),
    loans: v.array(
      v.object({
        loanId: v.id("loans"),
        idempotencyKey: v.string(),
        borrower: v.object({ email: v.string(), name: v.string() }),
        toolName: v.string(),
        endDate: v.string(),
        daysOverdue: v.number(),
      }),
    ),
  }),
  handler: async (ctx) => {
    const today = todayUTC();
    // ponytail: 100 per run; paginate if a single day ever has more overdue loans than that.
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(100);

    const out = [];
    for (const loan of loans) {
      const idempotencyKey = reminderKey(loan._id, today);
      const done = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey))
        .unique();
      if (done?.status === "sent") continue;
      const [borrower, tool] = await Promise.all([ctx.db.get("users", loan.borrowerId), ctx.db.get("tools", loan.toolId)]);
      if (!borrower?.email) continue;
      out.push({
        loanId: loan._id,
        idempotencyKey,
        // Minimal: who to remind and about what. No owner details, no description.
        borrower: { email: borrower.email, name: borrower.name },
        toolName: tool?.name ?? "a tool",
        endDate: loan.endDate,
        daysOverdue: Math.round((Date.parse(today) - Date.parse(loan.endDate)) / 86_400_000),
      });
    }
    return { date: today, loans: out };
  },
});

// Dev/demo only (internal, not callable from the browser): creates an approved loan that
// ended `daysAgo` days ago, because the app rightly refuses to create loans in the past.
//   npx convex run reminders:seedOverdue '{"daysAgo":2}'
export const seedOverdue = internalMutation({
  args: { daysAgo: v.number() },
  returns: v.id("loans"),
  handler: async (ctx, { daysAgo }) => {
    const tool = await ctx.db.query("tools").withIndex("by_active_category", (q) => q.eq("active", true)).first();
    if (!tool) throw new ConvexError("List a tool first.");
    const borrower = (await ctx.db.query("users").take(50)).find((u) => u._id !== tool.ownerId);
    if (!borrower) throw new ConvexError("Need a second user to act as borrower.");
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    return await ctx.db.insert("loans", {
      toolId: tool._id,
      borrowerId: borrower._id,
      ownerId: tool.ownerId,
      startDate: day(daysAgo + 3),
      endDate: day(daysAgo),
      status: "approved",
      updatedAt: Date.now(),
    });
  },
});

// Turns an untrusted string from the HTTP body into a real loan id, or null.
export const normalizeLoanId = internalQuery({
  args: { loanId: v.string() },
  returns: v.union(v.id("loans"), v.null()),
  handler: async (ctx, { loanId }) => {
    const id = ctx.db.normalizeId("loans", loanId);
    return id && (await ctx.db.get("loans", id)) ? id : null;
  },
});
