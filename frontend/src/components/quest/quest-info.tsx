import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { QuestResponse } from "@/api/generated";
import {
  deleteQuestMutation,
  listQuestGroupsOptions,
  listQuestGroupsQueryKey,
  listQuestsQueryKey,
} from "@/api/generated/@tanstack/react-query.gen";
import { RestrictedBadge } from "@/components/audience/restricted-badge";
import { MarkdownContent } from "@/components/markdown/markdown-content";
import { questGroupOptions } from "@/components/quest/quest-list";
import { QuestStatusLabel } from "@/components/quest/quest-status";
import { TagRow } from "@/components/tags/tag-row";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface QuestInfoProps {
  quest: QuestResponse;
  campaignSlug: string;
  readOnly?: boolean;
  titleAction?: ReactNode;
}

export function QuestInfo({ quest, campaignSlug, readOnly = false, titleAction }: QuestInfoProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { data: questGroups } = useSuspenseQuery(listQuestGroupsOptions({ path: { slug: campaignSlug } }));
  const groupPath = questGroupOptions(questGroups.groups).find((group) => group.id === quest.group_id)?.label;

  const deleteMutation = useMutation({
    ...deleteQuestMutation(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: listQuestGroupsQueryKey({ path: { slug: campaignSlug } }) });
      await queryClient.invalidateQueries({ queryKey: listQuestsQueryKey({ path: { slug: campaignSlug } }) });
      await router.navigate({ to: "/campaigns/$slug/quests", params: { slug: campaignSlug } });
    },
  });

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-3xl font-bold">{quest.title}</h1>
          {titleAction}
          {quest.restricted && (
            <RestrictedBadge
              campaignSlug={campaignSlug}
              audienceUserIds={quest.audience_user_ids}
              className="translate-y-1"
            />
          )}
        </div>
        {!readOnly && (
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="icon" asChild aria-label="Edit quest">
              <Link to="/campaigns/$slug/quests/$questSlug/edit" params={{ slug: campaignSlug, questSlug: quest.slug }}>
                <Pencil className="h-4 w-4" />
              </Link>
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteOpen(true)} aria-label="Delete quest">
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )}
      </div>

      <QuestStatusLabel status={quest.status} className="mt-3" />
      {groupPath && <p className="mt-3 text-sm text-muted-foreground">{groupPath}</p>}

      <TagRow tags={quest.tags} campaignSlug={campaignSlug} entityType="quest" className="mt-3" />

      <div className="mt-4">
        {quest.description ? (
          <MarkdownContent content={quest.description} campaignSlug={campaignSlug} className="text-muted-foreground" />
        ) : (
          <p className="text-muted-foreground italic">No description yet.</p>
        )}
      </div>

      {!readOnly && (
        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete "{quest.title}"?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">This cannot be undone.</p>
            {deleteMutation.isError && <p className="text-sm text-destructive">Failed to delete. Please try again.</p>}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDeleteOpen(false)}
                disabled={deleteMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => deleteMutation.mutate({ path: { slug: campaignSlug, quest_slug: quest.slug } })}
                disabled={deleteMutation.isPending}
              >
                {deleteMutation.isPending ? "Deleting…" : "Delete"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
