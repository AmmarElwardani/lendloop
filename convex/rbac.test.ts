/// <reference types="vite/client" />
// Proves the authorization rules hold when functions are called directly
// (as a malicious client could from the browser console), not just via the UI.
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const drill = { name: "Cordless drill", category: "power_tools", condition: "good", description: "18V" } as const;

async function setup() {
  const t = convexTest(schema, modules);
  const as = (name: string) => t.withIdentity({ subject: name, name, email: `${name}@test.dev` });
  const [alice, bob, carol, admin] = ["alice", "bob", "carol", "admin"].map(as);
  for (const u of [alice, bob, carol, admin]) await u.mutation(api.users.store, {});
  await t.mutation(internal.users.setRole, { email: "admin@test.dev", role: "admin" });
  const toolId = await alice.mutation(api.tools.create, drill);
  return { t, alice, bob, carol, admin, toolId };
}

describe("RBAC", () => {
  test("public list exposes only name + category", async () => {
    const { t } = await setup();
    expect(await t.query(api.tools.listPublic, {})).toEqual([{ name: "Cordless drill", category: "power_tools" }]);
  });

  test("signed-out callers are refused", async () => {
    const { t, toolId } = await setup();
    await expect(t.query(api.tools.list, {})).rejects.toThrow(/signed in/);
    await expect(t.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) })).rejects.toThrow(/signed in/);
  });

  test("only the owner edits a listing; owner or admin removes it", async () => {
    const { bob, admin, toolId } = await setup();
    await expect(bob.mutation(api.tools.update, { toolId, ...drill, name: "Mine now" })).rejects.toThrow(/own listings/);
    await expect(bob.mutation(api.tools.remove, { toolId })).rejects.toThrow(/own listings/);
    await admin.mutation(api.tools.remove, { toolId });
    expect(await admin.query(api.tools.list, {})).toEqual([]);
  });

  test("only the tool owner approves; only the borrower cancels", async () => {
    const { alice, bob, carol, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    await expect(bob.mutation(api.loans.approve, { loanId })).rejects.toThrow(/can't act/);
    await expect(carol.mutation(api.loans.approve, { loanId })).rejects.toThrow(/can't act/);
    await expect(alice.mutation(api.loans.cancel, { loanId })).rejects.toThrow(/can't act/);
    await alice.mutation(api.loans.approve, { loanId });
    await expect(alice.mutation(api.loans.approve, { loanId })).rejects.toThrow(/approved, not pending/);
  });

  test("overlapping loans can't both be approved", async () => {
    const { alice, bob, carol, toolId } = await setup();
    const first = await bob.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(5) });
    const second = await carol.mutation(api.loans.request, { toolId, startDate: day(4), endDate: day(6) });
    await alice.mutation(api.loans.approve, { loanId: first });
    await expect(alice.mutation(api.loans.approve, { loanId: second })).rejects.toThrow(/already lent out/);
  });

  test("bad dates and self-borrowing are rejected", async () => {
    const { alice, bob, toolId } = await setup();
    await expect(bob.mutation(api.loans.request, { toolId, startDate: day(-1), endDate: day(1) })).rejects.toThrow(/past/);
    await expect(bob.mutation(api.loans.request, { toolId, startDate: day(3), endDate: day(1) })).rejects.toThrow(/on or after/);
    await expect(alice.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) })).rejects.toThrow(/own tool/);
  });

  test("admin-only functions refuse normal users", async () => {
    const { bob } = await setup();
    const me = await bob.query(api.users.me, {});
    await expect(bob.query(api.loans.all, {})).rejects.toThrow(/Admins only/);
    await expect(bob.mutation(api.users.setTrustedLender, { userId: me!._id, trusted: true })).rejects.toThrow(/Admins only/);
  });
});
