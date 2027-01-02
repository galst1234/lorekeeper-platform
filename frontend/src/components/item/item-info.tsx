import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { ItemResponse } from "@/api/generated";
import { deleteItemMutation, listItemsQueryKey } from "@/api/generated/@tanstack/react-query.gen";
import { RestrictedBadge } from "@/components/audience/restricted-badge";
import { MarkdownContent } from "@/components/markdown/markdown-content";
import { TagRow } from "@/components/tags/tag-row";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface ItemInfoProps {
  item: ItemResponse;
  campaignSlug: string;
  readOnly?: boolean;
  titleAction?: ReactNode;
  media?: ReactNode;
}

export function ItemInfo({ item, campaignSlug, readOnly = false, titleAction, media }: ItemInfoProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const deleteMutation = useMutation({
    ...deleteItemMutation(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: listItemsQueryKey({ path: { slug: campaignSlug } }) });
      await router.navigate({ to: "/campaigns/$slug/items", params: { slug: campaignSlug } });
    },
  });

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-3xl font-bold">{item.name}</h1>
          {titleAction}
          {item.restricted && (
            <RestrictedBadge
              campaignSlug={campaignSlug}
              audienceUserIds={item.audience_user_ids}
              className="translate-y-1"
            />
          )}
        </div>
        {!readOnly && (
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="icon" asChild aria-label="Edit item">
              <Link to="/campaigns/$slug/items/$itemSlug/edit" params={{ slug: campaignSlug, itemSlug: item.slug }}>
                <Pencil className="h-4 w-4" />
              </Link>
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteOpen(true)} aria-label="Delete item">
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )}
      </div>

      <TagRow tags={item.tags} campaignSlug={campaignSlug} entityType="item" className="mt-3" />

      {media}

      <div className="mt-4">
        {item.description ? (
          <MarkdownContent content={item.description} campaignSlug={campaignSlug} className="text-muted-foreground" />
        ) : (
          <p className="text-muted-foreground italic">No description yet.</p>
        )}
      </div>

      {!readOnly && (
        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete "{item.name}"?</DialogTitle>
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
                onClick={() => deleteMutation.mutate({ path: { slug: campaignSlug, item_slug: item.slug } })}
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
