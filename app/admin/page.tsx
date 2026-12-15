"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { Badge, ErrorText, LoanList, PageTitle, RequireMe, btnGhost, useRun } from "../components";

type User = FunctionReturnType<typeof api.users.list>[number];

// Admin powers live in Convex (requireAdmin); this page only shows them.
// Removing any listing is on the Browse page, next to each tool.
export default function AdminPage() {
  return <RequireMe admin>{() => <Admin />}</RequireMe>;
}

function Admin() {
  const users = useQuery(api.users.list);
  const loans = useQuery(api.loans.all);
  return (
    <div className="space-y-10">
      <section>
        <PageTitle title="Members" />
        <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
          {users?.map((u) => <UserRow key={u._id} user={u} />)}
        </ul>
      </section>
      <section>
        <PageTitle title="All loans" />
        <LoanList loans={loans} as="admin" />
      </section>
    </div>
  );
}

function UserRow({ user }: { user: User }) {
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { run, pending, error } = useRun();
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="flex-1">
        <span className="font-medium">{user.name}</span>{" "}
        {user.role === "admin" && <Badge>Admin</Badge>}{" "}
        {user.trustedLender && <Badge tone="blue">Trusted lender</Badge>}
        <ErrorText error={error} />
      </div>
      <button className={btnGhost} disabled={pending} onClick={() => run(() => setTrusted({ userId: user._id, trusted: !user.trustedLender }))}>
        {user.trustedLender ? "Remove Trusted Lender" : "Mark Trusted Lender"}
      </button>
    </li>
  );
}
