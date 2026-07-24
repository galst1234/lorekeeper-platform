import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { calendarQueryOptions } from "@/api/calendar";
import { getCampaignOptions } from "@/api/generated/@tanstack/react-query.gen";
import type { CalendarDefinition } from "@/api/generated/types.gen";
import { PageContainer } from "@/components/layout/page-container";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type CalendarSearch,
  computeCanonicalSearch,
  getSegmentNeighbors,
  isSameSearch,
  resolveYear,
} from "@/lib/calendar";
import { cn } from "@/lib/utils";

const Route = getRouteApi("/campaigns/$slug/calendar");

export function CampaignCalendarPage() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data: campaign } = useSuspenseQuery(getCampaignOptions({ path: { slug } }));
  const { data: calendar, isLoading } = useQuery(calendarQueryOptions(slug));

  const definition = calendar?.definition ?? null;
  const canonical = definition ? computeCanonicalSearch(definition, search) : null;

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

  if (isLoading) return <PageContainer>Loading…</PageContainer>;
  if (!definition || !canonical) {
    return <EmptyState slug={slug} isGm={campaign.role === "gm"} />;
  }
  if (!isSameSearch(search, canonical)) {
    return <PageContainer>Loading…</PageContainer>;
  }

  const year = canonical.year ?? definition.default_year;
  if ("special" in canonical && canonical.special) {
    return <SpecialDayView definition={definition} year={year} slug={slug} slugValue={canonical.special} />;
  }
  const month = "month" in canonical && canonical.month != null ? canonical.month : definition.default_month;
  const day = "day" in canonical ? canonical.day : undefined;
  return <MonthView definition={definition} year={year} slug={slug} monthOrdinal={month} highlightDay={day} />;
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

function SegmentNav({ slug, prev, next }: { slug: string; prev: CalendarSearch; next: CalendarSearch }) {
  return (
    <div className="flex items-center justify-between">
      <Button asChild variant="ghost" size="sm">
        <Link to="/campaigns/$slug/calendar" params={{ slug }} search={prev}>
          ← Previous
        </Link>
      </Button>
      <Button asChild variant="ghost" size="sm">
        <Link to="/campaigns/$slug/calendar" params={{ slug }} search={next}>
          Next →
        </Link>
      </Button>
    </div>
  );
}

function YearJump({ slug, year }: { slug: string; year: number }) {
  return (
    <div className="flex items-center justify-center gap-3 text-sm">
      <Button asChild variant="outline" size="sm">
        <Link to="/campaigns/$slug/calendar" params={{ slug }} search={{ year: year - 1 }}>
          ← {year - 1}
        </Link>
      </Button>
      <span className="font-medium">{year}</span>
      <Button asChild variant="outline" size="sm">
        <Link to="/campaigns/$slug/calendar" params={{ slug }} search={{ year: year + 1 }}>
          {year + 1} →
        </Link>
      </Button>
    </div>
  );
}

function MonthView({
  definition,
  year,
  slug,
  monthOrdinal,
  highlightDay,
}: {
  definition: CalendarDefinition;
  year: number;
  slug: string;
  monthOrdinal: number;
  highlightDay?: number;
}) {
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

  const weekdayOccurrences = new Map<string, number>();
  const weekdayHeaders = definition.weekdays.map((name) => {
    const occurrence = (weekdayOccurrences.get(name) ?? 0) + 1;
    weekdayOccurrences.set(name, occurrence);
    return { key: `${name}-${occurrence}`, name };
  });

  return (
    <PageContainer className="max-w-2xl space-y-4">
      <YearJump slug={slug} year={year} />
      <div className="flex items-center justify-center">
        <h2 className="text-lg font-semibold">
          {month.name} {year}
        </h2>
      </div>
      <SegmentNav slug={slug} prev={prev} next={next} />
      <div
        className="grid gap-1"
        style={{
          gridTemplateColumns: `repeat(${definition.weekdays.length}, minmax(0, 1fr))`,
        }}
      >
        {weekdayHeaders.map((weekday) => (
          <div key={weekday.key} className="text-center text-xs font-medium text-muted-foreground">
            {weekday.name}
          </div>
        ))}
        {cells.map((cell) => (
          <div
            key={cell.key}
            className={cn(
              "aspect-square rounded-md border border-border flex items-center justify-center text-sm",
              cell.day === null && "border-transparent",
              cell.day != null && cell.day === highlightDay && "bg-primary text-primary-foreground"
            )}
          >
            {cell.day ?? ""}
          </div>
        ))}
      </div>
    </PageContainer>
  );
}

function SpecialDayView({
  definition,
  year,
  slug,
  slugValue,
}: {
  definition: CalendarDefinition;
  year: number;
  slug: string;
  slugValue: string;
}) {
  const special = (definition.special_days ?? []).find((candidate) => candidate.slug === slugValue);
  const resolved = resolveYear(definition, year);
  const index = resolved.segments.findIndex((segment) => segment.kind === "special" && segment.slug === slugValue);
  const occurs = index >= 0;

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
      <YearJump slug={slug} year={year} />
      <Card>
        <CardHeader>
          <CardTitle>{special?.name ?? slugValue}</CardTitle>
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
      {occurs && (
        <SegmentNav
          slug={slug}
          prev={getSegmentNeighbors(definition, year, index).prev}
          next={getSegmentNeighbors(definition, year, index).next}
        />
      )}
    </PageContainer>
  );
}
