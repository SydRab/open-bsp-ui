import { useTranslation } from "@/hooks/useTranslation";
import { LinkButton } from "@/components/LinkButton";
import { useCurrentOrganization } from "@/queries/useOrganizations";
import { MessageSquarePlus } from "lucide-react";
import NotificationBell from "@/components/NotificationBell";
// [crm] Product name fallback instead of upstream "OpenBSP".
import { PRODUCT_NAME } from "@/utils/brand";

export default function Header() {
  const { data: org } = useCurrentOrganization();

  const { translate: t } = useTranslation();

  return (
    <div className="header flex justify-between w-full">
      <div className="flex items-center truncate">
        <div className="text-primary tracking-tighter font-bold text-[24px]">
          {org?.name || PRODUCT_NAME}
        </div>
      </div>
      <div className="flex items-center justify-end">
        {/* [crm] P3-06 */}
        <NotificationBell />
        <LinkButton
          to="/conversations/new"
          className="ml-[10px]"
          title={t("New conversation")}
        >
          <MessageSquarePlus className="w-[24px] h-[24px] text-foreground" />
        </LinkButton>
      </div>
    </div>
  );
}
