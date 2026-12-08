import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_auth/stats/")({
  beforeLoad: () => {
    // [crm] Pre-pilot hardening: Quotas is hidden (billing_usage switched
    // off), so /stats opens the first report every reports.view holder has.
    // Upstream: throw redirect({ to: "/stats/quotas" });
    throw redirect({ to: "/stats/pipeline" });
  },
});
