import { httpRouter } from "convex/server";
import { httpAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { verifySignature } from "./hmac";

// Endpoints n8n calls. Every request must carry an HMAC made with CONVEX_HTTP_SECRET
// (a different secret from the Convex -> n8n direction, so one leak can't forge both ways).

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function authorize(request: Request, signedContent: string) {
  const secret = process.env.CONVEX_HTTP_SECRET;
  if (!secret) return json(500, { error: "endpoint not configured" });
  const check = await verifySignature(
    secret,
    signedContent,
    request.headers.get("X-LendLoop-Timestamp"),
    request.headers.get("X-LendLoop-Signature"),
  );
  if (!check.ok) {
    console.warn(`[http] rejected ${request.method} ${new URL(request.url).pathname}: ${check.reason}`);
    return json(401, { error: check.reason });
  }
  return null;
}

const http = httpRouter();

// A GET has no body, so the signed content is "GET /overdue-loans". That binds the
// signature to this endpoint: it can't be replayed against the POST endpoint.
http.route({
  path: "/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const denied = await authorize(request, "GET /overdue-loans");
    if (denied) return denied;
    return json(200, await ctx.runQuery(internal.reminders.overdue, {}));
  }),
});

// Write-back after a reminder. Idempotent: the key is "reminder:<loanId>:<date>", and a
// retried POST (or a second cron run) finds the existing row instead of adding one.
http.route({
  path: "/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text(); // verify the exact bytes that were signed
    const denied = await authorize(request, raw);
    if (denied) return denied;

    let body: { loanId?: unknown; idempotencyKey?: unknown; status?: unknown; detail?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    const { loanId, idempotencyKey, status, detail } = body;
    if (
      typeof loanId !== "string" ||
      typeof idempotencyKey !== "string" ||
      !idempotencyKey.startsWith(`reminder:${loanId}:`) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(idempotencyKey.slice(`reminder:${loanId}:`.length)) ||
      (status !== "sent" && status !== "failed") ||
      (detail !== undefined && typeof detail !== "string")
    ) {
      return json(400, { error: "expected {loanId, idempotencyKey: reminder:<loanId>:<date>, status: sent|failed, detail?}" });
    }
    return await writeBack(ctx, loanId, idempotencyKey, status, detail?.slice(0, 500));
  }),
});

async function writeBack(ctx: ActionCtx, loanId: string, idempotencyKey: string, status: "sent" | "failed", detail?: string) {
  const id = await ctx.runQuery(internal.reminders.normalizeLoanId, { loanId });
  if (!id) return json(404, { error: "loan not found" });
  const result = await ctx.runMutation(internal.notify.record, { loanId: id, type: "reminder_sent", idempotencyKey, status, detail });
  return json(200, { ok: true, result }); // result: inserted | updated | duplicate
}

export default http;
