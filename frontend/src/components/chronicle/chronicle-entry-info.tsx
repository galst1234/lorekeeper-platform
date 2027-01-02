import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { calendarEntriesQueryKey, calendarQueryOptions } from "@/api/calendar";
import type { ChronicleEntryDetailResponse } from "@/api/generated";
import { deleteChronicleEntryMutation, listChronicleEntriesQueryKey } from "@/api/generated/@tanstack/react-query.gen";
import { RestrictedBadge } from "@/components/audience/restricted-badge";
import { MarkdownContent } from "@/components/markdown/markdown-content";
import { TagRow } from "@/components/tags/tag-row";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatInWorldDateRange } from "@/lib/calendar";

function formatOccurredAt(dateString: string): string {
  return new Date(dateString).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

interface ChronicleEntryInfoProps {
  entry: ChronicleEntryDetailResponse;
  campaignSlug: string;
  readOnly?: boolean;
  titleAction?: ReactNode;
}

export function ChronicleEntryInfo({ entry, campaignSlug, readOnly = false, titleAction }: ChronicleEntryInfoProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: calendar } = useQuery(calendarQueryOptions(campaignSlug));
  const [deleteOpen, setDeleteOpen] = useState(false);

  const deleteMutation = useMutation({
    ...deleteChronicleEntryMutation(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: calendarEntriesQueryKey(campaignSlug) });
      await queryClient.invalidateQueries({ queryKey: listChronicleEntriesQueryKey({ path: { slug: campaignSlug } }) });
      await router.navigate({ to: "/campaigns/$slug/chronicle", params: { slug: campaignSlug } });
    },
  });

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-3xl font-bold">{entry.title}</h1>
            {titleAction}
            {entry.restricted && (
              <RestrictedBadge
                campaignSlug={campaignSlug}
                audienceUserIds={entry.audience_user_ids}
                className="translate-y-1"
              />
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatOccurredAt(entry.occurred_at)}
            {entry.in_world_date &&
              calendar &&
              ` · ${formatInWorldDateRange(calendar.definition, entry.in_world_date)}`}
            {" - by "}
            {entry.author?.display_name ?? "Unknown"}
          </p>
        </div>
        {!readOnly && (
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="icon" asChild>
              <Link
                to="/campaigns/$slug/chronicle/$entrySlug/edit"
                params={{ slug: campaignSlug, entrySlug: entry.slug }}
                aria-label="Edit chronicle entry"
              >
                <Pencil className="h-4 w-4" />
              </Link>
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteOpen(true)} aria-label="Delete chronicle entry">
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )}
      </div>

      <TagRow tags={entry.tags} campaignSlug={campaignSlug} entityType="entry" className="mt-3" />

      <div className="mt-6">
        {entry.body ? (
          <MarkdownContent content={entry.body} campaignSlug={campaignSlug} />
        ) : (
          <p className="text-muted-foreground italic">No write-up yet.</p>
        )}
      </div>

      {!readOnly && (
        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete "{entry.title}"?</DialogTitle>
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
                onClick={() => deleteMutation.mutate({ path: { slug: campaignSlug, entry_slug: entry.slug } })}
                disabled={deleteMutation.isPending}
              >
                {deleteMutation.isPending ? "Deleting..." : "Delete"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
