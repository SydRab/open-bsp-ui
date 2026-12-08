import { useLocation } from "@tanstack/react-router";
import StatsQuotas from "./StatsQuotas";
import StatsUsage from "./StatsUsage";
// [crm] Pre-pilot hardening: Quotas and Usage are switched off
// (billing_usage), and the other reports render in their own tab, so the
// right pane shows Quotas/Usage only on their own paths.
import { useFeatureLookup } from "@/queries/useCrm";
import { UnavailableFeature } from "@/components/FeatureGate";

export default function StatsCenter() {
  const pathname = useLocation({ select: (l) => l.pathname });
  const { isEnabled, isLoading } = useFeatureLookup();

  const isBillingPath =
    pathname === "/stats/usage" || pathname === "/stats/quotas";
  if (!isBillingPath || isLoading) return null;
  if (!isEnabled("billing_usage")) return <UnavailableFeature />;

  if (pathname === "/stats/usage") return <StatsUsage />;
  return <StatsQuotas />;
}
