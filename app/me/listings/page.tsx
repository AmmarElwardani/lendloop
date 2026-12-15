"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { Badge, Empty, ErrorText, PageTitle, RequireMe, ToolForm, btnDanger, btnGhost, btnPrimary, label, useRun } from "../../components";

type Tool = FunctionReturnType<typeof api.tools.mine>[number];

export default function ListingsPage() {
  return <RequireMe>{() => <Listings />}</RequireMe>;
}

function Listings() {
  const tools = useQuery(api.tools.mine);
  return (
    <>
      <PageTitle title="My listings">
        <Link href="/tools/new" className={btnPrimary}>List a tool</Link>
      </PageTitle>
      {tools === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <Empty>You haven&apos;t listed anything yet.</Empty>
      ) : (
        <ul className="space-y-3">{tools.map((t) => <Listing key={t._id} tool={t} />)}</ul>
      )}
    </>
  );
}

function Listing({ tool }: { tool: Tool }) {
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState(false);
  const { run, pending, error } = useRun();

  if (editing) {
    return (
      <li className="rounded-lg border border-stone-200 bg-white p-4">
        <ToolForm
          initial={{ name: tool.name, category: tool.category, condition: tool.condition, description: tool.description }}
          submitLabel="Save changes"
          onCancel={() => setEditing(false)}
          onSubmit={async (t) => { await update({ toolId: tool._id, ...t }); setEditing(false); }}
        />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white p-4">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{tool.name}</p>
        <div className="mt-1 flex flex-wrap gap-2">
          <Badge>{label(tool.category)}</Badge>
          <Badge>Condition: {label(tool.condition)}</Badge>
          {tool.availability === "available" ? <Badge tone="green">Available</Badge> : <Badge tone="amber">On loan</Badge>}
        </div>
        <ErrorText error={error} />
      </div>
      <div className="flex gap-2">
        <button className={btnGhost} onClick={() => setEditing(true)}>Edit</button>
        <button className={btnDanger} disabled={pending}
          onClick={() => confirm(`Delete "${tool.name}"? Pending requests for it will be cancelled.`) && run(() => remove({ toolId: tool._id }))}>
          Delete
        </button>
      </div>
    </li>
  );
}
