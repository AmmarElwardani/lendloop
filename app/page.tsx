"use client";

import { Show, SignInButton, SignOutButton, UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

// Step 0 placeholder: replaced by the real public page in Step 3.
export default function Home() {
  const me = useQuery(api.users.me);
  return (
    <main className="mx-auto max-w-xl p-8 space-y-4">
      <h1 className="text-2xl font-semibold">LendLoop</h1>
      <p>Borrow what you need. Lend what you don&apos;t.</p>
      <Show when="signed-out">
        <SignInButton>
          <button className="rounded bg-black px-4 py-2 text-white">Sign in to lend or borrow</button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <div className="flex items-center gap-3">
          <UserButton />
          <SignOutButton>
            <button className="rounded border px-4 py-2">Sign out</button>
          </SignOutButton>
        </div>
      </Show>
      <pre className="rounded bg-gray-100 p-3 text-sm">Convex sees: {JSON.stringify(me)}</pre>
    </main>
  );
}
