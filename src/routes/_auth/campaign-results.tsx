// [crm] P4-09 part 2: campaign results for reps. A sales rep has no
// reports.view (so no Statistics menu) and no broadcast access, but should
// still see how a campaign did with their own leads. The menu entry shows
// for pipeline.view without reports.view; crm.list_campaigns_for_results
// and every result function filter to the rep's assigned leads themselves.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import CampaignResults from "@/components/CampaignResults";
import SectionHeader from "@/components/SectionHeader";
import { useTranslation } from "@/hooks/useTranslation";

export const Route = createFileRoute("/_auth/campaign-results")({
  validateSearch: (search): { campaign?: string } => ({
    campaign: typeof search.campaign === "string" ? search.campaign : undefined,
  }),
  component: RepCampaignResults,
});

function RepCampaignResults() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { campaign } = Route.useSearch();

  return (
    <>
      <SectionHeader title={t("Campaign results")} />
      <CampaignResults
        selectedId={campaign}
        onSelect={(id) =>
          void navigate({ to: "/campaign-results", search: { campaign: id } })
        }
        emptyText={t("No campaign has reached your leads yet.")}
      />
    </>
  );
}
