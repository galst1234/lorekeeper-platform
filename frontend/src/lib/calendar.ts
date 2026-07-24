import { z } from "zod";
import type { CalendarDefinition } from "@/api/generated/types.gen";

export const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

// Lenient integer: undefined/empty/unparseable -> undefined (never throws, so the route
// falls back instead of erroring on e.g. ?year=abc).
const lenientInt = z.preprocess((value) => {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
}, z.number().int().optional());

type ParsedCalendarSearch = { year?: number; special: string } | { year?: number; month?: number; day?: number };

// View-type canonicalization: `special` is mutually exclusive with `month`/`day`, but `year`
// is always kept. Range/slug-validity canonicalization needs the loaded definition and
// happens in computeCanonicalSearch at render time.
export const calendarSearchSchema = z
  .object({
    year: lenientInt,
    month: lenientInt,
    day: lenientInt,
    special: z.string().optional().catch(undefined),
  })
  .transform<ParsedCalendarSearch>((search) =>
    search.special
      ? { year: search.year, special: search.special }
      : { year: search.year, month: search.month, day: search.day }
  );

export type CalendarSearch = z.infer<typeof calendarSearchSchema>;

export type ResolvedSegment =
  | {
      kind: "month";
      ordinal: number;
      name: string;
      days: number;
      firstWeekdayIndex: number;
    }
  | { kind: "special"; slug: string; name: string; afterMonth: number; leapOnly: boolean };

export interface ResolvedYear {
  year: number;
  isLeap: boolean;
  weekLength: number;
  segments: ResolvedSegment[];
}

type CalendarMonthDef = CalendarDefinition["months"][number];

function floorMod(value: number, modulus: number): number {
  // JavaScript % keeps the dividend's sign; normalize it to floor-modulo semantics.
  return ((value % modulus) + modulus) % modulus;
}

function floorDiv(value: number, divisor: number): number {
  return Math.floor(value / divisor);
}

export function isLeapYear(definition: CalendarDefinition, year: number): boolean {
  if (!definition.leap) return false;
  const { interval, start_year } = definition.leap;
  return floorMod(year - start_year, interval) === 0;
}

function effectiveDays(month: CalendarMonthDef, isLeap: boolean): number {
  return isLeap && month.leap_days != null ? month.leap_days : month.days;
}

function baseDays(definition: CalendarDefinition): number {
  return definition.months.reduce((total, month) => total + month.days, 0);
}

function leapExtraDays(definition: CalendarDefinition): number {
  return definition.months.reduce(
    (total, month) => total + (month.leap_days != null ? month.leap_days - month.days : 0),
    0
  );
}

function leapYearsInRange(leap: NonNullable<CalendarDefinition["leap"]>, lo: number, hi: number): number {
  if (hi < lo) return 0;
  return floorDiv(hi - leap.start_year, leap.interval) - floorDiv(lo - 1 - leap.start_year, leap.interval);
}

function monthDaysBeforeYear(definition: CalendarDefinition, year: number): number {
  const base = baseDays(definition);
  const leap = definition.leap;
  if (!leap) return base * (year - 1);
  const extra = leapExtraDays(definition);
  if (year >= 1) {
    return base * (year - 1) + extra * leapYearsInRange(leap, 1, year - 1);
  }
  return -(base * (1 - year) + extra * leapYearsInRange(leap, year, 0));
}

export function resolveYear(definition: CalendarDefinition, year: number): ResolvedYear {
  const isLeap = isLeapYear(definition, year);
  const weekLength = definition.weekdays.length;

  let runningDays = monthDaysBeforeYear(definition, year);
  const resolvedMonths = definition.months.map((month, index) => {
    const firstWeekdayIndex = floorMod(runningDays, weekLength);
    const days = effectiveDays(month, isLeap);
    runningDays += days;
    return {
      kind: "month" as const,
      ordinal: index + 1,
      name: month.name,
      days,
      firstWeekdayIndex,
    };
  });

  const segments: ResolvedSegment[] = [];
  for (let afterMonth = 0; afterMonth <= definition.months.length; afterMonth++) {
    if (afterMonth >= 1) segments.push(resolvedMonths[afterMonth - 1]);
    for (const special of definition.special_days ?? []) {
      if (special.after_month !== afterMonth) continue;
      if (special.leap_only && !isLeap) continue;
      segments.push({
        kind: "special",
        slug: special.slug,
        name: special.name,
        afterMonth: special.after_month,
        leapOnly: special.leap_only ?? false,
      });
    }
  }

  return { year, isLeap, weekLength, segments };
}

// Full canonical search for the browse route, needing the loaded definition. Idempotent:
// feeding its own output back yields the same object (so the redirect effect settles).
export function computeCanonicalSearch(definition: CalendarDefinition, search: CalendarSearch): CalendarSearch {
  const year = "year" in search && search.year != null ? search.year : definition.default_year;

  if ("special" in search && search.special) {
    const exists = (definition.special_days ?? []).some((special) => special.slug === search.special);
    if (exists) return { year, special: search.special };
    return { year, month: definition.default_month };
  }

  const rawMonth = ("month" in search && search.month != null ? search.month : undefined) ?? definition.default_month;
  const month = Math.min(Math.max(rawMonth, 1), definition.months.length);
  const resolved = resolveYear(definition, year);
  const monthSegment = resolved.segments.find(
    (segment): segment is Extract<ResolvedSegment, { kind: "month" }> =>
      segment.kind === "month" && segment.ordinal === month
  );
  const rawDay = "day" in search ? search.day : undefined;
  const dayValid = rawDay != null && monthSegment != null && rawDay >= 1 && rawDay <= monthSegment.days;
  return dayValid ? { year, month, day: rawDay } : { year, month };
}

export function isSameSearch(a: CalendarSearch, b: CalendarSearch): boolean {
  const av = a as Record<string, unknown>;
  const bv = b as Record<string, unknown>;
  return (["year", "month", "day", "special"] as const).every((key) => av[key] === bv[key]);
}

function segmentToSearch(year: number, segment: ResolvedSegment): CalendarSearch {
  return segment.kind === "month" ? { year, month: segment.ordinal } : { year, special: segment.slug };
}

// Interleaved prev/next across special-day slots and year boundaries.
export function getSegmentNeighbors(
  definition: CalendarDefinition,
  year: number,
  currentIndex: number
): { prev: CalendarSearch; next: CalendarSearch } {
  const segments = resolveYear(definition, year).segments;

  let prev: CalendarSearch;
  if (currentIndex > 0) {
    prev = segmentToSearch(year, segments[currentIndex - 1]);
  } else {
    const previous = resolveYear(definition, year - 1).segments;
    prev = segmentToSearch(year - 1, previous[previous.length - 1]);
  }

  let next: CalendarSearch;
  if (currentIndex < segments.length - 1) {
    next = segmentToSearch(year, segments[currentIndex + 1]);
  } else {
    const following = resolveYear(definition, year + 1).segments;
    next = segmentToSearch(year + 1, following[0]);
  }

  return { prev, next };
}
