// [crm] Queries for our CRM layer (Postgres schema `crm`): organization
// profile and lifecycle, roles and permissions, invitations with a crm role.
// The database enforces every rule; these hooks only read and call it.
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { invokeFunction, supabase } from "@/supabase/client";
import useBoundStore from "@/stores/useBoundStore";
import type { Database, Json } from "@/supabase/db_types";
import { queryKeys } from "./queryKeys";
import { useCurrentAgent } from "./useAgents";

const crm = () => supabase.schema("crm");

/** The active organization's profile: slug, timezone, locale, status. */
export function useOrgProfile() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.profile(orgId),
    queryFn: async () =>
      await crm()
        .from("organization_profiles")
        .select()
        .eq("organization_id", orgId!)
        .maybeSingle()
        .throwOnError(),
    enabled: !!orgId,
    select: (data) => data.data,
  });
}

export type OrgProfileUpdate = {
  slug: string;
  timezone: string;
  locale: string;
};

export function useUpdateOrgProfile() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (data: OrgProfileUpdate) => {
      if (!orgId) throw new Error("No active organization");
      await crm()
        .from("organization_profiles")
        .update({
          slug: data.slug.trim().toLowerCase(),
          timezone: data.timezone,
          locale: data.locale,
        })
        .eq("organization_id", orgId)
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.profile(orgId),
      });
    },
  });
}

/** The caller's effective permissions in the active organization. */
export function useMyPermissions() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);
  const userId = useBoundStore((state) => state.ui.user?.id);

  const query = useQuery({
    queryKey: queryKeys.crm.myPermissions(orgId, userId),
    queryFn: async () =>
      await crm()
        .rpc("my_permissions", { p_organization_id: orgId! })
        .throwOnError(),
    enabled: !!orgId && !!userId,
    select: (data) => new Set<string>(data.data ?? []),
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    can: (permission: string) => query.data?.has(permission) ?? false,
  };
}

/** Organizations the user belongs to that are suspended or being deleted. */
export function useMyOrgStatuses() {
  const userId = useBoundStore((state) => state.ui.user?.id);

  return useQuery({
    queryKey: queryKeys.crm.statuses(userId),
    queryFn: async () =>
      await crm().rpc("get_my_organization_statuses").throwOnError(),
    enabled: !!userId,
    select: (data) => data.data ?? [],
    refetchInterval: 5 * 60 * 1000,
  });
}

export function useRequestOrgDeletion() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async () => {
      if (!orgId) throw new Error("No active organization");
      await crm()
        .rpc("request_organization_deletion", { p_organization_id: orgId })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.crm.all() });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.organizations.all(),
      });
    },
  });
}

export function useCancelOrgDeletion() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (organizationId: string) => {
      await crm()
        .rpc("cancel_organization_deletion", {
          p_organization_id: organizationId,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.crm.all() });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.organizations.all(),
      });
    },
  });
}

// 2FA (P1-11) ----------------------------------------------------------------------

/**
 * Turning this on needs the caller's OWN session to already be aal2
 * (crm.set_require_mfa_for_admins' own guard) — "enable two-factor
 * authentication on your own account first" is the database's message when
 * it isn't, shown as-is.
 */
export function useSetRequireMfaForAdmins() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (required: boolean) => {
      if (!orgId) throw new Error("No active organization");
      await crm()
        .rpc("set_require_mfa_for_admins", {
          p_organization_id: orgId,
          p_required: required,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.profile(orgId),
      });
    },
  });
}

/**
 * Whether the signed-in member would hold their admin/owner-tier
 * permissions in the active organization if they verified a 2FA code right
 * now — true when they currently don't because the organization requires it
 * and their session is only aal1. Distinguishes "needs a step-up" from
 * "doesn't have this permission at all," which crm.get_permitted_orgs can't
 * (it silently drops the org in both cases).
 */
export function useNeedsMfaStepUp() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.needsMfaStepUp(orgId),
    queryFn: async () =>
      await crm()
        .rpc("needs_mfa_step_up", { p_organization_id: orgId! })
        .throwOnError(),
    enabled: !!orgId,
    select: (data) => data.data === true,
  });
}

export type CrmRole = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  tier: "owner" | "admin" | "member";
  is_locked: boolean;
  sort_order: number;
  permissions: string[];
};

/** The organization's roles with the permissions each one holds. */
export function useRoles() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.roles(orgId),
    queryFn: async () =>
      await crm()
        .from("roles")
        .select(
          "id, key, name, description, tier, is_locked, sort_order, role_permissions(permission)",
        )
        .eq("organization_id", orgId!)
        .order("sort_order")
        .throwOnError(),
    enabled: !!orgId,
    select: (data): CrmRole[] =>
      data.data.map(({ role_permissions, ...role }) => ({
        ...role,
        permissions: role_permissions.map((rp) => rp.permission),
      })),
  });
}

export function usePermissionCatalog() {
  return useQuery({
    queryKey: queryKeys.crm.catalog(),
    queryFn: async () =>
      await crm()
        .from("permissions")
        .select("key, category, description, min_tier, sort_order")
        .order("sort_order")
        .throwOnError(),
    select: (data) => data.data,
    staleTime: Infinity,
  });
}

export function useSetRolePermission() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: {
      roleId: string;
      permission: string;
      enabled: boolean;
    }) => {
      await crm()
        .rpc("set_role_permission", {
          p_role_id: args.roleId,
          p_permission: args.permission,
          p_enabled: args.enabled,
        })
        .throwOnError();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.roles(orgId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.myPermissionsAll(orgId),
      });
    },
  });
}

export function useResetRolePermissions() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (roleId: string) => {
      await crm()
        .rpc("reset_role_permissions", { p_role_id: roleId })
        .throwOnError();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.roles(orgId),
      });
    },
  });
}

/** agent id → crm role id, for the active organization. */
export function useMemberRoles() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.memberRoles(orgId),
    queryFn: async () =>
      await crm()
        .from("member_roles")
        .select("agent_id, role_id")
        .eq("organization_id", orgId!)
        .throwOnError(),
    enabled: !!orgId,
    select: (data) =>
      new Map<string, string>(data.data.map((r) => [r.agent_id, r.role_id])),
  });
}

/**
 * invitation id → name of the crm role offered, for the signed-in user's own
 * pending invitations (the invitation card). The invitee cannot read the
 * organization's roles yet, so this goes through crm.get_my_invitation_roles.
 */
export function useMyInvitationRoles() {
  const userId = useBoundStore((state) => state.ui.user?.id);

  return useQuery({
    queryKey: queryKeys.crm.myInvitationRoles(userId),
    queryFn: async () =>
      await crm().rpc("get_my_invitation_roles").throwOnError(),
    enabled: !!userId,
    select: (data) =>
      new Map<string, string>(
        (data.data ?? []).map((r) => [r.invitation_id, r.role_name]),
      ),
  });
}

/** invitation id → crm role id, for the active organization. */
export function useInvitationRoles() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.invitationRoles(orgId),
    queryFn: async () =>
      await crm()
        .from("invitation_roles")
        .select("invitation_id, role_id")
        .eq("organization_id", orgId!)
        .throwOnError(),
    enabled: !!orgId,
    select: (data) =>
      new Map<string, string>(
        data.data.map((r) => [r.invitation_id, r.role_id]),
      ),
  });
}

export function useSetMemberRole() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: { agentId: string; roleKey: string }) => {
      await crm()
        .rpc("set_member_role", {
          p_agent_id: args.agentId,
          p_role_key: args.roleKey,
        })
        .throwOnError();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.memberRoles(orgId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.agents.all(orgId),
      });
    },
  });
}

// [crm] P2-12: the numbers a member is restricted to -- an allowlist. No
// rows means unrestricted (sees every shared number); this is the UI for
// crm.member_address_access, which has existed since Phase 1 but never had
// one until now.
export function useMemberAddressAccess(agentId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.crm.memberAddressAccess(agentId),
    queryFn: async () =>
      await crm()
        .from("member_address_access")
        .select("service, address")
        .eq("agent_id", agentId!)
        .throwOnError(),
    enabled: !!agentId,
    select: (data) =>
      new Set(data.data.map((r) => `${r.service}:${r.address}`)),
  });
}

export function useSetMemberAddressAccess() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: {
      agentId: string;
      service: "whatsapp";
      address: string;
      allowed: boolean;
    }) => {
      await crm()
        .rpc("set_member_address_access", {
          p_agent_id: args.agentId,
          p_service: args.service,
          p_address: args.address,
          p_allowed: args.allowed,
        })
        .throwOnError();
    },
    onSuccess: (_data, { agentId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.memberAddressAccess(agentId),
      });
    },
  });
}

export function useDeactivateMember() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (agentId: string) => {
      await crm()
        .rpc("deactivate_member", { p_agent_id: agentId })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.agents.all(orgId),
      });
    },
  });
}

export type InviteResult = {
  invitation_id: string;
  email_delivery: "invite" | "magic_link" | "failed";
};

/** Invite by email with a crm role; the edge function also sends the email. */
export function useInviteMember() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: { email: string; roleKey: string }) => {
      if (!orgId) throw new Error("No active organization");
      try {
        return await invokeFunction<InviteResult>("crm-invitations", {
          method: "POST",
          body: {
            organization_id: orgId,
            email: args.email,
            role_key: args.roleKey,
          },
        });
      } catch (error) {
        // Surface the function's own message ("already a member…") instead of
        // the client's generic "non-2xx status code".
        if (error instanceof FunctionsHttpError) {
          const body = (await (error.context as Response)
            .json()
            .catch(() => null)) as { message?: string } | null;
          if (body?.message) throw new Error(body.message);
        }
        throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.invitations.all(orgId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.invitationRoles(orgId),
      });
    },
  });
}

export function useRevokeCrmInvitation() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (invitationId: string) => {
      await crm()
        .rpc("revoke_invitation", { p_invitation_id: invitationId })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.invitations.all(orgId),
      });
    },
  });
}

// Audit log (P1-08) ------------------------------------------------------------

export type AuditFilters = {
  /** The part of the action before the dot ("member", "role"…), or "". */
  area: string;
  /** The acting member's agent id, or "". */
  actor: string;
  /** "7", "30", "90", or "" for everything. */
  days: string;
};

export type AuditEntry = {
  id: number;
  created_at: string;
  actor_type: "user" | "api_key" | "service" | "system";
  actor_agent_id: string | null;
  actor_name: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  target_name: string | null;
  details: Record<string, unknown>;
};

const AUDIT_PAGE_SIZE = 50;

/**
 * The active organization's audit log, newest first, 50 entries a page.
 * Pass `allowed` (the caller holds audit.view) so nobody else fetches it.
 */
export function useAuditLog(filters: AuditFilters, allowed: boolean) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useInfiniteQuery({
    queryKey: queryKeys.crm.auditLog(orgId, filters),
    queryFn: async ({ pageParam }) => {
      const { data } = await crm()
        .rpc("get_audit_log", {
          p_organization_id: orgId!,
          p_limit: AUDIT_PAGE_SIZE,
          ...(pageParam !== null && { p_before_id: pageParam }),
          ...(filters.area && { p_area: filters.area }),
          ...(filters.actor && { p_actor: filters.actor }),
          ...(filters.days && {
            p_from: new Date(
              Date.now() - Number(filters.days) * 24 * 60 * 60 * 1000,
            ).toISOString(),
          }),
        })
        .throwOnError();
      // The generated type marks every column non-null; most can be null.
      return data as unknown as AuditEntry[];
    },
    initialPageParam: null as number | null,
    getNextPageParam: (lastPage) =>
      lastPage.length === AUDIT_PAGE_SIZE
        ? lastPage[lastPage.length - 1].id
        : null,
    enabled: !!orgId && allowed,
  });
}

// Settings (P1-04) --------------------------------------------------------------

export type SettingSchema = {
  type?: "boolean" | "integer" | "number" | "string" | "array" | "object";
  properties?: Record<string, SettingSchema>;
  items?: SettingSchema;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  mustContain?: string[];
  required?: string[];
};

export type SettingRow = {
  key: string;
  category: string;
  label: string;
  description: string | null;
  schema: SettingSchema;
  value: unknown;
  /** The layer the value comes from. */
  source: "platform" | "pack" | "tenant" | "team" | "user";
  is_locked: boolean;
  tenant_value: unknown;
  can_edit: boolean;
  team_conflict: boolean;
};

/** Every setting with its effective value, for the active organization. */
export function useSettings() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.settings(orgId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("get_settings", { p_organization_id: orgId! })
        .throwOnError();
      // The generated type marks every column non-null and schema as Json.
      return data as unknown as SettingRow[];
    },
    enabled: !!orgId,
  });
}

/** Sets (value) or resets (null) the organization value of a setting. */
export function useSaveSetting() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async ({ key, value }: { key: string; value: unknown }) => {
      if (!orgId) throw new Error("No active organization");
      if (value === null) {
        await crm()
          .rpc("reset_setting", { p_organization_id: orgId, p_key: key })
          .throwOnError();
      } else {
        await crm()
          .rpc("set_setting", {
            p_organization_id: orgId,
            p_key: key,
            p_value: value as Json,
          })
          .throwOnError();
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.settings(orgId),
      });
    },
  });
}

// Business details and disclaimers (P1-07) ------------------------------------------

export type Registration = { type: string; number: string };

export type BusinessDetails = {
  legal_name: string;
  address: {
    line1: string;
    line2: string;
    city: string;
    state: string;
    postal_code: string;
    country: string;
  };
  support_email: string;
  support_phone: string;
  website: string;
  registrations: Registration[];
};

export function useUpdateBusinessDetails() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (data: BusinessDetails) => {
      if (!orgId) throw new Error("No active organization");
      // Empty address fields are left out; an all-empty address is null.
      const address: Record<string, string> = Object.fromEntries(
        Object.entries(data.address)
          .map(([k, v]): [string, string] => [k, v.trim()])
          .filter(([, v]) => v !== ""),
      );
      await crm()
        .from("organization_profiles")
        .update({
          legal_name: data.legal_name,
          address: Object.keys(address).length ? address : null,
          support_email: data.support_email,
          support_phone: data.support_phone,
          website: data.website,
          registrations: data.registrations.filter((r) => r.number.trim()),
        })
        .eq("organization_id", orgId)
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.profile(orgId),
      });
    },
  });
}

export type Disclaimer = {
  kind: "short" | "full";
  locale: "en" | "hi";
  text: string | null;
  /** 0 = the pack's text. */
  version: number | null;
  source: "tenant" | "pack" | null;
};

/** The four disclaimers in force (short/full × English/Hindi). */
export function useDisclaimers() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.disclaimers(orgId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("get_disclaimers", { p_organization_id: orgId! })
        .throwOnError();
      return data as unknown as Disclaimer[];
    },
    enabled: !!orgId,
  });
}

/** Every saved version, newest first. */
export function useDisclaimerHistory() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: [...queryKeys.crm.disclaimers(orgId), "history"],
    queryFn: async () =>
      await crm()
        .from("disclaimer_versions")
        .select("id, kind, locale, version, text, created_at")
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false })
        .throwOnError(),
    enabled: !!orgId,
    select: (data) => data.data,
  });
}

export function useSaveDisclaimer() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (d: { kind: string; locale: string; text: string }) => {
      if (!orgId) throw new Error("No active organization");
      await crm()
        .rpc("set_disclaimer", {
          p_organization_id: orgId,
          p_kind: d.kind,
          p_locale: d.locale,
          p_text: d.text,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.disclaimers(orgId),
      });
    },
  });
}

export type RenderedMessage = {
  text: string;
  attached: boolean;
  disclaimer_kind: string | null;
  disclaimer_locale: string | null;
  disclaimer_version: number | null;
};

/** What a sender would send: the database's render_with_disclaimer. */
export function useDisclaimerPreview(
  contentType: string,
  locale: string,
  text: string,
) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.disclaimerPreview(orgId, contentType, locale, text),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("render_with_disclaimer", {
          p_organization_id: orgId!,
          p_content_type: contentType,
          p_text: text,
          p_locale: locale,
        })
        .throwOnError();
      return (data as unknown as RenderedMessage[])[0] ?? null;
    },
    enabled: !!orgId && text.trim() !== "",
    retry: false,
  });
}

/** How many pack templates carry the disclaimer as their footer. */
export function useDisclaimerTemplateCount() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.disclaimerTemplates(orgId),
    queryFn: async () =>
      await crm()
        .from("organization_pack_items")
        .select("item_key, value")
        .eq("organization_id", orgId!)
        .eq("kind", "message_template")
        .throwOnError(),
    enabled: !!orgId,
    select: (data) =>
      data.data.filter(
        (i) =>
          (i.value as { attach_disclaimer?: boolean } | null)
            ?.attach_disclaimer === true,
      ).length,
  });
}

// Custom fields and person-level contacts (P1-06) -----------------------------------

export type FieldType =
  | "text"
  | "long_text"
  | "number"
  | "date"
  | "boolean"
  | "select"
  | "multi_select"
  | "email"
  | "phone"
  | "url";

export type Localized = { en: string; hi?: string };

export type FieldOption = {
  value: string;
  label: Localized;
  archived?: boolean;
};

export type FieldDefinition = {
  key: string;
  entity: "contact" | "deal";
  type: FieldType;
  label: Localized;
  required?: boolean;
  archived?: boolean;
  options?: FieldOption[];
};

export type CustomField = {
  id: string;
  key: string;
  definition: FieldDefinition;
  /** Comes from the pack (false = the organization's own field). */
  fromPack: boolean;
  sortOrder: number;
};

/** The organization's custom field definitions (all entities), in order. */
export function useCustomFields() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.customFields(orgId),
    queryFn: async () =>
      await crm()
        .from("organization_pack_items")
        .select("id, item_key, value, pack_value, sort_order")
        .eq("organization_id", orgId!)
        .eq("kind", "custom_field")
        .order("sort_order")
        .throwOnError(),
    enabled: !!orgId,
    select: (data): CustomField[] =>
      data.data.map((item) => ({
        id: item.id,
        key: item.item_key,
        definition: item.value as unknown as FieldDefinition,
        fromPack: item.pack_value !== null,
        sortOrder: item.sort_order,
      })),
  });
}

export function useCreateCustomField() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (f: FieldDefinition) => {
      if (!orgId) throw new Error("No active organization");
      await crm()
        .rpc("create_custom_field", {
          p_organization_id: orgId,
          p_entity: f.entity,
          p_key: f.key,
          p_type: f.type,
          p_label: f.label as unknown as Json,
          p_options: (f.options ?? []) as unknown as Json,
          p_required: f.required ?? false,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.customFields(orgId),
      });
    },
  });
}

export function useUpdateCustomField() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (f: { id: string } & FieldDefinition) => {
      await crm()
        .rpc("update_custom_field", {
          p_field_id: f.id,
          p_label: f.label as unknown as Json,
          p_options: (f.options ?? []) as unknown as Json,
          p_required: f.required ?? false,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.customFields(orgId),
      });
    },
  });
}

export function useArchiveCustomField() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (f: { id: string; archived: boolean }) => {
      await crm()
        .rpc("archive_custom_field", {
          p_field_id: f.id,
          p_archived: f.archived,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.customFields(orgId),
      });
    },
  });
}

export type CrmContact = {
  id: string;
  display_name: string | null;
  custom_fields: Record<string, unknown>;
  // [crm] P3-11a: the contact activity section's referral-touch summary.
  first_touch_referral: Json;
  first_touch_at: string | null;
};

/** The person behind one address (null when not visible or not linked). */
export function useContactByAddress(service: string, address: string) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.contactByAddress(orgId, service, address),
    queryFn: async () => {
      const { data } = await crm()
        .from("contact_addresses")
        .select("contact_id")
        .eq("organization_id", orgId!)
        .eq("service", service as Database["public"]["Enums"]["service"])
        .eq("address", address)
        .maybeSingle()
        .throwOnError();
      if (!data) return null;
      const { data: contact } = await crm()
        .from("contacts")
        .select(
          "id, display_name, custom_fields, first_touch_referral, first_touch_at",
        )
        .eq("id", data.contact_id)
        .maybeSingle()
        .throwOnError();
      return contact as CrmContact | null;
    },
    enabled: !!orgId && !!address,
  });
}

/** The (at most one) lead for this contact, if any -- P3-11a's activity
 * section uses this to decide whether to delegate to the lead's own
 * history (crm.get_lead_history, P3-07c) or show a referral-only
 * summary. */
export function useLeadIdForContact(contactId: string | null) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.leadIdForContact(orgId, contactId),
    queryFn: async () =>
      await crm()
        .from("leads")
        .select("id")
        .eq("organization_id", orgId!)
        .eq("contact_id", contactId!)
        .maybeSingle()
        .throwOnError(),
    select: (data) => data.data?.id ?? null,
    enabled: !!orgId && !!contactId,
  });
}

/** Saves the contact form's field values (null clears a field). */
export function useSaveContactFields() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (c: { id: string; values: Record<string, unknown> }) => {
      await crm()
        .rpc("set_contact_fields", {
          p_contact_id: c.id,
          p_values: c.values as Json,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["crm", orgId, "contact"],
      });
    },
  });
}

// Feature flags and plan entitlements (P1-09) ----------------------------------------

export type Feature = {
  key: string;
  category: string;
  label: string;
  description: string | null;
  enabled: boolean;
  /** Why it resolved this way. */
  source: "kill_switch" | "override" | "tier" | "unrestricted";
  override_reason: string | null;
  override_expires_at: string | null;
  /** The lowest tier that includes it, when not already enabled. */
  unlocks_at_tier: string | null;
};

/**
 * Every feature with its effective value for the active organization: what
 * the plan includes, what an override changed, and which tier would unlock
 * something the plan does not have. Overrides and the kill switch are
 * platform-only (crm.set_organization_feature, crm.set_feature_kill_switch) —
 * managed from the super-admin console (P1-10), not here.
 */
export function useFeatures() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.features(orgId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("get_features", { p_organization_id: orgId! })
        .throwOnError();
      return data as unknown as Feature[];
    },
    enabled: !!orgId,
  });
}

/**
 * [crm] Pre-pilot hardening: a lookup for whether a feature is on for the
 * active organization (kill switch, override and plan already applied by
 * crm.get_features). Answers false while the features are still loading, so
 * hidden entries never flash into view.
 */
export function useFeatureLookup(): {
  isEnabled: (key: string) => boolean;
  isLoading: boolean;
} {
  const { data, isLoading } = useFeatures();
  return {
    isEnabled: (key: string) =>
      data?.find((f) => f.key === key)?.enabled ?? false,
    isLoading: isLoading || !data,
  };
}

/** [crm] Pre-pilot hardening: whether one feature is on (false while loading). */
export function useFeatureEnabled(key: string): boolean {
  return useFeatureLookup().isEnabled(key);
}

/** The platform's feature catalog (not resolved for any one organization) —
 * what the super-admin console's kill switches act on (P1-10). */
export function useFeatureCatalog() {
  return useQuery({
    queryKey: queryKeys.crm.featureCatalog(),
    queryFn: async () =>
      await crm()
        .from("features")
        .select("key, category, label, description, kill_switch")
        .order("sort_order")
        .throwOnError(),
    select: (data) => data.data,
    staleTime: Infinity,
  });
}

// [crm] P3-06: speed-to-lead. In-app notifications are durable (unlike
// P2-09f's browser-popup-only mechanism), so polling is enough for v1 --
// no new Realtime channel/publication wiring needed.
export type NotificationRow = Database["crm"]["Tables"]["notifications"]["Row"];

export function useNotifications() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);
  const { data: agent } = useCurrentAgent();

  return useQuery({
    queryKey: queryKeys.crm.notifications(orgId, agent?.id),
    queryFn: async () =>
      await crm()
        .from("notifications")
        .select()
        .eq("organization_id", orgId!)
        .eq("agent_id", agent!.id)
        .order("created_at", { ascending: false })
        .limit(50)
        .throwOnError(),
    select: (data) => data.data as NotificationRow[],
    enabled: !!orgId && !!agent?.id,
    refetchInterval: 30_000,
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);
  const { data: agent } = useCurrentAgent();

  return useMutation({
    mutationFn: async (notificationId: string) =>
      await crm()
        .rpc("mark_notification_read", { p_id: notificationId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.notifications(orgId, agent?.id),
      });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);
  const { data: agent } = useCurrentAgent();

  return useMutation({
    mutationFn: async () =>
      await crm()
        .rpc("mark_all_notifications_read", { p_organization_id: orgId! })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.notifications(orgId, agent?.id),
      });
    },
  });
}

// [crm] P3-06: the "unanswered leads" triage view -- every lead that has an
// assignee but hasn't gotten its first human reply yet, most overdue
// first. Org-wide (not filtered by crm.roles.lead_scope): that filtering
// is explicitly deferred to the Pipeline UI (P3-07), same as crm.leads'
// own RLS policy today.
export type UnansweredLead = Database["crm"]["Tables"]["leads"]["Row"] & {
  contactName: string | null;
  assigneeName: string | null;
};

export function useUnansweredLeads() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.unansweredLeads(orgId),
    queryFn: async () => {
      const { data: leads } = await crm()
        .from("leads")
        .select()
        .eq("organization_id", orgId!)
        .not("assigned_to", "is", null)
        .is("first_responded_at", null)
        .in("status", ["open", "qualified"])
        .order("first_response_due_at", { ascending: true })
        .throwOnError();

      const contactIds = [...new Set(leads.map((l) => l.contact_id))];
      const agentIds = [
        ...new Set(leads.map((l) => l.assigned_to).filter(Boolean)),
      ] as string[];

      const [{ data: contacts }, { data: agents }] = await Promise.all([
        contactIds.length
          ? crm()
              .from("contacts")
              .select("id, display_name")
              .in("id", contactIds)
              .throwOnError()
          : Promise.resolve({ data: [] }),
        agentIds.length
          ? supabase
              .from("agents")
              .select("id, name")
              .in("id", agentIds)
              .throwOnError()
          : Promise.resolve({ data: [] }),
      ]);

      const contactName = new Map(contacts?.map((c) => [c.id, c.display_name]));
      const agentName = new Map(agents?.map((a) => [a.id, a.name]));

      return leads.map((lead) => ({
        ...lead,
        contactName: contactName.get(lead.contact_id) ?? null,
        assigneeName: lead.assigned_to
          ? (agentName.get(lead.assigned_to) ?? null)
          : null,
      })) as UnansweredLead[];
    },
    enabled: !!orgId,
    refetchInterval: 30_000,
  });
}

// [crm] P3-07a: Pipeline UI (kanban board). Board read-visibility is
// governed entirely by crm.leads' own RLS (lead_scope) -- a sales_rep's
// 'own' scope simply returns fewer rows at the database level, no extra
// client-side filtering needed for that.
export type LeadStage = Database["crm"]["Tables"]["lead_stages"]["Row"];
export type LeadQuality = Database["crm"]["Tables"]["lead_qualities"]["Row"];

export function useLeadStages() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.leadStages(orgId),
    queryFn: async () =>
      await crm()
        .from("lead_stages")
        .select()
        .eq("organization_id", orgId!)
        .order("sort_order", { ascending: true })
        .throwOnError(),
    select: (data) => data.data as LeadStage[],
    enabled: !!orgId,
  });
}

export function useLeadQualities() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.leadQualities(orgId),
    queryFn: async () =>
      await crm()
        .from("lead_qualities")
        .select()
        .eq("organization_id", orgId!)
        .order("sort_order", { ascending: true })
        .throwOnError(),
    select: (data) => data.data as LeadQuality[],
    enabled: !!orgId,
  });
}

export type PipelineLead = Database["crm"]["Tables"]["leads"]["Row"] & {
  contactName: string | null;
  assigneeName: string | null;
};

export function usePipelineLeads() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.pipelineLeads(orgId),
    queryFn: async () => {
      const { data: leads } = await crm()
        .from("leads")
        .select()
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false })
        .throwOnError();

      const contactIds = [...new Set(leads.map((l) => l.contact_id))];
      const agentIds = [
        ...new Set(leads.map((l) => l.assigned_to).filter(Boolean)),
      ] as string[];

      const [{ data: contacts }, { data: agents }] = await Promise.all([
        contactIds.length
          ? crm()
              .from("contacts")
              .select("id, display_name")
              .in("id", contactIds)
              .throwOnError()
          : Promise.resolve({ data: [] }),
        agentIds.length
          ? supabase
              .from("agents")
              .select("id, name")
              .in("id", agentIds)
              .throwOnError()
          : Promise.resolve({ data: [] }),
      ]);

      const contactName = new Map(contacts?.map((c) => [c.id, c.display_name]));
      const agentName = new Map(agents?.map((a) => [a.id, a.name]));

      return leads.map((lead) => ({
        ...lead,
        contactName: contactName.get(lead.contact_id) ?? null,
        assigneeName: lead.assigned_to
          ? (agentName.get(lead.assigned_to) ?? null)
          : null,
      })) as PipelineLead[];
    },
    enabled: !!orgId,
    refetchInterval: 30_000,
  });
}

export function useSetLeadStage() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: { leadId: string; stageId: string | null }) => {
      await crm()
        .rpc("set_lead_stage", {
          p_lead_id: args.leadId,
          // Codegen types a uuid arg with no SQL default as non-nullable
          // even though the function body explicitly allows null (moving
          // a lead back to "no stage").
          p_stage_id: args.stageId as unknown as string,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.pipelineLeads(orgId),
      });
    },
  });
}

export function useSetLeadDealValue() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: { leadId: string; value: number | null }) => {
      await crm()
        .rpc("set_lead_deal_value", {
          p_lead_id: args.leadId,
          // Same codegen limitation as set_lead_stage's p_stage_id above --
          // numeric with no SQL default types as non-nullable even though
          // null ("clear the value") is valid.
          p_value: args.value as unknown as number,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.pipelineLeads(orgId),
      });
    },
  });
}

// [crm] P3-07b: bulk moves, required-field-per-stage rules, lost-reasons/
// quality catalog admin. Lead stage/quality catalog reads reuse
// useLeadStages/useLeadQualities (P3-07a); drop reasons needed its own.
export type LeadDropReason =
  Database["crm"]["Tables"]["lead_drop_reasons"]["Row"];

export function useLeadDropReasons() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.leadDropReasons(orgId),
    queryFn: async () =>
      await crm()
        .from("lead_drop_reasons")
        .select()
        .eq("organization_id", orgId!)
        .order("sort_order", { ascending: true })
        .throwOnError(),
    select: (data) => data.data as LeadDropReason[],
    enabled: !!orgId,
  });
}

function useLeadCatalogMutations(kind: "stage" | "quality" | "drop_reason") {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);
  const queryKey: readonly unknown[] =
    kind === "stage"
      ? queryKeys.crm.leadStages(orgId)
      : kind === "quality"
        ? queryKeys.crm.leadQualities(orgId)
        : queryKeys.crm.leadDropReasons(orgId);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  const create = useMutation({
    mutationFn: async (name: string) => {
      if (!orgId) throw new Error("No active organization");
      const { data } = await crm()
        .rpc(`create_lead_${kind}`, { p_organization_id: orgId, p_name: name })
        .throwOnError();
      return data as string;
    },
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: async (args: {
      id: string;
      name: string;
      sortOrder: number;
    }) => {
      await crm()
        .rpc(`update_lead_${kind}`, {
          p_id: args.id,
          p_name: args.name,
          p_sort_order: args.sortOrder,
        })
        .throwOnError();
    },
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      await crm().rpc(`delete_lead_${kind}`, { p_id: id }).throwOnError();
    },
    onSuccess: invalidate,
  });

  return { create, update, remove };
}

export const useLeadStageMutations = () => useLeadCatalogMutations("stage");
export const useLeadQualityMutations = () => useLeadCatalogMutations("quality");
export const useLeadDropReasonMutations = () =>
  useLeadCatalogMutations("drop_reason");

/** stage_id -> the set of deal-entity field ids required before a lead can move there. */
export function useStageRequiredFields() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.stageRequiredFields(orgId),
    queryFn: async () =>
      await crm()
        .from("lead_stage_required_fields")
        .select("stage_id, field_id")
        .eq("organization_id", orgId!)
        .throwOnError(),
    enabled: !!orgId,
    select: (data) => {
      const byStage = new Map<string, string[]>();
      for (const row of data.data) {
        byStage.set(row.stage_id, [
          ...(byStage.get(row.stage_id) ?? []),
          row.field_id,
        ]);
      }
      return byStage;
    },
  });
}

export function useSetStageRequiredFields() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: { stageId: string; fieldIds: string[] }) => {
      await crm()
        .rpc("set_stage_required_fields", {
          p_stage_id: args.stageId,
          p_field_ids: args.fieldIds,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.stageRequiredFields(orgId),
      });
    },
  });
}

/** Saves a lead's deal-entity custom field values (crm.set_lead_fields). */
export function useSaveLeadFields() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: {
      leadId: string;
      values: Record<string, unknown>;
    }) => {
      await crm()
        .rpc("set_lead_fields", {
          p_lead_id: args.leadId,
          p_values: args.values as Json,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.pipelineLeads(orgId),
      });
    },
  });
}

// [crm] P3-07c: a lead's own history. Gated on deals.edit server-side
// (crm.get_lead_history), not audit.view like the org-wide Activity log --
// reuses describeAction/AuditEntry (src/utils/auditLog.ts) by shaping rows
// the same way, since the data is the same crm.audit_log table.
export function useLeadHistory(leadId: string | null) {
  return useQuery({
    queryKey: queryKeys.crm.leadHistory(leadId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("get_lead_history", { p_lead_id: leadId! })
        .throwOnError();
      // Same "generated type marks every column non-null" cast useAuditLog
      // uses -- shaped to match AuditEntry since it's the same audit_log table.
      return data.map((row) => ({
        ...row,
        target_type: "lead",
        target_id: leadId,
        target_name: null,
      })) as unknown as AuditEntry[];
    },
    enabled: !!leadId,
  });
}

export function useBulkSetLeadStage() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: { leadIds: string[]; stageId: string | null }) => {
      await crm()
        .rpc("bulk_set_lead_stage", {
          p_lead_ids: args.leadIds,
          p_stage_id: args.stageId as unknown as string,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.pipelineLeads(orgId),
      });
    },
  });
}

// [crm] the explicit "Mark as converted" / "Mark as lost" action the
// kanban's own header comment already promised ("status stays a separate,
// explicit action elsewhere") but nothing ever built -- stage and status
// stay independent (drag never calls this), so this is the only UI path
// that can ever move a lead to 'converted' or 'dropped'.
export function useSetLeadStatus() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: {
      leadId: string;
      status: "converted" | "dropped";
      dropReasonId?: string;
    }) => {
      await crm()
        .rpc("set_lead_status", {
          p_lead_id: args.leadId,
          p_status: args.status,
          ...(args.dropReasonId !== undefined && {
            p_drop_reason_id: args.dropReasonId,
          }),
        })
        .throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.pipelineLeads(orgId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.leadHistory(leadId),
      });
    },
  });
}

// [crm] P3-07d: tasks and follow-up reminders, WhatsApp-delivered per the
// WhatsApp-first notification policy (through the tenant's own connected
// number -- crm.sweep_task_reminders resolves it server-side, never a
// global credential).
export type CrmTask = Database["crm"]["Tables"]["tasks"]["Row"];

export function useTasks(leadId: string | null) {
  return useQuery({
    queryKey: queryKeys.crm.tasks(leadId),
    queryFn: async () =>
      await crm()
        .from("tasks")
        .select()
        .eq("lead_id", leadId!)
        .order("due_at", { ascending: true })
        .throwOnError(),
    select: (data) => data.data as CrmTask[],
    enabled: !!leadId,
  });
}

export function useCreateTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: {
      leadId: string;
      title: string;
      dueAt: string;
      assignedTo: string | null;
    }) => {
      await crm()
        .rpc("create_task", {
          p_lead_id: args.leadId,
          p_title: args.title,
          p_due_at: args.dueAt,
          // Codegen types a uuid arg with no SQL default as non-nullable
          // even though null (unassigned) is valid.
          p_assigned_to: args.assignedTo as unknown as string,
        })
        .throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.tasks(leadId),
      });
    },
  });
}

export function useCompleteTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: {
      id: string;
      leadId: string;
      completed?: boolean;
    }) => {
      await crm()
        .rpc("complete_task", {
          p_id: args.id,
          ...(args.completed !== undefined && { p_completed: args.completed }),
        })
        .throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.tasks(leadId),
      });
    },
  });
}

export function useDeleteTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: { id: string; leadId: string }) => {
      await crm().rpc("delete_task", { p_id: args.id }).throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.tasks(leadId),
      });
    },
  });
}

/** The signed-in member's own WhatsApp number for alerts, or null if unset. */
export function useMyWhatsappAddress() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);
  const { data: agent } = useCurrentAgent();

  return useQuery({
    queryKey: queryKeys.crm.myWhatsappAddress(orgId, agent?.id),
    queryFn: async () =>
      await crm()
        .from("member_roles")
        .select("whatsapp_address")
        .eq("agent_id", agent!.id)
        .maybeSingle()
        .throwOnError(),
    select: (data) => data.data?.whatsapp_address ?? null,
    enabled: !!orgId && !!agent?.id,
  });
}

/** Self-service: the signed-in member's own WhatsApp number for alerts. */
export function useSetMyWhatsappAddress() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);
  const { data: agent } = useCurrentAgent();

  return useMutation({
    mutationFn: async (address: string | null) => {
      await crm()
        .rpc("set_my_whatsapp_address", {
          p_organization_id: orgId!,
          p_address: address as unknown as string,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.myWhatsappAddress(orgId, agent?.id),
      });
    },
  });
}

/** Whether an approved WhatsApp template exists yet for internal task reminders. */
export function useTaskReminderTemplateApproved() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.taskReminderTemplateApproved(orgId),
    queryFn: async () =>
      await crm()
        .from("templates")
        .select("id")
        .eq("organization_id", orgId!)
        .eq("name", "internal_task_reminder")
        .eq("status", "APPROVED")
        .limit(1)
        .throwOnError(),
    select: (data) => data.data.length > 0,
    enabled: !!orgId,
  });
}

// [crm] P3-07e: lead notes -- a new entity (not conversation-level
// internal notes, P2-09a), since a note belongs to the lead/pursuit
// itself. Not author-locked: any member with deals.edit on a visible
// lead can edit/delete any note on it, same team-editable model
// conversation-level notes already use.
export type LeadNote = Database["crm"]["Tables"]["lead_notes"]["Row"];

export function useLeadNotes(leadId: string | null) {
  return useQuery({
    queryKey: queryKeys.crm.leadNotes(leadId),
    queryFn: async () =>
      await crm()
        .from("lead_notes")
        .select()
        .eq("lead_id", leadId!)
        .order("created_at", { ascending: false })
        .throwOnError(),
    select: (data) => data.data as LeadNote[],
    enabled: !!leadId,
  });
}

export function useCreateLeadNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: { leadId: string; body: string }) => {
      await crm()
        .rpc("create_lead_note", { p_lead_id: args.leadId, p_body: args.body })
        .throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.leadNotes(leadId),
      });
    },
  });
}

export function useUpdateLeadNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: { id: string; leadId: string; body: string }) => {
      await crm()
        .rpc("update_lead_note", { p_id: args.id, p_body: args.body })
        .throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.leadNotes(leadId),
      });
    },
  });
}

export function useDeleteLeadNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: { id: string; leadId: string }) => {
      await crm().rpc("delete_lead_note", { p_id: args.id }).throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.leadNotes(leadId),
      });
    },
  });
}

// [crm] P3-08: trial booking. Offer/confirm/remind run automatically
// (crm.z_offer_trial_on_qualified, crm.z_handle_trial_slot_reply, crm.
// sweep_trial_reminders) -- the UI only needs the lead's current booking
// (if any) and staff-driven reschedule/cancel.
export type TrialBooking = Database["crm"]["Tables"]["trial_bookings"]["Row"];

/** This lead's current active (status='booked') trial booking, if any. */
export function useTrialBooking(leadId: string | null) {
  return useQuery({
    queryKey: queryKeys.crm.trialBookings(leadId),
    queryFn: async () =>
      await crm()
        .from("trial_bookings")
        .select()
        .eq("lead_id", leadId!)
        .eq("status", "booked")
        .maybeSingle()
        .throwOnError(),
    select: (data) => data.data as TrialBooking | null,
    enabled: !!leadId,
  });
}

/** Open upcoming trial slots (trial.schedule), for the reschedule picker. */
export function useUpcomingTrialSlots() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.upcomingTrialSlots(orgId),
    queryFn: async () =>
      await crm()
        .rpc("list_upcoming_trial_slots", { p_organization_id: orgId! })
        .throwOnError(),
    select: (data) => data.data,
    enabled: !!orgId,
  });
}

export function useRescheduleTrialBooking() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: { leadId: string; slotStart: string }) => {
      await crm()
        .rpc("reschedule_trial_booking", {
          p_lead_id: args.leadId,
          p_slot_start: args.slotStart,
        })
        .throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.trialBookings(leadId),
      });
    },
  });
}

export function useCancelTrialBooking() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (args: { id: string; leadId: string }) => {
      await crm().rpc("cancel_trial_booking", { p_id: args.id }).throwOnError();
    },
    onSuccess: (_data, { leadId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.trialBookings(leadId),
      });
    },
  });
}

/** Whether an approved WhatsApp template exists yet for trial class reminders. */
export function useTrialReminderTemplateApproved() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.trialReminderTemplateApproved(orgId),
    queryFn: async () =>
      await crm()
        .from("templates")
        .select("id")
        .eq("organization_id", orgId!)
        .eq("name", "trial_class_reminder")
        .eq("status", "APPROVED")
        .limit(1)
        .throwOnError(),
    select: (data) => data.data.length > 0,
    enabled: !!orgId,
  });
}

// [crm] P3-09: conversion feedback to Meta. The offer/send mechanics
// (crm.z_enqueue_status_conversion_event, crm._set_lead_stage's own hook,
// crm-conversion-sender) run automatically -- the UI only needs the
// mapping catalog (CRUD) and the delivery log (read + manual replay).
export type EventMapping =
  Database["crm"]["Tables"]["lead_event_mappings"]["Row"];
export type OutboxEvent = Database["crm"]["Tables"]["outbox_events"]["Row"];

export function useEventMappings() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.eventMappings(orgId),
    queryFn: async () =>
      await crm()
        .from("lead_event_mappings")
        .select()
        .eq("organization_id", orgId!)
        .throwOnError(),
    select: (data) => data.data as EventMapping[],
    enabled: !!orgId,
  });
}

export function useSetEventMapping() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (args: {
      triggerType: "status" | "stage";
      triggerValue: string;
      metaEventName: string;
    }) => {
      await crm()
        .rpc("set_event_mapping", {
          p_organization_id: orgId!,
          p_trigger_type: args.triggerType,
          p_trigger_value: args.triggerValue,
          p_meta_event_name: args.metaEventName,
        })
        .throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.eventMappings(orgId),
      });
    },
  });
}

export function useDeleteEventMapping() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (id: string) => {
      await crm().rpc("delete_event_mapping", { p_id: id }).throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.eventMappings(orgId),
      });
    },
  });
}

/** The delivery log: most recent 100 conversion events, newest first. */
export function useOutboxEvents() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.outboxEvents(orgId),
    queryFn: async () =>
      await crm()
        .from("outbox_events")
        .select()
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false })
        .limit(100)
        .throwOnError(),
    select: (data) => data.data as OutboxEvent[],
    enabled: !!orgId,
  });
}

export function useReplayOutboxEvent() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (id: string) => {
      await crm().rpc("replay_outbox_event", { p_id: id }).throwOnError();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.outboxEvents(orgId),
      });
    },
  });
}

// [crm] P3-10a: pipeline reports (funnel, source/ad performance). Gated
// server-side on reports.view -- a permission reserved since P1-02,
// never consumed until now. Both report functions return raw counts; the
// page computes rates/percentages, same "no pre-divided floats from SQL"
// choice the functions' own schema comment states.
export type StatusFunnelRow =
  Database["crm"]["Functions"]["report_status_funnel"]["Returns"][number];
export type SourcePerformanceRow =
  Database["crm"]["Functions"]["report_source_performance"]["Returns"][number];

export function useStatusFunnelReport(from: string | null, to: string | null) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.statusFunnelReport(orgId, from, to),
    queryFn: async () =>
      await crm()
        .rpc("report_status_funnel", {
          p_organization_id: orgId!,
          p_from: from ?? undefined,
          p_to: to ?? undefined,
        })
        .throwOnError(),
    select: (data) => data.data,
    enabled: !!orgId,
  });
}

export function useSourcePerformanceReport(
  from: string | null,
  to: string | null,
) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.sourcePerformanceReport(orgId, from, to),
    queryFn: async () =>
      await crm()
        .rpc("report_source_performance", {
          p_organization_id: orgId!,
          p_from: from ?? undefined,
          p_to: to ?? undefined,
        })
        .throwOnError(),
    select: (data) => data.data,
    enabled: !!orgId,
  });
}

// [crm] P3-10b: response times + rep leaderboard. Both read crm.leads'
// own assigned_at/first_responded_at/first_response_due_at directly, not
// crm.audit_log -- agent names are resolved here from useCurrentAgents(),
// same "resolve ids to names client-side" convention every other
// lead-working modal already uses.
export type ResponseTimesRow =
  Database["crm"]["Functions"]["report_response_times"]["Returns"][number];
export type RepLeaderboardRow =
  Database["crm"]["Functions"]["report_rep_leaderboard"]["Returns"][number];

export function useResponseTimesReport(from: string | null, to: string | null) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.responseTimesReport(orgId, from, to),
    queryFn: async () =>
      await crm()
        .rpc("report_response_times", {
          p_organization_id: orgId!,
          p_from: from ?? undefined,
          p_to: to ?? undefined,
        })
        .throwOnError(),
    select: (data) => data.data,
    enabled: !!orgId,
  });
}

export function useRepLeaderboardReport(
  from: string | null,
  to: string | null,
) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.repLeaderboardReport(orgId, from, to),
    queryFn: async () =>
      await crm()
        .rpc("report_rep_leaderboard", {
          p_organization_id: orgId!,
          p_from: from ?? undefined,
          p_to: to ?? undefined,
        })
        .throwOnError(),
    select: (data) => data.data,
    enabled: !!orgId,
  });
}

// [crm] P3-11b: CSV export. A one-shot action (mutation, not a cached
// query) -- the UI formats the CSV itself (src/utils/csv.ts) and
// triggers a browser download, no new edge function needed.
export type ExportContactRow =
  Database["crm"]["Functions"]["export_contacts"]["Returns"][number];

export function useExportContacts() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async () => {
      const { data } = await crm()
        .rpc("export_contacts", { p_organization_id: orgId! })
        .throwOnError();
      return data;
    },
  });
}

// [crm] P3-11c: CSV import. Reuses every member-facing write path that
// already exists -- /contacts/new's own `contacts_addresses` insert (the
// upstream `crm_link_contact` trigger creates the `crm.contacts` row),
// `crm.set_contact_fields` (merge semantics: an omitted key never clears an
// existing value, see importOneContact below), `crm.create_tag`/
// `crm.set_contact_tag` -- plus the one new function this phase adds,
// `crm.set_contact_consent`. No new edge function and no new bulk SQL
// function: a few hundred rows of small, independent writes is well within
// what the browser can drive directly, with bounded concurrency so it
// doesn't open hundreds of connections at once.
export type ImportContactRow = {
  address: string;
  display_name?: string;
  custom_fields?: Record<string, unknown>;
  tag_names?: string[];
  // Per row, not a batch-wide flag: a mapped consent column only marks the
  // rows whose cell actually reads "yes" (the wizard resolves that before
  // calling this hook); a blanket "treat the whole file as opted-in" choice
  // just sets this on every row instead.
  mark_opted_in?: boolean;
};

export type ImportRowResult = {
  index: number;
  status: "created" | "updated" | "error";
  error?: string;
};

/** The import wizard refuses more than this many rows in one go (P3-11c). */
export const IMPORT_MAX_ROWS = 500;

async function importOneContact({
  orgId,
  organizationAddress,
  service,
  row,
  tagByName,
}: {
  orgId: string;
  organizationAddress: string;
  service: Database["public"]["Enums"]["service"];
  row: ImportContactRow;
  tagByName: Map<string, string>;
}): Promise<"created" | "updated"> {
  const { data: existing } = await crm()
    .from("contact_addresses")
    .select("contact_id")
    .eq("organization_id", orgId)
    .eq("service", service)
    .eq("address", row.address)
    .maybeSingle()
    .throwOnError();

  let contactId: string;
  let status: "created" | "updated";

  if (existing) {
    // Merge in place: an existing contact's display_name has no member-
    // facing write path anywhere in the app (not even the contact page),
    // so a duplicate row leaves it untouched rather than inventing one.
    contactId = existing.contact_id;
    status = "updated";
  } else {
    await supabase
      .from("contacts_addresses")
      .insert({
        organization_id: orgId,
        organization_address: organizationAddress,
        service,
        address: row.address,
        extra: row.display_name ? { name: row.display_name } : null,
      })
      .throwOnError();

    const { data: created } = await crm()
      .from("contact_addresses")
      .select("contact_id")
      .eq("organization_id", orgId)
      .eq("service", service)
      .eq("address", row.address)
      .single()
      .throwOnError();
    contactId = created.contact_id;
    status = "created";
  }

  if (row.custom_fields && Object.keys(row.custom_fields).length > 0) {
    await crm()
      .rpc("set_contact_fields", {
        p_contact_id: contactId,
        p_values: row.custom_fields as Json,
      })
      .throwOnError();
  }

  for (const rawName of row.tag_names ?? []) {
    const name = rawName.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    let tagId = tagByName.get(key);
    if (!tagId) {
      const { data } = await crm()
        .rpc("create_tag", { p_organization_id: orgId, p_name: name })
        .throwOnError();
      tagId = data as string;
      tagByName.set(key, tagId);
    }
    await crm()
      .rpc("set_contact_tag", {
        p_contact_id: contactId,
        p_tag_id: tagId,
        p_tagged: true,
      })
      .throwOnError();
  }

  if (row.mark_opted_in) {
    await crm()
      .rpc("set_contact_consent", {
        p_organization_id: orgId,
        p_organization_address: organizationAddress,
        p_service: service,
        p_address: row.address,
        p_status: "opted_in",
        p_source: "csv_import",
      })
      .throwOnError();
  }

  return status;
}

export function useImportContacts() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async ({
      organizationAddress,
      service,
      rows,
      onRowDone,
    }: {
      organizationAddress: string;
      service: Database["public"]["Enums"]["service"];
      rows: ImportContactRow[];
      onRowDone?: (result: ImportRowResult) => void;
    }) => {
      if (!orgId) throw new Error("No active organization");
      if (rows.length > IMPORT_MAX_ROWS) {
        throw new Error(`Too many rows (max ${IMPORT_MAX_ROWS})`);
      }

      const { data: existingTags } = await crm()
        .from("tags")
        .select("id, name")
        .eq("organization_id", orgId)
        .throwOnError();
      const tagByName = new Map(
        (existingTags ?? []).map((t) => [t.name.toLowerCase(), t.id]),
      );

      const results: ImportRowResult[] = [];
      const CONCURRENCY = 4;
      let cursor = 0;

      async function worker() {
        while (cursor < rows.length) {
          const index = cursor++;
          const row = rows[index];
          let result: ImportRowResult;
          try {
            const status = await importOneContact({
              orgId: orgId!,
              organizationAddress,
              service,
              row,
              tagByName,
            });
            result = { index, status };
          } catch (err) {
            result = {
              index,
              status: "error",
              error: err instanceof Error ? err.message : String(err),
            };
          }
          results.push(result);
          onRowDone?.(result);
        }
      }

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, rows.length) }, worker),
      );

      // [crm] P4-01: a durable record of this run's attestation -- one
      // audit entry per import, not per row (the attestation covers the
      // whole file, same as the checkbox itself gates the whole import).
      await crm()
        .rpc("record_import_attestation", {
          p_organization_id: orgId,
          p_row_count: rows.length,
          p_marked_opted_in_count: rows.filter((r) => r.mark_opted_in).length,
        })
        .throwOnError();

      return results.sort((a, b) => a.index - b.index);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["crm"] });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.contacts.all(orgId),
      });
    },
  });
}

// [crm] P4-01: consent history (direct table read -- crm.contacts_consent's
// own RLS already lets any org member read their org's rows, P2-05, no new
// function needed for this half) and the manual "record consent" action
// (crm.set_contact_consent's first caller outside CSV import).
export type ConsentEvent = {
  id: string;
  status: string;
  source: string;
  note: string | null;
  created_at: string;
};

export function useContactConsentHistory(
  organizationAddress: string | null | undefined,
  service: string | null | undefined,
  address: string | null | undefined,
) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.contactConsentHistory(
      orgId,
      organizationAddress ?? "",
      service ?? "",
      address ?? "",
    ),
    queryFn: async () =>
      await crm()
        .from("contacts_consent")
        .select("id, status, source, note, created_at")
        .eq("organization_id", orgId!)
        .eq("organization_address", organizationAddress!)
        .eq("service", service as Database["public"]["Enums"]["service"])
        .eq("address", address!)
        .order("seq", { ascending: false })
        .throwOnError(),
    enabled: !!orgId && !!organizationAddress && !!service && !!address,
    select: (data) => data.data as ConsentEvent[],
  });
}

export function useSetContactConsent() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async ({
      organizationAddress,
      service,
      address,
      status,
      note,
    }: {
      organizationAddress: string;
      service: Database["public"]["Enums"]["service"];
      address: string;
      status: "opted_in" | "opted_out";
      note?: string;
    }) =>
      await crm()
        .rpc("set_contact_consent", {
          p_organization_id: orgId!,
          p_organization_address: organizationAddress,
          p_service: service,
          p_address: address,
          p_status: status,
          p_source: "admin",
          p_note: note || undefined,
        })
        .throwOnError(),
    onSuccess: (_data, { organizationAddress, service, address }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.contactConsentHistory(
          orgId,
          organizationAddress,
          service,
          address,
        ),
      });
    },
  });
}

// [crm] P3-11d: merge two contacts into one. Manual only (the user picks
// both sides) -- no automatic duplicate-suggestion engine.
export function useMergeContacts() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async ({
      primaryContactId,
      secondaryContactId,
    }: {
      primaryContactId: string;
      secondaryContactId: string;
    }) =>
      await crm()
        .rpc("merge_contacts", {
          p_primary_contact_id: primaryContactId,
          p_secondary_contact_id: secondaryContactId,
        })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["crm"] });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.contacts.all(orgId),
      });
    },
  });
}

// [crm] P4-03: segments. A saved filter over contacts -- "static" freezes
// membership at creation/refresh, "dynamic" re-evaluates its criteria live.
// crm.filter_contacts' condition-array shape (P1-06) grew tag/stage/
// last_contact_days alongside custom fields; segments just save and name one.
// Gated `broadcasts.create` end to end (crm.filter_contacts included).
export type SegmentConditionOp =
  | "eq"
  | "neq"
  | "has"
  | "not_has"
  | "is_empty"
  | "is_not_empty"
  | "lt"
  | "lte"
  | "gt"
  | "gte"
  | "contains";

export type SegmentCondition = {
  field: string;
  op: SegmentConditionOp;
  value?: string | number | boolean | null;
};

export type Segment = {
  id: string;
  name: string;
  type: "static" | "dynamic";
  criteria: SegmentCondition[];
  refreshedAt: string | null;
  createdAt: string;
  updatedAt: string;
  // [crm] P4-09 part 3: set on a follow-up group made from a campaign's
  // results (crm.create_followup_segment). Such a group is a fixed list:
  // it can be renamed but never re-filtered or refreshed.
  sourceCampaignId: string | null;
  sourceBucket: FollowupBucket | null;
  // The earliest time a campaign may send to it ("try again after 24h").
  availableAfter: string | null;
};

/** The organization's saved segments, most recently created first. */
export function useSegments() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.segments(orgId),
    queryFn: async () =>
      await crm()
        .from("segments")
        .select(
          "id, name, type, criteria, refreshed_at, created_at, updated_at, source_campaign_id, source_bucket, available_after",
        )
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false })
        .throwOnError(),
    enabled: !!orgId,
    select: (data): Segment[] =>
      data.data.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type as Segment["type"],
        criteria: (s.criteria ?? []) as unknown as SegmentCondition[],
        refreshedAt: s.refreshed_at,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
        sourceCampaignId: s.source_campaign_id,
        sourceBucket: s.source_bucket as FollowupBucket | null,
        availableAfter: s.available_after,
      })),
  });
}

/**
 * How many contacts a filter (saved or not) matches right now, and how many
 * of those are opted in and reachable for marketing -- both, since a segment
 * built for a broadcast is only as useful as its sendable subset.
 */
export function useSegmentPreviewCount(criteria: SegmentCondition[]) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.segmentPreviewCount(orgId, criteria),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("preview_segment_count", {
          p_organization_id: orgId!,
          p_criteria: criteria as unknown as Json,
        })
        .throwOnError();
      return data[0] ?? { total_count: 0, opted_in_count: 0 };
    },
    enabled: !!orgId,
  });
}

export function useCreateSegment() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (s: {
      name: string;
      type: Segment["type"];
      criteria: SegmentCondition[];
    }) => {
      if (!orgId) throw new Error("No active organization");
      const { data } = await crm()
        .rpc("create_segment", {
          p_organization_id: orgId,
          p_name: s.name,
          p_type: s.type,
          p_criteria: s.criteria as unknown as Json,
        })
        .throwOnError();
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.segments(orgId),
      });
    },
  });
}

export function useUpdateSegment() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (s: {
      id: string;
      name: string;
      criteria: SegmentCondition[];
    }) =>
      await crm()
        .rpc("update_segment", {
          p_segment_id: s.id,
          p_name: s.name,
          p_criteria: s.criteria as unknown as Json,
        })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.segments(orgId),
      });
    },
  });
}

export function useDeleteSegment() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (segmentId: string) =>
      await crm()
        .rpc("delete_segment", { p_segment_id: segmentId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.segments(orgId),
      });
    },
  });
}

/** Static only -- re-snapshots membership from the segment's own criteria. */
export function useRefreshSegment() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (segmentId: string) =>
      await crm()
        .rpc("refresh_segment", { p_segment_id: segmentId })
        .throwOnError(),
    onSuccess: (_data, segmentId) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.segments(orgId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.segmentMembers(segmentId),
      });
    },
  });
}

export type SegmentContact = {
  id: string;
  display_name: string | null;
  created_at: string;
};

/**
 * A segment's current contacts -- live-evaluated for dynamic, the frozen
 * snapshot for static. Paginated the same way filter_contacts is.
 */
export function useSegmentContacts(
  segmentId: string | undefined,
  page: number,
  pageSize = 25,
) {
  return useQuery({
    queryKey: [...queryKeys.crm.segmentMembers(segmentId), page, pageSize],
    queryFn: async () => {
      const { data } = await crm()
        .rpc("get_segment_contacts", {
          p_segment_id: segmentId!,
          p_limit: pageSize,
          p_offset: page * pageSize,
        })
        .throwOnError();
      return data as SegmentContact[];
    },
    enabled: !!segmentId,
  });
}

// [crm] P4-04: campaigns. Ties a crm.templates row to a crm.segments
// audience and a variable mapping. P4-06 (fan-out) doesn't exist yet, so
// a campaign only ever reaches 'draft' or 'scheduled' here -- the one real
// send is useSendTestCampaignMessage, to the caller's own connected
// number.
export type CampaignVariableMapping = {
  component: "header" | "body";
  index: number;
  // [crm] P4-10: "tracked_link" -- its own `value` is a destination URL,
  // not a literal or a field name. Resolved to a short, per-recipient
  // redirect link at send time.
  type: "fixed" | "field" | "tracked_link";
  value: string;
};

export type Campaign = {
  id: string;
  name: string;
  organizationAddress: string;
  templateName: string;
  templateLanguage: string;
  segmentId: string;
  variableMapping: CampaignVariableMapping[];
  status:
    | "draft"
    | "scheduled"
    | "sending"
    | "paused"
    | "completed"
    | "canceled";
  scheduledAt: string | null;
  approvalStatus: "draft" | "pending" | "approved" | "rejected";
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
};

/** The organization's campaigns, most recently created first. */
export function useCampaigns() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.campaigns(orgId),
    queryFn: async () =>
      await crm()
        .from("campaigns")
        .select(
          "id, name, organization_address, template_name, template_language, segment_id, variable_mapping, status, scheduled_at, approval_status, approved_by, approved_at, rejection_reason, created_at, updated_at",
        )
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false })
        .throwOnError(),
    enabled: !!orgId,
    select: (data): Campaign[] =>
      data.data.map((c) => ({
        id: c.id,
        name: c.name,
        organizationAddress: c.organization_address,
        templateName: c.template_name,
        templateLanguage: c.template_language,
        segmentId: c.segment_id,
        variableMapping: (c.variable_mapping ??
          []) as unknown as CampaignVariableMapping[],
        status: c.status as Campaign["status"],
        scheduledAt: c.scheduled_at,
        approvalStatus: c.approval_status as Campaign["approvalStatus"],
        approvedBy: c.approved_by,
        approvedAt: c.approved_at,
        rejectionReason: c.rejection_reason,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      })),
  });
}

export function useCreateCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (c: {
      name: string;
      organizationAddress: string;
      templateName: string;
      templateLanguage: string;
      segmentId: string;
      variableMapping: CampaignVariableMapping[];
    }) => {
      if (!orgId) throw new Error("No active organization");
      const { data } = await crm()
        .rpc("create_campaign", {
          p_organization_id: orgId,
          p_name: c.name,
          p_organization_address: c.organizationAddress,
          p_template_name: c.templateName,
          p_template_language: c.templateLanguage,
          p_segment_id: c.segmentId,
          p_variable_mapping: c.variableMapping as unknown as Json,
        })
        .throwOnError();
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export function useUpdateCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (c: {
      id: string;
      name: string;
      segmentId: string;
      variableMapping: CampaignVariableMapping[];
    }) =>
      await crm()
        .rpc("update_campaign", {
          p_campaign_id: c.id,
          p_name: c.name,
          p_segment_id: c.segmentId,
          p_variable_mapping: c.variableMapping as unknown as Json,
        })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export function useDeleteCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (campaignId: string) =>
      await crm()
        .rpc("delete_campaign", { p_campaign_id: campaignId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

/** p_local_date/p_local_time are wall-clock in the org's own timezone --
 * converted server-side (crm.schedule_campaign), same pattern trial
 * booking (P3-08) uses. */
export function useScheduleCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (c: {
      id: string;
      localDate: string;
      localTime: string;
    }) =>
      await crm()
        .rpc("schedule_campaign", {
          p_campaign_id: c.id,
          p_local_date: c.localDate,
          p_local_time: c.localTime,
        })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export function useUnscheduleCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (campaignId: string) =>
      await crm()
        .rpc("unschedule_campaign", { p_campaign_id: campaignId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

// [crm] P4-05: approval workflow. Uniform for every campaign (no role-based
// bypass) -- crm.schedule_campaign itself refuses unless approval_status =
// 'approved', same as every other compliance gate in this app.
export function useSubmitCampaignForApproval() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (campaignId: string) =>
      await crm()
        .rpc("submit_campaign_for_approval", { p_campaign_id: campaignId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export function useApproveCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (campaignId: string) =>
      await crm()
        .rpc("approve_campaign", { p_campaign_id: campaignId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export function useRejectCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (c: { id: string; reason: string }) =>
      await crm()
        .rpc("reject_campaign", {
          p_campaign_id: c.id,
          p_reason: c.reason,
        })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export type CampaignCostEstimate = {
  audience_count: number;
  opted_in_count: number;
  rate: number | null;
  currency: string;
  estimated_total: number | null;
};

export function useEstimateCampaignCost(campaignId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.crm.campaignCostEstimate(campaignId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("estimate_campaign_cost", { p_campaign_id: campaignId! })
        .throwOnError();
      return (data[0] ?? null) as CampaignCostEstimate | null;
    },
    enabled: !!campaignId,
  });
}

/** Sends ONE real WhatsApp template message to the caller's own connected
 * number (crm.member_roles.whatsapp_address, P3-07d) -- the only real send
 * this phase can do, through the exact same compliance-gated path every
 * other send uses. */
export function useSendTestCampaignMessage() {
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const { data } = await crm()
        .rpc("send_test_campaign_message", { p_campaign_id: campaignId })
        .throwOnError();
      return data as string;
    },
  });
}

// [crm] P4-06: the send engine. A campaign's audience is snapshotted and
// fanned out by crm.sweep_campaign_fan_out (a per-minute cron, not called
// from here) -- the UI only ever launches/pauses/resumes/cancels and
// reads progress, never fans out directly.
export function usePauseCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (campaignId: string) =>
      await crm()
        .rpc("pause_campaign", { p_campaign_id: campaignId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export function useResumeCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (campaignId: string) =>
      await crm()
        .rpc("resume_campaign", { p_campaign_id: campaignId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export function useCancelCampaign() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (campaignId: string) =>
      await crm()
        .rpc("cancel_campaign", { p_campaign_id: campaignId })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.campaigns(orgId),
      });
    },
  });
}

export type CampaignProgress = {
  total: number;
  queued: number;
  skipped: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  pending: number;
};

/** Polls while a campaign is actively sending so the progress bar moves
 * without a manual refresh -- cheap (one aggregate query), and the
 * sweep itself only ticks once a minute, so a 10s poll is already more
 * responsive than the underlying data can change. */
export function useCampaignProgress(
  campaignId: string | undefined,
  status: string | undefined,
) {
  return useQuery({
    queryKey: queryKeys.crm.campaignProgress(campaignId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("get_campaign_progress", { p_campaign_id: campaignId! })
        .throwOnError();
      return (data[0] ?? null) as CampaignProgress | null;
    },
    enabled: !!campaignId,
    refetchInterval: status === "sending" ? 10000 : false,
  });
}

export type CampaignTierHeadroom = {
  audience_count: number;
  messaging_limit_tier: string | null;
  tier_cap: number | null;
};

export function useCampaignTierHeadroom(campaignId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.crm.campaignTierHeadroom(campaignId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("estimate_campaign_tier_headroom", { p_campaign_id: campaignId! })
        .throwOnError();
      return (data[0] ?? null) as CampaignTierHeadroom | null;
    },
    enabled: !!campaignId,
  });
}

export type CampaignClickStat = {
  campaignRecipientId: string;
  contactId: string;
  totalClicks: number;
  uniqueHumanClicks: number;
};

/** Per-recipient click breakdown for a campaign's own tracked_link
 * placeholder(s) -- absent for a recipient entirely if the campaign's
 * template had no tracked_link placeholder at all. */
export function useCampaignClickStats(campaignId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.crm.campaignClickStats(campaignId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("get_link_click_stats", { p_campaign_id: campaignId! })
        .throwOnError();
      return data.map(
        (row): CampaignClickStat => ({
          campaignRecipientId: row.campaign_recipient_id,
          contactId: row.contact_id,
          totalClicks: row.total_clicks,
          uniqueHumanClicks: row.unique_human_clicks,
        }),
      );
    },
    enabled: !!campaignId,
  });
}

export type CampaignDeadLetter = {
  contactId: string;
  displayName: string | null;
  status: "attempted" | "skipped";
  skipReason: string | null;
  errorCategory: string | null;
};

/** Every skipped or permanently-failed recipient, by name, with its
 * reason -- the dead-letter drill-down behind get_campaign_progress's
 * aggregate counts. */
export function useCampaignDeadLetters(
  campaignId: string | undefined,
  status: string | undefined,
) {
  return useQuery({
    queryKey: queryKeys.crm.campaignDeadLetters(campaignId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("list_campaign_dead_letters", { p_campaign_id: campaignId! })
        .throwOnError();
      return data.map(
        (row): CampaignDeadLetter => ({
          contactId: row.contact_id,
          displayName: row.display_name,
          status: row.status as CampaignDeadLetter["status"],
          skipReason: row.skip_reason,
          errorCategory: row.error_category,
        }),
      );
    },
    enabled:
      !!campaignId &&
      ["sending", "paused", "completed", "canceled"].includes(status ?? ""),
  });
}

// Campaign analytics (P4-09) --------------------------------------------------------

/** One plain-language failure group per failed recipient (crm._campaign_failure_group). */
export type CampaignFailureGroup =
  | "marketing_cap"
  | "not_on_whatsapp"
  | "opted_out"
  | "own_frequency_cap"
  | "window_closed"
  | "template_problem"
  | "account_or_payment"
  | "rate_limit"
  | "canceled"
  | "skipped"
  | "other";

export type CampaignFailure = {
  group: CampaignFailureGroup;
  code: number | null;
  count: number;
};

export type CampaignAnalytics = {
  /** 'all' sees every recipient and cost; 'own'/'team' only their assigned leads. */
  scope: "all" | "own" | "team";
  audience: number;
  skipped: number;
  pending: number;
  sent: number;
  delivered: number;
  /** A minimum: people with read receipts off never show as read. */
  read: number;
  failed: number;
  /** Replied within 72h of sending. */
  replied: number;
  clicked: number;
  /** Opted out within 72h of sending. */
  optedOut: number;
  /** Lead stage/status changed within 7 days of a reply or click. */
  stageMoved: number;
  /** Sent recipients whose status carries Meta pricing; 0 before P4-09. */
  pricingKnown: number;
  billable: number;
  billableByCategory: Record<string, number> | null;
  actualCost: number | null;
  estimatedCost: number | null;
  currency: string;
  failures: CampaignFailure[];
};

/** Results for one campaign. Polls while it is sending, like the progress bar. */
export function useCampaignAnalytics(
  campaignId: string | undefined,
  status: string | undefined,
) {
  return useQuery({
    queryKey: queryKeys.crm.campaignAnalytics(campaignId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("get_campaign_analytics", { p_campaign_id: campaignId! })
        .throwOnError();
      const row = data[0];
      if (!row) return null;
      return {
        scope: row.scope as CampaignAnalytics["scope"],
        audience: row.audience,
        skipped: row.skipped,
        pending: row.pending,
        sent: row.sent,
        delivered: row.delivered,
        read: row.read,
        failed: row.failed,
        replied: row.replied,
        clicked: row.clicked,
        optedOut: row.opted_out,
        stageMoved: row.stage_moved,
        pricingKnown: row.pricing_known,
        billable: row.billable,
        billableByCategory:
          (row.billable_by_category as Record<string, number> | null) ?? null,
        actualCost: row.actual_cost,
        estimatedCost: row.estimated_cost,
        currency: row.currency,
        failures: (row.failures as CampaignFailure[] | null) ?? [],
      } satisfies CampaignAnalytics;
    },
    enabled:
      !!campaignId &&
      ["sending", "paused", "completed", "canceled"].includes(status ?? ""),
    refetchInterval: status === "sending" ? 30000 : false,
  });
}

/** A campaign whose results the caller can open (crm.list_campaigns_for_results):
 * every launched campaign for scope "all"; for a rep, only those that
 * reached one of their own assigned leads. */
export type CampaignForResults = {
  id: string;
  name: string;
  status: string;
  scope: CampaignAnalytics["scope"];
};

export function useCampaignsForResults(enabled = true) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.campaignsForResults(orgId),
    queryFn: async () => {
      const { data } = await crm()
        .rpc("list_campaigns_for_results", { p_organization_id: orgId! })
        .throwOnError();
      return data.map(
        (row): CampaignForResults => ({
          id: row.id,
          name: row.name,
          status: row.status,
          scope: row.scope as CampaignAnalytics["scope"],
        }),
      );
    },
    enabled: !!orgId && enabled,
  });
}

/** Per-recipient buckets (crm._campaign_bucket_rows). `failed:<group>`
 * narrows "failed" to one failure group. */
export type CampaignBucket =
  | "all"
  | "delivered_not_read"
  | "read_not_replied"
  | "replied"
  | "clicked"
  | "clicked_not_replied"
  | "failed"
  | `failed:${CampaignFailureGroup}`
  | "opted_out"
  | "skipped"
  | "stage_moved"
  | "pending"
  | "marketing_capped";

/** The result groups a follow-up group can be made from (P4-09 part 3). */
export type FollowupBucket =
  | "delivered_not_read"
  | "read_not_replied"
  | "clicked_not_replied"
  | "marketing_capped";

export type CampaignRecipientRow =
  Database["crm"]["Functions"]["list_campaign_recipients"]["Returns"][number];

const CAMPAIGN_RECIPIENTS_PAGE_SIZE = 50;

/** One bucket's recipients, 50 a page (keyset on recipient_id). Pass
 * `allowed` so callers without list access (finance, viewer) never fetch. */
export function useCampaignRecipients(
  campaignId: string | undefined,
  bucket: CampaignBucket,
  allowed: boolean,
) {
  return useInfiniteQuery({
    queryKey: queryKeys.crm.campaignRecipients(campaignId, bucket),
    queryFn: async ({ pageParam }) => {
      const { data } = await crm()
        .rpc("list_campaign_recipients", {
          p_campaign_id: campaignId!,
          p_bucket: bucket,
          p_limit: CAMPAIGN_RECIPIENTS_PAGE_SIZE,
          ...(pageParam !== null && { p_after: pageParam }),
        })
        .throwOnError();
      // The generated type marks every column non-null; most can be null.
      return data as unknown as CampaignRecipientRow[];
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) =>
      lastPage.length === CAMPAIGN_RECIPIENTS_PAGE_SIZE
        ? lastPage[lastPage.length - 1].recipient_id
        : null,
    enabled: !!campaignId && allowed,
  });
}

/** Every recipient of a bucket, for a CSV built in the browser (the
 * useExportContacts pattern). The backend audits each export. */
export function useExportCampaignRecipients() {
  return useMutation({
    mutationFn: async ({
      campaignId,
      bucket,
    }: {
      campaignId: string;
      bucket: CampaignBucket;
    }) => {
      const { data } = await crm()
        .rpc("export_campaign_recipients", {
          p_campaign_id: campaignId,
          p_bucket: bucket,
        })
        .throwOnError();
      return data as unknown as CampaignRecipientRow[];
    },
  });
}

/**
 * Saves one result group as a fixed segment ("follow-up group") that a new
 * campaign can target. The "marketing_capped" group is locked for 24h after
 * Meta's per-person marketing limit; the backend enforces the lock when
 * scheduling and launching.
 */
export function useCreateFollowupSegment() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async ({
      campaignId,
      bucket,
      name,
    }: {
      campaignId: string;
      bucket: FollowupBucket;
      name: string;
    }) => {
      const { data } = await crm()
        .rpc("create_followup_segment", {
          p_campaign_id: campaignId,
          p_bucket: bucket,
          p_name: name,
        })
        .throwOnError();
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.segments(orgId),
      });
    },
  });
}

// Teams & routing (P3-05b) ----------------------------------------------------------

export type Team = {
  id: string;
  name: string;
  managerAgentId: string | null;
  createdAt: string;
};

export type TeamMember = {
  teamId: string;
  agentId: string;
  weight: number;
  isAvailable: boolean;
};

/** Every team in the org, for the list page -- members loaded separately
 * per team (useTeam) so this stays cheap. */
export function useTeams() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.teams(orgId),
    queryFn: async () =>
      await crm()
        .from("teams")
        .select("id, name, manager_agent_id, created_at")
        .eq("organization_id", orgId!)
        .order("created_at")
        .throwOnError(),
    enabled: !!orgId,
    select: (data): Team[] =>
      data.data.map((t) => ({
        id: t.id,
        name: t.name,
        managerAgentId: t.manager_agent_id,
        createdAt: t.created_at,
      })),
  });
}

/** One team's membership (weight, availability) -- the detail page's main
 * data; the team's own name/manager come from useTeams' cached list. */
export function useTeam(teamId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.crm.team(teamId),
    queryFn: async () =>
      await crm()
        .from("team_members")
        .select("team_id, agent_id, weight, is_available")
        .eq("team_id", teamId!)
        .throwOnError(),
    enabled: !!teamId,
    select: (data): TeamMember[] =>
      data.data.map((m) => ({
        teamId: m.team_id,
        agentId: m.agent_id,
        weight: m.weight,
        isAvailable: m.is_available,
      })),
  });
}

/** agent_id -> team name, for every team in the org. Used by the Members
 * page to show (or warn about the absence of) a rep's team at a glance,
 * without a per-team query. */
export function useTeamMemberships() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.teamMemberships(orgId),
    queryFn: async () =>
      await crm()
        .from("team_members")
        .select("agent_id, teams(name)")
        .eq("organization_id", orgId!)
        .throwOnError(),
    enabled: !!orgId,
    select: (data) =>
      new Map<string, string>(
        data.data.map((m) => [m.agent_id, m.teams!.name]),
      ),
  });
}

/** Guarantees the org's default "Sales" team exists -- a no-op once any team
 * exists. The role-change trigger (`auto_join_default_team`, 10-20_triggers.sql)
 * already covers this the moment a sales_rep/sales_manager role is assigned;
 * this is the second trigger the user asked for: someone with teams.manage
 * opening a genuinely empty Teams & routing page (e.g. an org whose reps all
 * predate that trigger, or a role assigned before this fix shipped). */
export function useEnsureDefaultTeam() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async () => {
      if (!orgId) throw new Error("No active organization");
      const { data } = await crm()
        .rpc("ensure_default_team", { p_organization_id: orgId })
        .throwOnError();
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.teams(orgId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.teamMemberships(orgId),
      });
    },
  });
}

export function useCreateTeam() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (name: string) => {
      if (!orgId) throw new Error("No active organization");
      const { data } = await crm()
        .rpc("create_team", { p_organization_id: orgId, p_name: name })
        .throwOnError();
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.teams(orgId),
      });
    },
  });
}

export function useRenameTeam() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (vars: { teamId: string; name: string }) =>
      await crm()
        .rpc("rename_team", { p_team_id: vars.teamId, p_name: vars.name })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.teams(orgId),
      });
    },
  });
}

export function useDeleteTeam() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (teamId: string) =>
      await crm().rpc("delete_team", { p_team_id: teamId }).throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.teams(orgId),
      });
    },
  });
}

export function useSetTeamMember() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (vars: {
      teamId: string;
      agentId: string;
      member: boolean;
    }) =>
      await crm()
        .rpc("set_team_member", {
          p_team_id: vars.teamId,
          p_agent_id: vars.agentId,
          p_member: vars.member,
        })
        .throwOnError(),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.team(vars.teamId),
      });
    },
  });
}

export function useSetTeamMemberWeight() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (vars: {
      teamId: string;
      agentId: string;
      weight: number;
    }) =>
      await crm()
        .rpc("set_team_member_weight", {
          p_team_id: vars.teamId,
          p_agent_id: vars.agentId,
          p_weight: vars.weight,
        })
        .throwOnError(),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.team(vars.teamId),
      });
    },
  });
}

/** null clears the manager. Requires the agent to already be a team
 * member (crm.set_team_manager raises otherwise). */
export function useSetTeamManager() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (vars: { teamId: string; agentId: string | null }) =>
      await crm()
        .rpc("set_team_manager", {
          p_team_id: vars.teamId,
          p_agent_id: vars.agentId as unknown as string,
        })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.teams(orgId),
      });
    },
  });
}

/** A member can always toggle their own availability; teams.manage is
 * needed to toggle someone else's (enforced by the database either way). */
export function useSetTeamMemberAvailability() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (vars: {
      teamId: string;
      agentId: string;
      available: boolean;
    }) =>
      await crm()
        .rpc("set_team_member_availability", {
          p_team_id: vars.teamId,
          p_agent_id: vars.agentId,
          p_available: vars.available,
        })
        .throwOnError(),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.team(vars.teamId),
      });
    },
  });
}

export type AssignmentRule = {
  id: string;
  teamId: string;
  matchLanguage: "en" | "hi" | null;
  matchSource: "ctwa_ad" | "ctwa_post" | "organic" | "manual" | null;
  matchCampaignRef: string | null;
  sortOrder: number;
  isActive: boolean;
};

/** Every routing rule in the org, across all teams -- sorted the same way
 * crm._match_assignment_rule evaluates them (lowest sort_order first). */
export function useAssignmentRules() {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.assignmentRules(orgId),
    queryFn: async () =>
      await crm()
        .from("assignment_rules")
        .select(
          "id, team_id, match_language, match_source, match_campaign_ref, sort_order, is_active",
        )
        .eq("organization_id", orgId!)
        .order("sort_order")
        .throwOnError(),
    enabled: !!orgId,
    select: (data): AssignmentRule[] =>
      data.data.map((r) => ({
        id: r.id,
        teamId: r.team_id,
        matchLanguage: r.match_language as AssignmentRule["matchLanguage"],
        matchSource: r.match_source as AssignmentRule["matchSource"],
        matchCampaignRef: r.match_campaign_ref,
        sortOrder: r.sort_order,
        isActive: r.is_active,
      })),
  });
}

export function useCreateAssignmentRule() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (vars: {
      teamId: string;
      matchLanguage: string | null;
      matchSource: string | null;
      matchCampaignRef: string | null;
    }) => {
      if (!orgId) throw new Error("No active organization");
      const { data } = await crm()
        .rpc("set_assignment_rule", {
          p_organization_id: orgId,
          p_team_id: vars.teamId,
          p_match_language: vars.matchLanguage as unknown as string,
          p_match_source: vars.matchSource as unknown as string,
          p_match_campaign_ref: vars.matchCampaignRef as unknown as string,
        })
        .throwOnError();
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.assignmentRules(orgId),
      });
    },
  });
}

export function useUpdateAssignmentRule() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (vars: {
      id: string;
      teamId: string;
      matchLanguage: string | null;
      matchSource: string | null;
      matchCampaignRef: string | null;
      sortOrder: number;
      isActive: boolean;
    }) =>
      await crm()
        .rpc("update_assignment_rule", {
          p_id: vars.id,
          p_team_id: vars.teamId,
          p_match_language: vars.matchLanguage as unknown as string,
          p_match_source: vars.matchSource as unknown as string,
          p_match_campaign_ref: vars.matchCampaignRef as unknown as string,
          p_sort_order: vars.sortOrder,
          p_is_active: vars.isActive,
        })
        .throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.assignmentRules(orgId),
      });
    },
  });
}

export function useDeleteAssignmentRule() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (id: string) =>
      await crm().rpc("delete_assignment_rule", { p_id: id }).throwOnError(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.assignmentRules(orgId),
      });
    },
  });
}

export type TeamWorkingHours = { days: string[]; start: string; end: string };

/** The team's own override of assignment.working_hours, or null if it has
 * none (falls back to the tenant default / platform default elsewhere). */
export function useTeamWorkingHours(teamId: string | undefined) {
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.crm.teamWorkingHours(orgId, teamId),
    queryFn: async () =>
      await crm()
        .from("setting_values")
        .select("value")
        .eq("organization_id", orgId!)
        .eq("setting_key", "assignment.working_hours")
        .eq("scope", "team")
        .eq("team_id", teamId!)
        .maybeSingle()
        .throwOnError(),
    enabled: !!orgId && !!teamId,
    select: (data): TeamWorkingHours | null =>
      (data.data?.value as unknown as TeamWorkingHours) ?? null,
  });
}

/** null clears the team's override (crm.reset_setting), back to whatever
 * the tenant/platform default resolves to. */
export function useSaveTeamWorkingHours() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (vars: {
      teamId: string;
      value: TeamWorkingHours | null;
    }) => {
      if (!orgId) throw new Error("No active organization");
      if (vars.value === null) {
        await crm()
          .rpc("reset_setting", {
            p_organization_id: orgId,
            p_key: "assignment.working_hours",
            p_scope: "team",
            p_target: vars.teamId,
          })
          .throwOnError();
      } else {
        await crm()
          .rpc("set_setting", {
            p_organization_id: orgId,
            p_key: "assignment.working_hours",
            p_value: vars.value as unknown as Json,
            p_scope: "team",
            p_target: vars.teamId,
          })
          .throwOnError();
      }
    },
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.crm.teamWorkingHours(orgId, vars.teamId),
      });
    },
  });
}
