import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { calendarEntriesQueryKey, calendarQueryOptions } from "@/api/calendar";
import type { ChronicleEntryDetailResponse } from "@/api/generated";
import { createChronicleEntry, patchChronicleEntry } from "@/api/generated";
import {
  getChronicleEntryQueryKey,
  listCampaignTagsOptions,
  listChronicleEntriesQueryKey,
} from "@/api/generated/@tanstack/react-query.gen";
import { AudienceField } from "@/components/audience/audience-field";
import { audienceUserIdsForSubmit } from "@/components/audience/audience-submit";
import { useCampaignAudience } from "@/components/audience/use-campaign-audience";
import { CalendarLoadError } from "@/components/calendar/calendar-load-error";
import { ChronicleInWorldDateFields } from "@/components/chronicle/chronicle-in-world-date-fields";
import { type DraftFormProps, FormDraftGate, FormDraftNotice } from "@/components/form-draft/form-draft-gate";
import { restoredAudienceUserIds, useFormDraft } from "@/components/form-draft/use-form-draft";
import { PageContainer } from "@/components/layout/page-container";
import { MarkdownEditor } from "@/components/markdown/markdown-editor";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { TagInput } from "@/components/ui/tag-input";
import { datetimeLocalToIso, toDatetimeLocalValue } from "@/lib/datetime";
import { formDraftKey } from "@/lib/form-draft";
import { getErrorMessage } from "@/lib/utils";

type ChronicleEntryPageEditorProps =
  | {
      mode: "create";
      campaignSlug: string;
    }
  | {
      mode: "edit";
      campaignSlug: string;
      entry: ChronicleEntryDetailResponse;
    };

function toEntrySlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const editorSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required"),
    slug: z
      .string()
      .trim()
      .min(1, "Slug is required")
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Slug must be lowercase letters, numbers, and hyphens")
      .refine((value) => value !== "new", '"new" is a reserved slug'),
    occurredAt: z.string().min(1, "Session date is required"),
    body: z.string(),
    restricted: z.boolean(),
    audienceUserIds: z.array(z.string()),
    tags: z.array(z.string()),
    startDay: z.number().int().nullable(),
    endDay: z.number().int().nullable(),
    advanceCurrentDate: z.boolean(),
  })
  .refine((values) => values.startDay === null || values.endDay === null || values.endDay >= values.startDay, {
    path: ["endDay"],
    message: "End date must not be before start date",
  });

export type EditorFormValues = z.infer<typeof editorSchema>;

function createDefaultValues(): EditorFormValues {
  return {
    title: "",
    slug: "",
    occurredAt: toDatetimeLocalValue(new Date()),
    body: "",
    restricted: false,
    audienceUserIds: [],
    tags: [],
    startDay: null,
    endDay: null,
    advanceCurrentDate: false,
  };
}

function editDefaultValues(entry: ChronicleEntryDetailResponse): EditorFormValues {
  return {
    title: entry.title,
    slug: entry.slug,
    occurredAt: toDatetimeLocalValue(new Date(entry.occurred_at)),
    body: entry.body ?? "",
    restricted: entry.restricted,
    audienceUserIds: entry.audience_user_ids,
    tags: entry.tags,
    startDay: entry.in_world_date?.start_day ?? null,
    endDay:
      entry.in_world_date && entry.in_world_date.end_day !== entry.in_world_date.start_day
        ? entry.in_world_date.end_day
        : null,
    advanceCurrentDate: false,
  };
}

export function ChronicleEntryPageEditor(props: ChronicleEntryPageEditorProps) {
  const entity = props.mode === "edit" ? props.entry : null;
  const draftKey = formDraftKey(props.campaignSlug, "chronicle", entity?.slug);
  return (
    <FormDraftGate key={draftKey} draftKey={draftKey} schema={editorSchema} updatedAt={entity?.updated_at ?? null}>
      {(draftProperties) => <ChronicleEntryEditorForm {...props} {...draftProperties} />}
    </FormDraftGate>
  );
}

function ChronicleEntryEditorForm(props: ChronicleEntryPageEditorProps & DraftFormProps<EditorFormValues>) {
  const { draft, draftKey, discardDraft } = props;
  const { campaignSlug, mode } = props;
  const entry = mode === "edit" ? props.entry : null;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [slugEdited, setSlugEdited] = useState(draft?.slugEdited ?? false);
  const { requiredUserId, members } = useCampaignAudience(campaignSlug);
  const { data: campaignTags } = useSuspenseQuery(listCampaignTagsOptions({ path: { slug: campaignSlug } }));
  const {
    data: calendar,
    isError: calendarError,
    refetch: refetchCalendar,
    isFetching: calendarFetching,
  } = useQuery(calendarQueryOptions(campaignSlug));
  const pickerErrors = useRef<{ startDay: string | null; endDay: string | null }>({ startDay: null, endDay: null });

  const [baseline] = useState(() => (entry ? editDefaultValues(entry) : createDefaultValues()));
  const [defaultValues] = useState(() => {
    if (!draft) return baseline;
    return {
      ...draft.values,
      audienceUserIds: restoredAudienceUserIds(draft.values.audienceUserIds, members, entry?.audience_user_ids ?? []),
    };
  });

  const form = useForm<EditorFormValues>({
    resolver: async (values, context, options) => {
      const result = await zodResolver(editorSchema)(values, context, options);
      if (!calendar || values.startDay === null) return result;
      const errors = { ...result.errors };
      if (pickerErrors.current.startDay) errors.startDay = { type: "picker", message: pickerErrors.current.startDay };
      if (values.endDay !== null && pickerErrors.current.endDay)
        errors.endDay = { type: "picker", message: pickerErrors.current.endDay };
      if (Object.keys(errors).length > 0) return { values: {}, errors };
      return result;
    },
    defaultValues,
  });

  const titleValue = form.watch("title");
  const startDay = form.watch("startDay");
  const endDay = form.watch("endDay");
  const effectiveEndDay = endDay ?? startDay;
  const canAdvance = Boolean(
    calendar && startDay !== null && effectiveEndDay !== null && effectiveEndDay > calendar.current_day
  );

  const { clear, onCancel } = useFormDraft({
    form,
    draftKey,
    baseline,
    baseUpdatedAt: entry?.updated_at ?? null,
    slugEdited,
    canAdvance: calendar ? canAdvance : (draft?.canAdvance ?? false),
  });
  const onDiscard = () => {
    clear();
    discardDraft();
  };

  const restoredAdvance = useRef<{ startDay: number | null; endDay: number | null; value: boolean } | null>(
    draft
      ? {
          startDay: draft.values.startDay,
          endDay: draft.values.endDay,
          value: draft.canAdvance ? draft.values.advanceCurrentDate : true,
        }
      : null
  );
  const previousCanAdvance = useRef<boolean | null>(null);

  useEffect(() => {
    const restored = restoredAdvance.current;
    if (restored && (startDay !== restored.startDay || endDay !== restored.endDay)) restoredAdvance.current = null;
    if (!calendar || previousCanAdvance.current === canAdvance) return;
    previousCanAdvance.current = canAdvance;
    if (canAdvance && restoredAdvance.current) {
      form.setValue("advanceCurrentDate", restoredAdvance.current.value);
      restoredAdvance.current = null;
    } else {
      form.setValue("advanceCurrentDate", canAdvance);
    }
  }, [calendar, canAdvance, startDay, endDay, form]);

  const onPickerValidation = useCallback(
    (fieldName: "startDay" | "endDay", message: string | null) => {
      pickerErrors.current[fieldName] = message;
      if (message) form.setError(fieldName, { type: "picker", message });
      else if (form.getFieldState(fieldName).error?.type === "picker") form.clearErrors(fieldName);
    },
    [form]
  );

  useEffect(() => {
    if (mode === "create" && !slugEdited) {
      form.setValue("slug", toEntrySlug(titleValue), { shouldValidate: false });
    }
  }, [titleValue, slugEdited, form, mode]);

  const saveMutation = useMutation({
    mutationFn: async (values: EditorFormValues) => {
      let inWorldDate: { start_day: number; end_day: number } | null | undefined;
      if (calendar || !entry) {
        inWorldDate =
          values.startDay === null
            ? null
            : {
                start_day: values.startDay,
                end_day: values.endDay ?? values.startDay,
              };
      }
      const advanceCurrentDate = Boolean(
        calendar && inWorldDate && inWorldDate.end_day > calendar.current_day && values.advanceCurrentDate
      );
      if (entry) {
        const { data } = await patchChronicleEntry({
          path: { slug: campaignSlug, entry_slug: entry.slug },
          body: {
            title: values.title.trim(),
            occurred_at: datetimeLocalToIso(values.occurredAt),
            body: values.body.trim() || null,
            restricted: values.restricted,
            audience_user_ids: audienceUserIdsForSubmit(values, requiredUserId),
            tags: values.tags,
            in_world_date: inWorldDate,
            advance_current_date: advanceCurrentDate,
          },
          throwOnError: true,
        });
        return { savedEntry: data, advanceCurrentDate };
      }

      const { data } = await createChronicleEntry({
        path: { slug: campaignSlug },
        body: {
          title: values.title.trim(),
          slug: values.slug.trim(),
          occurred_at: datetimeLocalToIso(values.occurredAt),
          body: values.body.trim() || undefined,
          restricted: values.restricted,
          audience_user_ids: audienceUserIdsForSubmit(values, requiredUserId),
          tags: values.tags,
          in_world_date: inWorldDate,
          advance_current_date: advanceCurrentDate,
        },
        throwOnError: true,
      });
      return { savedEntry: data, advanceCurrentDate };
    },
    onSuccess: async ({ savedEntry, advanceCurrentDate }) => {
      clear();
      await queryClient.invalidateQueries({ queryKey: calendarEntriesQueryKey(campaignSlug) });
      if (advanceCurrentDate) {
        await queryClient.invalidateQueries(calendarQueryOptions(campaignSlug));
      }
      await queryClient.invalidateQueries({ queryKey: listChronicleEntriesQueryKey({ path: { slug: campaignSlug } }) });
      if (entry) {
        await queryClient.invalidateQueries({
          queryKey: getChronicleEntryQueryKey({ path: { slug: campaignSlug, entry_slug: entry.slug } }),
        });
      }
      await router.navigate({
        to: "/campaigns/$slug/chronicle/$entrySlug",
        params: { slug: campaignSlug, entrySlug: savedEntry.slug },
      });
    },
  });

  const isEditing = mode === "edit";
  let saveLabel = isEditing ? "Save" : "Create";
  if (saveMutation.isPending) saveLabel = "Saving...";

  return (
    <PageContainer className="flex min-h-[calc(100vh-3.5rem)] w-full flex-col">
      {entry ? (
        <Link
          to="/campaigns/$slug/chronicle/$entrySlug"
          params={{ slug: campaignSlug, entrySlug: entry.slug }}
          className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to Entry
        </Link>
      ) : (
        <Link
          to="/campaigns/$slug/chronicle"
          params={{ slug: campaignSlug }}
          className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to Chronicle
        </Link>
      )}

      <div className="mb-6">
        <h1 className="text-3xl font-bold">{isEditing ? "Edit Chronicle Entry" : "Create Chronicle Entry"}</h1>
        <FormDraftNotice draft={draft} onDiscard={onDiscard} />
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
          className="flex min-h-0 flex-1 flex-col gap-6"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Title</FormLabel>
                  <FormControl>
                    <Input {...field} autoFocus />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="occurredAt"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Session date and time</FormLabel>
                  <FormControl>
                    <DateTimePicker {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField
              control={form.control}
              name="tags"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tags</FormLabel>
                  <FormControl>
                    <TagInput
                      value={field.value}
                      onChange={field.onChange}
                      suggestions={campaignTags.tags}
                      placeholder="Add a tag…"
                      aria-label="Tags"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <AudienceField campaignSlug={campaignSlug} />
          </div>

          {!isEditing && (
            <FormField
              control={form.control}
              name="slug"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Slug</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      onChange={(event) => {
                        setSlugEdited(true);
                        field.onChange(event);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {calendarError && <CalendarLoadError retry={refetchCalendar} isRetrying={calendarFetching} />}
          {calendar && (
            <ChronicleInWorldDateFields
              form={form}
              calendar={calendar}
              canAdvance={canAdvance}
              onValidation={onPickerValidation}
            />
          )}

          <FormField
            control={form.control}
            name="body"
            render={({ field }) => (
              <FormItem className="flex min-h-0 flex-1 flex-col gap-2 space-y-0">
                <FormLabel>Content</FormLabel>
                <FormControl>
                  <MarkdownEditor
                    value={field.value}
                    onChange={field.onChange}
                    campaignSlug={campaignSlug}
                    className="flex min-h-0 flex-1 flex-col"
                    textareaClassName="min-h-[16rem] flex-1 leading-7"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {saveMutation.isError && (
            <p className="text-sm text-destructive">{getErrorMessage(saveMutation.error, "Failed to save entry.")}</p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" asChild onClick={onCancel}>
              {entry ? (
                <Link to="/campaigns/$slug/chronicle/$entrySlug" params={{ slug: campaignSlug, entrySlug: entry.slug }}>
                  Cancel
                </Link>
              ) : (
                <Link to="/campaigns/$slug/chronicle" params={{ slug: campaignSlug }}>
                  Cancel
                </Link>
              )}
            </Button>
            <Button type="submit" variant="create" disabled={saveMutation.isPending}>
              {saveLabel}
            </Button>
          </div>
        </form>
      </Form>
    </PageContainer>
  );
}
