// [crm] P3-05b: Teams & routing list. Shows every team with its member
// count and manager, and the org's routing rules below -- a rule belongs
// to a team, so both live on one page rather than splitting rule CRUD into
// its own route.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Shuffle, Users } from "lucide-react";
import SectionBody from "@/components/SectionBody";
import SectionFooter from "@/components/SectionFooter";
import SectionHeader from "@/components/SectionHeader";
import SectionItem from "@/components/SectionItem";
import Button from "@/components/Button";
import { useTranslation } from "@/hooks/useTranslation";
import {
  useAssignmentRules,
  useMyPermissions,
  useTeams,
} from "@/queries/useCrm";
import { useCurrentAgents } from "@/queries/useAgents";

export const Route = createFileRoute("/_auth/settings/teams/")({
  component: ListTeams,
});

function ListTeams() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { data: teams } = useTeams();
  const { data: agents } = useCurrentAgents();
  const { data: rules } = useAssignmentRules();
  const { can } = useMyPermissions();
  const canManage = can("teams.manage");

  const agentName = (id: string | null) =>
    id ? (agents?.find((a) => a.id === id)?.name ?? t("Unknown")) : null;

  return (
    <>
      <SectionHeader title={t("Teams & routing")} />

      <SectionBody>
        {(teams ?? []).length === 0 && (
          <div className="text-[13px] text-muted-foreground px-[6px]">
            {t("No teams yet.")}
          </div>
        )}
        {(teams ?? []).map((team) => {
          const teamRules = (rules ?? []).filter((r) => r.teamId === team.id);
          const manager = agentName(team.managerAgentId);
          return (
            <SectionItem
              key={team.id}
              title={team.name}
              description={[
                manager ? `${t("Manager")}: ${manager}` : t("No manager set"),
                teamRules.length > 0
                  ? `${teamRules.length} ${t("rules")}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              aside={
                <div className="p-[8px]">
                  <Users className="w-[22px] h-[22px] text-muted-foreground" />
                </div>
              }
              onClick={() =>
                navigate({
                  to: "/settings/teams/$teamId",
                  params: { teamId: team.id },
                  hash: (prevHash) => prevHash!,
                })
              }
            />
          );
        })}

        {(teams ?? []).length > 0 && (
          <div className="flex items-center gap-[8px] px-[6px] mt-[20px] text-[13px] text-muted-foreground">
            <Shuffle className="w-[16px] h-[16px]" />
            {t(
              "A new lead is routed by the first matching rule, in order; with no match and only one team, that team still gets it. With more than one team and no match, it's left unassigned.",
            )}
          </div>
        )}
      </SectionBody>

      {canManage && (
        <SectionFooter>
          <Button
            type="button"
            className="primary"
            onClick={() =>
              navigate({
                to: "/settings/teams/new",
                hash: (prevHash) => prevHash!,
              })
            }
          >
            {t("New team")}
          </Button>
        </SectionFooter>
      )}
    </>
  );
}
