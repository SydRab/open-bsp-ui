// [crm] P4-04: edit a campaign. The number and template are fixed at
// creation (crm.update_campaign only takes name/segment/variable_mapping)
// -- same "pick it once" precedent segments' type and custom fields'
// entity already established; swapping either is a new campaign.
import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import SectionBody from "@/components/SectionBody";
import SectionHeader from "@/components/SectionHeader";
import Button from "@/components/Button";
import CampaignVariableMapper from "@/components/CampaignVariableMapper";
import { useTranslation } from "@/hooks/useTranslation";
import { useTemplates } from "@/queries/useTemplates";
import { useAgent } from "@/queries/useAgents";
import {
  type Campaign,
  type CampaignDeadLetter,
  type CampaignVariableMapping,
  useApproveCampaign,
  useCampaignClickStats,
  useCampaignDeadLetters,
  useCampaignProgress,
  useCampaigns,
  useCampaignTierHeadroom,
  useCancelCampaign,
  useCustomFields,
  useDeleteCampaign,
  useEstimateCampaignCost,
  useMyPermissions,
  usePauseCampaign,
  useRejectCampaign,
  useResumeCampaign,
  useScheduleCampaign,
  useSegments,
  useSendTestCampaignMessage,
  useSubmitCampaignForApproval,
  useUnscheduleCampaign,
  useUpdateCampaign,
} from "@/queries/useCrm";

export const Route = createFileRoute("/_auth/settings/campaigns/$campaignId")({
  component: EditCampaign,
});

function EditCampaign() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { campaignId } = Route.useParams();
  const { data: campaigns } = useCampaigns();
  const campaign = campaigns?.find((c) => c.id === campaignId);

  const { data: templates } = useTemplates(campaign?.organizationAddress);
  const template = templates?.find(
    (tpl) =>
      tpl.name === campaign?.templateName &&
      tpl.language === campaign?.templateLanguage,
  );

  const { data: segments } = useSegments();
  const { data: fields } = useCustomFields();
  const contactFields = (fields ?? []).filter(
    (f) => f.definition.entity === "contact" && !f.definition.archived,
  );
  const { data: cost } = useEstimateCampaignCost(campaignId);

  const update = useUpdateCampaign();
  const remove = useDeleteCampaign();
  const schedule = useScheduleCampaign();
  const unschedule = useUnscheduleCampaign();
  const sendTest = useSendTestCampaignMessage();
  const { can } = useMyPermissions();
  const submitForApproval = useSubmitCampaignForApproval();
  const approve = useApproveCampaign();
  const reject = useRejectCampaign();
  const pause = usePauseCampaign();
  const resume = useResumeCampaign();
  const cancel = useCancelCampaign();
  const { data: tierHeadroom } = useCampaignTierHeadroom(campaignId);
  const { data: progress } = useCampaignProgress(campaignId, campaign?.status);
  const { data: deadLetters } = useCampaignDeadLetters(
    campaignId,
    campaign?.status,
  );
  const { data: clickStats } = useCampaignClickStats(campaignId);

  const [name, setName] = useState(campaign?.name ?? "");
  const [segmentId, setSegmentId] = useState(campaign?.segmentId ?? "");
  const [variableMapping, setVariableMapping] = useState<
    CampaignVariableMapping[]
  >(campaign?.variableMapping ?? []);
  const [localDate, setLocalDate] = useState("");
  const [localTime, setLocalTime] = useState("10:00");
  const [rejectReason, setRejectReason] = useState("");

  if (!campaign) return null;

  const dirty =
    name.trim() !== campaign.name ||
    segmentId !== campaign.segmentId ||
    JSON.stringify(variableMapping) !==
      JSON.stringify(campaign.variableMapping);

  // [crm] P4-06: once the send engine has snapshotted a campaign's
  // audience, crm.update_campaign itself refuses -- there is no sensible
  // "edit" left, since recipients may already have been attempted.
  const isEditable =
    campaign.status === "draft" || campaign.status === "scheduled";

  // [crm] P4-09 part 3: a "try again after 24h" follow-up group can't be
  // sent before it unlocks; crm.schedule_campaign refuses an earlier time.
  const savedSegment = segments?.find((s) => s.id === campaign.segmentId);
  const lockedUntil =
    savedSegment?.availableAfter &&
    new Date(savedSegment.availableAfter) > new Date()
      ? new Date(savedSegment.availableAfter)
      : null;
  const isLaunched =
    campaign.status === "sending" ||
    campaign.status === "paused" ||
    campaign.status === "completed" ||
    campaign.status === "canceled";

  return (
    <>
      <SectionHeader
        title={campaign.name}
        onDelete={() =>
          remove.mutate(campaign.id, {
            onSuccess: () =>
              navigate({
                to: "/settings/campaigns",
                hash: (prevHash) => prevHash!,
              }),
          })
        }
        deleteLoading={remove.isPending}
      />
      <SectionBody className="gap-[20px]">
        <div className="px-[6px] flex flex-col gap-[16px]">
          {isEditable ? (
            <label>
              <div className="label">{t("Name")}</div>
              <input
                type="text"
                className="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          ) : (
            <div className="text-[18px] font-medium">{campaign.name}</div>
          )}

          <div className="text-[13px] text-muted-foreground">
            {t("Sends through")} {campaign.organizationAddress} ·{" "}
            {campaign.templateName} ({campaign.templateLanguage})
          </div>

          <div className="flex items-center gap-[8px] flex-wrap">
            <ApprovalStatusBadge status={campaign.approvalStatus} t={t} />
            {isLaunched && <SendStatusBadge status={campaign.status} t={t} />}
            {template?.category === "MARKETING" && (
              <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                {t("Marketing — requires approval")}
              </span>
            )}
          </div>

          {isEditable && (
            <>
              <label>
                <div className="label">{t("Audience")}</div>
                <select
                  className="text"
                  value={segmentId}
                  onChange={(e) => setSegmentId(e.target.value)}
                >
                  {(segments ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              {template && (
                <div className="flex flex-col gap-[6px]">
                  <div className="label">{t("Variables")}</div>
                  <CampaignVariableMapper
                    components={template.components}
                    mapping={variableMapping}
                    onChange={setVariableMapping}
                    contactFields={contactFields}
                  />
                </div>
              )}
            </>
          )}

          {cost && (
            <div className="text-[13px] text-muted-foreground px-[2px]">
              {t("Audience")}: <strong>{cost.audience_count}</strong>{" "}
              {t("contacts")} · <strong>{cost.opted_in_count}</strong>{" "}
              {t("opted in and reachable")}
              {cost.estimated_total != null && (
                <>
                  {" · ~"}
                  {cost.currency} <strong>{cost.estimated_total}</strong>{" "}
                  {t("estimated")}
                </>
              )}
            </div>
          )}

          {(update.error ??
            remove.error ??
            schedule.error ??
            unschedule.error ??
            sendTest.error ??
            submitForApproval.error ??
            approve.error ??
            reject.error ??
            pause.error ??
            resume.error ??
            cancel.error) && (
            <div className="text-destructive text-[13px]">
              {
                (
                  update.error ??
                  remove.error ??
                  schedule.error ??
                  unschedule.error ??
                  sendTest.error ??
                  submitForApproval.error ??
                  approve.error ??
                  reject.error ??
                  pause.error ??
                  resume.error ??
                  cancel.error
                )?.message
              }
            </div>
          )}

          {isEditable && (
            <div className="flex items-center gap-[8px]">
              <Button
                type="button"
                className="primary"
                disabled={!dirty || !name.trim()}
                loading={update.isPending}
                onClick={() =>
                  update.mutate({
                    id: campaign.id,
                    name: name.trim(),
                    segmentId,
                    variableMapping,
                  })
                }
              >
                {t("Save")}
              </Button>
              <Button
                type="button"
                loading={sendTest.isPending}
                onClick={() => sendTest.mutate(campaign.id)}
              >
                {t("Send test to my number")}
              </Button>
            </div>
          )}

          <div className="flex flex-col gap-[8px] mt-[12px]">
            <div className="label">{t("Approval")}</div>

            {campaign.approvalStatus === "approved" && (
              <ApprovedBy agentId={campaign.approvedBy} t={t} />
            )}

            {campaign.approvalStatus === "rejected" &&
              campaign.rejectionReason && (
                <div className="text-[13px] text-destructive">
                  {t("Rejected")}: {campaign.rejectionReason}
                </div>
              )}

            {(campaign.approvalStatus === "draft" ||
              campaign.approvalStatus === "rejected") && (
              <Button
                type="button"
                className="primary"
                disabled={!can("broadcasts.create")}
                loading={submitForApproval.isPending}
                onClick={() => submitForApproval.mutate(campaign.id)}
              >
                {t("Submit for approval")}
              </Button>
            )}

            {campaign.approvalStatus === "pending" &&
              can("broadcasts.approve") && (
                <div className="flex flex-col gap-[8px]">
                  <Button
                    type="button"
                    className="primary"
                    loading={approve.isPending}
                    onClick={() => approve.mutate(campaign.id)}
                  >
                    {t("Approve")}
                  </Button>
                  <div className="flex items-center gap-[8px] flex-wrap">
                    <input
                      type="text"
                      className="text grow"
                      placeholder={t("Reason for rejection")}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                    />
                    <Button
                      type="button"
                      className="destructive"
                      disabled={!rejectReason.trim()}
                      loading={reject.isPending}
                      onClick={() =>
                        reject.mutate(
                          { id: campaign.id, reason: rejectReason.trim() },
                          { onSuccess: () => setRejectReason("") },
                        )
                      }
                    >
                      {t("Reject")}
                    </Button>
                  </div>
                </div>
              )}

            {campaign.approvalStatus === "pending" &&
              !can("broadcasts.approve") && (
                <div className="text-[13px] text-muted-foreground">
                  {t("Waiting for an admin or owner to approve.")}
                </div>
              )}
          </div>

          {isEditable && (
            <div className="flex flex-col gap-[8px] mt-[12px]">
              <div className="label">{t("Schedule")}</div>

              {lockedUntil && (
                <div className="text-[13px] text-amber-600">
                  {t(
                    "This audience is a follow-up group that can be sent from",
                  )}{" "}
                  {lockedUntil.toLocaleString()}.{" "}
                  {t(
                    "Meta asks to wait 24 hours after its marketing limit before trying again.",
                  )}
                </div>
              )}

              {tierHeadroom?.tier_cap != null &&
                tierHeadroom.audience_count > tierHeadroom.tier_cap && (
                  <div className="text-[13px] text-amber-600">
                    {t(
                      "This audience is larger than your number's current messaging limit — some sends may be rejected by WhatsApp.",
                    )}{" "}
                    ({tierHeadroom.audience_count} {t("contacts")} ·{" "}
                    {tierHeadroom.messaging_limit_tier}: {tierHeadroom.tier_cap}
                    /24h)
                  </div>
                )}

              {campaign.status === "scheduled" && campaign.scheduledAt ? (
                <div className="flex items-center gap-[8px]">
                  <span className="text-[14px]">
                    {new Date(campaign.scheduledAt).toLocaleString()}
                  </span>
                  <Button
                    type="button"
                    loading={unschedule.isPending}
                    onClick={() => unschedule.mutate(campaign.id)}
                  >
                    {t("Unschedule")}
                  </Button>
                </div>
              ) : campaign.approvalStatus !== "approved" ? (
                <div className="text-[13px] text-muted-foreground">
                  {t("A campaign must be approved before it can be scheduled.")}
                </div>
              ) : (
                <div className="flex items-center gap-[8px] flex-wrap">
                  <input
                    type="date"
                    className="text"
                    min={lockedUntil ? toDateInput(lockedUntil) : undefined}
                    value={localDate}
                    onChange={(e) => setLocalDate(e.target.value)}
                  />
                  <input
                    type="time"
                    className="text"
                    value={localTime}
                    onChange={(e) => setLocalTime(e.target.value)}
                  />
                  <Button
                    type="button"
                    disabled={!localDate}
                    loading={schedule.isPending}
                    onClick={() =>
                      schedule.mutate({
                        id: campaign.id,
                        localDate,
                        localTime,
                      })
                    }
                  >
                    {t("Schedule")}
                  </Button>
                </div>
              )}
            </div>
          )}

          {isLaunched && (
            <div className="flex flex-col gap-[12px] mt-[12px]">
              <div className="label">{t("Sending")}</div>

              {progress && (
                <>
                  <div className="h-[8px] bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary"
                      style={{
                        width: `${
                          progress.total === 0
                            ? 0
                            : ((progress.total - progress.queued) /
                                progress.total) *
                              100
                        }%`,
                      }}
                    />
                  </div>
                  <div className="text-[13px] text-muted-foreground">
                    <strong>
                      {progress.sent + progress.delivered + progress.read}
                    </strong>{" "}
                    {t("sent")} ·{" "}
                    <strong>{progress.delivered + progress.read}</strong>{" "}
                    {t("delivered")} · <strong>{progress.failed}</strong>{" "}
                    {t("failed")} · <strong>{progress.skipped}</strong>{" "}
                    {t("skipped")} · <strong>{progress.queued}</strong>{" "}
                    {t("queued")} {t("of")} {progress.total}
                  </div>
                </>
              )}

              {clickStats && clickStats.length > 0 && (
                <div className="text-[13px] text-muted-foreground">
                  <strong>
                    {clickStats.reduce((sum, c) => sum + c.totalClicks, 0)}
                  </strong>{" "}
                  {t("clicks")} ·{" "}
                  <strong>
                    {clickStats.reduce(
                      (sum, c) => sum + c.uniqueHumanClicks,
                      0,
                    )}
                  </strong>{" "}
                  {t("unique")}
                </div>
              )}

              <div className="flex items-center gap-[8px]">
                {campaign.status === "sending" && (
                  <Button
                    type="button"
                    disabled={!can("broadcasts.create")}
                    loading={pause.isPending}
                    onClick={() => pause.mutate(campaign.id)}
                  >
                    {t("Pause")}
                  </Button>
                )}
                {campaign.status === "paused" && (
                  <Button
                    type="button"
                    className="primary"
                    disabled={!can("broadcasts.create")}
                    loading={resume.isPending}
                    onClick={() => resume.mutate(campaign.id)}
                  >
                    {t("Resume")}
                  </Button>
                )}
                {(campaign.status === "sending" ||
                  campaign.status === "paused") && (
                  <Button
                    type="button"
                    className="destructive"
                    disabled={!can("broadcasts.create")}
                    loading={cancel.isPending}
                    onClick={() => cancel.mutate(campaign.id)}
                  >
                    {t("Cancel")}
                  </Button>
                )}
              </div>

              {/* [crm] P4-09: full results live under Statistics, where
                  sales managers (no broadcasts.create) can reach them too. */}
              <Button
                type="button"
                onClick={() =>
                  navigate({
                    to: "/stats/campaigns",
                    search: { campaign: campaign.id },
                  })
                }
              >
                {t("View results")}
              </Button>

              {deadLetters && deadLetters.length > 0 && (
                <div className="flex flex-col gap-[4px]">
                  <div className="label">{t("Not reached")}</div>
                  {deadLetters.map((d) => (
                    <DeadLetterRow key={d.contactId} deadLetter={d} t={t} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </SectionBody>
    </>
  );
}

function SendStatusBadge({
  status,
  t,
}: {
  status: Campaign["status"];
  t: (s: string) => string;
}) {
  const styles: Record<Campaign["status"], string> = {
    draft: "bg-muted text-muted-foreground",
    scheduled: "bg-muted text-muted-foreground",
    sending: "bg-amber-500/20 text-amber-600",
    paused: "bg-amber-500/20 text-amber-600",
    completed: "bg-emerald-500/20 text-emerald-600",
    canceled: "bg-destructive/20 text-destructive",
  };
  const labels: Record<Campaign["status"], string> = {
    draft: t("draft"),
    scheduled: t("Schedule"),
    sending: t("Sending"),
    paused: t("Paused"),
    completed: t("Completed"),
    canceled: t("Canceled"),
  };

  return (
    <span className={`text-xs px-2 py-0.5 rounded-full ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

/** yyyy-mm-dd in the browser's own timezone, for a date input's min. */
function toDateInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function DeadLetterRow({
  deadLetter,
  t,
}: {
  deadLetter: CampaignDeadLetter;
  t: (s: string) => string;
}) {
  const reason =
    deadLetter.skipReason === "no_whatsapp_address"
      ? t("No WhatsApp address")
      : deadLetter.skipReason === "marketing_cap_cooldown"
        ? t("Meta's marketing limit, waiting 24 hours")
        : deadLetter.errorCategory
          ? deadLetter.errorCategory
          : t("Failed");

  return (
    <div className="text-[13px] text-muted-foreground flex items-center gap-[8px]">
      <span>{deadLetter.displayName ?? t("Unknown contact")}</span>
      <span className="text-destructive">{reason}</span>
    </div>
  );
}

function ApprovalStatusBadge({
  status,
  t,
}: {
  status: Campaign["approvalStatus"];
  t: (s: string) => string;
}) {
  const styles: Record<Campaign["approvalStatus"], string> = {
    draft: "bg-muted text-muted-foreground",
    pending: "bg-amber-500/20 text-amber-600",
    approved: "bg-emerald-500/20 text-emerald-600",
    rejected: "bg-destructive/20 text-destructive",
  };
  const labels: Record<Campaign["approvalStatus"], string> = {
    draft: t("Draft"),
    pending: t("Pending approval"),
    approved: t("Approved"),
    rejected: t("Rejected"),
  };

  return (
    <span className={`text-xs px-2 py-0.5 rounded-full ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

function ApprovedBy({
  agentId,
  t,
}: {
  agentId: string | null;
  t: (s: string) => string;
}) {
  const { data: agent } = useAgent(agentId ?? "");
  if (!agentId) return null;

  return (
    <div className="text-[13px] text-muted-foreground">
      {t("Approved by")} {agent?.name ?? "…"}
    </div>
  );
}
