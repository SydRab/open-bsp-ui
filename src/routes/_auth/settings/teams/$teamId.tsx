// [crm] P3-05b: team detail -- rename/delete, membership with weight and
// availability, manager, working hours (team-scoped override of
// assignment.working_hours), and this team's routing rules.
import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, Plus, X } from "lucide-react";
import SectionBody from "@/components/SectionBody";
import SectionHeader from "@/components/SectionHeader";
import Button from "@/components/Button";
import Switch from "@/components/Switch";
import Avatar from "@/components/Avatar";
import { useTranslation } from "@/hooks/useTranslation";
import { draftField } from "@/utils/draftField";
import { workingHoursDirty } from "@/utils/workingHours";
import UnsavedChangesGuard from "@/components/UnsavedChangesGuard";
import { useCurrentAgent, useCurrentAgents } from "@/queries/useAgents";
import {
  type AssignmentRule,
  type TeamWorkingHours,
  useAssignmentRules,
  useCreateAssignmentRule,
  useDeleteAssignmentRule,
  useDeleteTeam,
  useMyPermissions,
  useRenameTeam,
  useSaveTeamWorkingHours,
  useSetTeamManager,
  useSetTeamMember,
  useSetTeamMemberAvailability,
  useSetTeamMemberWeight,
  useTeam,
  useTeams,
  useTeamWorkingHours,
  useUpdateAssignmentRule,
} from "@/queries/useCrm";

export const Route = createFileRoute("/_auth/settings/teams/$teamId")({
  component: TeamDetail,
});

const DAYS: { key: string; label: string }[] = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
  { key: "sun", label: "Sun" },
];

const DEFAULT_HOURS: TeamWorkingHours = {
  days: ["mon", "tue", "wed", "thu", "fri"],
  start: "09:00",
  end: "18:00",
};

function TeamDetail() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { teamId } = Route.useParams();

  const { data: teams } = useTeams();
  const team = teams?.find((tm) => tm.id === teamId);
  const { data: members } = useTeam(teamId);
  const { data: agents } = useCurrentAgents();
  const { data: currentAgent } = useCurrentAgent();
  const { can } = useMyPermissions();
  const canManage = can("teams.manage");

  const rename = useRenameTeam();
  const remove = useDeleteTeam();
  const setMember = useSetTeamMember();
  const setWeight = useSetTeamMemberWeight();
  const setAvailability = useSetTeamMemberAvailability();
  const setManager = useSetTeamManager();

  // Only the user's edit lives in state: on a hard refresh `team` loads after
  // the first render, and seeding state from it left the field blank.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const name = draftField(nameDraft, team?.name);
  const [addAgentId, setAddAgentId] = useState("");

  const { data: workingHours } = useTeamWorkingHours(teamId);
  const saveHours = useSaveTeamWorkingHours();
  const [hoursDraft, setHoursDraft] = useState<TeamWorkingHours | null>(null);
  const hours = hoursDraft ?? workingHours ?? DEFAULT_HOURS;
  // Pre-pilot polish: name and working hours are the two draft-then-Save
  // fields on this page; everything else saves on change.
  const hasUnsavedEdits =
    name.dirty || workingHoursDirty(hoursDraft, workingHours ?? DEFAULT_HOURS);

  const { data: rules } = useAssignmentRules();
  const teamRules = (rules ?? [])
    .filter((r) => r.teamId === teamId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const createRule = useCreateAssignmentRule();
  const updateRule = useUpdateAssignmentRule();
  const deleteRule = useDeleteAssignmentRule();

  if (!team) return null;

  const memberIds = new Set((members ?? []).map((m) => m.agentId));
  const availableToAdd = (agents ?? []).filter(
    (a) => a.user_id && !memberIds.has(a.id),
  );
  const agentName = (id: string) =>
    agents?.find((a) => a.id === id)?.name ?? t("Unknown");

  return (
    <>
      <UnsavedChangesGuard when={hasUnsavedEdits} />
      <SectionHeader
        title={team.name}
        onDelete={
          canManage
            ? () =>
                remove.mutate(team.id, {
                  onSuccess: () =>
                    navigate({
                      to: "/settings/teams",
                      hash: (prevHash) => prevHash!,
                    }),
                })
            : undefined
        }
        deleteLoading={remove.isPending}
      />

      <SectionBody className="gap-[24px]">
        <div className="px-[6px] flex flex-col gap-[16px]">
          <label>
            <div className="label">{t("Name")}</div>
            <div className="flex items-center gap-[8px]">
              <input
                type="text"
                className="text"
                value={name.value}
                disabled={!canManage}
                onChange={(e) => setNameDraft(e.target.value)}
              />
              {name.dirty && (
                <Button
                  type="button"
                  disabled={!name.valid}
                  loading={rename.isPending}
                  onClick={() =>
                    rename.mutate(
                      { teamId: team.id, name: name.value.trim() },
                      { onSuccess: () => setNameDraft(null) },
                    )
                  }
                >
                  {t("Save")}
                </Button>
              )}
            </div>
          </label>

          <label>
            <div className="label">{t("Manager")}</div>
            <select
              className="text"
              disabled={!canManage}
              value={team.managerAgentId ?? ""}
              onChange={(e) =>
                setManager.mutate({
                  teamId: team.id,
                  agentId: e.target.value || null,
                })
              }
            >
              <option value="">{t("No manager")}</option>
              {(members ?? []).map((m) => (
                <option key={m.agentId} value={m.agentId}>
                  {agentName(m.agentId)}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Members ---------------------------------------------------- */}
        <div className="flex flex-col gap-[8px] px-[6px]">
          <div className="label">{t("Members")}</div>

          {(members ?? []).length === 0 && (
            <div className="text-[13px] text-muted-foreground">
              {t("No members yet.")}
            </div>
          )}

          {(members ?? []).map((m) => {
            const isSelf = m.agentId === currentAgent?.id;
            const canToggleAvailability = canManage || isSelf;
            return (
              // Two lines: the settings panel is ~300px wide, so name + weight +
              // availability + remove on one line squeezed the name to zero.
              <div
                key={m.agentId}
                className="flex flex-col gap-[6px] py-[8px] border-b border-border last:border-0"
              >
                <div className="flex items-center gap-[12px]">
                  <Avatar
                    src={
                      agents?.find((a) => a.id === m.agentId)?.picture ?? null
                    }
                    fallback={agentName(m.agentId)
                      .substring(0, 2)
                      .toUpperCase()}
                    size={32}
                    className="shrink-0 bg-muted text-muted-foreground"
                  />
                  <div className="flex-1 min-w-0 truncate text-[14px]">
                    {agentName(m.agentId)}
                    {m.agentId === team.managerAgentId && ` (${t("manager")})`}
                  </div>

                  {canManage && (
                    <button
                      type="button"
                      className="p-[6px] rounded-full hover:bg-muted text-muted-foreground"
                      title={t("Remove from team")}
                      onClick={() =>
                        setMember.mutate({
                          teamId: team.id,
                          agentId: m.agentId,
                          member: false,
                        })
                      }
                    >
                      <X className="w-[16px] h-[16px]" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-[16px] pl-[44px]">
                  <label className="flex items-center gap-[6px] text-[13px] text-muted-foreground">
                    {t("Weight")}
                    <input
                      type="number"
                      min={1}
                      className="text w-[56px]"
                      disabled={!canManage}
                      defaultValue={m.weight}
                      onBlur={(e) => {
                        const w = parseInt(e.target.value, 10);
                        if (w > 0 && w !== m.weight) {
                          setWeight.mutate({
                            teamId: team.id,
                            agentId: m.agentId,
                            weight: w,
                          });
                        }
                      }}
                    />
                  </label>

                  {/* ml-auto pins every switch to the same right edge; the
                      label text ("Available"/"Unavailable") differs in width. */}
                  <label className="ml-auto flex items-center gap-[6px] text-[13px] text-muted-foreground">
                    {m.isAvailable ? t("Available") : t("Unavailable")}
                    <Switch
                      checked={m.isAvailable}
                      disabled={!canToggleAvailability}
                      onCheckedChange={(available) =>
                        setAvailability.mutate({
                          teamId: team.id,
                          agentId: m.agentId,
                          available,
                        })
                      }
                    />
                  </label>
                </div>
              </div>
            );
          })}

          {canManage && availableToAdd.length > 0 && (
            <div className="flex items-center gap-[8px] mt-[8px]">
              <select
                className="text"
                value={addAgentId}
                onChange={(e) => setAddAgentId(e.target.value)}
              >
                <option value="">{t("Add a member...")}</option>
                {availableToAdd.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                disabled={!addAgentId}
                loading={setMember.isPending}
                onClick={() => {
                  setMember.mutate({
                    teamId: team.id,
                    agentId: addAgentId,
                    member: true,
                  });
                  setAddAgentId("");
                }}
              >
                <Plus className="w-[16px] h-[16px]" />
                {t("Add")}
              </Button>
            </div>
          )}
        </div>

        {/* Working hours ----------------------------------------------- */}
        <div className="flex flex-col gap-[8px] px-[6px]">
          <div className="label">{t("Working hours")}</div>
          <div className="text-[13px] text-muted-foreground">
            {t(
              "A lead that qualifies outside these hours waits — it's assigned automatically within 15 minutes of the team coming back into hours.",
            )}
          </div>

          <div className="flex flex-wrap gap-[10px]">
            {DAYS.map((d) => (
              <label
                key={d.key}
                className="flex items-center gap-[4px] text-[13px]"
              >
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={hours.days.includes(d.key)}
                  onChange={(e) => {
                    const days = e.target.checked
                      ? [...hours.days, d.key]
                      : hours.days.filter((x) => x !== d.key);
                    setHoursDraft({ ...hours, days });
                  }}
                />
                {t(d.label)}
              </label>
            ))}
          </div>

          <div className="flex items-center gap-[12px]">
            <label>
              <div className="label">{t("Start")}</div>
              <input
                type="time"
                className="text"
                disabled={!canManage}
                value={hours.start}
                onChange={(e) =>
                  setHoursDraft({ ...hours, start: e.target.value })
                }
              />
            </label>
            <label>
              <div className="label">{t("End")}</div>
              <input
                type="time"
                className="text"
                disabled={!canManage}
                value={hours.end}
                onChange={(e) =>
                  setHoursDraft({ ...hours, end: e.target.value })
                }
              />
            </label>
          </div>

          {canManage && (
            <div className="flex items-center gap-[8px]">
              <Button
                type="button"
                className="primary"
                disabled={hours.days.length === 0}
                loading={saveHours.isPending}
                onClick={() =>
                  saveHours.mutate(
                    { teamId: team.id, value: hours },
                    { onSuccess: () => setHoursDraft(null) },
                  )
                }
              >
                {t("Save")}
              </Button>
              {workingHours !== null && workingHours !== undefined && (
                <Button
                  type="button"
                  loading={saveHours.isPending}
                  onClick={() =>
                    saveHours.mutate(
                      { teamId: team.id, value: null },
                      { onSuccess: () => setHoursDraft(null) },
                    )
                  }
                >
                  {t("Use organization default")}
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Routing rules ------------------------------------------------ */}
        <div className="flex flex-col gap-[8px] px-[6px]">
          <div className="label">{t("Routing rules")}</div>
          <div className="text-[13px] text-muted-foreground">
            {t(
              "Checked top to bottom; the first rule whose conditions all match wins. A rule with no conditions matches anything.",
            )}
          </div>

          {teamRules.length === 0 && (
            <div className="text-[13px] text-muted-foreground">
              {t("No rules for this team yet.")}
            </div>
          )}

          {teamRules.map((rule, i) => (
            <RuleRow
              key={rule.id}
              rule={rule}
              canManage={canManage}
              isFirst={i === 0}
              isLast={i === teamRules.length - 1}
              onMove={(direction) => {
                const swapWith = teamRules[i + direction];
                if (!swapWith) return;
                updateRule.mutate({
                  id: rule.id,
                  teamId: rule.teamId,
                  matchLanguage: rule.matchLanguage,
                  matchSource: rule.matchSource,
                  matchCampaignRef: rule.matchCampaignRef,
                  sortOrder: swapWith.sortOrder,
                  isActive: rule.isActive,
                });
                updateRule.mutate({
                  id: swapWith.id,
                  teamId: swapWith.teamId,
                  matchLanguage: swapWith.matchLanguage,
                  matchSource: swapWith.matchSource,
                  matchCampaignRef: swapWith.matchCampaignRef,
                  sortOrder: rule.sortOrder,
                  isActive: swapWith.isActive,
                });
              }}
              onUpdate={(patch) =>
                updateRule.mutate({
                  id: rule.id,
                  teamId: rule.teamId,
                  matchLanguage: rule.matchLanguage,
                  matchSource: rule.matchSource,
                  matchCampaignRef: rule.matchCampaignRef,
                  sortOrder: rule.sortOrder,
                  isActive: rule.isActive,
                  ...patch,
                })
              }
              onDelete={() => deleteRule.mutate(rule.id)}
            />
          ))}

          {canManage && (
            <Button
              type="button"
              className="mt-[4px] self-start"
              loading={createRule.isPending}
              onClick={() =>
                createRule.mutate({
                  teamId: team.id,
                  matchLanguage: null,
                  matchSource: null,
                  matchCampaignRef: null,
                })
              }
            >
              <Plus className="w-[16px] h-[16px]" />
              {t("New rule")}
            </Button>
          )}
        </div>
      </SectionBody>
    </>
  );
}

function RuleRow({
  rule,
  canManage,
  isFirst,
  isLast,
  onMove,
  onUpdate,
  onDelete,
}: {
  rule: AssignmentRule;
  canManage: boolean;
  isFirst: boolean;
  isLast: boolean;
  onMove: (direction: 1 | -1) => void;
  onUpdate: (patch: Partial<AssignmentRule>) => void;
  onDelete: () => void;
}) {
  const { translate: t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center gap-[8px] py-[8px] border-b border-border last:border-0">
      <div className="flex flex-col">
        <button
          type="button"
          className="p-[2px] disabled:opacity-30"
          disabled={!canManage || isFirst}
          title={t("Move up")}
          onClick={() => onMove(-1)}
        >
          <ChevronUp className="w-[14px] h-[14px]" />
        </button>
        <button
          type="button"
          className="p-[2px] disabled:opacity-30"
          disabled={!canManage || isLast}
          title={t("Move down")}
          onClick={() => onMove(1)}
        >
          <ChevronDown className="w-[14px] h-[14px]" />
        </button>
      </div>

      <select
        className="text"
        disabled={!canManage}
        value={rule.matchLanguage ?? ""}
        onChange={(e) =>
          onUpdate({ matchLanguage: (e.target.value || null) as never })
        }
      >
        <option value="">{t("Any language")}</option>
        <option value="en">{t("English")}</option>
        <option value="hi">{t("Hindi")}</option>
      </select>

      <select
        className="text"
        disabled={!canManage}
        value={rule.matchSource ?? ""}
        onChange={(e) =>
          onUpdate({ matchSource: (e.target.value || null) as never })
        }
      >
        <option value="">{t("Any source")}</option>
        <option value="ctwa_ad">{t("Click-to-WhatsApp ad")}</option>
        <option value="ctwa_post">{t("Click-to-WhatsApp post")}</option>
        <option value="organic">{t("Organic")}</option>
        <option value="manual">{t("Manual")}</option>
      </select>

      <input
        type="text"
        className="text"
        placeholder={t("Campaign ref (optional)")}
        disabled={!canManage}
        defaultValue={rule.matchCampaignRef ?? ""}
        onBlur={(e) =>
          onUpdate({ matchCampaignRef: e.target.value.trim() || null })
        }
      />

      <label className="flex items-center gap-[6px] text-[13px] text-muted-foreground">
        {t("Active")}
        <Switch
          checked={rule.isActive}
          disabled={!canManage}
          onCheckedChange={(isActive) => onUpdate({ isActive })}
        />
      </label>

      {canManage && (
        <button
          type="button"
          className="p-[6px] rounded-full hover:bg-muted text-muted-foreground ml-auto"
          title={t("Delete rule")}
          onClick={onDelete}
        >
          <X className="w-[16px] h-[16px]" />
        </button>
      )}
    </div>
  );
}
