// [crm] Shown when a drag or bulk move lands one or more leads on the
// "Dropped" stage. Stage and status stay independent in the code (see
// leads/index.tsx's own header comment) -- the stage move already
// happened (or happens on Skip) regardless of what's picked here; this
// only ever decides whether crm.set_lead_status also runs. Skippable: the
// prompt never blocks the board move itself.
import { useState } from "react";
import { X } from "lucide-react";
import Button from "@/components/Button";
import { useTranslation } from "@/hooks/useTranslation";
import { useLeadDropReasons, useSetLeadStatus } from "@/queries/useCrm";

export default function LeadDropConfirmModal({
  leadIds,
  onSkip,
  onDone,
}: {
  leadIds: string[];
  /** Stage move only, no status change -- "they can skip it." */
  onSkip: () => void;
  /** Stage move already happened; this also marks every lead lost. */
  onDone: () => void;
}) {
  const { translate: t } = useTranslation();
  const { data: dropReasons } = useLeadDropReasons();
  const setStatus = useSetLeadStatus();
  const [reasonId, setReasonId] = useState("");
  const [pending, setPending] = useState(false);

  async function confirm() {
    if (!reasonId) return;
    setPending(true);
    try {
      for (const leadId of leadIds) {
        await setStatus.mutateAsync({
          leadId,
          status: "dropped",
          dropReasonId: reasonId,
        });
      }
      onDone();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40">
      <div className="bg-background text-foreground rounded-xl w-[360px] p-[20px] flex flex-col gap-[16px]">
        <div className="flex items-center justify-between">
          <div className="text-[16px] font-medium">
            {leadIds.length > 1
              ? t("Mark these leads as lost?")
              : t("Mark this lead as lost?")}
          </div>
          <button
            className="p-[4px] rounded-full hover:bg-muted"
            onClick={onSkip}
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        <select
          className="text"
          value={reasonId}
          onChange={(e) => setReasonId(e.target.value)}
        >
          <option value="">{t("Choose a reason")}</option>
          {(dropReasons ?? []).map((reason) => (
            <option key={reason.id} value={reason.id}>
              {reason.name}
            </option>
          ))}
        </select>

        {setStatus.error && (
          <div className="text-destructive text-[13px]">
            {setStatus.error.message}
          </div>
        )}

        <div className="flex gap-[8px]">
          <Button
            type="button"
            className="primary"
            disabled={!reasonId}
            loading={pending}
            onClick={() => void confirm()}
          >
            {t("Mark as lost")}
          </Button>
          <Button type="button" onClick={onSkip}>
            {t("Skip")}
          </Button>
        </div>
      </div>
    </div>
  );
}
