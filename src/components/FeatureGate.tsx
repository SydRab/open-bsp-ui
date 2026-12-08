// [crm] Pre-pilot hardening (2026-12-08): pages for features this platform
// has switched off. The menu entries are hidden; this covers someone
// typing the URL directly. The backend refuses these features on its own
// (it does not rely on this screen).
import type { ReactNode } from "react";
import SectionBody from "@/components/SectionBody";
import SectionHeader from "@/components/SectionHeader";
import { useTranslation } from "@/hooks/useTranslation";

export function UnavailableFeature({ title }: { title?: string }) {
  const { translate: t } = useTranslation();

  return (
    <>
      <SectionHeader title={title ?? t("Not available")} />
      <SectionBody className="gap-4">
        <p className="text-sm text-muted-foreground p-4">
          {t("This feature isn't available on this platform.")}
        </p>
      </SectionBody>
    </>
  );
}

// Renders the page only when the feature is available.
export function FeatureGate({
  available,
  title,
  children,
}: {
  available: boolean;
  title?: string;
  children: ReactNode;
}) {
  if (!available) return <UnavailableFeature title={title} />;
  return <>{children}</>;
}
