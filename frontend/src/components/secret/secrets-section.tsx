import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { SecretResponse } from "@/api/generated";
import {
  deleteSecretMutation,
  getMeOptions,
  listMembersOptions,
  listSecretsOptions,
  listSecretsQueryKey,
} from "@/api/generated/@tanstack/react-query.gen";
import { audiencePlayerNames, secretAudienceLabel } from "@/components/audience/audience-label";
import type { EntityDirectiveType } from "@/components/markdown/entity-registry";
import { MarkdownContent } from "@/components/markdown/markdown-content";
import { SecretForm } from "@/components/secret/secret-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getErrorMessage } from "@/lib/utils";

export interface SecretsSectionProps {
  campaignSlug: string;
  entityType: EntityDirectiveType;
  entity: { slug: string; restricted: boolean; audience_user_ids: string[] };
  readOnly?: boolean;
}

export function SecretsSection({ campaignSlug, entityType, entity, readOnly = false }: SecretsSectionProps) {
  const path = { slug: campaignSlug, entity_type: entityType, entity_slug: entity.slug };
  const queryClient = useQueryClient();
  const secrets = useQuery({ ...listSecretsOptions({ path }), throwOnError: false });
  const members = useQuery({ ...listMembersOptions({ path: { slug: campaignSlug } }), throwOnError: false });
  const currentUser = useQuery({ ...getMeOptions(), throwOnError: false });
  const [editor, setEditor] = useState<{ secret: SecretResponse | null } | null>(null);
  const [secretToDelete, setSecretToDelete] = useState<SecretResponse | null>(null);
  const audienceReady = Boolean(members.data && currentUser.data);

  function invalidateSecrets() {
    void queryClient.invalidateQueries({ queryKey: listSecretsQueryKey({ path }) });
  }
  const deleteMutation = useMutation({
    ...deleteSecretMutation(),
    onSuccess: () => {
      setSecretToDelete(null);
      invalidateSecrets();
    },
  });

  if (readOnly && secrets.isSuccess && secrets.data.length === 0) return null;

  const displayedSecrets = [...(secrets.data ?? [])];
  if (editor?.secret && !displayedSecrets.some((secret) => secret.id === editor.secret?.id)) {
    displayedSecrets.push(editor.secret);
  }
  const form = editor && (
    <SecretForm
      campaignSlug={campaignSlug}
      entityType={entityType}
      entity={entity}
      secret={editor.secret}
      onClose={() => setEditor(null)}
      onSaved={() => {
        setEditor(null);
        invalidateSecrets();
      }}
    />
  );

  return (
    <section className="mt-8 space-y-4" aria-label="Secrets">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Secrets</h2>
        {!readOnly && !editor && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!audienceReady || deleteMutation.isPending}
            onClick={() => setEditor({ secret: null })}
          >
            <Plus className="h-4 w-4" />
            Add secret
          </Button>
        )}
      </div>
      {secrets.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading secrets…
        </p>
      )}
      {secrets.isError && (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-destructive">Could not load secrets.</p>
          <Button variant="outline" size="sm" disabled={secrets.isFetching} onClick={() => void secrets.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {(members.isError || currentUser.isError) && (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-muted-foreground">Unable to load the audience.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void members.refetch();
              void currentUser.refetch();
            }}
          >
            Retry audience
          </Button>
        </div>
      )}
      {!readOnly && secrets.isSuccess && !secrets.data.length && !editor && (
        <p className="text-muted-foreground">No secrets yet.</p>
      )}
      {editor && !editor.secret && form}
      {displayedSecrets.map((secret) =>
        editor?.secret?.id === secret.id ? (
          <div key={secret.id}>{form}</div>
        ) : (
          <article key={secret.id} className="space-y-3 rounded-md border border-border p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                {secret.title && <h3 className="font-semibold">{secret.title}</h3>}
                <p className="text-sm text-muted-foreground">
                  {secret.restricted && secret.audience_user_ids.length > 0 && !audienceReady
                    ? "Audience unavailable"
                    : secretAudienceLabel(
                        secret.restricted,
                        entity.restricted,
                        audiencePlayerNames(secret.audience_user_ids, members.data ?? [], currentUser.data?.id)
                      )}
                </p>
              </div>
              {!readOnly && !editor && (
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Edit secret"
                    disabled={!audienceReady || deleteMutation.isPending}
                    onClick={() => setEditor({ secret })}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Delete secret"
                    disabled={deleteMutation.isPending}
                    onClick={() => {
                      deleteMutation.reset();
                      setSecretToDelete(secret);
                    }}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              )}
            </div>
            <MarkdownContent content={secret.content} campaignSlug={campaignSlug} />
          </article>
        )
      )}
      {!readOnly && (
        <Dialog
          open={Boolean(secretToDelete)}
          onOpenChange={(open) => {
            if (!open && !deleteMutation.isPending) setSecretToDelete(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {secretToDelete?.title ? `Delete "${secretToDelete.title}"?` : "Delete secret?"}
              </DialogTitle>
              <DialogDescription>This cannot be undone.</DialogDescription>
            </DialogHeader>
            {deleteMutation.isError && (
              <p role="alert" className="text-sm text-destructive">
                {getErrorMessage(deleteMutation.error, "Could not delete secret. Please try again.")}
              </p>
            )}
            <DialogFooter>
              <Button variant="ghost" disabled={deleteMutation.isPending} onClick={() => setSecretToDelete(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  if (secretToDelete) deleteMutation.mutate({ path: { ...path, secret_id: secretToDelete.id } });
                }}
              >
                {deleteMutation.isPending ? "Deleting…" : "Delete"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
