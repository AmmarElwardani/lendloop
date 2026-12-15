"use client";

import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { PageTitle, RequireMe, ToolForm } from "../../components";

export default function NewToolPage() {
  const create = useMutation(api.tools.create);
  const router = useRouter();
  return (
    <RequireMe>
      {() => (
        <div className="max-w-xl">
          <PageTitle title="List a tool" />
          <div className="rounded-lg border border-stone-200 bg-white p-6">
            <ToolForm submitLabel="List tool" onSubmit={async (t) => { await create(t); router.push("/me/listings"); }} />
          </div>
        </div>
      )}
    </RequireMe>
  );
}
