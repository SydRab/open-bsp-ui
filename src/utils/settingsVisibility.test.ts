import { describe, expect, it } from "vitest";
import { type SettingsEntry, settingsEntryVisible } from "./settingsVisibility";

const ALL: SettingsEntry[] = [
  "organization",
  "members",
  "security",
  "roles",
  "rules",
  "plan",
  "fields",
  "teams",
  "pipeline",
  "segments",
  "campaigns",
  "conversions",
  "disclaimer",
  "activity",
  "webhooks",
  "api-keys",
];

// crm.preset_role_permissions for sales_manager (seeded user Wolf).
const SALES_MANAGER = new Set([
  "contacts.edit",
  "contacts.export",
  "contacts.view",
  "conversations.view",
  "deals.edit",
  "deals.view_all",
  "members.view",
  "messages.send",
  "payments.view",
  "pipeline.view",
  "reports.view",
  "teams.manage",
]);

function visible(
  perms: Set<string>,
  isOwner = false,
  canEditAnySetting = false,
) {
  return ALL.filter((e) =>
    settingsEntryVisible(e, {
      can: (p) => perms.has(p),
      isOwner,
      canEditAnySetting,
    }),
  );
}

describe("settingsEntryVisible", () => {
  it("shows a sales manager only what they can use", () => {
    expect(visible(SALES_MANAGER)).toEqual([
      "organization",
      "members",
      "security",
      "teams",
    ]);
  });

  it("shows Rules & modules when any setting is editable", () => {
    expect(visible(SALES_MANAGER, false, true)).toContain("rules");
  });

  it("keeps webhooks and API keys for the owner", () => {
    const owner = visible(new Set(), true);
    expect(owner).toContain("webhooks");
    expect(owner).toContain("api-keys");
  });

  it("hides webhooks and API keys when their features are off (pre-pilot)", () => {
    const owner = ALL.filter((e) =>
      settingsEntryVisible(e, {
        can: () => true,
        isOwner: true,
        canEditAnySetting: true,
        featureEnabled: (key) => key !== "webhooks" && key !== "api_keys",
      }),
    );
    expect(owner).not.toContain("webhooks");
    expect(owner).not.toContain("api-keys");
    expect(owner).toContain("plan");
  });

  it("shows every entry to someone holding every permission", () => {
    const everything = new Set([
      "members.view",
      "roles.manage",
      "billing.view",
      "organization.manage",
      "teams.manage",
      "broadcasts.create",
      "audit.view",
    ]);
    expect(visible(everything, true, true)).toEqual(ALL);
  });

  it("shows nothing admin-only while permissions are still loading", () => {
    expect(visible(new Set())).toEqual(["organization", "security"]);
  });
});
