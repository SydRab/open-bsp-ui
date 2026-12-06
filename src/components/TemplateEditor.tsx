import { type ChangeEvent, useEffect, useRef } from "react";
import { type TemplateData } from "@/supabase/client";
import type { TemplateRow } from "@/supabase/types/ui_types";
import { useTranslation } from "@/hooks/useTranslation";
import { PlusIcon } from "lucide-react";
import { useForm, useFieldArray } from "react-hook-form";
import TemplatePreview from "./TemplatePreview";
import FieldError from "./FieldError";
import SectionBody from "./SectionBody";
import SectionFooter from "./SectionFooter";
import Button from "./Button";
import SelectField from "./SelectField";
import { useNavigate } from "@tanstack/react-router";
import { useCreateTemplate, useUpdateTemplate } from "@/queries/useTemplates";
import { useDisclaimers, useSettings } from "@/queries/useCrm";

interface TemplateFormData {
  name: string;
  language: string;
  category: "MARKETING" | "UTILITY";
  header: string;
  headerVariable: string;
  body: string;
  bodyVariables: { value: string }[];
  footer: string;
  attachDisclaimer: boolean;
}

export default function TemplateEditor({
  existingTemplate,
  organizationAddress,
  // [crm] P2-04: "Add language" starts a new (not edit) template pre-filled
  // with an existing one's name/category -- Meta templates with the same
  // name in different languages are separate objects, there's no dedicated
  // API for it. Ignored when existingTemplate is set.
  prefillName,
  prefillCategory,
}: {
  existingTemplate?: TemplateRow;
  organizationAddress: string;
  prefillName?: string;
  prefillCategory?: "MARKETING" | "UTILITY";
}) {
  "use no memo";
  const { translate: t, currentLanguage } = useTranslation();
  const navigate = useNavigate();

  const createMutation = useCreateTemplate();
  const updateMutation = useUpdateTemplate();
  const isPending = createMutation.isPending || updateMutation.isPending;

  // [crm] P4-08: reuses the disclaimer settings page's own hooks -- no new
  // backend needed. get_disclaimers/get_settings are already granted and
  // already read elsewhere; this is just a new reader of existing data.
  const { data: disclaimers } = useDisclaimers();
  const { data: settings } = useSettings();

  const existingHeader = existingTemplate?.components.find(
    (c) => c.type === "HEADER",
  );
  const existingBody = existingTemplate?.components.find(
    (c) => c.type === "BODY",
  );

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    formState: { isDirty, isValid, errors },
  } = useForm<TemplateFormData>({
    mode: "onTouched",
    defaultValues: {
      name: existingTemplate?.name || prefillName || "",
      language: existingTemplate?.language || currentLanguage || "es",
      category: existingTemplate?.category || prefillCategory || "MARKETING",
      header: existingHeader?.text || "",
      headerVariable: existingHeader?.example?.header_text?.[0] || "",
      body: existingBody?.text || "",
      bodyVariables: (existingBody?.example?.body_text[0] || []).map(
        (v: string) => ({ value: v }),
      ),
      footer:
        existingTemplate?.components.find((c) => c.type === "FOOTER")?.text ||
        "",
      // [crm] P4-08: defaulted below, once the org's disclaimer.attach_rules
      // setting loads -- never for an existing template (an edit never
      // second-guesses whatever footer is already there).
      attachDisclaimer: false,
    },
  });

  const { fields, replace } = useFieldArray({
    control,
    name: "bodyVariables",
  });

  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const headerRef = useRef<HTMLInputElement | null>(null);

  const bodyText = watch("body");
  const headerText = watch("header");
  const footerText = watch("footer");
  const nameText = watch("name");
  const categoryValue = watch("category");
  const languageValue = watch("language");
  const headerVariableValue = watch("headerVariable");
  const bodyVariablesValue = watch("bodyVariables");
  const attachDisclaimer = watch("attachDisclaimer");

  // Get unique variable numbers from text, in order of appearance
  function getVarNumbers(text: string): number[] {
    const seen = new Set<number>();
    const ordered: number[] = [];
    for (const m of text.matchAll(/\{\{(\d+)\}\}/g)) {
      const n = parseInt(m[1]);
      if (!seen.has(n)) {
        seen.add(n);
        ordered.push(n);
      }
    }
    return ordered;
  }

  // Renumber variables in text to contiguous 1..n, returns [newText, reorderMap]
  function renumberVars(text: string) {
    const matches = Array.from(text.matchAll(/\{\{(\d+)\}\}/g));
    const seen = new Set<number>();
    const ordered: number[] = [];
    for (const m of matches) {
      const n = parseInt(m[1]);
      if (!seen.has(n)) {
        seen.add(n);
        ordered.push(n);
      }
    }
    if (ordered.every((n, i) => n === i + 1)) return { text, ordered };
    const renumber = new Map<number, number>();
    ordered.forEach((old, i) => renumber.set(old, i + 1));
    let result = text;
    for (const [old, _new] of renumber) {
      result = result.replaceAll(`{{${old}}}`, `__VAR_${_new}__`);
    }
    for (let i = 1; i <= renumber.size; i++) {
      result = result.replaceAll(`__VAR_${i}__`, `{{${i}}}`);
    }
    return { text: result, ordered };
  }

  // Insert text at position with spaces on left/right as needed
  function insertAtPos(text: string, pos: number, insertion: string) {
    const before = text.slice(0, pos);
    const after = text.slice(pos);
    const needsSpaceBefore =
      before.length > 0 && !before.endsWith(" ") && !before.endsWith("\n");
    const needsSpaceAfter =
      after.length > 0 && !after.startsWith(" ") && !after.startsWith("\n");
    return (
      before +
      (needsSpaceBefore ? " " : "") +
      insertion +
      (needsSpaceAfter ? " " : "") +
      after
    );
  }

  // Track actual variable numbers found in body text
  const bodyVarNumbers = getVarNumbers(bodyText);

  // Sync bodyVariables field count with unique variables in body text
  useEffect(() => {
    const currentVars = bodyVariablesValue || [];
    if (bodyVarNumbers.length !== currentVars.length) {
      const newFields = Array.from(
        { length: bodyVarNumbers.length },
        (_, i) => ({
          value: currentVars[i]?.value || "",
        }),
      );
      replace(newFields);
    }
  }, [bodyText]);

  // [crm] P4-08: the live short disclaimer for the template's own selected
  // language -- null if none is configured yet for that locale.
  const disclaimerText =
    disclaimers?.find((d) => d.kind === "short" && d.locale === languageValue)
      ?.text ?? null;

  // Defaults the checkbox to the org's own disclaimer.attach_rules.broadcast
  // setting once it loads -- but only once, and never for an existing
  // template (an edit never second-guesses whatever footer is already
  // there), so this can't silently re-check a box the user just unchecked.
  const defaultedAttachDisclaimer = useRef(false);
  useEffect(() => {
    if (existingTemplate || defaultedAttachDisclaimer.current || !settings) {
      return;
    }
    defaultedAttachDisclaimer.current = true;
    const attachRules = settings.find(
      (s) => s.key === "disclaimer.attach_rules",
    )?.value as { broadcast?: boolean } | undefined;
    setValue("attachDisclaimer", attachRules?.broadcast ?? true);
  }, [settings, existingTemplate, setValue]);

  // While checked, the footer always mirrors the live disclaimer for
  // whichever language is currently selected -- switching language updates
  // it too, rather than leaving a stale other-language disclaimer behind.
  useEffect(() => {
    if (attachDisclaimer) {
      setValue("footer", disclaimerText ?? "");
    }
  }, [attachDisclaimer, disclaimerText, setValue]);

  // Build TemplateData from watched form values for preview
  // Renumber for preview so {{N}} indices match example array positions
  const { text: previewBody } = renumberVars(bodyText);
  const previewVars = bodyVarNumbers.map(
    (_, i) => bodyVariablesValue?.[i]?.value || "",
  );

  const previewTemplate: TemplateData = {
    id: existingTemplate?.id || "",
    name: nameText,
    status: existingTemplate?.status || "PENDING",
    category: categoryValue,
    sub_category: "CUSTOM",
    language: languageValue,
    components: [
      ...(headerText
        ? [
            {
              type: "HEADER" as const,
              text: headerText,
              format: "TEXT" as const,
              ...(headerText.includes("{{1}}") && headerVariableValue
                ? {
                    example: { header_text: [headerVariableValue] as [string] },
                  }
                : {}),
            },
          ]
        : []),
      {
        type: "BODY",
        text: previewBody,
        ...(previewVars.length
          ? {
              example: {
                body_text: [previewVars],
              },
            }
          : {}),
      },
      ...(footerText ? [{ type: "FOOTER" as const, text: footerText }] : []),
    ],
  };

  function onSubmit(data: TemplateFormData) {
    // Renumber variables to contiguous 1..n on submit
    const { text: renumberedBody, ordered } = renumberVars(data.body);
    const reorderedVars = ordered.map(
      (_, i) => data.bodyVariables[i]?.value || "",
    );

    const template: TemplateData = {
      id: existingTemplate?.id || "",
      name: data.name,
      status: existingTemplate?.status || "PENDING",
      category: data.category,
      sub_category: "CUSTOM",
      language: data.language,
      components: [
        ...(data.header
          ? [
              {
                type: "HEADER" as const,
                text: data.header,
                format: "TEXT" as const,
                ...(data.header.includes("{{1}}") && data.headerVariable
                  ? {
                      example: {
                        header_text: [data.headerVariable] as [string],
                      },
                    }
                  : {}),
              },
            ]
          : []),
        {
          type: "BODY",
          text: renumberedBody,
          ...(reorderedVars.length
            ? {
                example: {
                  body_text: [reorderedVars],
                },
              }
            : {}),
        },
        ...(data.footer
          ? [{ type: "FOOTER" as const, text: data.footer }]
          : []),
      ],
    };

    const mutation = existingTemplate ? updateMutation : createMutation;
    mutation.mutate(
      { template, organizationAddress },
      {
        onSuccess: () => navigate({ to: "..", hash: (prevHash) => prevHash! }),
      },
    );
  }

  return (
    <>
      <SectionBody>
        {existingTemplate?.status === "REJECTED" &&
          existingTemplate.rejection_reason && (
            <div className="instructions">
              <p className="text-destructive font-medium">
                {t("Rejected by Meta")}: {existingTemplate.rejection_reason}
              </p>
            </div>
          )}

        {/* [crm] P4-07: the category-language hard block (and any other
            create/update failure) -- previously silent, nothing rendered
            either mutation's error at all. */}
        {(createMutation.error ?? updateMutation.error) && (
          <div className="instructions">
            <p className="text-destructive font-medium">
              {(createMutation.error ?? updateMutation.error)?.message}
            </p>
          </div>
        )}

        <form id="template-form" onSubmit={handleSubmit(onSubmit)}>
          {/* Category */}
          <SelectField<TemplateFormData>
            name="category"
            control={control}
            label={t("Category")}
            disabled={!!existingTemplate}
            options={[
              { value: "MARKETING", label: t("Marketing") },
              { value: "UTILITY", label: t("Utility") },
            ]}
          />
          <p className="text-xs text-muted-foreground -mt-[8px]">
            {categoryValue === "MARKETING"
              ? t(
                  "Marketing: offers, new-batch or course announcements, content to re-engage inactive leads. Requires opt-in and must allow unsubscribing.",
                )
              : t(
                  "Utility: confirmations, reminders and notices about something the person already requested (a class, a payment, a procedure). Picking the wrong category can get it rejected by Meta.",
                )}
          </p>

          {/* Language */}
          <SelectField<TemplateFormData>
            name="language"
            control={control}
            label={t("Language")}
            disabled={!!existingTemplate}
            options={[
              { value: "es", label: "Español" },
              { value: "en", label: "English" },
              { value: "hi", label: "हिन्दी" },
              { value: "pt", label: "Português" },
            ]}
          />

          {/* Name */}
          <label>
            <div className="label">{t("Name")}</div>
            <input
              type="text"
              className="text"
              placeholder={t("template_name")}
              disabled={!!existingTemplate}
              {...register("name", {
                required: t("The name is required"),
                onChange: (e: ChangeEvent<HTMLInputElement>) => {
                  e.target.value = e.target.value.replace(/ /g, "_");
                },
              })}
            />
            <FieldError error={errors.name} />
          </label>

          {/* Header */}
          <div className="flex flex-col">
            <label>
              <div className="label">
                {t("Header")} ({t("optional")})
              </div>
              <input
                type="text"
                className="text"
                placeholder={t("Offer for {{1}}")}
                maxLength={60}
                {...register("header", {
                  maxLength: { value: 60, message: t("Maximum 60 characters") },
                })}
                ref={(e) => {
                  register("header").ref(e);
                  headerRef.current = e;
                }}
              />
              <FieldError error={errors.header} />
            </label>

            {!headerText?.includes("{{1}}") && (
              <button
                type="button"
                className="self-end flex items-center gap-[3px] text-primary text-[14px] mt-[6px]"
                onClick={() => {
                  const el = headerRef.current;
                  const current = watch("header");
                  const pos = el?.selectionStart ?? current.length;
                  const newHeader = insertAtPos(current, pos, "{{1}}");
                  setValue("header", newHeader, { shouldDirty: true });
                  const cursorPos =
                    newHeader.indexOf("{{1}}", pos > 0 ? pos - 1 : 0) +
                    "{{1}}".length;
                  requestAnimationFrame(() => {
                    el?.focus();
                    el?.setSelectionRange(cursorPos, cursorPos);
                  });
                }}
              >
                <PlusIcon className="w-[16px] h-[16px]" />
                {t("Add variable")}
              </button>
            )}
          </div>

          {headerText?.includes("{{1}}") && (
            <label>
              <div className="label">
                {t("Header variable")} {"{{1}}"}
              </div>
              <input
                type="text"
                className="text"
                placeholder={t("Example: John, #1234...")}
                {...register("headerVariable", {
                  validate: (value) =>
                    headerText?.includes("{{1}}") && !value
                      ? t("Enter an example for the variable")
                      : true,
                })}
              />
              <FieldError error={errors.headerVariable} />
            </label>
          )}

          {/* Body */}
          <div className="flex flex-col">
            <label>
              <div className="label">{t("Body")}</div>
              <textarea
                className="text"
                rows={4}
                maxLength={1024}
                placeholder={t("Hello {{1}}, your order is ready.")}
                {...register("body", {
                  required: t("The body is required"),
                  maxLength: {
                    value: 1024,
                    message: t("Maximum 1024 characters"),
                  },
                  validate: (value) => {
                    const trimmed = value.trim();
                    if (/^\{\{\d+\}\}/.test(trimmed))
                      return t("The body cannot start with a variable");
                    if (/\{\{\d+\}\}$/.test(trimmed))
                      return t("The body cannot end with a variable");
                    return true;
                  },
                })}
                ref={(e) => {
                  register("body").ref(e);
                  bodyRef.current = e;
                }}
              />
            </label>

            <FieldError error={errors.body} />

            <button
              type="button"
              className="self-end flex items-center gap-[3px] text-primary text-[14px] mt-[6px]"
              onClick={() => {
                const el = bodyRef.current;
                const current = watch("body");
                const nums = getVarNumbers(current);
                const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
                const pos = el?.selectionStart ?? current.length;
                const newBody = insertAtPos(current, pos, `{{${next}}}`);
                setValue("body", newBody, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
                // Restore cursor after the inserted variable
                const cursorPos =
                  newBody.indexOf(`{{${next}}}`, pos > 0 ? pos - 1 : 0) +
                  `{{${next}}}`.length;
                requestAnimationFrame(() => {
                  el?.focus();
                  el?.setSelectionRange(cursorPos, cursorPos);
                });
              }}
            >
              <PlusIcon className="w-[16px] h-[16px]" />
              {t("Add variable")}
            </button>
          </div>

          {/* Body variables */}
          {fields.map((field, idx) => (
            <label key={field.id}>
              <div className="label">{`{{${bodyVarNumbers[idx] ?? idx + 1}}}`}</div>
              <input
                type="text"
                className="text"
                placeholder={t("Example: John, #1234...")}
                {...register(`bodyVariables.${idx}.value`, {
                  validate: (value) =>
                    !value ? t("Enter an example for the variable") : true,
                })}
              />
              <FieldError error={errors.bodyVariables?.[idx]?.value} />
            </label>
          ))}

          {/* Footer */}
          <label>
            <div className="label">
              {t("Footer")} ({t("optional")})
            </div>
            <input
              type="text"
              className="text"
              placeholder={t("Footer text")}
              maxLength={60}
              disabled={attachDisclaimer}
              {...register("footer", {
                maxLength: { value: 60, message: t("Maximum 60 characters") },
              })}
            />
          </label>

          {/* [crm] P4-08: disclaimer injection -- footers can't vary per
              send once a template is approved (Meta template footers are
              static, no merge variables), so this is the one place the
              org's own disclaimer can realistically carry into a broadcast
              at all. Same "live text, not baked in" principle the pack
              template submission path already established (P2-04). */}
          <label className="flex items-center gap-[8px] flex-row">
            <input type="checkbox" {...register("attachDisclaimer")} />
            <span className="text-[14px]">
              {t("Attach disclaimer to footer")}
            </span>
          </label>
          {attachDisclaimer && !disclaimerText && (
            <p className="text-xs text-destructive -mt-[8px]">
              {t(
                "No disclaimer is set for this language yet -- set one under Settings > Disclaimer.",
              )}
            </p>
          )}

          {/* Preview */}
          <label>
            <div className="label">{t("Preview")}</div>
            <div className="py-[12px] bg-chat relative rounded-[7.5px] [&>div>div]:!px-0 [&>div>div>div]:!max-w-[85%]">
              <TemplatePreview editMode template={previewTemplate} />
            </div>
          </label>
        </form>
      </SectionBody>

      <SectionFooter>
        <Button
          type="submit"
          form="template-form"
          invalid={!isValid || !isDirty}
          loading={isPending}
          className="primary"
        >
          {t("Submit for review")}
        </Button>
      </SectionFooter>
    </>
  );
}
