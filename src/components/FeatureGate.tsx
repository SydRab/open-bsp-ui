// [crm] Pre-pilot hardening (2026-12-08): pages for features this platform
// has switched off. The menu entries are hidden; this covers someone
// typing the URL directly. The backend refuses these features on its own
// (it does not rely on this screen).
import type { ReactNode } from "react";
import SectionBody from "@/components/SectionBody";
import SectionHeader from "@/components/SectionHeader";
import Spinner from "@/components/Spinner";
import { useTranslation } from "@/hooks/useTranslation";
import { useFeatureCatalog, useFeatureLookup } from "@/queries/useCrm";
import { useIsPlatformAdmin } from "@/queries/useAdmin";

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

// Renders the page only when a crm feature (crm.features key) is on for the
// active organization.
export function FeatureRoute({
  feature,
  title,
  children,
}: {
  feature: string;
  title?: string;
  children: ReactNode;
}) {
  const { isEnabled, isLoading } = useFeatureLookup();
  if (isLoading) return <Spinner />;
  return (
    <FeatureGate available={isEnabled(feature)} title={title}>
      {children}
    </FeatureGate>
  );
}

// Renders the page only for platform admins (e.g. creating an organization).
export function PlatformAdminRoute({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const { data: isAdmin, isLoading } = useIsPlatformAdmin();
  if (isLoading) return <Spinner />;
  return (
    <FeatureGate available={isAdmin === true} title={title}>
      {children}
    </FeatureGate>
  );
}

// For pages outside an organization (public onboarding links, OAuth
// screens): renders the page only while the platform kill switch for the
// feature is off. The organization-level check happens in the backend.
export function KillSwitchRoute({
  feature,
  title,
  children,
}: {
  feature: string;
  title?: string;
  children: ReactNode;
}) {
  const { data: catalog, isLoading } = useFeatureCatalog();
  if (isLoading) return <Spinner />;
  const killed = catalog?.find((f) => f.key === feature)?.kill_switch ?? true;
  return (
    <FeatureGate available={!killed} title={title}>
      {children}
    </FeatureGate>
  );
}
