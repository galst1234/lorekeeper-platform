import { Link } from "@tanstack/react-router";
import { CalendarCheck } from "lucide-react";
import type { CalendarDefinition } from "@/api/generated/types.gen";
import { Button } from "@/components/ui/button";
import {
  type CalendarSearch,
  calendarSearchForYear,
  getYearNeighbors,
  type MonthDate,
  type SpecialDate,
} from "@/lib/calendar";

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

export function CalendarHeader({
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
