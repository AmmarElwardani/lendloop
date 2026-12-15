/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { signHeaders, verifySignature } from "./hmac";

const modules = import.meta.glob("./**/*.ts");

describe("HMAC", () => {
  const body = JSON.stringify({ loanId: "x", status: "approved" });
  const ts = (h: Record<string, string>) => h["X-LendLoop-Timestamp"];
  const sig = (h: Record<string, string>) => h["X-LendLoop-Signature"];

  test("valid signature passes", async () => {
    const h = await signHeaders("s3cret", body);
    expect(await verifySignature("s3cret", body, ts(h), sig(h))).toEqual({ ok: true });
  });
  test("tampered body, wrong secret, missing headers fail", async () => {
    const h = await signHeaders("s3cret", body);
    expect((await verifySignature("s3cret", body.replace("approved", "returned"), ts(h), sig(h))).ok).toBe(false);
    expect((await verifySignature("other", body, ts(h), sig(h))).ok).toBe(false);
    expect((await verifySignature("s3cret", body, null, null)).ok).toBe(false);
  });
  test("old timestamp is rejected (replay)", async () => {
    const h = await signHeaders("s3cret", body);
    const old = String(Number(ts(h)) - 3600);
    expect(await verifySignature("s3cret", body, old, sig(h))).toEqual({ ok: false, reason: "stale or invalid timestamp" });
  });
});

describe("notification payload + idempotent records", () => {
  async function loanSetup() {
    const t = convexTest(schema, modules);
    const as = (n: string) => t.withIdentity({ subject: n, name: n, email: `${n}@test.dev` });
    const [alice, bob] = [as("alice"), as("bob")];
    await alice.mutation(api.users.store, {});
    await bob.mutation(api.users.store, {});
    const toolId = await alice.mutation(api.tools.create, { name: "Drill", category: "power_tools", condition: "good", description: "secret notes" });
    const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const loanId = await bob.mutation(api.loans.request, { toolId, startDate: day, endDate: day });
    return { t, loanId };
  }

  test("new request goes to the owner, with only the needed fields", async () => {
    const { t, loanId } = await loanSetup();
    const p = await t.query(internal.notify.payloadFor, { loanId, status: "pending" });
    expect(p!.recipient).toEqual({ email: "alice@test.dev", name: "alice", role: "owner" });
    expect(Object.keys(p!).sort()).toEqual(["endDate", "event", "loanId", "recipient", "startDate", "status", "toolName"]);
    expect(JSON.stringify(p)).not.toContain("secret notes");
    expect(JSON.stringify(p)).not.toContain("bob@test.dev");
  });

  test("approval goes to the borrower", async () => {
    const { t, loanId } = await loanSetup();
    const p = await t.query(internal.notify.payloadFor, { loanId, status: "approved" });
    expect(p!.recipient.email).toBe("bob@test.dev");
  });

  test("recording the same key twice keeps one row; sent is never downgraded", async () => {
    const { t, loanId } = await loanSetup();
    const ev = { loanId, type: "request_notified" as const, idempotencyKey: "k1" };
    await t.mutation(internal.notify.record, { ...ev, status: "failed", detail: "timeout" });
    await t.mutation(internal.notify.record, { ...ev, status: "sent" });
    await t.mutation(internal.notify.record, { ...ev, status: "failed", detail: "late retry" });
    const rows = await t.run((ctx) => ctx.db.query("automationEvents").withIndex("by_key", (q) => q.eq("idempotencyKey", "k1")).collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("sent");
  });
});
