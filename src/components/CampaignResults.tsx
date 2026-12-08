// [crm] P4-09: campaign results -- what happened after a broadcast went out.
// Shared by Statistics > Campaigns (/stats/campaigns, reports.view) and the
// reps' own Campaign results page (/campaign-results). Every number and list
// comes from a security-definer function that applies the access rule
// itself (crm._campaign_analytics_scope / _campaign_list_scope): scope "all"
// sees every recipient and the cost; a rep (own/team) only their assigned
// leads. Lists (names, phones) need broadcasts.create or deals.view_all on
// top of scope "all" -- finance and viewer see counts only. Export needs
// scope "all" plus contacts.export, and is audited by the backend.
import { useState } from "react";
import { Download } from "lucide-react";
import { Link } from "@tanstack/react-router";
import SectionBody from "@/components/SectionBody";
import Button from "@/components/Button";
import { useTranslation } from "@/hooks/useTranslation";
import {
  type CampaignAnalytics,
  type CampaignBucket,
  type CampaignFailureGroup,
  type CampaignRecipientRow,
  useCampaignAnalytics,
  useCampaignRecipients,
  useCreateFollowupSegment,
  useSegments,
  type FollowupBucket,
  useCampaignsForResults,
  useExportCampaignRecipients,
  useMyPermissions,
} from "@/queries/useCrm";
import { formatPhoneNumber } from "@/utils/FormatUtils";
import { downloadTextFile, toCsv } from "@/utils/csv";

type T = (s: string) => string;

/** Above this share of delivered recipients opting out, warn: high opt-out
 * rates lower the number's quality rating with Meta. */
const OPT_OUT_WARNING_RATE = 0.02;

function pct(part: number, whole: number) {
  if (whole === 0) return "—";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

export default function CampaignResults({
  selectedId,
  onSelect,
  emptyText,
}: {
  selectedId: string | undefined;
  onSelect: (campaignId: string) => void;
  emptyText: string;
}) {
  const { translate: t } = useTranslation();
  const { data: campaigns } = useCampaignsForResults();

  const campaign =
    campaigns?.find((c) => c.id === selectedId) ?? campaigns?.[0] ?? null;

  const { data: analytics, error } = useCampaignAnalytics(
    campaign?.id,
    campaign?.status,
  );

  if (campaigns && campaigns.length === 0) {
    return (
      <SectionBody>
        <div className="text-[13px] text-muted-foreground">{emptyText}</div>
      </SectionBody>
    );
  }

  return (
    <SectionBody className="gap-[24px]">
      <label className="flex flex-col gap-[4px]">
        <span className="label">{t("Campaign")}</span>
        <select
          className="text"
          value={campaign?.id ?? ""}
          onChange={(e) => onSelect(e.target.value)}
        >
          {(campaigns ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      {error && (
        <div className="text-[13px] text-destructive">
          {t("You don't have access to this campaign's results.")}
        </div>
      )}

      {analytics && campaign && (
        <ResultsBody
          key={campaign.id}
          campaignId={campaign.id}
          campaignName={campaign.name}
          analytics={analytics}
          t={t}
        />
      )}
    </SectionBody>
  );
}

function Stat({
  label,
  value,
  sub,
  hint,
}: {
  label: string;
  value: number | string;
  sub?: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-border p-[12px]" title={hint}>
      <div className="text-[12px] text-muted-foreground">
        {label}
        {hint && <span aria-hidden> ⓘ</span>}
      </div>
      <div className="text-[22px] font-medium">{value}</div>
      {sub && <div className="text-[12px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function ResultsBody({
  campaignId,
  campaignName,
  analytics: a,
  t,
}: {
  campaignId: string;
  campaignName: string;
  analytics: CampaignAnalytics;
  t: T;
}) {
  const { can } = useMyPermissions();
  const [bucket, setBucket] = useState<CampaignBucket>("all");
  const optOutRate = a.delivered === 0 ? 0 : a.optedOut / a.delivered;

  const canList =
    a.scope !== "all" || can("broadcasts.create") || can("deals.view_all");
  const canExport = a.scope === "all" && canList && can("contacts.export");

  return (
    <>
      {a.scope !== "all" && (
        <div className="text-[13px] text-muted-foreground">
          {t("Showing only recipients whose leads are assigned to you.")}
        </div>
      )}

      {optOutRate > OPT_OUT_WARNING_RATE && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-[12px] text-[13px]">
          {t(
            "More than 2% of delivered recipients opted out. High opt-out rates can lower your number's quality rating with Meta. Send this audience less often or make the message more relevant.",
          )}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-[12px]">
        <Stat label={t("Audience")} value={a.audience} />
        <Stat
          label={t("Sent")}
          value={a.sent}
          sub={a.pending > 0 ? `${a.pending} ${t("pending")}` : undefined}
        />
        <Stat
          label={t("Delivered")}
          value={a.delivered}
          sub={pct(a.delivered, a.sent)}
        />
        <Stat
          label={t("Read")}
          value={a.read}
          sub={pct(a.read, a.delivered)}
          hint={t(
            "A minimum: people who turned off read receipts never show as read.",
          )}
        />
        <Stat
          label={t("Replied")}
          value={a.replied}
          sub={pct(a.replied, a.delivered)}
          hint={t("Replied within 72 hours of the message being sent.")}
        />
        <Stat
          label={t("Clicked")}
          value={a.clicked}
          sub={pct(a.clicked, a.delivered)}
          hint={t(
            "Opened a tracked link. Link previews made by WhatsApp itself are not counted.",
          )}
        />
        <Stat
          label={t("Moved stage")}
          value={a.stageMoved}
          hint={t(
            "Lead stage or status changed within 7 days of a reply or click.",
          )}
        />
        <Stat
          label={t("Opted out")}
          value={a.optedOut}
          sub={pct(a.optedOut, a.delivered)}
          hint={t("Opted out within 72 hours of the message being sent.")}
        />
      </div>

      {a.scope === "all" && <CostBlock analytics={a} t={t} />}

      <FailureList
        analytics={a}
        t={t}
        onShowPeople={canList ? (group) => setBucket(`failed:${group}`) : null}
      />

      {canList ? (
        <RecipientList
          campaignId={campaignId}
          campaignName={campaignName}
          analytics={a}
          bucket={bucket}
          onBucket={setBucket}
          canExport={canExport}
          canFollowup={can("broadcasts.create")}
          t={t}
        />
      ) : (
        <div className="text-[12px] text-muted-foreground">
          {t(
            "Your role sees counts only. Names and phone numbers are shown to owners, admins, marketing and sales managers.",
          )}
        </div>
      )}
    </>
  );
}

function money(value: number, currency: string) {
  return value.toLocaleString(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  });
}

function CostBlock({
  analytics: a,
  t,
}: {
  analytics: CampaignAnalytics;
  t: T;
}) {
  return (
    <div className="flex flex-col gap-[4px] text-[13px]">
      <div className="text-[14px] font-medium text-muted-foreground uppercase tracking-wide">
        {t("Cost")}
      </div>
      {a.pricingKnown === 0 ? (
        <div className="text-muted-foreground">
          {t(
            "Billing data is not available for this campaign (sent before cost tracking started).",
          )}
        </div>
      ) : (
        <div>
          {t("Meta-confirmed billable")}: <strong>{a.billable}</strong>
          {a.actualCost != null && (
            <>
              {" "}
              · <strong>{money(a.actualCost, a.currency)}</strong>
            </>
          )}
        </div>
      )}
      {a.estimatedCost != null && (
        <div className="text-muted-foreground">
          {t("Estimate before sending")}: {money(a.estimatedCost, a.currency)}
        </div>
      )}
      <div className="text-[12px] text-muted-foreground">
        {t(
          "Approximate: the count comes from Meta, the rate from our India rate table. Your Meta invoice is the final amount.",
        )}
      </div>
    </div>
  );
}

const FAILURE_LABELS: Record<CampaignFailureGroup, string> = {
  marketing_cap: "Meta's marketing limit for this person",
  not_on_whatsapp: "Not on WhatsApp",
  opted_out: "Opted out or blocked",
  own_frequency_cap: "Your frequency cap",
  window_closed: "24-hour window closed",
  template_problem: "Template problem",
  account_or_payment: "Account or payment problem",
  rate_limit: "Sending too fast",
  canceled: "Campaign canceled",
  skipped: "No WhatsApp number",
  other: "Other error",
};

const FAILURE_HINTS: Record<CampaignFailureGroup, string> = {
  marketing_cap:
    "Meta limits how many marketing messages one person gets. Wait at least 24 hours before trying again; sending again sooner fails and can hurt delivery.",
  not_on_whatsapp:
    "The number isn't on WhatsApp, or uses an old app version. Check the number or reach them another way.",
  opted_out:
    "They stopped marketing messages, here or in WhatsApp. Don't send them marketing again.",
  own_frequency_cap:
    "Blocked by your own marketing frequency setting. Change it in Settings if this was intended.",
  window_closed:
    "More than 24 hours since they last wrote. Use an approved template.",
  template_problem:
    "The template is paused, rejected, or its variables don't match. Check it in Templates.",
  account_or_payment:
    "Your WhatsApp account has a payment or policy problem. Check WhatsApp Manager.",
  rate_limit:
    "Too many messages too quickly. These are retried automatically for 12 hours.",
  canceled: "The campaign was canceled before this message went out.",
  skipped: "This contact has no WhatsApp number to send to.",
  other: "Look up the code in Meta's error list.",
};

function FailureList({
  analytics: a,
  t,
  onShowPeople,
}: {
  analytics: CampaignAnalytics;
  t: T;
  onShowPeople: ((group: CampaignFailureGroup) => void) | null;
}) {
  if (a.failures.length === 0) return null;

  return (
    <div className="flex flex-col gap-[8px]">
      <div className="text-[14px] font-medium text-muted-foreground uppercase tracking-wide">
        {t("Not reached")} ({a.failed + a.skipped})
      </div>
      {a.failures.map((f) => (
        <div
          key={`${f.group}-${f.code ?? "none"}`}
          className="flex flex-col gap-[2px] border-b border-border pb-[8px] last:border-0"
        >
          <div className="text-[13px] flex items-center gap-[8px]">
            <strong>{f.count}</strong>
            <span>{t(FAILURE_LABELS[f.group] ?? FAILURE_LABELS.other)}</span>
            {f.code != null && (
              <span className="text-[12px] text-muted-foreground">
                ({t("code")} {f.code})
              </span>
            )}
            {onShowPeople && (
              <button
                type="button"
                className="ml-auto text-[12px] text-primary hover:underline"
                onClick={() => onShowPeople(f.group)}
              >
                {t("Show people")}
              </button>
            )}
          </div>
          <div className="text-[12px] text-muted-foreground">
            {t(FAILURE_HINTS[f.group] ?? FAILURE_HINTS.other)}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The bucket tabs. A count is shown only where the summary row gives the
 * exact figure; "read, no reply" and "clicked, no reply" have none. */
function bucketTabs(a: CampaignAnalytics): {
  bucket: CampaignBucket;
  label: string;
  count?: number;
}[] {
  return [
    { bucket: "all", label: "Everyone", count: a.audience },
    {
      bucket: "delivered_not_read",
      label: "Delivered, not read",
      count: a.delivered - a.read,
    },
    { bucket: "read_not_replied", label: "Read, no reply" },
    { bucket: "replied", label: "Replied", count: a.replied },
    { bucket: "clicked_not_replied", label: "Clicked, no reply" },
    { bucket: "stage_moved", label: "Moved stage", count: a.stageMoved },
    { bucket: "opted_out", label: "Opted out", count: a.optedOut },
    { bucket: "failed", label: "Failed", count: a.failed },
    { bucket: "skipped", label: "Skipped", count: a.skipped },
    // P4-09 part 3: Meta 131049 failures plus 24h-cooldown skips. No exact
    // count in the summary row (cooldown skips are counted under Skipped).
    ...(a.skipped > 0 || a.failures.some((f) => f.group === "marketing_cap")
      ? [{ bucket: "marketing_capped" as const, label: "Try again after 24h" }]
      : []),
    ...(a.pending > 0
      ? [
          {
            bucket: "pending" as const,
            label: "Pending",
            count: a.pending,
          },
        ]
      : []),
  ];
}

function outcomeLabel(row: CampaignRecipientRow, t: T) {
  if (row.skip_reason === "marketing_cap_cooldown")
    return `${t("Skipped")}: ${t("Meta's marketing limit, waiting 24 hours")}`;
  if (row.recipient_status === "skipped") return t("Skipped");
  if (row.failed_at) {
    const group = (row.failure_group ?? "other") as CampaignFailureGroup;
    return `${t("Failed")}: ${t(FAILURE_LABELS[group] ?? FAILURE_LABELS.other)}`;
  }
  if (row.replied_at) return t("Replied");
  if (row.read_at) return t("Read");
  if (row.delivered_at) return t("Delivered");
  if (row.sent_at) return t("Sent");
  return t("Pending");
}

function phone(value: string | null) {
  return value ? formatPhoneNumber(value) : "—";
}

function RecipientList({
  campaignId,
  campaignName,
  analytics: a,
  bucket,
  onBucket,
  canExport,
  canFollowup,
  t,
}: {
  campaignId: string;
  campaignName: string;
  analytics: CampaignAnalytics;
  bucket: CampaignBucket;
  onBucket: (bucket: CampaignBucket) => void;
  canExport: boolean;
  canFollowup: boolean;
  t: T;
}) {
  const list = useCampaignRecipients(campaignId, bucket, true);
  const exportRows = useExportCampaignRecipients();
  const rows = list.data?.pages.flat() ?? [];
  const tabs = bucketTabs(a);
  const failedGroup = bucket.startsWith("failed:")
    ? (bucket.slice("failed:".length) as CampaignFailureGroup)
    : null;
  const followupBucket = followupBucketFor(bucket);

  function handleExport() {
    exportRows.mutate(
      { campaignId, bucket },
      {
        onSuccess: (data) => {
          const csv = toCsv(
            [
              t("Name"),
              t("Phone"),
              t("Assigned to"),
              t("Outcome"),
              t("Sent"),
              t("Delivered"),
              t("Read"),
              t("Replied"),
              t("Clicked"),
              t("Opted out"),
              t("Moved stage"),
              t("Failed"),
              t("Failure reason"),
              t("Meta error code"),
            ],
            data.map((row) => ({
              ...row,
              outcome: outcomeLabel(row, t),
              failure_reason: row.failure_group
                ? t(
                    FAILURE_LABELS[row.failure_group as CampaignFailureGroup] ??
                      FAILURE_LABELS.other,
                  )
                : "",
            })),
            [
              "display_name",
              "phone",
              "assigned_to_name",
              "outcome",
              "sent_at",
              "delivered_at",
              "read_at",
              "replied_at",
              "first_click_at",
              "opted_out_at",
              "stage_moved_at",
              "failed_at",
              "failure_reason",
              "error_code",
            ],
          );
          const slug = `${campaignName}-${bucket}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "");
          downloadTextFile(`${slug || "campaign"}.csv`, csv);
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex items-center gap-[8px]">
        <div className="text-[14px] font-medium text-muted-foreground uppercase tracking-wide">
          {t("Recipients")}
        </div>
        {canExport && (
          <button
            type="button"
            className="ml-auto flex items-center gap-[4px] text-[13px] text-primary hover:underline disabled:opacity-50"
            onClick={handleExport}
            disabled={exportRows.isPending}
          >
            <Download className="w-[14px] h-[14px]" />
            {exportRows.isPending ? t("Exporting...") : t("Export CSV")}
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-[6px]">
        {tabs.map((tab) => (
          <button
            key={tab.bucket}
            type="button"
            onClick={() => onBucket(tab.bucket)}
            className={`rounded-full border px-[10px] py-[4px] text-[12px] ${
              bucket === tab.bucket
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground"
            }`}
          >
            {t(tab.label)}
            {tab.count != null && ` (${tab.count})`}
          </button>
        ))}
        {failedGroup && (
          <span className="rounded-full border border-primary bg-primary/10 text-primary px-[10px] py-[4px] text-[12px]">
            {t(FAILURE_LABELS[failedGroup] ?? FAILURE_LABELS.other)}
          </span>
        )}
      </div>

      {canFollowup && followupBucket && rows.length > 0 && (
        <FollowupGroupButton
          key={followupBucket}
          campaignId={campaignId}
          campaignName={campaignName}
          bucket={followupBucket}
          t={t}
        />
      )}

      {exportRows.isError && (
        <div className="text-[13px] text-destructive">
          {t("Export failed. Please try again.")}
        </div>
      )}

      {list.isError ? (
        <div className="text-[13px] text-destructive">
          {t("You don't have access to this campaign's results.")}
        </div>
      ) : list.isLoading ? null : rows.length === 0 ? (
        <div className="text-[13px] text-muted-foreground">
          {t("Nobody in this group.")}
        </div>
      ) : (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-muted-foreground text-left border-b border-border">
              <th className="py-[6px] font-normal">{t("Name")}</th>
              <th className="py-[6px] font-normal">{t("Phone")}</th>
              <th className="py-[6px] font-normal">{t("Outcome")}</th>
              <th className="py-[6px] font-normal">{t("Assigned to")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.recipient_id}
                className="border-b border-border last:border-0"
              >
                <td className="py-[6px]">{row.display_name ?? "—"}</td>
                <td className="py-[6px] whitespace-nowrap">
                  {phone(row.phone)}
                </td>
                <td className="py-[6px]">
                  {outcomeLabel(row, t)}
                  {row.first_click_at && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {t("Clicked")}
                    </span>
                  )}
                  {row.opted_out_at && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {t("Opted out")}
                    </span>
                  )}
                </td>
                <td className="py-[6px]">{row.assigned_to_name ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {list.hasNextPage && (
        <div>
          <Button
            type="button"
            loading={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {t("Load more")}
          </Button>
        </div>
      )}
    </div>
  );
}

// [crm] P4-09 part 3: one-click follow-up groups. --------------------------------------------

const FOLLOWUP_LABELS: Record<FollowupBucket, string> = {
  delivered_not_read: "Delivered, not read",
  read_not_replied: "Read, no reply",
  clicked_not_replied: "Clicked, no reply",
  marketing_capped: "Try again after 24h",
};

/** The follow-up group a result tab can be saved as, if any. Meta's
 * marketing-limit failure list saves as the "try again after 24h" group,
 * which also includes people skipped by the 24h cooldown. */
function followupBucketFor(bucket: CampaignBucket): FollowupBucket | null {
  if (bucket === "failed:marketing_cap") return "marketing_capped";
  return bucket in FOLLOWUP_LABELS ? (bucket as FollowupBucket) : null;
}

function FollowupGroupButton({
  campaignId,
  campaignName,
  bucket,
  t,
}: {
  campaignId: string;
  campaignName: string;
  bucket: FollowupBucket;
  t: T;
}) {
  const create = useCreateFollowupSegment();
  const { data: segments } = useSegments();
  const created = segments?.find((s) => s.id === create.data);
  const capped = bucket === "marketing_capped";

  if (created) {
    const unlocks =
      created.availableAfter && new Date(created.availableAfter) > new Date()
        ? new Date(created.availableAfter).toLocaleString()
        : null;
    return (
      <div className="rounded-xl border border-border p-[12px] text-[13px] flex flex-col gap-[4px]">
        <div>
          {t("Saved as a follow-up group:")}{" "}
          <Link
            to="/settings/segments/$segmentId"
            params={{ segmentId: created.id }}
            className="text-primary hover:underline"
          >
            {created.name}
          </Link>
        </div>
        <div className="text-muted-foreground">
          {unlocks
            ? `${t("A campaign can send to this group from")} ${unlocks}.`
            : t("Pick this group as the audience of a new campaign.")}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[4px]">
      <div>
        <Button
          type="button"
          loading={create.isPending}
          onClick={() =>
            create.mutate({
              campaignId,
              bucket,
              name: `${t(FOLLOWUP_LABELS[bucket])} – ${campaignName}`.slice(
                0,
                100,
              ),
            })
          }
        >
          {capped ? t("Try again after 24h") : t("Create follow-up group")}
        </Button>
      </div>
      <div className="text-[12px] text-muted-foreground">
        {capped
          ? t(
              "Saves these people as a group you can send to again once 24 hours have passed since Meta's limit. Sending sooner fails again and can hurt your number's quality.",
            )
          : t(
              "Saves everyone in this tab as a fixed group you can pick as the audience of a new campaign.",
            )}
      </div>
      {create.isError && (
        <div className="text-[13px] text-destructive">
          {create.error.message}
        </div>
      )}
    </div>
  );
}
