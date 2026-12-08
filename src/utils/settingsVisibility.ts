// [crm] Pre-pilot polish: which Settings entries a member sees. An entry is
// hidden when the page behind it offers that member nothing but read-only
// admin configuration (same rule as the side menu since P1-11). The pages
// themselves still enforce their own gates; this only declutters the list.

export type SettingsEntry =
  | "organization"
  | "members"
  | "security"
  | "roles"
  | "rules"
  | "plan"
  | "fields"
  | "teams"
  | "pipeline"
  | "segments"
  | "campaigns"
  | "conversions"
  | "disclaimer"
  | "activity"
  | "webhooks"
  | "api-keys";

export type SettingsVisibilityContext = {
  can: (permission: string) => boolean;
  isOwner: boolean;
  /** True when at least one row of crm.get_settings has can_edit. */
  canEditAnySetting: boolean;
  /** [crm] Pre-pilot hardening: crm feature on for the org (kill switch,
   * override and plan applied). Omitted = every feature on. */
  featureEnabled?: (key: string) => boolean;
};

export function settingsEntryVisible(
  entry: SettingsEntry,
  {
    can,
    isOwner,
    canEditAnySetting,
    featureEnabled = () => true,
  }: SettingsVisibilityContext,
): boolean {
  switch (entry) {
    // Everyone: the org's name/timezone, and their own 2FA.
    case "organization":
    case "security":
      return true;
    case "members":
      return can("members.view");
    case "roles":
      return can("roles.manage");
    case "rules":
      return canEditAnySetting;
    case "plan":
      return can("billing.view");
    case "fields":
    case "pipeline":
    case "conversions":
    case "disclaimer":
      return can("organization.manage");
    case "teams":
      return can("teams.manage");
    case "segments":
    case "campaigns":
      return can("broadcasts.create");
    case "activity":
      return can("audit.view");
    // Upstream keeps these owner-only (the pages check agent.role).
    // [crm] Pre-pilot hardening: hidden while their feature is switched off.
    case "webhooks":
      return featureEnabled("webhooks") && (isOwner || can("webhooks.manage"));
    case "api-keys":
      return featureEnabled("api_keys") && (isOwner || can("api_keys.manage"));
  }
}
