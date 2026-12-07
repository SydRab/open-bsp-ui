// [crm] Pre-pilot polish: warns before leaving a page with unsaved edits.
// In-app navigation gets an in-app modal (TanStack Router's useBlocker with a
// resolver); closing or reloading the tab gets the browser's own beforeunload
// prompt, which is the only thing a page may show at that point.
import { useBlocker } from "@tanstack/react-router";
import Button from "@/components/Button";
import { useTranslation } from "@/hooks/useTranslation";

export default function UnsavedChangesGuard({ when }: { when: boolean }) {
  const { translate: t } = useTranslation();
  const { status, proceed, reset } = useBlocker({
    shouldBlockFn: () => when,
    enableBeforeUnload: () => when,
    withResolver: true,
  });

  if (status !== "blocked") return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40">
      <div
        role="dialog"
        aria-modal="true"
        className="bg-background text-foreground rounded-xl w-[360px] p-[20px] flex flex-col gap-[16px]"
      >
        <div className="text-[16px] font-medium">
          {t("Leave without saving?")}
        </div>
        <div className="text-[14px] text-muted-foreground">
          {t("You have changes on this page that haven't been saved.")}
        </div>
        <div className="flex justify-end gap-[8px]">
          <Button type="button" onClick={reset}>
            {t("Stay on page")}
          </Button>
          <Button type="button" className="primary" onClick={proceed}>
            {t("Leave")}
          </Button>
        </div>
      </div>
    </div>
  );
}
