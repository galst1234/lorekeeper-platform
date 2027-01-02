import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { MapResponse } from "@/api/generated";
import { deleteMapMutation, listMapsQueryKey } from "@/api/generated/@tanstack/react-query.gen";
import { RestrictedBadge } from "@/components/audience/restricted-badge";
import { MarkdownContent } from "@/components/markdown/markdown-content";
import { TagRow } from "@/components/tags/tag-row";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface MapInfoProps {
  map: MapResponse;
  campaignSlug: string;
  readOnly?: boolean;
  titleAction?: ReactNode;
}

export function MapInfo({ map, campaignSlug, readOnly = false, titleAction }: MapInfoProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const deleteMutation = useMutation({
    ...deleteMapMutation(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: listMapsQueryKey({ path: { slug: campaignSlug } }) });
      await router.navigate({ to: "/campaigns/$slug/maps", params: { slug: campaignSlug } });
    },
  });

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold">{map.name}</h1>
          {titleAction}
          {map.restricted && (
            <RestrictedBadge
              campaignSlug={campaignSlug}
              audienceUserIds={map.audience_user_ids}
              className="translate-y-1"
            />
          )}
        </div>
        {!readOnly && (
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="icon" asChild aria-label="Edit map">
              <Link to="/campaigns/$slug/maps/$mapSlug/edit" params={{ slug: campaignSlug, mapSlug: map.slug }}>
                <Pencil className="h-4 w-4" />
              </Link>
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteOpen(true)} aria-label="Delete map">
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )}
      </div>

      <TagRow tags={map.tags} campaignSlug={campaignSlug} entityType="map" className="mt-3" />

      <div className="mt-4">
        {map.description ? (
          <MarkdownContent content={map.description} campaignSlug={campaignSlug} className="text-muted-foreground" />
        ) : (
          <p className="text-muted-foreground italic">No description yet.</p>
        )}
      </div>

      {!readOnly && (
        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete "{map.name}"?</DialogTitle>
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
                onClick={() => deleteMutation.mutate({ path: { slug: campaignSlug, map_slug: map.slug } })}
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
