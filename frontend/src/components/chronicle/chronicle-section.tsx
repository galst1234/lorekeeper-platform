import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, ScrollText } from "lucide-react";
import { calendarQueryOptions } from "@/api/calendar";
import { listChronicleEntriesOptions } from "@/api/generated/@tanstack/react-query.gen";
import { MarkdownExcerpt } from "@/components/markdown/markdown-excerpt";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatInWorldDateRange } from "@/lib/calendar";
import { describeNoMatches, type EntityListSearch, filterEntities } from "@/lib/entity-list-search";

function formatOccurredAt(dateString: string): string {
  return new Date(dateString).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

interface ChronicleSectionProps {
  slug: string;
  search: EntityListSearch;
}

export function ChronicleSection({ slug, search }: ChronicleSectionProps) {
  const { data: entries } = useSuspenseQuery(listChronicleEntriesOptions({ path: { slug } }));
  const { data: calendar } = useQuery(calendarQueryOptions(slug));

  const filtered = filterEntities(entries, search, (entry) => entry.title);
  const noMatchText = describeNoMatches(search);

  return (
    <div>
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <ScrollText className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground italic">
            {entries.length === 0 ? "No chronicle entries yet." : noMatchText}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((entry) => (
            <Card key={entry.id} className="px-4 py-3">
              <Link
                to="/campaigns/$slug/chronicle/$entrySlug"
                params={{ slug, entrySlug: entry.slug }}
                className="block"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-medium hover:underline">{entry.title}</p>
                      {entry.restricted && <Badge variant="outline">Restricted</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatOccurredAt(entry.occurred_at)}
                      {entry.in_world_date &&
                        calendar &&
                        ` · ${formatInWorldDateRange(calendar.definition, entry.in_world_date)}`}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                </div>
                {entry.body && (
                  <MarkdownExcerpt
                    content={entry.body}
                    campaignSlug={slug}
                    className="text-sm text-muted-foreground mt-2 line-clamp-2"
                  />
                )}
              </Link>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
