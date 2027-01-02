import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { LocationResponse } from "@/api/generated";
import { deleteLocationMutation, listLocationsQueryKey } from "@/api/generated/@tanstack/react-query.gen";
import { RestrictedBadge } from "@/components/audience/restricted-badge";
import { MarkdownContent } from "@/components/markdown/markdown-content";
import { TagRow } from "@/components/tags/tag-row";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface LocationInfoProps {
  location: LocationResponse;
  campaignSlug: string;
  readOnly?: boolean;
  titleAction?: ReactNode;
  media?: ReactNode;
}

export function LocationInfo({ location, campaignSlug, readOnly = false, titleAction, media }: LocationInfoProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const deleteMutation = useMutation({
    ...deleteLocationMutation(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: listLocationsQueryKey({ path: { slug: campaignSlug } }) });
      await router.navigate({ to: "/campaigns/$slug/locations", params: { slug: campaignSlug } });
    },
  });

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-3xl font-bold">{location.name}</h1>
          {titleAction}
          {location.restricted && (
            <RestrictedBadge
              campaignSlug={campaignSlug}
              audienceUserIds={location.audience_user_ids}
              className="translate-y-1"
            />
          )}
        </div>
        {!readOnly && (
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="icon" asChild aria-label="Edit location">
              <Link
                to="/campaigns/$slug/locations/$locationSlug/edit"
                params={{ slug: campaignSlug, locationSlug: location.slug }}
              >
                <Pencil className="h-4 w-4" />
              </Link>
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteOpen(true)} aria-label="Delete location">
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )}
      </div>

      <TagRow tags={location.tags} campaignSlug={campaignSlug} entityType="location" className="mt-3" />

      {media}

      <div className="mt-4">
        {location.description ? (
          <MarkdownContent
            content={location.description}
            campaignSlug={campaignSlug}
            className="text-muted-foreground"
          />
        ) : (
          <p className="text-muted-foreground italic">No description yet.</p>
        )}
      </div>

      {!readOnly && (
        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete "{location.name}"?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">This cannot be undone.</p>
            {location.restricted && (
              <p className="text-sm text-muted-foreground">
                Map pins linked to this restricted location will stay, and everyone who can see the map will see them.
              </p>
            )}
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
                onClick={() => deleteMutation.mutate({ path: { slug: campaignSlug, location_slug: location.slug } })}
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
