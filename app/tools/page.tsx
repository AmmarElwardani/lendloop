"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { CATEGORIES, type Category } from "@/convex/constants";
import { Badge, Empty, ErrorText, PageTitle, RequireMe, btnDanger, btnGhost, btnPrimary, input, label, useRun } from "../components";

type Tool = FunctionReturnType<typeof api.tools.list>[number];

export default function ToolsPage() {
  return <RequireMe>{(me) => <Catalogue isAdmin={me.role === "admin"} />}</RequireMe>;
}

function Catalogue({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | undefined>();
  const tools = useQuery(api.tools.list, { category });
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${active ? "border-emerald-700 bg-emerald-700 text-white" : "border-stone-300 bg-white hover:bg-stone-100"}`;

  return (
    <>
      <PageTitle title="Browse tools">
        <Link href="/tools/new" className={btnPrimary}>List a tool</Link>
      </PageTitle>
      <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        <button className={chip(!category)} aria-pressed={!category} onClick={() => setCategory(undefined)}>All</button>
        {CATEGORIES.map((c) => (
          <button key={c} className={chip(category === c)} aria-pressed={category === c} onClick={() => setCategory(c)}>
            {label(c)}
          </button>
        ))}
      </div>
      {tools === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {tools.map((t) => <ToolCard key={t._id} tool={t} isAdmin={isAdmin} />)}
        </ul>
      )}
    </>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

function ToolCard({ tool, isAdmin }: { tool: Tool; isAdmin: boolean }) {
  const request = useMutation(api.loans.request);
  const remove = useMutation(api.tools.remove);
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState({ startDate: today(), endDate: today() });
  const [sent, setSent] = useState(false);
  const { run, pending, error } = useRun();

  return (
    <li className="space-y-3 rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{tool.name}</h2>
          <p className="text-sm text-stone-600">
            {tool.isMine ? "Your listing" : `Lent by ${tool.ownerName}`}{" "}
            {tool.ownerTrusted && <Badge tone="blue">Trusted lender</Badge>}
          </p>
        </div>
        {tool.availability === "available" ? <Badge tone="green">Available</Badge> : <Badge tone="amber">On loan</Badge>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge>{label(tool.category)}</Badge>
        <Badge>Condition: {label(tool.condition)}</Badge>
      </div>
      {tool.description && <p className="text-sm text-stone-700">{tool.description}</p>}

      {sent ? (
        <p className="text-sm text-emerald-800">Request sent. Track it under My requests.</p>
      ) : open ? (
        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => request({ toolId: tool._id, ...dates }))) setSent(true);
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-stone-600">
              From
              <input type="date" className={input} required min={today()} value={dates.startDate}
                onChange={(e) => setDates({ startDate: e.target.value, endDate: e.target.value > dates.endDate ? e.target.value : dates.endDate })} />
            </label>
            <label className="text-xs text-stone-600">
              To
              <input type="date" className={input} required min={dates.startDate} value={dates.endDate}
                onChange={(e) => setDates({ ...dates, endDate: e.target.value })} />
            </label>
          </div>
          <ErrorText error={error} />
          <div className="flex gap-2">
            <button className={btnPrimary} disabled={pending}>{pending ? "Sending…" : "Send request"}</button>
            <button type="button" className={btnGhost} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button className={btnPrimary} disabled={tool.isMine} title={tool.isMine ? "You can't borrow your own tool" : undefined} onClick={() => setOpen(true)}>
            Request to borrow
          </button>
          {isAdmin && (
            <button className={btnDanger} disabled={pending}
              onClick={() => confirm(`Remove "${tool.name}" for everyone?`) && run(() => remove({ toolId: tool._id }))}>
              Remove listing
            </button>
          )}
        </div>
      )}
      {!open && <ErrorText error={error} />}
    </li>
  );
}
