import { ConvexError } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

// Identity always comes from the verified JWT (ctx.auth), never from function arguments.
export async function getMe(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const me = await getMe(ctx);
  if (!me) throw new ConvexError("You must be signed in.");
  return me;
}

export async function requireAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const me = await requireUser(ctx);
  if (me.role !== "admin") throw new ConvexError("Admins only.");
  return me;
}

// ---- dates: plain "YYYY-MM-DD" strings in UTC ----
// ponytail: UTC "today" for everyone; per-user timezones if users span far-apart zones.
export const todayUTC = () => new Date().toISOString().slice(0, 10);

export function assertDate(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d + "T00:00:00Z"))) {
    throw new ConvexError(`Invalid date: ${d}`);
  }
}

// Inclusive ranges overlap when each starts before the other ends.
export const overlaps = (a: { startDate: string; endDate: string }, b: { startDate: string; endDate: string }) =>
  a.startDate <= b.endDate && b.startDate <= a.endDate;

export function assertLength(field: string, value: string, min: number, max: number) {
  const len = value.trim().length;
  if (len < min || len > max) throw new ConvexError(`${field} must be ${min}-${max} characters.`);
}
