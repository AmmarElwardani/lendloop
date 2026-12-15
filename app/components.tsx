"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Show, SignInButton, SignOutButton, UserButton } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS, type Category, type Condition } from "@/convex/constants";

// "power_tools" -> "Power tools"
export const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

// Server ConvexErrors carry a user-facing message; anything else stays generic.
export const errorMessage = (e: unknown) =>
  e instanceof ConvexError ? String(e.data) : "Something went wrong. Please try again.";

// Wraps a mutation call with pending + error state for buttons and forms.
export function useRun() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setPending(false);
    }
  }
  return { run, pending, error };
}

export const btn = "rounded-md px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50";
export const btnPrimary = `${btn} bg-emerald-700 text-white hover:bg-emerald-800`;
export const btnGhost = `${btn} border border-stone-300 hover:bg-stone-100`;
export const btnDanger = `${btn} border border-red-300 text-red-700 hover:bg-red-50`;
export const input = "w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:outline-2 focus:outline-emerald-600";

export function Badge({ tone = "stone", children }: { tone?: "stone" | "green" | "amber" | "red" | "blue"; children: React.ReactNode }) {
  const tones = {
    stone: "bg-stone-100 text-stone-700",
    green: "bg-emerald-100 text-emerald-800",
    amber: "bg-amber-100 text-amber-800",
    red: "bg-red-100 text-red-800",
    blue: "bg-sky-100 text-sky-800",
  };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export const ErrorText = ({ error }: { error: string | null }) =>
  error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null;

export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-lg border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">{children}</p>
);

export function PageTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
    </div>
  );
}

// ---------- header ----------

const NAV = [
  ["/tools", "Browse"],
  ["/me/listings", "My listings"],
  ["/me/requests", "My requests"],
  ["/me/incoming", "Incoming"],
] as const;

export function Header() {
  const me = useQuery(api.users.me);
  const path = usePathname();
  const links = me?.role === "admin" ? [...NAV, ["/admin", "Admin"] as const] : NAV;
  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="text-lg font-bold text-emerald-800">LendLoop</Link>
        {me && (
          <nav className="flex flex-wrap gap-4 text-sm">
            {links.map(([href, text]) => (
              <Link key={href} href={href} className={path.startsWith(href) ? "font-semibold text-stone-900" : "text-stone-600 hover:text-stone-900"}>
                {text}
              </Link>
            ))}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-3">
          <Show when="signed-out">
            <SignInButton>
              <button className={btnPrimary}>Sign in</button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <UserButton />
            <SignOutButton>
              <button className={btnGhost}>Sign out</button>
            </SignOutButton>
          </Show>
        </div>
      </div>
    </header>
  );
}

// Renders children only once the caller's Convex user row exists, so signed-in
// queries never fire before auth is ready (they would throw "You must be signed in").
type Me = NonNullable<FunctionReturnType<typeof api.users.me>>;
export function RequireMe({ children, admin = false }: { children: (me: Me) => React.ReactNode; admin?: boolean }) {
  const me = useQuery(api.users.me);
  if (me === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (me === null) return <Empty>Please sign in to continue.</Empty>;
  if (admin && me.role !== "admin") return <Empty>This page is for admins.</Empty>;
  return <>{children(me)}</>;
}

// ---------- tool form (create + edit) ----------

export type ToolInput = { name: string; category: Category; condition: Condition; description: string };

export function ToolForm({
  initial = { name: "", category: "power_tools", condition: "good", description: "" },
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: ToolInput;
  submitLabel: string;
  onSubmit: (t: ToolInput) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const [t, setT] = useState(initial);
  const { run, pending, error } = useRun();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => onSubmit(t));
      }}
    >
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Name</span>
        <input className={input} required minLength={2} maxLength={80} value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Category</span>
          <select className={input} value={t.category} onChange={(e) => setT({ ...t, category: e.target.value as Category })}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Condition</span>
          <select className={input} value={t.condition} onChange={(e) => setT({ ...t, condition: e.target.value as Condition })}>
            {CONDITIONS.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </select>
        </label>
      </div>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Short description</span>
        <textarea className={input} rows={3} maxLength={500} value={t.description} onChange={(e) => setT({ ...t, description: e.target.value })} />
      </label>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <button className={btnPrimary} disabled={pending}>{pending ? "Saving…" : submitLabel}</button>
        {onCancel && <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

// ---------- loans list (requests, incoming, admin) ----------

type LoanView = FunctionReturnType<typeof api.loans.myRequests>[number];
const STATUS_TONE = { pending: "amber", approved: "green", declined: "red", returned: "stone", cancelled: "stone" } as const;

export function LoanList({ loans, as }: { loans: LoanView[] | undefined; as: "borrower" | "owner" | "admin" }) {
  if (loans === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (loans.length === 0) {
    return <Empty>{as === "borrower" ? "You haven't requested anything yet." : as === "owner" ? "No requests for your tools yet." : "No loans yet."}</Empty>;
  }
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {loans.map((l) => <LoanRow key={l._id} loan={l} as={as} />)}
    </ul>
  );
}

function LoanRow({ loan, as }: { loan: LoanView; as: "borrower" | "owner" | "admin" }) {
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const cancel = useMutation(api.loans.cancel);
  const returned = useMutation(api.loans.markReturned);
  const { run, pending, error } = useRun();
  const id: Id<"loans"> = loan._id;
  const who =
    as === "borrower" ? `from ${loan.ownerName}` : as === "owner" ? `by ${loan.borrowerName}` : `${loan.borrowerName} ← ${loan.ownerName}`;

  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {loan.toolName} <span className="font-normal text-stone-500">{who}</span>
        </p>
        <p className="text-sm text-stone-600">
          {loan.startDate} → {loan.endDate}
        </p>
        {loan.lastEvent && (
          <p className={`text-xs ${loan.lastEvent.status === "failed" ? "text-red-600" : "text-stone-500"}`}>
            {loan.lastEvent.type === "reminder_sent" ? "Reminder" : "Notification"} {loan.lastEvent.status} ·{" "}
            {new Date(loan.lastEvent.at).toLocaleString()}
          </p>
        )}
        <ErrorText error={error} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {loan.overdue && <Badge tone="red">Overdue</Badge>}
        <Badge tone={STATUS_TONE[loan.status]}>{label(loan.status)}</Badge>
        {as === "owner" && loan.status === "pending" && (
          <>
            <button className={btnPrimary} disabled={pending} onClick={() => run(() => approve({ loanId: id }))}>Approve</button>
            <button className={btnGhost} disabled={pending} onClick={() => run(() => decline({ loanId: id }))}>Decline</button>
          </>
        )}
        {as === "owner" && loan.status === "approved" && (
          <button className={btnGhost} disabled={pending} onClick={() => run(() => returned({ loanId: id }))}>Mark returned</button>
        )}
        {as === "borrower" && loan.status === "pending" && (
          <button className={btnGhost} disabled={pending} onClick={() => run(() => cancel({ loanId: id }))}>Cancel request</button>
        )}
      </div>
    </li>
  );
}
