import SectionBody from "@/components/SectionBody";
import SectionHeader from "@/components/SectionHeader";
import { useTranslation } from "@/hooks/useTranslation";
import {
  useCurrentAgents,
  useCurrentAgent,
  useOrgInvitations,
} from "@/queries/useAgents";
// [crm] Roles shown are crm roles; inviting and revoking need members.invite.
import {
  useInvitationRoles,
  useMemberRoles,
  useMyPermissions,
  useRevokeCrmInvitation,
  useRoles,
  useTeamMemberships,
  useTeams,
} from "@/queries/useCrm";
import SectionItem from "@/components/SectionItem";
import Avatar from "@/components/Avatar";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";

export const Route = createFileRoute("/_auth/settings/members/")({
  component: ListMembers,
});

function ListMembers() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { data: agents } = useCurrentAgents();
  const { data: invitations } = useOrgInvitations();
  const { data: currentAgent } = useCurrentAgent();
  const revokeInvitation = useRevokeCrmInvitation();
  const { data: crmRoles } = useRoles();
  const { data: memberRoles } = useMemberRoles();
  const { data: invitationRoles } = useInvitationRoles();
  const { data: teams } = useTeams();
  const { data: teamMemberships } = useTeamMemberships();
  const { can } = useMyPermissions();
  const canInvite = can("members.invite");

  const tierNames: Record<string, string> = {
    owner: t("Owner"),
    admin: t("Administrator"),
    member: t("Member"),
  };
  const roleName = (roleId: string | undefined, tier: string | null) => {
    const role = crmRoles?.find((r) => r.id === roleId);
    return role ? t(role.name) : tierNames[tier || "member"];
  };
  const roleKey = (roleId: string | undefined) =>
    crmRoles?.find((r) => r.id === roleId)?.key;

  // [crm] P3-05b: a sales_rep/sales_manager with no team can't receive any
  // routed lead -- shown as a visible warning, not quiet text, since with
  // only one team in the org the auto-join trigger should normally have
  // put them there already (10-20_triggers.sql, auto_join_default_team).
  const needsTeamWarning = (agentId: string, role: string | undefined) =>
    (role === "sales_rep" || role === "sales_manager") &&
    // Exactly one team: the auto-join trigger should already cover a
    // sales_rep (10-20_triggers.sql); zero teams means the feature hasn't
    // been set up yet at all (the Teams & routing page's own empty state
    // says so) -- the ambiguous case worth a per-member warning is
    // specifically two or more teams with no team chosen for this member.
    (teams?.length ?? 0) > 1 &&
    !teamMemberships?.has(agentId);

  return (
    <>
      <SectionHeader title={t("Members")} />

      <SectionBody>
        <SectionItem
          title={t("Add member")}
          aside={
            <div className="p-[8px] bg-primary/10 rounded-full">
              <Plus className="w-[24px] h-[24px] text-primary" />
            </div>
          }
          onClick={() =>
            navigate({
              to: "/settings/members/new",
              hash: (prevHash) => prevHash!,
            })
          }
          disabled={!canInvite}
          disabledReason={t("Requires permission to invite members")}
        />
        {agents
          ?.filter((agent) => agent.user_id !== null)
          .map((agent) => {
            const roleId = memberRoles?.get(agent.id);
            const role = roleName(roleId, agent.role);
            const isMe = agent.id === currentAgent?.id;
            const team = teamMemberships?.get(agent.id);
            const warnNoTeam = needsTeamWarning(agent.id, roleKey(roleId));

            return (
              <SectionItem
                key={agent.id}
                title={agent.name + (isMe ? ` (${t("you")})` : "")}
                description={
                  <span>
                    {role}
                    {team && ` · ${team}`}
                    {warnNoTeam && (
                      <span className="text-destructive font-medium">
                        {" · "}
                        {t("No team")}
                      </span>
                    )}
                  </span>
                }
                aside={
                  <Avatar
                    src={agent.picture}
                    fallback={agent.name?.substring(0, 2).toUpperCase()}
                    size={40}
                    className="bg-muted text-muted-foreground"
                  />
                }
                onClick={() =>
                  navigate({
                    to: `/settings/members/${agent.id}`,
                    hash: (prevHash) => prevHash!,
                  })
                }
              />
            );
          })}
        {invitations?.map((invitation) => (
          <SectionItem
            key={invitation.id}
            title={invitation.email}
            description={
              roleName(invitationRoles?.get(invitation.id), invitation.role) +
              ` (${t("pending")})`
            }
            aside={
              <Avatar
                fallback={invitation.email.substring(0, 2).toUpperCase()}
                size={40}
                className="bg-muted text-muted-foreground"
              />
            }
            onClick={() => {
              if (canInvite && window.confirm(t("Revoke this invitation?")))
                revokeInvitation.mutate(invitation.id);
            }}
            disabled={!canInvite}
            disabledReason={t("Requires permission to invite members")}
          />
        ))}
      </SectionBody>
    </>
  );
}
