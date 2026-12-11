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
    <div className="flex">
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

function CalendarHeader({
  definition,
  slug,
  year,
  search,
  currentDate,
  isOnCurrentDate,
  title,
  prev,
  next,
}: {
  definition: CalendarDefinition;
  slug: string;
  year: number;
  search: CalendarSearch;
  currentDate: MonthDate | SpecialDate;
  isOnCurrentDate: boolean;
  title: string;
  prev: CalendarSearch | null;
  next: CalendarSearch | null;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <YearJump definition={definition} slug={slug} year={year} search={search} />
        {!isOnCurrentDate && <CurrentDateLink slug={slug} currentDate={currentDate} />}
      </div>
      <SegmentNav slug={slug} prev={prev} next={next} title={title} />
    </div>
  );
}

function SegmentNav({
  slug,
  prev,
  next,
  title,
}: {
  slug: string;
  prev: CalendarSearch | null;
  next: CalendarSearch | null;
  title: string;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
      <div className="justify-self-start">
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
      </div>
      <h2 className="text-center text-xl font-semibold">{title}</h2>
      <div className="justify-self-end">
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
    <div className="flex items-center gap-3 text-sm">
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
                          "flex aspect-square flex-col p-2 text-sm",
                          cell.day === highlightDay && "bg-accent text-accent-foreground",
                          cell.day === currentDay && "bg-primary/5 ring-1 ring-inset ring-primary/40"
                        )}
                      >
                        <span className={cn("font-medium", cell.day === currentDay && "text-primary")}>{cell.day}</span>
                        {cell.day === currentDay && <span className="sr-only">Current date</span>}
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
    <PageContainer className="max-w-[100rem] space-y-4">
      <CalendarHeader
        definition={definition}
        slug={slug}
        year={year}
        search={search}
        currentDate={currentDate}
        isOnCurrentDate={isCurrentDate}
        title={`${special?.name ?? slugValue} ${year}`}
        prev={neighbors?.prev ?? null}
        next={neighbors?.next ?? null}
      />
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
    </PageContainer>
  );
}
