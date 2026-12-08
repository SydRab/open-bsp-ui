// [crm] P4-09: Statistics > Campaigns. The /stats section is gated on
// reports.view (Menu.tsx); reps reach the same view at /campaign-results.
// Everything lives in the shared CampaignResults component.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import CampaignResults from "@/components/CampaignResults";
import { useTranslation } from "@/hooks/useTranslation";

export const Route = createFileRoute("/_auth/stats/campaigns")({
  validateSearch: (search): { campaign?: string } => ({
    campaign: typeof search.campaign === "string" ? search.campaign : undefined,
  }),
  component: StatsCampaigns,
});

function StatsCampaigns() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { campaign } = Route.useSearch();

  return (
    <CampaignResults
      selectedId={campaign}
      onSelect={(id) =>
        void navigate({ to: "/stats/campaigns", search: { campaign: id } })
      }
      emptyText={t("No campaign has been sent yet.")}
    />
  );
}
