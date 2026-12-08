import { createFileRoute, Outlet } from "@tanstack/react-router";
import useBoundStore from "@/stores/useBoundStore";
import Menu from "@/components/Menu";
import Chat from "@/components/Chat";
import ChatHeader from "@/components/ChatHeader";
import ChatFooter from "@/components/ChatFooter";
import { useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import FilePicker from "@/components/FileUploader/FilePicker";
import FilePreviewer from "@/components/FilePreviewer";
// [crm] Contact side panel (P2-09d).
import ContactPanel from "@/components/ContactPanel";
import ActionCard from "@/components/ActionCard";
import { useTranslation } from "@/hooks/useTranslation";
import { Bot, Building2, MessageSquarePlus, Settings } from "lucide-react";
import { useResizable } from "@/hooks/useResizable";
import { useCurrentAgents } from "@/queries/useAgents";
import StatsCenter from "@/components/stats/StatsCenter";
// [crm] Suspended / pending-deletion banner (P1-01).
import OrgStatusBanner from "@/components/OrgStatusBanner";
import {
  useFeatureEnabled,
  useMyOrgStatuses,
  useMyPermissions,
  useNeedsMfaStepUp,
} from "@/queries/useCrm";
import { useIsPlatformAdmin } from "@/queries/useAdmin";
// [crm] Branding tokens (P1-11): applies the org's color live, no UI of its own.
import BrandingProvider from "@/components/BrandingProvider";
// [crm] 2FA step-up banner (P1-11).
import MfaStepUpBanner from "@/components/MfaStepUpBanner";

export const Route = createFileRoute("/_auth")({
  component: AppLayout,
});

const MIN_PANEL_WIDTH = 300;

function getMenuWidth() {
  return window.innerWidth >= 1024 ? 64 : 48;
}

function getMaxPanelWidth() {
  // Max is 1/2 of available space (equal to chat panel)
  const availableSpace = window.innerWidth - getMenuWidth();
  return Math.floor(availableSpace / 2);
}

function AppLayout() {
  const { translate: t } = useTranslation();
  const activeOrgId = useBoundStore((state) => state.ui.activeOrgId);
  const { data: agents } = useCurrentAgents();
  const hasAiAgents = agents?.some((a) => a.user_id === null);
  // [crm] Pre-pilot polish: the empty-state cards only offer what the member
  // is allowed to do (same permissions as the side menu).
  const { can } = useMyPermissions();
  // [crm] Pre-pilot hardening: AI agents are switched off, and only platform
  // admins create organizations.
  const aiAgentsEnabled = useFeatureEnabled("ai_agents");
  const { data: isPlatformAdmin } = useIsPlatformAdmin();
  const activeConvId = useBoundStore((state) => state.ui.activeConvId);
  const setActiveConv = useBoundStore((state) => state.ui.setActiveConv);
  const location = useLocation();
  const pathname = location.pathname;
  const isStatsRoute = pathname.startsWith("/stats");

  const [isHoveringFiles, setIsHoveringFiles] = useState(false);

  const {
    width: panelWidth,
    panelRef,
    handleMouseDown,
  } = useResizable({
    minWidth: MIN_PANEL_WIDTH,
    getMaxWidth: getMaxPanelWidth,
  });

  // Sync fragment identifier with activeConvId
  // i.e. /conversations#1234
  useEffect(() => {
    const convId = location.hash;
    setActiveConv(convId);
  }, [location.hash]);

  console.log("--------");
  console.log("active org ", activeOrgId);
  console.log("active conv", activeConvId);

  const showCenterPanel = activeConvId || isStatsRoute;
  const { data: orgStatuses } = useMyOrgStatuses();
  const { data: needsMfaStepUp } = useNeedsMfaStepUp();
  const showBanner = !!orgStatuses?.length || !!needsMfaStepUp;

  return (
    <div
      className="app-grid"
      style={{
        ...(panelWidth !== null
          ? { gridTemplateColumns: `${getMenuWidth()}px ${panelWidth}px 1fr` }
          : {}),
        // [crm] The banner takes a full-width first row.
        ...(showBanner ? { gridTemplateRows: "auto minmax(0, 1fr)" } : {}),
      }}
    >
      <BrandingProvider />
      {showBanner && (
        <div className="col-span-full">
          <OrgStatusBanner />
          <MfaStepUpBanner />
        </div>
      )}
      {/* Menu - Fixed width */}
      <div className={showCenterPanel ? "hidden md:flex" : "flex"}>
        <Menu />
      </div>
      {/* Left Panel - Router Outlet */}
      <div
        ref={panelRef}
        className={
          "flex-col overflow-hidden md:border-r border-border bg-background text-foreground col-span-2 md:col-span-1 relative " +
          (showCenterPanel ? "hidden md:flex" : "flex")
        }
      >
        <Outlet />
        {/* Resize Handle */}
        <div className="resize-handle z-[60]" onMouseDown={handleMouseDown} />
      </div>

      {/* Center Panel */}
      <div
        className={
          "flex-col min-w-0 relative overflow-hidden col-span-full md:col-span-1" +
          (isStatsRoute
            ? " flex bg-muted"
            : activeConvId
              ? " flex bg-chat"
              : " hidden md:flex bg-muted")
        }
        onDragEnter={() => setIsHoveringFiles(true)}
        onDrop={() => setIsHoveringFiles(false)}
      >
        {isStatsRoute ? (
          <div className="overflow-y-auto h-full">
            <StatsCenter />
          </div>
        ) : activeConvId ? (
          <>
            {isHoveringFiles && <FilePicker setHovering={setIsHoveringFiles} />}
            <FilePreviewer />
            <ChatHeader />
            <Chat />
            <ChatFooter />
            {/* [crm] P2-09d */}
            <ContactPanel />
          </>
        ) : (
          <div className="flex gap-[32px] items-center justify-center h-full">
            {!activeOrgId && isPlatformAdmin && (
              <ActionCard
                icon={<Building2 className="w-[24px] h-[24px]" />}
                title={t("Create organization")}
                to="/settings/organization/new"
              />
            )}
            {/* [crm] Pre-pilot hardening: without an institute and without
                the right to create one, say what to do next. */}
            {!activeOrgId && isPlatformAdmin === false && (
              <p className="text-sm text-muted-foreground text-center max-w-[360px] px-4">
                {t(
                  "You're not part of an institute yet. Ask your institute's admin to invite you.",
                )}
              </p>
            )}
            {activeOrgId && (
              <>
                {aiAgentsEnabled && !hasAiAgents && can("ai_agents.manage") && (
                  <ActionCard
                    icon={<Bot className="w-[24px] h-[24px]" />}
                    title={t("Create agent")}
                    to="/agents/new"
                  />
                )}
                {(hasAiAgents || !aiAgentsEnabled) && can("messages.send") && (
                  <ActionCard
                    icon={<MessageSquarePlus className="w-[24px] h-[24px]" />}
                    title={t("Start conversation")}
                    to="/conversations/new"
                  />
                )}
                {can("integrations.manage") && (
                  <ActionCard
                    icon={<Settings className="w-[24px] h-[24px]" />}
                    title={t("Configure WhatsApp")}
                    to="/integrations/whatsapp/new"
                  />
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
