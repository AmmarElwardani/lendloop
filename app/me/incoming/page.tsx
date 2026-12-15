"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanList, PageTitle, RequireMe } from "../../components";

export default function IncomingPage() {
  return <RequireMe>{() => <Incoming />}</RequireMe>;
}

function Incoming() {
  const loans = useQuery(api.loans.incoming);
  return (
    <>
      <PageTitle title="Incoming requests" />
      <LoanList loans={loans} as="owner" />
    </>
  );
}
