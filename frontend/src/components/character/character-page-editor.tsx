import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { User } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { CharacterResponse } from "@/api/generated";
import { createCharacter, deleteCharacterImage, patchCharacter, uploadCharacterImage } from "@/api/generated";
import {
  getCharacterQueryKey,
  listCampaignTagsOptions,
  listCharactersQueryKey,
} from "@/api/generated/@tanstack/react-query.gen";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TagInput } from "@/components/ui/tag-input";
import { formDraftKey } from "@/lib/form-draft";
import { cn, getErrorMessage } from "@/lib/utils";

type CharacterPageEditorProps =
  | { mode: "create"; campaignSlug: string }
  | { mode: "edit"; campaignSlug: string; character: CharacterResponse };

function toCharacterSlug(name: string): string {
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
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Slug must be lowercase letters, numbers, and hyphens")
    .refine((value) => value !== "new", '"new" is a reserved slug'),
  character_type: z.enum(["pc", "npc"]),
  description: z.string(),
  restricted: z.boolean(),
  audienceUserIds: z.array(z.string()),
  tags: z.array(z.string()),
});

type EditorFormValues = z.infer<typeof editorSchema>;

function createDefaultValues(): EditorFormValues {
  return {
    name: "",
    slug: "",
    character_type: "npc",
    description: "",
    restricted: false,
    audienceUserIds: [],
    tags: [],
  };
}

function editDefaultValues(character: CharacterResponse): EditorFormValues {
  return {
    name: character.name,
    slug: character.slug,
    character_type: character.character_type,
    description: character.description ?? "",
    restricted: character.restricted,
    audienceUserIds: character.audience_user_ids,
    tags: character.tags,
  };
}

export function CharacterPageEditor(props: CharacterPageEditorProps) {
  const entity = props.mode === "edit" ? props.character : null;
  const draftKey = formDraftKey(props.campaignSlug, "character", entity?.slug);
  return (
    <FormDraftGate key={draftKey} draftKey={draftKey} schema={editorSchema} updatedAt={entity?.updated_at ?? null}>
      {(draftProperties) => <CharacterEditorForm {...props} {...draftProperties} />}
    </FormDraftGate>
  );
}

function CharacterEditorForm(props: CharacterPageEditorProps & DraftFormProps<EditorFormValues>) {
  const { draft, draftKey, discardDraft } = props;
  const { campaignSlug, mode } = props;
  const character = mode === "edit" ? props.character : null;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [slugEdited, setSlugEdited] = useState(draft?.slugEdited ?? false);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [imageRemoved, setImageRemoved] = useState(draft?.image === "removed");
  const { requiredUserId, members } = useCampaignAudience(campaignSlug);
  const { data: campaignTags } = useSuspenseQuery(listCampaignTagsOptions({ path: { slug: campaignSlug } }));

  const [baseline] = useState(() => (character ? editDefaultValues(character) : createDefaultValues()));
  const [defaultValues] = useState(() => {
    if (!draft) return baseline;
    return {
      ...draft.values,
      audienceUserIds: restoredAudienceUserIds(
        draft.values.audienceUserIds,
        members,
        character?.audience_user_ids ?? []
      ),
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
    baseUpdatedAt: character?.updated_at ?? null,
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
      form.setValue("slug", toCharacterSlug(nameValue), { shouldValidate: false });
    }
  }, [nameValue, slugEdited, form, mode]);

  const saveMutation = useMutation({
    mutationFn: async (values: EditorFormValues) => {
      const savedCharacter = character
        ? (
            await patchCharacter({
              path: { slug: campaignSlug, character_slug: character.slug },
              body: {
                name: values.name.trim(),
                character_type: values.character_type,
                description: values.description.trim() || null,
                restricted: values.restricted,
                audience_user_ids: audienceUserIdsForSubmit(values, requiredUserId),
                tags: values.tags,
              },
              throwOnError: true,
            })
          ).data
        : (
            await createCharacter({
              path: { slug: campaignSlug },
              body: {
                name: values.name.trim(),
                slug: values.slug.trim(),
                character_type: values.character_type,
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
          await uploadCharacterImage({
            path: { slug: campaignSlug, character_slug: savedCharacter.slug },
            body: { file: pendingImageFile },
            throwOnError: true,
          });
        } else if (imageRemoved) {
          await deleteCharacterImage({
            path: { slug: campaignSlug, character_slug: savedCharacter.slug },
            throwOnError: true,
          });
        }
        return { savedCharacter, imageUploadFailed: false };
      } catch {
        return { savedCharacter, imageUploadFailed: true };
      }
    },
    onSuccess: async ({ savedCharacter, imageUploadFailed }) => {
      clear();
      await queryClient.invalidateQueries({ queryKey: listCharactersQueryKey({ path: { slug: campaignSlug } }) });
      if (character) {
        await queryClient.invalidateQueries({
          queryKey: getCharacterQueryKey({ path: { slug: campaignSlug, character_slug: character.slug } }),
        });
      }
      await router.navigate({
        to: "/campaigns/$slug/characters/$characterSlug",
        params: { slug: campaignSlug, characterSlug: savedCharacter.slug },
        state: imageUploadFailed ? { imageUploadFailed: true } : undefined,
      });
    },
  });

  const isEditing = mode === "edit";

  return (
    <PageContainer className="flex min-h-[calc(100vh-3.5rem)] w-full flex-col">
      {character ? (
        <Link
          to="/campaigns/$slug/characters/$characterSlug"
          params={{ slug: campaignSlug, characterSlug: character.slug }}
          className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to Character
        </Link>
      ) : (
        <Link
          to="/campaigns/$slug/characters"
          params={{ slug: campaignSlug }}
          className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground"
        >
          ← Back to Characters
        </Link>
      )}

      <div className="mb-6">
        <h1 className="text-3xl font-bold">{isEditing ? "Edit Character" : "Create Character"}</h1>
        <FormDraftNotice draft={draft} onDiscard={onDiscard} />
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
          className="flex min-h-0 flex-1 flex-col gap-6"
        >
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-8 md:grid-cols-3">
            <div className="flex min-h-0 flex-col gap-6 md:col-span-2">
              <div
                className={cn("grid grid-cols-1 gap-4 content-start", isEditing ? "md:grid-cols-2" : "md:grid-cols-3")}
              >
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
                <FormField
                  control={form.control}
                  name="character_type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Type</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="pc">PC</SelectItem>
                          <SelectItem value="npc">NPC</SelectItem>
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

            <div className="sticky top-6 space-y-2">
              <Label>Image</Label>
              <Card>
                <CardContent className="pt-6 space-y-4">
                  <EntityImageField
                    imageUrl={imageRemoved ? null : (character?.image_url ?? null)}
                    placeholderIcon={User}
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

          {saveMutation.isError && (
            <p className="text-sm text-destructive">
              {getErrorMessage(saveMutation.error, "Failed to save character.")}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" asChild onClick={onCancel}>
              {character ? (
                <Link
                  to="/campaigns/$slug/characters/$characterSlug"
                  params={{ slug: campaignSlug, characterSlug: character.slug }}
                >
                  Cancel
                </Link>
              ) : (
                <Link to="/campaigns/$slug/characters" params={{ slug: campaignSlug }}>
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
