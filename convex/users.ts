import { query } from "./_generated/server";

// Step 0 smoke test: proves the Clerk token reaches Convex.
export const whoami = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    return identity ? { subject: identity.subject, name: identity.name ?? null } : null;
  },
});
