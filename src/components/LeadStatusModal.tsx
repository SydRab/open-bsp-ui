// [crm] The explicit "Mark as converted" / "Mark as lost" action -- stage
// and status are deliberately independent (see leads/index.tsx's own header
// comment), so this never touches stage_id, only crm.set_lead_status.
// Mirrors LeadRequiredFieldsModal's fixed-overlay shape.
import { useState } from "react";
import { X } from "lucide-react";
import Button from "@/components/Button";
import { useTranslation } from "@/hooks/useTranslation";
import { useLeadDropReasons, useSetLeadStatus } from "@/queries/useCrm";

export default function LeadStatusModal({
  leadId,
  onClose,
}: {
  leadId: string;
  onClose: () => void;
}) {
  const { translate: t } = useTranslation();
  const { data: dropReasons } = useLeadDropReasons();
  const setStatus = useSetLeadStatus();
  const [reasonMode, setReasonMode] = useState(false);
  const [reasonId, setReasonId] = useState("");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40">
      <div className="bg-background text-foreground rounded-xl w-[360px] p-[20px] flex flex-col gap-[16px]">
        <div className="flex items-center justify-between">
          <div className="text-[16px] font-medium">{t("Lead status")}</div>
          <button
            className="p-[4px] rounded-full hover:bg-muted"
            onClick={onClose}
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {!reasonMode ? (
          <div className="flex flex-col gap-[8px]">
            <Button
              type="button"
              className="primary"
              loading={setStatus.isPending}
              onClick={() =>
                setStatus.mutate(
                  { leadId, status: "converted" },
                  { onSuccess: onClose },
                )
              }
            >
              {t("Mark as converted")}
            </Button>
            <Button type="button" onClick={() => setReasonMode(true)}>
              {t("Mark as lost")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-[8px]">
            <p className="text-[14px] text-muted-foreground">
              {t("Why was this lead lost?")}
            </p>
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
                loading={setStatus.isPending}
                onClick={() =>
                  setStatus.mutate(
                    { leadId, status: "dropped", dropReasonId: reasonId },
                    { onSuccess: onClose },
                  )
                }
              >
                {t("Mark as lost")}
              </Button>
              <Button type="button" onClick={() => setReasonMode(false)}>
                {t("Back")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
