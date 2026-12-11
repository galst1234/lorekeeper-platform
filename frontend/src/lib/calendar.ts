import { z } from "zod";
import type { CalendarDefinition } from "@/api/generated/types.gen";

export const MAX_TIMELINE_START_YEAR_MAGNITUDE = 1_000_000_000;
export const MAX_LEAP_INTERVAL = 1_000_000_000;
export const SUPPORTED_YEAR_RADIUS = 1_000_000;
export const MAX_DAYS_PER_MONTH = 1500;
export const slugSchema = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export function parseCalendarSafeInteger(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : undefined;
  // Guard URL input before parsing; all safe integers fit in 16 digits plus a sign.
  if (typeof value !== "string" || value.length > 32) return undefined;
  const trimmed = value.trim();
  if (!/^[+-]?\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

const lenientSafeInteger = z.preprocess(parseCalendarSafeInteger, z.number().int().optional());
type ParsedCalendarSearch = { year?: number; special: string } | { year?: number; month?: number; day?: number };

export const calendarSearchSchema = z
  .object({
    year: lenientSafeInteger,
    month: lenientSafeInteger,
    day: lenientSafeInteger,
    special: z.string().optional().catch(undefined),
  })
  .transform<ParsedCalendarSearch>((search) =>
    search.special
      ? { year: search.year, special: search.special }
      : { year: search.year, month: search.month, day: search.day }
  );

export type CalendarSearch = z.infer<typeof calendarSearchSchema>;
export type MonthDate = Readonly<{ year: number; month: number; day: number }>;
export type SpecialDate = Readonly<{ year: number; special: string }>;
export type CanonicalCalendarSearch = { year: number; special: string } | { year: number; month: number; day?: number };

export type ResolvedMonth = {
  kind: "month";
  ordinal: number;
  name: string;
  days: number;
  firstDay: number;
  firstWeekdayIndex: number;
};
export type ResolvedSpecialDay = {
  kind: "special";
  slug: string;
  name: string;
  afterMonth: number;
  leapOnly: boolean;
  day: number;
};
export type ResolvedSegment = ResolvedMonth | ResolvedSpecialDay;
export interface ResolvedYear {
  year: number;
  isLeap: boolean;
  weekLength: number;
  firstDay: number;
  segments: ResolvedSegment[];
}

export function supportedYearRange(definition: CalendarDefinition): [number, number] {
  return [
    definition.timeline_start_year - SUPPORTED_YEAR_RADIUS,
    definition.timeline_start_year + SUPPORTED_YEAR_RADIUS,
  ];
}

export function isSupportedCalendarYear(definition: CalendarDefinition, year: number): boolean {
  const [minimumYear, maximumYear] = supportedYearRange(definition);
  return Number.isInteger(year) && year >= minimumYear && year <= maximumYear;
}

function requireSupportedCalendarYear(definition: CalendarDefinition, year: number): void {
  if (!isSupportedCalendarYear(definition, year)) throw new Error("Year is outside the supported range");
}

function floorMod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

export function isLeapYear(definition: CalendarDefinition, year: number): boolean {
  requireSupportedCalendarYear(definition, year);
  return definition.leap != null && floorMod(year - definition.leap.start_year, definition.leap.interval) === 0;
}

interface YearCounts {
  baseMonthDays: number;
  extraMonthDays: number;
  baseDays: number;
  extraDays: number;
  specialDaysBySlot: NonNullable<CalendarDefinition["special_days"]>[];
}

function yearCounts(definition: CalendarDefinition): YearCounts {
  let baseMonthDays = 0;
  let extraMonthDays = 0;
  for (const month of definition.months) {
    baseMonthDays += month.days;
    extraMonthDays += (month.leap_days ?? month.days) - month.days;
  }
  let baseDays = baseMonthDays;
  let extraDays = extraMonthDays;
  const specialDaysBySlot: YearCounts["specialDaysBySlot"] = Array.from(
    { length: definition.months.length + 1 },
    () => []
  );
  for (const specialDay of definition.special_days ?? []) {
    specialDaysBySlot[specialDay.after_month].push(specialDay);
    if (specialDay.leap_only) extraDays++;
    else baseDays++;
  }
  return { baseMonthDays, extraMonthDays, baseDays, extraDays, specialDaysBySlot };
}

function signedLeapCount(definition: CalendarDefinition, year: number): number {
  const leap = definition.leap;
  if (!leap) return 0;
  return (
    Math.floor((year - 1 - leap.start_year) / leap.interval) -
    Math.floor((definition.timeline_start_year - 1 - leap.start_year) / leap.interval)
  );
}

function yearStartDayFromCounts(definition: CalendarDefinition, year: number, counts: YearCounts): number {
  return (
    counts.baseDays * (year - definition.timeline_start_year) + counts.extraDays * signedLeapCount(definition, year)
  );
}

export function yearStartDay(definition: CalendarDefinition, year: number): number {
  requireSupportedCalendarYear(definition, year);
  return yearStartDayFromCounts(definition, year, yearCounts(definition));
}

function supportedDayRangeFromCounts(definition: CalendarDefinition, counts: YearCounts): [number, number] {
  const [minimumYear, maximumYear] = supportedYearRange(definition);
  // The exclusive upper boundary is one year beyond the public supported range.
  return [
    yearStartDayFromCounts(definition, minimumYear, counts),
    yearStartDayFromCounts(definition, maximumYear + 1, counts) - 1,
  ];
}

export function supportedDayRange(definition: CalendarDefinition): [number, number] {
  return supportedDayRangeFromCounts(definition, yearCounts(definition));
}

export function resolveYear(definition: CalendarDefinition, year: number): ResolvedYear {
  const isLeap = isLeapYear(definition, year);
  const counts = yearCounts(definition);
  const firstDay = yearStartDayFromCounts(definition, year, counts);
  let runningDay = firstDay;
  let runningMonthDays =
    counts.baseMonthDays * (year - definition.timeline_start_year) +
    counts.extraMonthDays * signedLeapCount(definition, year);
  const weekLength = definition.weekdays.length;
  const segments: ResolvedSegment[] = [];
  for (const [slot, specialDays] of counts.specialDaysBySlot.entries()) {
    if (slot) {
      const month = definition.months[slot - 1];
      const days = isLeap ? (month.leap_days ?? month.days) : month.days;
      segments.push({
        kind: "month",
        ordinal: slot,
        name: month.name,
        days,
        firstDay: runningDay,
        firstWeekdayIndex: floorMod(runningMonthDays, weekLength),
      });
      runningDay += days;
      runningMonthDays += days;
    }
    for (const specialDay of specialDays) {
      if (specialDay.leap_only && !isLeap) continue;
      segments.push({
        kind: "special",
        slug: specialDay.slug,
        name: specialDay.name,
        afterMonth: slot,
        leapOnly: specialDay.leap_only ?? false,
        day: runningDay,
      });
      runningDay++;
    }
  }
  return { year, isLeap, weekLength, firstDay, segments };
}

export function dateToDay(definition: CalendarDefinition, label: MonthDate | SpecialDate): number {
  const resolved = resolveYear(definition, label.year);
  for (const segment of resolved.segments) {
    if ("month" in label && segment.kind === "month" && segment.ordinal === label.month) {
      if (!Number.isInteger(label.day) || label.day < 1 || label.day > segment.days)
        throw new Error("Day is outside the month's effective length");
      return segment.firstDay + label.day - 1;
    }
    if ("special" in label && segment.kind === "special" && segment.slug === label.special) return segment.day;
  }
  throw new Error("Date label does not exist in this year");
}

function yearContainingDay(definition: CalendarDefinition, day: number, counts: YearCounts): number {
  const leap = definition.leap;
  if (!leap) return definition.timeline_start_year + Math.floor(day / counts.baseDays);
  // Each cycle starts with its one longer year, followed by base-length years.
  // Locate the year arithmetically, without a correction loop across years.
  // Bounded years, start years, and intervals keep intermediates below ~3e14, exact in number arithmetic.
  const cycleDays = counts.baseDays * leap.interval + counts.extraDays;
  const yearsToStart = definition.timeline_start_year - leap.start_year;
  const daysToStart =
    counts.baseDays * yearsToStart + counts.extraDays * Math.floor((yearsToStart + leap.interval - 1) / leap.interval);
  const completedCycles = Math.floor((daysToStart + day) / cycleDays);
  const remainingDays = floorMod(daysToStart + day, cycleDays);
  let year = leap.start_year + completedCycles * leap.interval;
  const leapYearDays = counts.baseDays + counts.extraDays;
  if (remainingDays >= leapYearDays) year += 1 + Math.floor((remainingDays - leapYearDays) / counts.baseDays);
  return year;
}

export function dayToDate(definition: CalendarDefinition, day: number): MonthDate | SpecialDate {
  const counts = yearCounts(definition);
  const [minimumDay, maximumDay] = supportedDayRangeFromCounts(definition, counts);
  if (!Number.isInteger(day) || day < minimumDay || day > maximumDay)
    throw new Error("Day is outside the supported range");
  const year = yearContainingDay(definition, day, counts);
  for (const segment of resolveYear(definition, year).segments) {
    if (segment.kind === "month") {
      if (segment.firstDay <= day && day < segment.firstDay + segment.days)
        return Object.freeze({ year, month: segment.ordinal, day: day - segment.firstDay + 1 });
    } else if (segment.day === day) return Object.freeze({ year, special: segment.slug });
  }
  throw new Error("Day does not exist in this year");
}

export function formatInWorldDateRange(
  definition: CalendarDefinition,
  dateRange: { start_day: number; end_day: number }
): string {
  const startDate = dayToDate(definition, dateRange.start_day);
  const endDate = dayToDate(definition, dateRange.end_day);

  function formatDate(date: MonthDate | SpecialDate): string {
    if ("special" in date) {
      const specialDay = definition.special_days?.find((special) => special.slug === date.special);
      return `${specialDay?.name ?? date.special}, ${date.year}`;
    }
    return `${definition.months[date.month - 1].name} ${date.day}, ${date.year}`;
  }

  if (dateRange.start_day === dateRange.end_day) return formatDate(startDate);
  if (
    "month" in startDate &&
    "month" in endDate &&
    startDate.year === endDate.year &&
    startDate.month === endDate.month
  ) {
    return `${definition.months[startDate.month - 1].name} ${startDate.day} – ${endDate.day}, ${startDate.year}`;
  }
  return `${formatDate(startDate)} – ${formatDate(endDate)}`;
}

export function currentDateSearch(definition: CalendarDefinition, currentDay: number): MonthDate | SpecialDate {
  return dayToDate(definition, currentDay);
}

// Full canonical search for the browse route, needing the loaded calendar.
// Feeding the output back is idempotent.
export function computeCanonicalSearch(
  definition: CalendarDefinition,
  search: CalendarSearch,
  currentDay: number
): CanonicalCalendarSearch {
  const currentDate = currentDateSearch(definition, currentDay);
  const year = search.year != null && isSupportedCalendarYear(definition, search.year) ? search.year : currentDate.year;
  const fallbackMonth = "month" in currentDate ? currentDate.month : 1;
  if ("special" in search && search.special) {
    const exists = (definition.special_days ?? []).some((special) => special.slug === search.special);
    return exists ? { year, special: search.special } : { year, month: fallbackMonth };
  }
  if (!("month" in search && search.month != null) && search.year == null && !("day" in search && search.day != null))
    return { ...currentDate };
  const rawMonth = ("month" in search ? search.month : undefined) ?? fallbackMonth;
  const month = Math.min(Math.max(rawMonth, 1), definition.months.length);
  const monthSegment = resolveYear(definition, year).segments.find(
    (segment) => segment.kind === "month" && segment.ordinal === month
  );
  const rawDay = "day" in search ? search.day : undefined;
  const dayValid = rawDay != null && monthSegment?.kind === "month" && rawDay >= 1 && rawDay <= monthSegment.days;
  return dayValid ? { year, month, day: rawDay } : { year, month };
}

export function isSameSearch(first: CalendarSearch, second: CalendarSearch): boolean {
  const firstValues = first as Record<string, unknown>;
  const secondValues = second as Record<string, unknown>;
  return (["year", "month", "day", "special"] as const).every((key) => firstValues[key] === secondValues[key]);
}

export function calendarSearchForYear(
  definition: CalendarDefinition,
  search: CalendarSearch,
  targetYear: number
): CalendarSearch {
  requireSupportedCalendarYear(definition, targetYear);
  return { ...search, year: targetYear };
}

function segmentToSearch(year: number, segment: ResolvedSegment): CalendarSearch {
  return segment.kind === "month" ? { year, month: segment.ordinal } : { year, special: segment.slug };
}

export function getYearNeighbors(
  definition: CalendarDefinition,
  year: number
): { prev: number | null; next: number | null } {
  requireSupportedCalendarYear(definition, year);
  const [minimumYear, maximumYear] = supportedYearRange(definition);
  return { prev: year === minimumYear ? null : year - 1, next: year === maximumYear ? null : year + 1 };
}

export function getSegmentNeighbors(
  definition: CalendarDefinition,
  year: number,
  currentIndex: number
): { prev: CalendarSearch | null; next: CalendarSearch | null } {
  const segments = resolveYear(definition, year).segments;
  const adjacentYears = getYearNeighbors(definition, year);
  let prev: CalendarSearch | null;
  if (currentIndex > 0) prev = segmentToSearch(year, segments[currentIndex - 1]);
  else if (adjacentYears.prev == null) prev = null;
  else {
    const previous = resolveYear(definition, adjacentYears.prev).segments;
    prev = segmentToSearch(adjacentYears.prev, previous[previous.length - 1]);
  }
  let next: CalendarSearch | null;
  if (currentIndex < segments.length - 1) next = segmentToSearch(year, segments[currentIndex + 1]);
  else if (adjacentYears.next == null) next = null;
  else {
    const following = resolveYear(definition, adjacentYears.next).segments;
    next = segmentToSearch(adjacentYears.next, following[0]);
  }
  return { prev, next };
}
