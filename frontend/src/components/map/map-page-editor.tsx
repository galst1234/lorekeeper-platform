import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Map as MapIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { MapResponse } from "@/api/generated";
import { createMap, deleteMapImage, patchMap, uploadMapImage } from "@/api/generated";
import { getMapQueryKey, listCampaignTagsOptions, listMapsQueryKey } from "@/api/generated/@tanstack/react-query.gen";
import { AudienceField } from "@/components/audience/audience-field";
import { audienceUserIdsForSubmit } from "@/components/audience/audience-submit";
import { useCampaignAudience } from "@/components/audience/use-campaign-audience";
import { type DraftFormProps, FormDraftGate, FormDraftNotice } from "@/components/form-draft/form-draft-gate";
import { restoredAudienceUserIds, useFormDraft } from "@/components/form-draft/use-form-draft";
import { EntityImageField } from "@/components/image/entity-image-field";
import { PageContainer } from "@/components/layout/page-container";
import { MarkdownEditor } from "@/components/markdown/markdown-editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TagInput } from "@/components/ui/tag-input";
import { formDraftKey } from "@/lib/form-draft";
import { cn, getErrorDetail, getErrorMessage } from "@/lib/utils";

type MapPageEditorProps =
  | { mode: "create"; campaignSlug: string }
  | { mode: "edit"; campaignSlug: string; map: MapResponse };

function toMapSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const editorSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  slug: z
    .string()
    .trim()
    .min(1, "Slug is required")
    .max(100, "Slug must be at most 100 characters")
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Slug must be lowercase letters, numbers, and hyphens")
    .refine((value) => value !== "new", '"new" is a reserved slug'),
  description: z.string(),
  restricted: z.boolean(),
  audienceUserIds: z.array(z.string()),
  tags: z.array(z.string()),
});

type EditorFormValues = z.infer<typeof editorSchema>;

function createDefaultValues(): EditorFormValues {
  return { name: "", slug: "", description: "", restricted: false, audienceUserIds: [], tags: [] };
}

function isSlugConflictError(error: unknown): boolean {
  const detail = getErrorDetail(error);
  return detail?.toLowerCase().includes("slug") ?? false;
}

function editDefaultValues(map: MapResponse): EditorFormValues {
  return {
    name: map.name,
    slug: map.slug,
    description: map.description ?? "",
    restricted: map.restricted,
    audienceUserIds: map.audience_user_ids,
    tags: map.tags,
  };
}

export function MapPageEditor(props: MapPageEditorProps) {
  const entity = props.mode === "edit" ? props.map : null;
  const draftKey = formDraftKey(props.campaignSlug, "map", entity?.slug);
  return (
    <FormDraftGate key={draftKey} draftKey={draftKey} schema={editorSchema} updatedAt={entity?.updated_at ?? null}>
      {(draftProperties) => <MapEditorForm {...props} {...draftProperties} />}
    </FormDraftGate>
  );
}

function MapEditorForm(props: MapPageEditorProps & DraftFormProps<EditorFormValues>) {
  const { draft, draftKey, discardDraft } = props;
  const { campaignSlug, mode } = props;
  const map = mode === "edit" ? props.map : null;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [slugEdited, setSlugEdited] = useState(draft?.slugEdited ?? false);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [imageRemoved, setImageRemoved] = useState(draft?.image === "removed");
  const { requiredUserId, members } = useCampaignAudience(campaignSlug);
  const { data: campaignTags } = useSuspenseQuery(listCampaignTagsOptions({ path: { slug: campaignSlug } }));

  const [baseline] = useState(() => (map ? editDefaultValues(map) : createDefaultValues()));
  const [defaultValues] = useState(() => {
    if (!draft) return baseline;
    return {
      ...draft.values,
      audienceUserIds: restoredAudienceUserIds(draft.values.audienceUserIds, members, map?.audience_user_ids ?? []),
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
    baseUpdatedAt: map?.updated_at ?? null,
    slugEdited,
    image: pendingImageFile
      ? "selected"
      : imageRemoved
        ? "removed"
        : draft?.image === "selected"
          ? "selected"
          : "unchanged",
  });
  const onDiscard = () => {
    clear();
    discardDraft();
  };

  const nameValue = form.watch("name");

  useEffect(() => {
    if (mode === "create" && !slugEdited) {
      form.setValue("slug", toMapSlug(nameValue), { shouldValidate: false });
    }
  }, [nameValue, slugEdited, form, mode]);

  const saveMutation = useMutation({
    mutationFn: async (values: EditorFormValues) => {
      const savedMap = map
        ? (
            await patchMap({
              path: { slug: campaignSlug, map_slug: map.slug },
              body: {
                name: values.name.trim(),
                description: values.description.trim() || null,
                restricted: values.restricted,
                audience_user_ids: audienceUserIdsForSubmit(values, requiredUserId),
                tags: values.tags,
              },
              throwOnError: true,
            })
          ).data
        : (
            await createMap({
              path: { slug: campaignSlug },
              body: {
                name: values.name.trim(),
                slug: values.slug.trim(),
                description: values.description.trim() || undefined,
                restricted: values.restricted,
                audience_user_ids: audienceUserIdsForSubmit(values, requiredUserId),
                tags: values.tags,
              },
              throwOnError: true,
            })
          ).data;

      try {
        if (pendingImageFile) {
          await uploadMapImage({
            path: { slug: campaignSlug, map_slug: savedMap.slug },
            body: { file: pendingImageFile },
            throwOnError: true,
          });
        } else if (imageRemoved) {
          await deleteMapImage({
            path: { slug: campaignSlug, map_slug: savedMap.slug },
            throwOnError: true,
          });
        }
        return { savedMap, imageUploadFailed: false };
      } catch {
        return { savedMap, imageUploadFailed: true };
      }
    },
    onSuccess: async ({ savedMap, imageUploadFailed }) => {
      clear();
      await queryClient.invalidateQueries({
        queryKey: listMapsQueryKey({ path: { slug: campaignSlug } }),
      });
      if (map) {
        await queryClient.invalidateQueries({
          queryKey: getMapQueryKey({
            path: { slug: campaignSlug, map_slug: map.slug },
          }),
        });
      }
      await router.navigate({
        to: "/campaigns/$slug/maps/$mapSlug",
        params: { slug: campaignSlug, mapSlug: savedMap.slug },
        state: imageUploadFailed ? { imageUploadFailed: true } : undefined,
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
      {map ? (
        <Link
          to="/campaigns/$slug/maps/$mapSlug"
          params={{ slug: campaignSlug, mapSlug: map.slug }}
          className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to Map
        </Link>
      ) : (
        <Link
          to="/campaigns/$slug/maps"
          params={{ slug: campaignSlug }}
          className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to Maps
        </Link>
      )}

      <div className="mb-6">
        <h1 className="text-3xl font-bold">{isEditing ? "Edit Map" : "Create Map"}</h1>
        <FormDraftNotice draft={draft} onDiscard={onDiscard} />
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
          className="flex min-h-0 flex-1 flex-col gap-6"
        >
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-8 md:grid-cols-3">
            <div className="flex min-h-0 flex-col gap-6 md:col-span-2">
              <div className={cn("grid grid-cols-1 gap-4 content-start", !isEditing && "md:grid-cols-2")}>
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Name</FormLabel>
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

            <div className="sticky top-6 space-y-2">
              <Label>Image</Label>
              <Card>
                <CardContent className="pt-6 space-y-4">
                  <EntityImageField
                    imageUrl={imageRemoved ? null : (map?.image_url ?? null)}
                    placeholderIcon={MapIcon}
                    onFileSelected={(file) => {
                      setPendingImageFile(file);
                      setImageRemoved(false);
                    }}
                    onRemove={() => {
                      setPendingImageFile(null);
                      setImageRemoved(true);
                    }}
                  />
                </CardContent>
              </Card>
            </div>
          </div>

          {saveMutation.isError && !form.formState.errors.slug && (
            <p className="text-sm text-destructive">{getErrorMessage(saveMutation.error, "Failed to save map.")}</p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" asChild onClick={onCancel}>
              {map ? (
                <Link to="/campaigns/$slug/maps/$mapSlug" params={{ slug: campaignSlug, mapSlug: map.slug }}>
                  Cancel
                </Link>
              ) : (
                <Link to="/campaigns/$slug/maps" params={{ slug: campaignSlug }}>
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
