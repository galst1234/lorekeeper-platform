import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { CalendarCheck } from "lucide-react";
import { useEffect } from "react";
import { calendarQueryOptions } from "@/api/calendar";
import { getCampaignOptions } from "@/api/generated/@tanstack/react-query.gen";
import type { CalendarDefinition } from "@/api/generated/types.gen";
import { CalendarLoadError } from "@/components/calendar/calendar-load-error";
import { PageContainer } from "@/components/layout/page-container";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type CalendarSearch,
  calendarSearchForYear,
  computeCanonicalSearch,
  currentDateSearch,
  getSegmentNeighbors,
  getYearNeighbors,
  isSameSearch,
  type MonthDate,
  resolveYear,
  type SpecialDate,
} from "@/lib/calendar";
import { cn } from "@/lib/utils";

const Route = getRouteApi("/campaigns/$slug/calendar");

export function CampaignCalendarPage() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data: campaign } = useSuspenseQuery(getCampaignOptions({ path: { slug } }));
  const { data: calendar, isError, isSuccess, refetch, isFetching } = useQuery(calendarQueryOptions(slug));

  const definition = calendar?.definition ?? null;
  const canonical = calendar ? computeCanonicalSearch(calendar.definition, search, calendar.current_day) : null;

  useEffect(() => {
    if (definition && canonical && !isSameSearch(search, canonical)) {
      navigate({
        to: "/campaigns/$slug/calendar",
        params: { slug },
        search: canonical,
        replace: true,
      });
    }
  }, [definition, canonical, search, navigate, slug]);

  if (isError) {
    return (
      <PageContainer className="max-w-2xl">
        <CalendarLoadError retry={refetch} isRetrying={isFetching} />
      </PageContainer>
    );
  }
  if (!isSuccess) return <PageContainer>Loading…</PageContainer>;
  if (!calendar || !definition || !canonical) {
    return <EmptyState slug={slug} isGm={campaign.role === "gm"} />;
  }
  if (!isSameSearch(search, canonical)) {
    return <PageContainer>Loading…</PageContainer>;
  }

  const currentDate = currentDateSearch(definition, calendar.current_day);
  const year = canonical.year;
  if ("special" in canonical) {
    return (
      <SpecialDayView
        definition={definition}
        year={year}
        slug={slug}
        slugValue={canonical.special}
        search={canonical}
        currentDate={currentDate}
      />
    );
  }
  return (
    <MonthView
      definition={definition}
      year={year}
      slug={slug}
      monthOrdinal={canonical.month}
      highlightDay={canonical.day}
      search={canonical}
      currentDate={currentDate}
    />
  );
}

function CurrentDateLink({ slug, currentDate }: { slug: string; currentDate: MonthDate | SpecialDate }) {
  return (
    <div className="flex justify-center">
      <Button asChild variant="outline" size="sm">
        <Link to="/campaigns/$slug/calendar" params={{ slug }} search={currentDate}>
          <CalendarCheck aria-hidden="true" />
          Go to current date
        </Link>
      </Button>
    </div>
  );
}

function EmptyState({ slug, isGm }: { slug: string; isGm: boolean }) {
  return (
    <PageContainer className="max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle>No calendar yet</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-muted-foreground">
          {isGm ? (
            <>
              <p>No calendar configured yet.</p>
              <Button asChild>
                <Link to="/campaigns/$slug/settings" params={{ slug }}>
                  Set up a calendar
                </Link>
              </Button>
            </>
          ) : (
            <p>The GM hasn't set up a calendar yet.</p>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}

function SegmentNav({ slug, prev, next }: { slug: string; prev: CalendarSearch | null; next: CalendarSearch | null }) {
  return (
    <div className="flex items-center justify-between">
      {prev ? (
        <Button asChild variant="ghost" size="sm">
          <Link to="/campaigns/$slug/calendar" params={{ slug }} search={prev}>
            ← Previous
          </Link>
        </Button>
      ) : (
        <Button type="button" variant="ghost" size="sm" disabled aria-label="No previous calendar segment">
          ← Previous
        </Button>
      )}
      {next ? (
        <Button asChild variant="ghost" size="sm">
          <Link to="/campaigns/$slug/calendar" params={{ slug }} search={next}>
            Next →
          </Link>
        </Button>
      ) : (
        <Button type="button" variant="ghost" size="sm" disabled aria-label="No next calendar segment">
          Next →
        </Button>
      )}
    </div>
  );
}

function YearJump({
  definition,
  slug,
  year,
  search,
}: {
  definition: CalendarDefinition;
  slug: string;
  year: number;
  search: CalendarSearch;
}) {
  const { prev, next } = getYearNeighbors(definition, year);

  return (
    <div className="flex items-center justify-center gap-3 text-sm">
      {prev != null ? (
        <Button asChild variant="outline" size="sm">
          <Link
            to="/campaigns/$slug/calendar"
            params={{ slug }}
            search={calendarSearchForYear(definition, search, prev)}
          >
            ← {prev}
          </Link>
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled
          aria-label="Previous year unavailable at the minimum supported year"
        >
          ← Previous year
        </Button>
      )}
      <span className="font-medium">{year}</span>
      {next != null ? (
        <Button asChild variant="outline" size="sm">
          <Link
            to="/campaigns/$slug/calendar"
            params={{ slug }}
            search={calendarSearchForYear(definition, search, next)}
          >
            {next} →
          </Link>
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled
          aria-label="Next year unavailable at the maximum supported year"
        >
          Next year →
        </Button>
      )}
    </div>
  );
}

function MonthView({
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
    <PageContainer className="max-w-2xl space-y-4">
      <YearJump definition={definition} slug={slug} year={year} search={search} />
      {currentDay == null && <CurrentDateLink slug={slug} currentDate={currentDate} />}
      <div className="flex items-center justify-center">
        <h2 className="text-lg font-semibold">
          {month.name} {year}
        </h2>
      </div>
      <SegmentNav slug={slug} prev={prev} next={next} />
      <table className="w-full table-fixed border-separate border-spacing-1">
        <caption className="sr-only">
          {month.name} {year}
        </caption>
        <thead>
          <tr>
            {weekdayHeaders.map((weekday) => (
              <th key={weekday.key} scope="col" className="pb-1 text-center text-xs font-medium text-muted-foreground">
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
                  <td key={cell.key} aria-hidden="true" className="p-0" />
                ) : (
                  <td
                    key={cell.key}
                    className="p-0"
                    aria-label={`${month.name} ${cell.day}, year ${year}`}
                    aria-current={cell.day === currentDay ? "date" : undefined}
                  >
                    <div
                      className={cn(
                        "flex aspect-square items-center justify-center rounded-md border border-border text-sm",
                        cell.day === highlightDay && "bg-accent text-accent-foreground",
                        cell.day === currentDay && "ring-2 ring-primary"
                      )}
                    >
                      {cell.day}
                      {cell.day === currentDay && <span className="sr-only">Current date</span>}
                    </div>
                  </td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </PageContainer>
  );
}

function SpecialDayView({
  definition,
  year,
  slug,
  slugValue,
  search,
  currentDate,
}: {
  definition: CalendarDefinition;
  year: number;
  slug: string;
  slugValue: string;
  search: CalendarSearch;
  currentDate: MonthDate | SpecialDate;
}) {
  const isCurrentDate = "special" in currentDate && currentDate.year === year && currentDate.special === slugValue;
  const special = (definition.special_days ?? []).find((candidate) => candidate.slug === slugValue);
  const resolved = resolveYear(definition, year);
  const index = resolved.segments.findIndex((segment) => segment.kind === "special" && segment.slug === slugValue);
  const occurs = index >= 0;
  const neighbors = occurs ? getSegmentNeighbors(definition, year, index) : null;

  const describeSlot = (afterMonth: number): string => {
    if (afterMonth === 0) {
      return `before ${definition.months[0]?.name ?? "the first month"}`;
    }
    const before = definition.months[afterMonth - 1];
    const after = definition.months[afterMonth];
    if (!after) return `after ${before?.name ?? "the last month"}`;
    return `between ${before?.name} and ${after.name}`;
  };

  return (
    <PageContainer className="max-w-2xl space-y-4">
      <YearJump definition={definition} slug={slug} year={year} search={search} />
      {!isCurrentDate && <CurrentDateLink slug={slug} currentDate={currentDate} />}
      <Card className={cn(isCurrentDate && "ring-2 ring-primary")} aria-current={isCurrentDate ? "date" : undefined}>
        <CardHeader>
          <CardTitle>{special?.name ?? slugValue}</CardTitle>
          {isCurrentDate && (
            <Badge variant="secondary" className="w-fit">
              Current date
            </Badge>
          )}
        </CardHeader>
        <CardContent className="space-y-2 text-muted-foreground">
          {special && (
            <p>
              {describeSlot(special.after_month)}, {year}
            </p>
          )}
          {special?.leap_only && <p>Occurs only in leap years.</p>}
          {!occurs && <p>This day does not occur in {year}.</p>}
        </CardContent>
      </Card>
      {neighbors && <SegmentNav slug={slug} prev={neighbors.prev} next={neighbors.next} />}
    </PageContainer>
  );
}
