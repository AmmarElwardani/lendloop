import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Fixed lists live here so validators, the schema and the UI share one source of truth.
export const CATEGORIES = ["power_tools", "hand_tools", "garden", "kitchen", "camping", "cleaning", "other"] as const;
export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export const LOAN_STATUSES = ["pending", "approved", "declined", "returned", "cancelled"] as const;

export const vCategory = v.union(...CATEGORIES.map((c) => v.literal(c)));
export const vCondition = v.union(...CONDITIONS.map((c) => v.literal(c)));
export const vLoanStatus = v.union(...LOAN_STATUSES.map((s) => v.literal(s)));

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(), // from the verified Clerk JWT, never from client args
    name: v.string(),
    email: v.optional(v.string()), // only used to address notifications
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: vCategory,
    condition: vCondition,
    description: v.string(),
    active: v.boolean(), // soft delete: loans keep pointing at a real tool
  })
    .index("by_active_category", ["active", "category"])
    .index("by_owner", ["ownerId"]),

  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    ownerId: v.id("users"), // copied from the tool: auth checks need no extra read
    startDate: v.string(), // "YYYY-MM-DD" (UTC); compares correctly as a string
    endDate: v.string(),
    status: vLoanStatus,
    updatedAt: v.number(),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status_endDate", ["status", "endDate"]), // overdue = approved and endDate < today

  automationEvents: defineTable({
    loanId: v.id("loans"),
    type: v.union(v.literal("request_notified"), v.literal("reminder_sent")),
    idempotencyKey: v.string(), // unique per logical event; a retry finds it and does not insert again
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),
});
