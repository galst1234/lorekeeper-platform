import { z } from "zod";
import type { CalendarDefinition } from "@/api/generated/types.gen";

/**
 * The inclusive year range supported by the frontend. API definitions may use
 * larger integers, but JavaScript clients require safe-number year values.
 */
export const MIN_CALENDAR_YEAR = Number.MIN_SAFE_INTEGER;
export const MAX_CALENDAR_YEAR = Number.MAX_SAFE_INTEGER;
export const MAX_DAYS_PER_MONTH = 366;

const MIN_SAFE_INTEGER_BIGINT = BigInt(MIN_CALENDAR_YEAR);
const MAX_SAFE_INTEGER_BIGINT = BigInt(MAX_CALENDAR_YEAR);
const SAFE_INTEGER_MESSAGE = `Must be a whole number from ${MIN_CALENDAR_YEAR} to ${MAX_CALENDAR_YEAR}`;
const safeIntegerSchema = z
  .number()
  .int(SAFE_INTEGER_MESSAGE)
  .min(MIN_CALENDAR_YEAR, SAFE_INTEGER_MESSAGE)
  .max(MAX_CALENDAR_YEAR, SAFE_INTEGER_MESSAGE);
const nonEmptyStringSchema = z.string().trim().min(1);
const monthDaysSchema = safeIntegerSchema
  .min(1, "Must be at least 1 day")
  .max(MAX_DAYS_PER_MONTH, `Must be at most ${MAX_DAYS_PER_MONTH} days`);

export const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

const calendarMonthSchema = z
  .object({
    name: nonEmptyStringSchema,
    days: monthDaysSchema,
    leap_days: monthDaysSchema.nullable().optional(),
  })
  .refine((month) => month.leap_days == null || month.leap_days >= month.days, {
    message: "Leap days must be at least the regular days",
    path: ["leap_days"],
  });

const specialDaySchema = z.object({
  slug: slugSchema,
  name: nonEmptyStringSchema,
  after_month: safeIntegerSchema.min(0),
  leap_only: z.boolean().optional().default(false),
});

const leapRuleSchema = z.object({
  interval: safeIntegerSchema.min(1),
  start_year: safeIntegerSchema,
});

export const calendarDefinitionSchema = z
  .object({
    schema_version: z.literal(1),
    name: nonEmptyStringSchema,
    weekdays: z.array(nonEmptyStringSchema).min(1),
    months: z.array(calendarMonthSchema).min(1),
    special_days: z.array(specialDaySchema).optional().default([]),
    leap: leapRuleSchema.nullable().optional().default(null),
    default_year: safeIntegerSchema,
    default_month: safeIntegerSchema.min(1),
  })
  .superRefine((definition, context) => {
    if (definition.default_month > definition.months.length) {
      context.addIssue({
        code: "custom",
        path: ["default_month"],
        message: "Outside configured months",
      });
    }

    const seenSlugs = new Set<string>();
    definition.special_days.forEach((special, index) => {
      if (seenSlugs.has(special.slug)) {
        context.addIssue({
          code: "custom",
          path: ["special_days", index, "slug"],
          message: "Duplicate slug",
        });
      }
      seenSlugs.add(special.slug);

      if (special.after_month > definition.months.length) {
        context.addIssue({
          code: "custom",
          path: ["special_days", index, "after_month"],
          message: "Outside configured months",
        });
      }
    });

    const hasLeapEffect =
      definition.months.some((month) => month.leap_days != null) ||
      definition.special_days.some((special) => special.leap_only);
    if (hasLeapEffect && !definition.leap) {
      context.addIssue({
        code: "custom",
        path: ["leap"],
        message: "A leap rule is required when the calendar has leap effects",
      });
    }
  }) satisfies z.ZodType<CalendarDefinition>;

export function parseCalendarSafeInteger(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? value : undefined;
  }
  if (typeof value !== "string" || !/^[+-]?\d+$/.test(value.trim())) return undefined;

  const parsed = BigInt(value.trim());
  if (parsed < MIN_SAFE_INTEGER_BIGINT || parsed > MAX_SAFE_INTEGER_BIGINT) return undefined;
  return Number(parsed);
}

// Lenient safe integer: undefined/empty/unparseable/unsafe -> undefined. Route
// canonicalization can then use the validated definition's default.
const lenientSafeInt = z.preprocess(parseCalendarSafeInteger, z.number().int().optional());

type ParsedCalendarSearch = { year?: number; special: string } | { year?: number; month?: number; day?: number };

// `special` is mutually exclusive with `month`/`day`; definition-dependent
// range and slug canonicalization happens in computeCanonicalSearch.
export const calendarSearchSchema = z
  .object({
    year: lenientSafeInt,
    month: lenientSafeInt,
    day: lenientSafeInt,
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

export function isSupportedCalendarYear(year: number): boolean {
  return Number.isSafeInteger(year) && year >= MIN_CALENDAR_YEAR && year <= MAX_CALENDAR_YEAR;
}

function requireSupportedCalendarYear(year: number): void {
  if (!isSupportedCalendarYear(year)) {
    throw new RangeError(`Calendar year must be from ${MIN_CALENDAR_YEAR} to ${MAX_CALENDAR_YEAR}`);
  }
}

function floorMod(value: bigint, modulus: bigint): bigint {
  return ((value % modulus) + modulus) % modulus;
}

function floorDiv(value: bigint, divisor: bigint): bigint {
  const quotient = value / divisor;
  return value % divisor < 0n ? quotient - 1n : quotient;
}

export function isLeapYear(definition: CalendarDefinition, year: number): boolean {
  requireSupportedCalendarYear(year);
  if (!definition.leap) return false;
  const interval = BigInt(definition.leap.interval);
  return floorMod(BigInt(year) - BigInt(definition.leap.start_year), interval) === 0n;
}

function effectiveDays(month: CalendarMonthDef, isLeap: boolean): number {
  return isLeap && month.leap_days != null ? month.leap_days : month.days;
}

function baseDays(definition: CalendarDefinition): bigint {
  return definition.months.reduce((total, month) => total + BigInt(month.days), 0n);
}

function leapExtraDays(definition: CalendarDefinition): bigint {
  return definition.months.reduce(
    (total, month) => total + (month.leap_days != null ? BigInt(month.leap_days) - BigInt(month.days) : 0n),
    0n
  );
}

function leapYearsInRange(
  leap: NonNullable<CalendarDefinition["leap"]>,
  lowerBound: bigint,
  upperBound: bigint
): bigint {
  if (upperBound < lowerBound) return 0n;
  const startYear = BigInt(leap.start_year);
  const interval = BigInt(leap.interval);
  return floorDiv(upperBound - startYear, interval) - floorDiv(lowerBound - 1n - startYear, interval);
}

function monthDaysBeforeYear(definition: CalendarDefinition, year: number): bigint {
  const yearValue = BigInt(year);
  const base = baseDays(definition);
  const leap = definition.leap;
  if (!leap) return base * (yearValue - 1n);

  const extra = leapExtraDays(definition);
  if (yearValue >= 1n) {
    return base * (yearValue - 1n) + extra * leapYearsInRange(leap, 1n, yearValue - 1n);
  }
  return -(base * (1n - yearValue) + extra * leapYearsInRange(leap, yearValue, 0n));
}

export function resolveYear(definition: CalendarDefinition, year: number): ResolvedYear {
  requireSupportedCalendarYear(year);
  const isLeap = isLeapYear(definition, year);
  const weekLength = definition.weekdays.length;

  let runningDays = monthDaysBeforeYear(definition, year);
  const resolvedMonths = definition.months.map((month, index) => {
    const firstWeekdayIndex = Number(floorMod(runningDays, BigInt(weekLength)));
    const days = effectiveDays(month, isLeap);
    runningDays += BigInt(days);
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

// Full canonical search for the browse route, needing the loaded definition.
// Feeding the output back is idempotent.
export function computeCanonicalSearch(definition: CalendarDefinition, search: CalendarSearch): CalendarSearch {
  const requestedYear = "year" in search ? search.year : undefined;
  const year =
    requestedYear != null && isSupportedCalendarYear(requestedYear) ? requestedYear : definition.default_year;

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

export function calendarSearchForYear(search: CalendarSearch, targetYear: number): CalendarSearch {
  requireSupportedCalendarYear(targetYear);
  return { ...search, year: targetYear };
}

function segmentToSearch(year: number, segment: ResolvedSegment): CalendarSearch {
  return segment.kind === "month" ? { year, month: segment.ordinal } : { year, special: segment.slug };
}

export function getYearNeighbors(year: number): { prev: number | null; next: number | null } {
  requireSupportedCalendarYear(year);
  return {
    prev: year === MIN_CALENDAR_YEAR ? null : year - 1,
    next: year === MAX_CALENDAR_YEAR ? null : year + 1,
  };
}

// Interleaved prev/next across special-day slots and safe year boundaries.
export function getSegmentNeighbors(
  definition: CalendarDefinition,
  year: number,
  currentIndex: number
): { prev: CalendarSearch | null; next: CalendarSearch | null } {
  const segments = resolveYear(definition, year).segments;
  const adjacentYears = getYearNeighbors(year);

  let prev: CalendarSearch | null;
  if (currentIndex > 0) {
    prev = segmentToSearch(year, segments[currentIndex - 1]);
  } else if (adjacentYears.prev == null) {
    prev = null;
  } else {
    const previous = resolveYear(definition, adjacentYears.prev).segments;
    prev = segmentToSearch(adjacentYears.prev, previous[previous.length - 1]);
  }

  let next: CalendarSearch | null;
  if (currentIndex < segments.length - 1) {
    next = segmentToSearch(year, segments[currentIndex + 1]);
  } else if (adjacentYears.next == null) {
    next = null;
  } else {
    const following = resolveYear(definition, adjacentYears.next).segments;
    next = segmentToSearch(adjacentYears.next, following[0]);
  }

  return { prev, next };
}
