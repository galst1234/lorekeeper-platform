import { Link } from "@tanstack/react-router";
import type { CalendarChronicleEntry, CalendarDefinition } from "@/api/generated/types.gen";
import { Badge } from "@/components/ui/badge";
import { formatInWorldDateRange } from "@/lib/calendar";

export function CalendarEntryLinks({
  entries,
  slug,
  limit,
  definition,
}: {
  entries: CalendarChronicleEntry[];
  slug: string;
  limit?: number;
  definition?: CalendarDefinition;
}) {
  const visibleEntries = limit === undefined ? entries : entries.slice(0, limit);
  const hiddenCount = entries.length - visibleEntries.length;

  return (
    <ul className="min-w-0 space-y-1 text-xs">
      {visibleEntries.map((entry) => (
        <li key={entry.slug} className="min-w-0">
          <Link
            to="/campaigns/$slug/chronicle/$entrySlug"
            params={{ slug, entrySlug: entry.slug }}
            title={entry.title}
            className="block min-w-0 rounded-sm text-primary hover:underline focus-visible:outline-ring focus-visible:outline-2"
          >
            <span className="block truncate">{entry.title}</span>
            {entry.restricted && (
              <Badge variant="outline" className="max-w-full truncate text-[0.625rem]">
                Restricted
              </Badge>
            )}
            {definition && entry.in_world_date.start_day !== entry.in_world_date.end_day && (
              <span className="block text-muted-foreground">
                {formatInWorldDateRange(definition, entry.in_world_date)}
              </span>
            )}
          </Link>
        </li>
      ))}
      {hiddenCount > 0 && <li className="text-muted-foreground">+{hiddenCount} more</li>}
    </ul>
  );
}
