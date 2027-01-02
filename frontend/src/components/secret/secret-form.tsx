import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { createSecret, patchSecret, type SecretResponse } from "@/api/generated";
import { AudienceField } from "@/components/audience/audience-field";
import { audienceUserIdsForSubmit } from "@/components/audience/audience-submit";
import { useCampaignAudience } from "@/components/audience/use-campaign-audience";
import { ENTITY_KINDS } from "@/components/markdown/entity-registry";
import { MarkdownEditor } from "@/components/markdown/markdown-editor";
import type { SecretsSectionProps } from "@/components/secret/secrets-section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/utils";

const secretSchema = z.object({
  title: z.string(),
  content: z.string().refine((content) => content.trim().length > 0, "Content is required"),
  restricted: z.boolean(),
  audienceUserIds: z.array(z.string()),
});

type SecretFormValues = z.infer<typeof secretSchema>;

export function SecretForm({
  campaignSlug,
  entityType,
  entity,
  secret,
  onClose,
  onSaved,
}: SecretsSectionProps & {
  secret: SecretResponse | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { requiredUserId } = useCampaignAudience(campaignSlug);
  const [discardOpen, setDiscardOpen] = useState(false);
  const form = useForm<SecretFormValues>({
    resolver: zodResolver(secretSchema),
    defaultValues: {
      title: secret?.title ?? "",
      content: secret?.content ?? "",
      restricted: secret?.restricted ?? true,
      audienceUserIds: secret?.audience_user_ids ?? [],
    },
  });
  const saveMutation = useMutation({
    mutationFn: async (values: SecretFormValues) => {
      const path = { slug: campaignSlug, entity_type: entityType, entity_slug: entity.slug };
      const body = {
        title: values.title.trim() || null,
        content: values.content,
        restricted: values.restricted,
        audience_user_ids: audienceUserIdsForSubmit(values, requiredUserId),
      };
      if (secret) {
        await patchSecret({ path: { ...path, secret_id: secret.id }, body, throwOnError: true });
      } else {
        await createSecret({ path, body, throwOnError: true });
      }
    },
    onSuccess: () => {
      form.reset(form.getValues());
      onSaved();
    },
  });
  const hasUnsavedChanges = form.formState.isDirty && !saveMutation.isPending;
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => hasUnsavedChanges && current.pathname !== next.pathname,
    enableBeforeUnload: hasUnsavedChanges,
    withResolver: true,
  });
  function closeDiscard() {
    setDiscardOpen(false);
    blocker.reset?.();
  }

  return (
    <div className="rounded-md border border-border p-4">
      <h3 className="mb-4 font-semibold">{secret ? "Edit secret" : "Add secret"}</h3>
      <Form {...form}>
        <form className="space-y-4" onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}>
          <fieldset disabled={saveMutation.isPending} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Title (optional)</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="content"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Content</FormLabel>
                  <FormControl>
                    <MarkdownEditor {...field} campaignSlug={campaignSlug} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <AudienceField
              campaignSlug={campaignSlug}
              everyoneLabel={entity.restricted ? "Everyone who can see this page" : "Everyone"}
              entityAudience={
                entity.restricted
                  ? {
                      audienceUserIds: entity.audience_user_ids,
                      kind:
                        ENTITY_KINDS.find((kind) => kind.type === entityType)?.singularLabel.toLowerCase() ??
                        entityType,
                    }
                  : undefined
              }
            />
          </fieldset>
          {saveMutation.isError && (
            <p role="alert" className="text-sm text-destructive">
              {getErrorMessage(saveMutation.error, "Could not save secret. Please try again.")}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={saveMutation.isPending}
              onClick={() => (hasUnsavedChanges ? setDiscardOpen(true) : onClose())}
            >
              Cancel
            </Button>
          </div>
        </form>
      </Form>
      <Dialog
        open={discardOpen || blocker.status === "blocked"}
        onOpenChange={(open) => {
          if (!open) closeDiscard();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard changes?</DialogTitle>
            <DialogDescription>Your unsaved changes will be lost.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={closeDiscard}>
              Keep editing
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                form.reset(form.getValues());
                if (blocker.status === "blocked") blocker.proceed();
                else onClose();
              }}
            >
              Discard
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
