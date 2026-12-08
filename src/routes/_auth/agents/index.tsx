import { FeatureRoute } from "@/components/FeatureGate";
import SectionBody from "@/components/SectionBody";
import SectionHeader from "@/components/SectionHeader";
import { useTranslation } from "@/hooks/useTranslation";
import { useCurrentAgents, useCurrentAgent } from "@/queries/useAgents";
import SectionItem from "@/components/SectionItem";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import Avatar from "@/components/Avatar";
import type { JSX } from "react";

export const Route = createFileRoute("/_auth/agents/")({
  // [crm] Pre-pilot hardening: AI agents are switched off.
  component: () => (
    <FeatureRoute feature="ai_agents">
      <ListAgents />
    </FeatureRoute>
  ),
});

function ListAgents() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const { data: agents } = useCurrentAgents();
  const { data: currentAgent } = useCurrentAgent();
  const isAdmin = ["admin", "owner"].includes(currentAgent?.role || "");

  const modeLabels: Record<string, string | JSX.Element> = {
    active: <span className="text-primary">{t("Active")}</span>,
    inactive: t("Inactive"),
  };

  return (
    <>
      <SectionHeader title={t("Agents")} />

      <SectionBody>
        <SectionItem
          title={t("Add agent")}
          aside={
            <div className="p-[8px] bg-primary/10 rounded-full">
              <Plus className="w-[24px] h-[24px] text-primary" />
            </div>
          }
          onClick={() =>
            navigate({
              to: "/agents/new",
              hash: (prevHash) => prevHash!,
            })
          }
          disabled={!isAdmin}
          disabledReason={t("Requires administrator permissions")}
        />
        {agents
          ?.filter((a) => a.user_id === null)
          .map((agent) => (
            <SectionItem
              key={agent.id}
              title={agent.name}
              description={modeLabels[agent.extra?.mode || ""]}
              aside={
                <Avatar
                  src={agent.picture}
                  fallback={agent.name?.substring(0, 2).toUpperCase()}
                  size={40}
                  className="bg-muted text-muted-foreground"
                />
              }
              onClick={() =>
                navigate({
                  to: `/agents/${agent.id}`,
                  hash: (prevHash) => prevHash!,
                })
              }
            />
          ))}
      </SectionBody>
    </>
  );
}
