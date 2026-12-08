// [crm] P3-05b: new team -- name only. Members, manager, weights,
// availability, working hours and routing rules all reference the team's
// id, so they're set on the detail page right after creation, not here.
import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import SectionBody from "@/components/SectionBody";
import SectionFooter from "@/components/SectionFooter";
import SectionHeader from "@/components/SectionHeader";
import Button from "@/components/Button";
import { useTranslation } from "@/hooks/useTranslation";
import { useCreateTeam } from "@/queries/useCrm";

export const Route = createFileRoute("/_auth/settings/teams/new")({
  component: NewTeam,
});

function NewTeam() {
  const { translate: t } = useTranslation();
  const navigate = useNavigate();
  const create = useCreateTeam();
  const [name, setName] = useState("");

  return (
    <>
      <SectionHeader title={t("New team")} />
      <SectionBody className="gap-[20px]">
        <div className="px-[6px] flex flex-col gap-[16px]">
          <label>
            <div className="label">{t("Name")}</div>
            <input
              type="text"
              className="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>

          {create.error && (
            <div className="text-destructive text-[13px]">
              {create.error.message}
            </div>
          )}
        </div>
      </SectionBody>

      <SectionFooter>
        <Button
          type="button"
          className="primary"
          disabled={!name.trim()}
          loading={create.isPending}
          onClick={() =>
            create.mutate(name.trim(), {
              onSuccess: (id) =>
                navigate({
                  to: "/settings/teams/$teamId",
                  params: { teamId: id },
                  hash: (prevHash) => prevHash!,
                }),
            })
          }
        >
          {t("Create team")}
        </Button>
      </SectionFooter>
    </>
  );
}
