"use client";

import type { DashboardResponse } from "@/lib/types";
import { BankHistory } from "./bank-history";
import { WarTotalsHistory } from "./war-results";

/** Weekly History: the week picker at the top, the war and vial totals, then every saved week. */
export function WeeklyHistory({
  data,
  notify,
  refresh,
}: {
  data: DashboardResponse;
  notify: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
}) {
  return (
    <>
      <WarTotalsHistory />
      <WarTotalsHistory kind="vials" />
      <BankHistory admin={data.currentUser.role === "ADMIN"} notify={notify} refresh={refresh} />
    </>
  );
}
