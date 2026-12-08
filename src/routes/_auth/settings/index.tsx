import SectionBody from "@/components/SectionBody";
import SectionHeader from "@/components/SectionHeader";
import SectionItem from "@/components/SectionItem";
import { useTranslation } from "@/hooks/useTranslation";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Building2,
  Users,
  Webhook,
  Key,
  ShieldCheck,
  History,
  SlidersHorizontal,
  ScrollText,
  TextCursorInput,
  Gem,
  Fingerprint,
  Workflow,
  Target,
  ListFilter,
  Megaphone,
  Shuffle,
  type LucideIcon,
} from "lucide-react";
import {
  useFeatureLookup,
  useMyPermissions,
  useSettings,
} from "@/queries/useCrm";
import { useCurrentAgent } from "@/queries/useAgents";
import {
  type SettingsEntry,
  settingsEntryVisible,
} from "@/utils/settingsVisibility";

export const Route = createFileRoute("/_auth/settings/")({
  component: SettingsIndex,
});

// [crm] The list is data-driven so every entry goes through one visibility
// rule (src/utils/settingsVisibility.ts): an entry the member can't use is
// hidden rather than opening a read-only or empty page. Entries added by the
// crm (everything but Organization, Members, Webhooks, API Keys) carry the
// task that introduced them.
const ENTRIES: {
  key: SettingsEntry;
  title: string;
  icon: LucideIcon;
  to: string;
}[] = [
  {
    key: "organization",
    title: "Organization",
    icon: Building2,
    to: "/settings/organization",
  },
  { key: "members", title: "Members", icon: Users, to: "/settings/members" },
  // P1-11
  {
    key: "security",
    title: "Security",
    icon: Fingerprint,
    to: "/settings/security",
  },
  // P1-02
  {
    key: "roles",
    title: "Roles & permissions",
    icon: ShieldCheck,
    to: "/settings/roles",
  },
  // P1-04
  {
    key: "rules",
    title: "Rules & modules",
    icon: SlidersHorizontal,
    to: "/settings/rules",
  },
  // P1-09
  { key: "plan", title: "Plan & features", icon: Gem, to: "/settings/plan" },
  // P1-06
  {
    key: "fields",
    title: "Custom fields",
    icon: TextCursorInput,
    to: "/settings/fields",
  },
  // P3-05b
  {
    key: "teams",
    title: "Teams & routing",
    icon: Shuffle,
    to: "/settings/teams",
  },
  // P3-07b
  {
    key: "pipeline",
    title: "Pipeline",
    icon: Workflow,
    to: "/settings/pipeline",
  },
  // P4-03
  {
    key: "segments",
    title: "Segments",
    icon: ListFilter,
    to: "/settings/segments",
  },
  // P4-04
  {
    key: "campaigns",
    title: "Campaigns",
    icon: Megaphone,
    to: "/settings/campaigns",
  },
  // P3-09
  {
    key: "conversions",
    title: "Conversions",
    icon: Target,
    to: "/settings/conversions",
  },
  // P1-07
  {
    key: "disclaimer",
    title: "Disclaimer",
    icon: ScrollText,
    to: "/settings/disclaimer",
  },
  // P1-08
  {
    key: "activity",
    title: "Activity log",
    icon: History,
    to: "/settings/activity",
  },
  {
    key: "webhooks",
    title: "Webhooks",
    icon: Webhook,
    to: "/settings/webhooks",
  },
  { key: "api-keys", title: "API Keys", icon: Key, to: "/settings/api-keys" },
];

function SettingsIndex() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { can } = useMyPermissions();
  const { data: agent } = useCurrentAgent();
  const { data: settings } = useSettings();
  const { isEnabled: featureEnabled } = useFeatureLookup();

  const context = {
    can,
    isOwner: agent?.role === "owner",
    canEditAnySetting: settings?.some((s) => s.can_edit) ?? false,
    featureEnabled,
  };

  return (
    <>
      <SectionHeader title={t("Settings")} />

      <SectionBody className="gap-4">
        <div className="flex flex-col">
          {ENTRIES.filter((entry) =>
            settingsEntryVisible(entry.key, context),
          ).map(({ key, title, icon: Icon, to }) => (
            <SectionItem
              key={key}
              title={t(title)}
              aside={
                <div className="p-[8px]">
                  <Icon className="w-[24px] h-[24px] text-muted-foreground" />
                </div>
              }
              onClick={() =>
                navigate({
                  to,
                  hash: (prevHash) => prevHash!,
                })
              }
            />
          ))}
        </div>
      </SectionBody>
    </>
  );
}
