import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { vCategory, vCondition } from "./schema";
import { assertLength, overlaps, requireUser, todayUTC } from "./lib";

// ponytail: lists capped at 200 rows; switch to .paginate() when the catalogue grows past that.
const LIMIT = 200;

// PUBLIC (no sign-in). Returns name + category only. The returns validator enforces it:
// if someone later adds a field to this object, Convex rejects the response.
export const listPublic = query({
  args: {},
  returns: v.array(v.object({ name: v.string(), category: vCategory })),
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_active_category", (q) => q.eq("active", true))
      .take(LIMIT);
    return tools.map((t) => ({ name: t.name, category: t.category }));
  },
});

const vToolView = v.object({
  _id: v.id("tools"),
  name: v.string(),
  category: vCategory,
  condition: vCondition,
  description: v.string(),
  ownerName: v.string(),
  ownerTrusted: v.boolean(),
  isMine: v.boolean(),
  availability: v.union(v.literal("available"), v.literal("on_loan")),
});

async function isOnLoanToday(ctx: QueryCtx, toolId: Id<"tools">) {
  const today = { startDate: todayUTC(), endDate: todayUTC() };
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(50);
  return approved.some((l) => overlaps(l, today));
}

async function toView(ctx: QueryCtx, t: Doc<"tools">, meId: Id<"users">) {
  const owner = await ctx.db.get("users", t.ownerId);
  return {
    _id: t._id,
    name: t.name,
    category: t.category,
    condition: t.condition,
    description: t.description,
    ownerName: owner?.name ?? "Unknown",
    ownerTrusted: owner?.trustedLender ?? false,
    isMine: t.ownerId === meId,
    availability: (await isOnLoanToday(ctx, t._id)) ? ("on_loan" as const) : ("available" as const),
  };
}

// Signed-in catalogue, optionally filtered by category.
export const list = query({
  args: { category: v.optional(vCategory) },
  returns: v.array(vToolView),
  handler: async (ctx, { category }) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_active_category", (q) =>
        category ? q.eq("active", true).eq("category", category) : q.eq("active", true),
      )
      .take(LIMIT);
    // ponytail: one owner read + one loan lookup per tool; fine at 200 rows, denormalize if it gets slow.
    return await Promise.all(tools.map((t) => toView(ctx, t, me._id)));
  },
});

export const mine = query({
  args: {},
  returns: v.array(vToolView),
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .take(LIMIT);
    return await Promise.all(tools.filter((t) => t.active).map((t) => toView(ctx, t, me._id)));
  },
});

const toolFields = {
  name: v.string(),
  category: vCategory,
  condition: vCondition,
  description: v.string(),
};

function validateTool(f: { name: string; description: string }) {
  assertLength("Name", f.name, 2, 80);
  assertLength("Description", f.description, 0, 500);
}

export const create = mutation({
  args: toolFields,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    validateTool(args);
    return await ctx.db.insert("tools", {
      ...args,
      name: args.name.trim(),
      description: args.description.trim(),
      ownerId: me._id, // owner is the caller, never an argument
      active: true,
    });
  },
});

// Loads an active tool the caller owns, or throws.
async function requireOwnTool(ctx: QueryCtx, toolId: Id<"tools">, meId: Id<"users">) {
  const tool = await ctx.db.get("tools", toolId);
  if (!tool || !tool.active) throw new ConvexError("Tool not found.");
  if (tool.ownerId !== meId) throw new ConvexError("You can only change your own listings.");
  return tool;
}

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  returns: v.null(),
  handler: async (ctx, { toolId, ...fields }) => {
    const me = await requireUser(ctx);
    await requireOwnTool(ctx, toolId, me._id);
    validateTool(fields);
    await ctx.db.patch("tools", toolId, {
      ...fields,
      name: fields.name.trim(),
      description: fields.description.trim(),
    });
    return null;
  },
});

// Owner removes their own listing; an admin can remove any listing.
export const remove = mutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (!tool || !tool.active) throw new ConvexError("Tool not found.");
    if (tool.ownerId !== me._id && me.role !== "admin") {
      throw new ConvexError("You can only remove your own listings.");
    }
    await ctx.db.patch("tools", toolId, { active: false });
    // Open requests for a removed tool can never be approved, so close them.
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .take(100);
    for (const loan of pending) {
      await ctx.db.patch("loans", loan._id, { status: "cancelled", updatedAt: Date.now() });
    }
    return null;
  },
});
