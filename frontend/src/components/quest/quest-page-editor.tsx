import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { QuestResponse } from "@/api/generated";
import { createQuest, patchQuest } from "@/api/generated";
import {
  getQuestQueryKey,
  listCampaignTagsOptions,
  listQuestGroupsOptions,
  listQuestGroupsQueryKey,
  listQuestsQueryKey,
} from "@/api/generated/@tanstack/react-query.gen";
import { AudienceField } from "@/components/audience/audience-field";
import { audienceUserIdsForSubmit } from "@/components/audience/audience-submit";
import { useCampaignAudience } from "@/components/audience/use-campaign-audience";
import { type DraftFormProps, FormDraftGate, FormDraftNotice } from "@/components/form-draft/form-draft-gate";
import { restoredAudienceUserIds, useFormDraft } from "@/components/form-draft/use-form-draft";
import { PageContainer } from "@/components/layout/page-container";
import { MarkdownEditor } from "@/components/markdown/markdown-editor";
import { questGroupOptions } from "@/components/quest/quest-list";
import { QUEST_STATUSES, QuestStatusLabel } from "@/components/quest/quest-status";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TagInput } from "@/components/ui/tag-input";
import { formDraftKey } from "@/lib/form-draft";
import { cn, getErrorDetail, getErrorMessage } from "@/lib/utils";

type QuestPageEditorProps =
  | { mode: "create"; campaignSlug: string }
  | { mode: "edit"; campaignSlug: string; quest: QuestResponse };

function toQuestSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const editorSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  slug: z
    .string()
    .trim()
    .min(1, "Slug is required")
    .max(100, "Slug must be at most 100 characters")
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Slug must be lowercase letters, numbers, and hyphens")
    .refine((value) => value !== "new", '"new" is a reserved slug'),
  description: z.string(),
  status: z.enum(QUEST_STATUSES),
  group_id: z.string().nullable(),
  restricted: z.boolean(),
  audienceUserIds: z.array(z.string()),
  tags: z.array(z.string()),
});

type EditorFormValues = z.infer<typeof editorSchema>;

function createDefaultValues(): EditorFormValues {
  return {
    status: "active",
    group_id: null,
    title: "",
    slug: "",
    description: "",
    restricted: false,
    audienceUserIds: [],
    tags: [],
  };
}

function isSlugConflictError(error: unknown): boolean {
  const detail = getErrorDetail(error);
  return detail?.toLowerCase().includes("slug") ?? false;
}

function editDefaultValues(quest: QuestResponse): EditorFormValues {
  return {
    title: quest.title,
    status: quest.status,
    group_id: quest.group_id,
    slug: quest.slug,
    description: quest.description ?? "",
    restricted: quest.restricted,
    audienceUserIds: quest.audience_user_ids,
    tags: quest.tags,
  };
}

export function QuestPageEditor(props: QuestPageEditorProps) {
  const entity = props.mode === "edit" ? props.quest : null;
  const draftKey = formDraftKey(props.campaignSlug, "quest", entity?.slug);
  return (
    <FormDraftGate key={draftKey} draftKey={draftKey} schema={editorSchema} updatedAt={entity?.updated_at ?? null}>
      {(draftProperties) => <QuestEditorForm {...props} {...draftProperties} />}
    </FormDraftGate>
  );
}

function QuestEditorForm(props: QuestPageEditorProps & DraftFormProps<EditorFormValues>) {
  const { draft, draftKey, discardDraft } = props;
  const { campaignSlug, mode } = props;
  const quest = mode === "edit" ? props.quest : null;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [slugEdited, setSlugEdited] = useState(draft?.slugEdited ?? false);
  const { requiredUserId, members } = useCampaignAudience(campaignSlug);
  const { data: campaignTags } = useSuspenseQuery(listCampaignTagsOptions({ path: { slug: campaignSlug } }));
  const { data: questGroups } = useSuspenseQuery(listQuestGroupsOptions({ path: { slug: campaignSlug } }));

  const [baseline] = useState(() => (quest ? editDefaultValues(quest) : createDefaultValues()));
  const [defaultValues] = useState(() => {
    if (!draft) return baseline;
    return {
      ...draft.values,
      audienceUserIds: restoredAudienceUserIds(draft.values.audienceUserIds, members, quest?.audience_user_ids ?? []),
      group_id: questGroups.groups.some((group) => group.id === draft.values.group_id) ? draft.values.group_id : null,
    };
  });

  const form = useForm<EditorFormValues>({
    resolver: zodResolver(editorSchema),
    defaultValues,
  });

  const { clear, onCancel } = useFormDraft({
    form,
    draftKey,
    baseline,
    baseUpdatedAt: quest?.updated_at ?? null,
    slugEdited,
  });
  const onDiscard = () => {
    clear();
    discardDraft();
  };

  const titleValue = form.watch("title");

  useEffect(() => {
    if (mode === "create" && !slugEdited) {
      form.setValue("slug", toQuestSlug(titleValue), { shouldValidate: false });
    }
  }, [titleValue, slugEdited, form, mode]);

  const saveMutation = useMutation({
    mutationFn: async (values: EditorFormValues) => {
      const savedQuest = quest
        ? (
            await patchQuest({
              path: { slug: campaignSlug, quest_slug: quest.slug },
              body: {
                title: values.title.trim(),
                status: values.status,
                group_id: values.group_id,
                description: values.description.trim() || null,
                restricted: values.restricted,
                audience_user_ids: audienceUserIdsForSubmit(values, requiredUserId),
                tags: values.tags,
              },
              throwOnError: true,
            })
          ).data
        : (
            await createQuest({
              path: { slug: campaignSlug },
              body: {
                title: values.title.trim(),
                status: values.status,
                group_id: values.group_id,
                slug: values.slug.trim(),
                description: values.description.trim() || undefined,
                restricted: values.restricted,
                audience_user_ids: audienceUserIdsForSubmit(values, requiredUserId),
                tags: values.tags,
              },
              throwOnError: true,
            })
          ).data;

      return savedQuest;
    },
    onSuccess: async (savedQuest) => {
      clear();
      await queryClient.invalidateQueries({ queryKey: listQuestGroupsQueryKey({ path: { slug: campaignSlug } }) });
      await queryClient.invalidateQueries({
        queryKey: listQuestsQueryKey({ path: { slug: campaignSlug } }),
      });
      if (quest) {
        await queryClient.invalidateQueries({
          queryKey: getQuestQueryKey({
            path: { slug: campaignSlug, quest_slug: quest.slug },
          }),
        });
      }
      await router.navigate({
        to: "/campaigns/$slug/quests/$questSlug",
        params: { slug: campaignSlug, questSlug: savedQuest.slug },
      });
    },
    onError: (error) => {
      if (mode === "create" && isSlugConflictError(error)) {
        form.setError("slug", {
          message: getErrorDetail(error) ?? "This slug is already in use",
        });
      }
    },
  });

  const isEditing = mode === "edit";

  return (
    <PageContainer className="flex min-h-[calc(100vh-3.5rem)] w-full flex-col">
      {quest ? (
        <Link
          to="/campaigns/$slug/quests/$questSlug"
          params={{ slug: campaignSlug, questSlug: quest.slug }}
          className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to Quest
        </Link>
      ) : (
        <Link
          to="/campaigns/$slug/quests"
          params={{ slug: campaignSlug }}
          className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to Quests
        </Link>
      )}

      <div className="mb-6">
        <h1 className="text-3xl font-bold">{isEditing ? "Edit Quest" : "Create Quest"}</h1>
        <FormDraftNotice draft={draft} onDiscard={onDiscard} />
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
          className="flex min-h-0 flex-1 flex-col gap-6"
        >
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-8">
            <div className="flex min-h-0 flex-col gap-6">
              <div className={cn("grid grid-cols-1 gap-4 content-start", !isEditing && "md:grid-cols-2")}>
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
              </div>

              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Status</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {QUEST_STATUSES.map((status) => (
                          <SelectItem key={status} value={status}>
                            <QuestStatusLabel status={status} />
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="group_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Group</FormLabel>
                      <Select
                        value={field.value ?? "ungrouped"}
                        onValueChange={(value) => field.onChange(value === "ungrouped" ? null : value)}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="ungrouped">Ungrouped</SelectItem>
                          {questGroupOptions(questGroups.groups).map((group) => (
                            <SelectItem key={group.id} value={group.id}>
                              {group.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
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

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem className="flex min-h-0 flex-1 flex-col gap-2 space-y-0">
                    <FormLabel>Description</FormLabel>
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
            </div>
          </div>

          {saveMutation.isError && !form.formState.errors.slug && (
            <p className="text-sm text-destructive">{getErrorMessage(saveMutation.error, "Failed to save quest.")}</p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" asChild onClick={onCancel}>
              {quest ? (
                <Link to="/campaigns/$slug/quests/$questSlug" params={{ slug: campaignSlug, questSlug: quest.slug }}>
                  Cancel
                </Link>
              ) : (
                <Link to="/campaigns/$slug/quests" params={{ slug: campaignSlug }}>
                  Cancel
                </Link>
              )}
            </Button>
            <Button type="submit" variant="create" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : isEditing ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Form>
    </PageContainer>
  );
}
