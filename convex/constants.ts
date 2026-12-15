// Plain constants shared by Convex functions and the Next.js UI (no server imports here).
export const CATEGORIES = ["power_tools", "hand_tools", "garden", "kitchen", "camping", "cleaning", "other"] as const;
export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export const LOAN_STATUSES = ["pending", "approved", "declined", "returned", "cancelled"] as const;
export type Category = (typeof CATEGORIES)[number];
export type Condition = (typeof CONDITIONS)[number];
