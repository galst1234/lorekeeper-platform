import { Fragment, type ReactNode, useState } from "react";
import type { z } from "zod";
import { PageContainer } from "@/components/layout/page-container";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { type FormDraft, pruneFormDrafts, readFormDraft, removeFormDraft, writeFormDraft } from "@/lib/form-draft";

export function draftStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export type DraftFormProps<Values> = {
  draft: FormDraft<Values> | null;
  draftKey: string;
  discardDraft: () => void;
};

export function FormDraftGate<Values>({
  draftKey,
  schema,
  updatedAt,
  children,
}: {
  draftKey: string;
  schema: z.ZodType<Values>;
  updatedAt: string | null;
  children: (properties: DraftFormProps<Values>) => ReactNode;
}) {
  const [draft, setDraft] = useState(() => {
    const storage = draftStorage();
    pruneFormDrafts(storage);
    return readFormDraft(storage, draftKey, schema);
  });
  const [restored, setRestored] = useState(false);
  const [stale] = useState(() => draft !== null && updatedAt !== null && draft.baseUpdatedAt !== updatedAt);
  const [generation, setGeneration] = useState(0);
  const discardDraft = () => {
    removeFormDraft(draftStorage(), draftKey);
    setDraft(null);
    setGeneration((previous) => previous + 1);
  };
  const restoreDraft = () => {
    if (!draft) return;
    const restoredDraft = { ...draft, baseUpdatedAt: updatedAt, savedAt: Date.now() };
    writeFormDraft(draftStorage(), draftKey, restoredDraft);
    setDraft(restoredDraft);
    setRestored(true);
  };

  if (draft && stale && !restored) {
    return (
      <PageContainer>
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="space-y-1">
              <p>This entity was changed since your draft was written.</p>
              <p className="text-sm text-muted-foreground">
                If you restore your draft and save it, it replaces the newer version, including who can see it.
              </p>
            </div>
            <div className="flex gap-2">
              <Button type="button" onClick={restoreDraft}>
                Restore my draft
              </Button>
              <Button type="button" variant="outline" onClick={discardDraft}>
                Discard draft
              </Button>
            </div>
          </CardContent>
        </Card>
      </PageContainer>
    );
  }

  return <Fragment key={generation}>{children({ draft, draftKey, discardDraft })}</Fragment>;
}

export function FormDraftNotice<Values>({
  draft,
  onDiscard,
}: {
  draft: FormDraft<Values> | null;
  onDiscard: () => void;
}) {
  if (!draft) return null;
  return (
    <div role="status" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span>Restored unsaved changes.</span>
      {draft.image === "selected" && <span>The selected image wasn't saved and has to be picked again.</span>}
      <Button type="button" variant="ghost" size="sm" onClick={onDiscard}>
        Discard
      </Button>
    </div>
  );
}
