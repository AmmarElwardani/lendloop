"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanList, PageTitle, RequireMe } from "../../components";

export default function MyRequestsPage() {
  return <RequireMe>{() => <MyRequests />}</RequireMe>;
}

function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  return (
    <>
      <PageTitle title="My requests" />
      <LoanList loans={loans} as="borrower" />
    </>
  );
}
