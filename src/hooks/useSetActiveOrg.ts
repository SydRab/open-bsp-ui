import { useOrganizations } from "@/queries/useOrganizations";
import useBoundStore from "@/stores/useBoundStore";
import { supabase } from "@/supabase/client";
import { pickInitialOrg, readLastOrg, writeLastOrg } from "@/utils/initialOrg";
import { useEffect } from "react";

// [crm] Opens the member's last-used org after sign-in (see
// src/utils/initialOrg.ts); upstream picked an arbitrary one.
export const useSetActiveOrg = () => {
  const setActiveOrg = useBoundStore((state) => state.ui.setActiveOrg);
  const activeOrgId = useBoundStore((state) => state.ui.activeOrgId);
  const userId = useBoundStore((state) => state.ui.user?.id);
  const { data } = useOrganizations();

  // Remember the org in use, per user. Survives logout on purpose.
  useEffect(() => {
    if (userId && activeOrgId) writeLastOrg(userId, activeOrgId);
  }, [userId, activeOrgId]);

  useEffect(() => {
    if (!data || !userId) return;

    const orgIds = data.map((o) => o.id); // already ordered by name

    // Keep the current org if it still exists
    if (activeOrgId && orgIds.includes(activeOrgId)) return;

    const lastUsed = readLastOrg(userId);
    if ((lastUsed && orgIds.includes(lastUsed)) || orgIds.length <= 1) {
      setActiveOrg(pickInitialOrg(orgIds, lastUsed, new Set()));
      return;
    }

    // No usable memory: prefer the first org that has conversations.
    let cancelled = false;
    void Promise.all(
      orgIds.map(async (id) => {
        const { count } = await supabase
          .from("conversations")
          .select("organization_id", { count: "exact", head: true })
          .eq("organization_id", id);
        return count ? id : null;
      }),
    )
      .catch(() => [] as (string | null)[])
      .then((withData) => {
        if (cancelled) return;
        const current = useBoundStore.getState().ui.activeOrgId;
        if (current && orgIds.includes(current)) return;
        setActiveOrg(
          pickInitialOrg(
            orgIds,
            null,
            new Set(withData.filter((id): id is string => !!id)),
          ),
        );
      });

    return () => {
      cancelled = true;
    };
  }, [data, userId, activeOrgId, setActiveOrg]);
};
