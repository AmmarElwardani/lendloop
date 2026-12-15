import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getMe, requireAdmin } from "./lib";

// Called by the client right after sign-in. Creates or refreshes the caller's row.
// Role and trust are never taken from the client: new users are always "user".
export const store = mutation({
  args: {},
  returns: v.id("users"),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("You must be signed in.");
    const name = identity.name ?? identity.email?.split("@")[0] ?? "Member";
    const email = identity.email;

    const existing = await getMe(ctx);
    if (existing) {
      if (existing.name !== name || existing.email !== email) {
        await ctx.db.patch("users", existing._id, { name, email });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: "user",
      trustedLender: false,
    });
  },
});

// What the UI needs about the caller. Email stays server-side.
export const me = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({ _id: v.id("users"), name: v.string(), role: v.string(), trustedLender: v.boolean() }),
  ),
  handler: async (ctx) => {
    const me = await getMe(ctx);
    return me && { _id: me._id, name: me.name, role: me.role, trustedLender: me.trustedLender };
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    await ctx.db.patch("users", userId, { trustedLender: trusted });
    return null;
  },
});

// Bootstrap only, not callable from the browser:
//   npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
export const setRole = internalMutation({
  args: { email: v.string(), role: v.union(v.literal("admin"), v.literal("user")) },
  returns: v.null(),
  handler: async (ctx, { email, role }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (!user) throw new ConvexError(`No user with email ${email}. Sign in once first.`);
    await ctx.db.patch("users", user._id, { role });
    return null;
  },
});

// Admin: users list for the Trusted Lender toggle. No emails.
export const list = query({
  args: {},
  returns: v.array(
    v.object({ _id: v.id("users"), name: v.string(), role: v.string(), trustedLender: v.boolean() }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(500); // ponytail: paginate past 500 users
    return users.map((u) => ({ _id: u._id, name: u.name, role: u.role, trustedLender: u.trustedLender }));
  },
});
