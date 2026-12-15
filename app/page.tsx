"use client";

import Link from "next/link";
import { Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Badge, Empty, btnPrimary, label } from "./components";

// Public page: anyone can see what's on offer, but only name + category (no owners).
export default function Home() {
  const tools = useQuery(api.tools.listPublic);
  return (
    <div className="space-y-10">
      <section className="space-y-4 py-6 text-center">
        <h1 className="text-4xl font-bold tracking-tight">LendLoop</h1>
        <p className="text-lg text-stone-600">Borrow what you need. Lend what you don&apos;t.</p>
        <Show when="signed-out">
          <SignInButton>
            <button className={`${btnPrimary} px-5 py-2.5 text-base`}>Sign in to lend or borrow</button>
          </SignInButton>
        </Show>
        <Show when="signed-in">
          <Link href="/tools" className={`${btnPrimary} inline-block px-5 py-2.5 text-base`}>Browse and borrow</Link>
        </Show>
      </section>

      <section>
        <h2 className="mb-4 text-lg font-semibold">Available in the loop</h2>
        {tools === undefined ? (
          <p className="text-sm text-stone-500">Loading…</p>
        ) : tools.length === 0 ? (
          <Empty>No tools listed yet. Be the first to lend one.</Empty>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((t, i) => (
              <li key={i} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white p-4">
                <span className="font-medium">{t.name}</span>
                <Badge>{label(t.category)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
