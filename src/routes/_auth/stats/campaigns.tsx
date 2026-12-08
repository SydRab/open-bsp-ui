// [crm] P4-09: campaign results -- what happened after a broadcast went out.
// Reads crm.get_campaign_analytics, which applies the access rule itself:
// broadcasts.create or reports.view with lead scope "all" see every
// recipient and the cost; a rep (own/team scope) only their assigned leads.
// The /stats section is gated on reports.view (Menu.tsx).
import { useMemo } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import SectionBody from "@/components/SectionBody";
import { useTranslation } from "@/hooks/useTranslation";
import {
  type CampaignAnalytics,
  type CampaignFailureGroup,
  useCampaignAnalytics,
  useCampaigns,
} from "@/queries/useCrm";

export const Route = createFileRoute("/_auth/stats/campaigns")({
  validateSearch: (search): { campaign?: string } => ({
    campaign: typeof search.campaign === "string" ? search.campaign : undefined,
  }),
  component: CampaignResults,
});

/** Above this share of delivered recipients opting out, warn: high opt-out
 * rates lower the number's quality rating with Meta. */
const OPT_OUT_WARNING_RATE = 0.02;

const LAUNCHED = ["sending", "paused", "completed", "canceled"];

function pct(part: number, whole: number) {
  if (whole === 0) return "—";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

function CampaignResults() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { campaign: selectedId } = Route.useSearch();
  const { data: campaigns } = useCampaigns();

  const launched = useMemo(
    () => (campaigns ?? []).filter((c) => LAUNCHED.includes(c.status)),
    [campaigns],
  );
  const campaign =
    launched.find((c) => c.id === selectedId) ?? launched[0] ?? null;

  const { data: analytics, error } = useCampaignAnalytics(
    campaign?.id,
    campaign?.status,
  );

  if (campaigns && launched.length === 0) {
    return (
      <SectionBody>
        <div className="text-[13px] text-muted-foreground">
          {t("No campaign has been sent yet.")}
        </div>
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
          onChange={(e) =>
            navigate({
              to: "/stats/campaigns",
              search: { campaign: e.target.value },
            })
          }
        >
          {launched.map((c) => (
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

      {analytics && <ResultsBody analytics={analytics} t={t} />}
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
  analytics: a,
  t,
}: {
  analytics: CampaignAnalytics;
  t: (s: string) => string;
}) {
  const optOutRate = a.delivered === 0 ? 0 : a.optedOut / a.delivered;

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

      <FailureList analytics={a} t={t} />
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
  t: (s: string) => string;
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
}: {
  analytics: CampaignAnalytics;
  t: (s: string) => string;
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
          </div>
          <div className="text-[12px] text-muted-foreground">
            {t(FAILURE_HINTS[f.group] ?? FAILURE_HINTS.other)}
          </div>
        </div>
      ))}
    </div>
  );
}
