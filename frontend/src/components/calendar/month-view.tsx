import { useQuery } from "@tanstack/react-query";
import { getCalendarEntriesOptions } from "@/api/generated/@tanstack/react-query.gen";
import type { CalendarDefinition } from "@/api/generated/types.gen";
import { CalendarEntriesStatus } from "@/components/calendar/calendar-entries-status";
import { CalendarEntryLinks } from "@/components/calendar/calendar-entry-links";
import { CalendarHeader } from "@/components/calendar/calendar-navigation";
import { PageContainer } from "@/components/layout/page-container";
import {
  type CalendarSearch,
  getSegmentNeighbors,
  type MonthDate,
  resolveYear,
  type SpecialDate,
} from "@/lib/calendar";
import { entriesCoveringDay } from "@/lib/calendar-entries";
import { cn } from "@/lib/utils";

const DAY_ENTRY_LIMIT = 3;

export function MonthView({
  definition,
  year,
  slug,
  monthOrdinal,
  highlightDay,
  search,
  currentDate,
}: {
  definition: CalendarDefinition;
  year: number;
  slug: string;
  monthOrdinal: number;
  highlightDay?: number;
  search: CalendarSearch;
  currentDate: MonthDate | SpecialDate;
}) {
  const currentDay =
    "month" in currentDate && currentDate.year === year && currentDate.month === monthOrdinal
      ? currentDate.day
      : undefined;
  const resolved = resolveYear(definition, year);
  const index = resolved.segments.findIndex((segment) => segment.kind === "month" && segment.ordinal === monthOrdinal);
  const month = resolved.segments[index];
  const startDay = month?.kind === "month" ? month.firstDay : 0;
  const endDay = month?.kind === "month" ? month.firstDay + month.days - 1 : 0;
  const entriesQuery = useQuery({
    ...getCalendarEntriesOptions({ path: { slug }, query: { start_day: startDay, end_day: endDay } }),
    enabled: month?.kind === "month",
  });
  if (month?.kind !== "month") {
    return <PageContainer>Month not found.</PageContainer>;
  }

  const { prev, next } = getSegmentNeighbors(definition, year, index);
  const cells: { key: string; day: number | null }[] = [];
  for (let offset = 0; offset < month.firstWeekdayIndex; offset++) {
    cells.push({ key: `blank-${offset}`, day: null });
  }
  for (let day = 1; day <= month.days; day++) {
    cells.push({ key: `day-${day}`, day });
  }
  const trailingBlankCount =
    (definition.weekdays.length - (cells.length % definition.weekdays.length)) % definition.weekdays.length;
  for (let offset = 0; offset < trailingBlankCount; offset++) {
    cells.push({ key: `trailing-blank-${offset}`, day: null });
  }
  const weeks: (typeof cells)[] = [];
  for (let index = 0; index < cells.length; index += definition.weekdays.length) {
    weeks.push(cells.slice(index, index + definition.weekdays.length));
  }

  const weekdayOccurrences = new Map<string, number>();
  const weekdayHeaders = definition.weekdays.map((name) => {
    const occurrence = (weekdayOccurrences.get(name) ?? 0) + 1;
    weekdayOccurrences.set(name, occurrence);
    return { key: `${name}-${occurrence}`, name };
  });

  return (
    <PageContainer className="max-w-[100rem] space-y-4">
      <CalendarHeader
        definition={definition}
        slug={slug}
        year={year}
        search={search}
        currentDate={currentDate}
        isOnCurrentDate={currentDay != null}
        title={`${month.name} ${year}`}
        prev={prev}
        next={next}
      />
      <CalendarEntriesStatus
        isPending={entriesQuery.isPending}
        isError={entriesQuery.isError}
        isFetching={entriesQuery.isFetching}
        retry={() => entriesQuery.refetch()}
      />
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full table-fixed border-collapse">
          <caption className="sr-only">
            {month.name} {year}
          </caption>
          <thead>
            <tr>
              {weekdayHeaders.map((weekday) => (
                <th
                  key={weekday.key}
                  scope="col"
                  title={weekday.name}
                  className="truncate border-l border-border bg-muted/40 px-1 py-2 text-center text-xs font-medium text-muted-foreground first:border-l-0"
                >
                  {weekday.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={`week-${week[0]?.key}`}>
                {week.map((cell) =>
                  cell.day == null ? (
                    <td
                      key={cell.key}
                      aria-hidden="true"
                      className="border-t border-l border-border bg-muted/20 p-0 first:border-l-0"
                    />
                  ) : (
                    <td
                      key={cell.key}
                      className="border-t border-l border-border p-0 align-top first:border-l-0"
                      aria-label={`${month.name} ${cell.day}, year ${year}`}
                      aria-current={cell.day === currentDay ? "date" : undefined}
                    >
                      <div
                        className={cn(
                          "flex aspect-square min-w-0 flex-col gap-1 p-2 text-sm",
                          cell.day === highlightDay && "bg-accent text-accent-foreground",
                          cell.day === currentDay && "bg-primary/5 ring-1 ring-inset ring-primary/40"
                        )}
                      >
                        <span className={cn("font-medium", cell.day === currentDay && "text-primary")}>{cell.day}</span>
                        {cell.day === currentDay && <span className="sr-only">Current date</span>}
                        <CalendarEntryLinks
                          entries={entriesCoveringDay(
                            entriesQuery.data?.chronicle_entries ?? [],
                            month.firstDay + cell.day - 1
                          )}
                          slug={slug}
                          limit={DAY_ENTRY_LIMIT}
                        />
                      </div>
                    </td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </PageContainer>
  );
}
