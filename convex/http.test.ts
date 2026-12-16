/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { signHeaders } from "./hmac";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-http-secret";
beforeEach(() => void (process.env.CONVEX_HTTP_SECRET = SECRET));
afterEach(() => void delete process.env.CONVEX_HTTP_SECRET);

async function setupOverdue() {
  const t = convexTest(schema, modules);
  const as = (n: string) => t.withIdentity({ subject: n, name: n, email: `${n}@test.dev` });
  await as("alice").mutation(api.users.store, {});
  await as("bob").mutation(api.users.store, {});
  await as("alice").mutation(api.tools.create, { name: "Ladder", category: "other", condition: "good", description: "" });
  const loanId = await t.mutation(internal.reminders.seedOverdue, { daysAgo: 2 });
  return { t, loanId };
}

const getOverdue = async (t: ReturnType<typeof convexTest>, secret = SECRET) =>
  t.fetch("/overdue-loans", { method: "GET", headers: await signHeaders(secret, "GET /overdue-loans") });

const postStatus = async (t: ReturnType<typeof convexTest>, body: object) => {
  const raw = JSON.stringify(body);
  return t.fetch("/reminder-status", { method: "POST", headers: { "Content-Type": "application/json", ...(await signHeaders(SECRET, raw)) }, body: raw });
};

describe("GET /overdue-loans", () => {
  test("rejects unsigned and wrongly signed calls", async () => {
    const { t } = await setupOverdue();
    expect((await t.fetch("/overdue-loans", { method: "GET" })).status).toBe(401);
    expect((await getOverdue(t, "wrong-secret")).status).toBe(401);
  });

  test("returns the overdue loan with only the needed fields", async () => {
    const { t, loanId } = await setupOverdue();
    const res = await getOverdue(t);
    expect(res.status).toBe(200);
    const { loans } = await res.json();
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({ loanId, borrower: { email: "bob@test.dev", name: "bob" }, toolName: "Ladder", daysOverdue: 2 });
    expect(Object.keys(loans[0]).sort()).toEqual(["borrower", "daysOverdue", "endDate", "idempotencyKey", "loanId", "toolName"]);
  });
});

describe("POST /reminder-status", () => {
  test("write-back is idempotent and the loan drops off today's list", async () => {
    const { t } = await setupOverdue();
    const [loan] = (await (await getOverdue(t)).json()).loans;
    const body = { loanId: loan.loanId, idempotencyKey: loan.idempotencyKey, status: "sent" };

    expect(await (await postStatus(t, body)).json()).toEqual({ ok: true, result: "inserted" });
    expect(await (await postStatus(t, body)).json()).toEqual({ ok: true, result: "duplicate" }); // n8n retry
    const rows = await t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(rows).toHaveLength(1);
    expect((await (await getOverdue(t)).json()).loans).toHaveLength(0); // second cron run today: nothing to send

    // Bonus activity line: the borrower sees the reminder on their loan.
    const [mine] = await t.withIdentity({ subject: "bob", name: "bob", email: "bob@test.dev" }).query(api.loans.myRequests, {});
    expect(mine.lastEvent).toMatchObject({ type: "reminder_sent", status: "sent" });
  });

  test("rejects tampered bodies, foreign keys and unknown loans", async () => {
    const { t, loanId } = await setupOverdue();
    const raw = JSON.stringify({ loanId, idempotencyKey: `reminder:${loanId}:2026-01-01`, status: "sent" });
    const headers = await signHeaders(SECRET, raw);
    const tampered = await t.fetch("/reminder-status", { method: "POST", headers, body: raw.replace("sent", "failed") });
    expect(tampered.status).toBe(401);
    expect((await postStatus(t, { loanId, idempotencyKey: "reminder:someOtherLoan:2026-01-01", status: "sent" })).status).toBe(400);
    expect((await postStatus(t, { loanId, idempotencyKey: `reminder:${loanId}:2026-01-01`, status: "maybe" })).status).toBe(400);
    expect((await postStatus(t, { loanId: "nope", idempotencyKey: "reminder:nope:2026-01-01", status: "sent" })).status).toBe(404);
    // Regex metacharacters in the id are plain text, not a pattern.
    expect((await postStatus(t, { loanId: "(", idempotencyKey: "reminder:(:2026-01-01", status: "sent" })).status).toBe(404);
    expect((await postStatus(t, { loanId: ".*", idempotencyKey: `reminder:${loanId}:2026-01-01`, status: "sent" })).status).toBe(400);
  });
});
