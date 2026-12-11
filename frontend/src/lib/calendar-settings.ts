import { z } from "zod";
import type { CalendarDefinition } from "../api/generated/types.gen.ts";
import {
  dateToDay,
  dayToDate,
  MAX_DAYS_PER_MONTH,
  MAX_LEAP_INTERVAL,
  MAX_TIMELINE_START_YEAR_MAGNITUDE,
  parseCalendarSafeInteger,
  resolveYear,
  slugSchema,
  supportedDayRange,
} from "./calendar.ts";

const safeIntegerSchema = z.number().int();
export const yearSchema = safeIntegerSchema
  .min(-MAX_TIMELINE_START_YEAR_MAGNITUDE)
  .max(MAX_TIMELINE_START_YEAR_MAGNITUDE);
export const leapIntervalSchema = safeIntegerSchema.min(1, "Must be at least 1").max(MAX_LEAP_INTERVAL);
const nameSchema = z.string().trim().min(1, "Required").max(100);
const monthDaysSchema = safeIntegerSchema
  .min(1, "Must be at least 1 day")
  .max(MAX_DAYS_PER_MONTH, `Must be at most ${MAX_DAYS_PER_MONTH} days`);

const monthSchema = z
  .object({
    name: nameSchema,
    days: monthDaysSchema,
    leap_days: monthDaysSchema.nullable().optional(),
  })
  .refine((month) => month.leap_days == null || month.leap_days >= month.days, {
    message: "Leap days must be at least the regular days",
    path: ["leap_days"],
  });

const specialDaySchema = z.object({
  slug: slugSchema,
  name: nameSchema,
  after_month: safeIntegerSchema.min(0, "Cannot be negative"),
  leap_only: z.boolean(),
});

export const definitionFormSchema = z
  .object({
    name: nameSchema,
    weekdays: z
      .array(z.object({ value: nameSchema }))
      .min(1, "Add at least one weekday")
      .max(100),
    months: z.array(monthSchema).min(1, "Add at least one month").max(100),
    special_days: z.array(specialDaySchema).max(100),
    leap_enabled: z.boolean(),
    leap_interval: leapIntervalSchema,
    leap_start_year: yearSchema,
    timeline_start_year: yearSchema,
  })
  .superRefine((values, context) => {
    const seenSlugs = new Set<string>();
    values.special_days.forEach((special, index) => {
      if (seenSlugs.has(special.slug)) {
        context.addIssue({
          code: "custom",
          path: ["special_days", index, "slug"],
          message: "Duplicate slug",
        });
      }
      seenSlugs.add(special.slug);

      if (special.after_month > values.months.length) {
        context.addIssue({
          code: "custom",
          path: ["special_days", index, "after_month"],
          message: "Outside configured months",
        });
      }
    });

    const hasLeapEffect =
      values.months.some((month) => month.leap_days != null) ||
      values.special_days.some((special) => special.leap_only);
    if (hasLeapEffect && !values.leap_enabled) {
      context.addIssue({
        code: "custom",
        path: ["leap_enabled"],
        message: "Enable a leap rule to use leap effects",
      });
    }
  });

export const calendarFormSchema = definitionFormSchema
  .safeExtend({ current_day: safeIntegerSchema })
  .superRefine((values, context) => {
    if (!definitionFormSchema.safeParse(values).success) return;
    const [minimumDay, maximumDay] = supportedDayRange(toDefinition(values));
    if (values.current_day < minimumDay || values.current_day > maximumDay)
      context.addIssue({
        code: "custom",
        path: ["current_day"],
        message: "Current date is outside the supported range of this calendar",
      });
  });
export type CalendarFormValues = z.infer<typeof calendarFormSchema>;

export function editedCalendarDefinition(values: unknown): CalendarDefinition | null {
  const result = definitionFormSchema.safeParse(values);
  return result.success ? toDefinition(result.data) : null;
}

// These strings are transient input text, never part of the saved settings.
export interface CurrentDatePickerInput {
  year: string;
  segment: string;
  day: string;
}

export function currentDateSegmentOptions(definition: CalendarDefinition, year: number) {
  try {
    return resolveYear(definition, year).segments.map((segment) => ({
      value: segment.kind === "month" ? `month:${segment.ordinal}` : `special:${segment.slug}`,
      label: segment.name,
      days: segment.kind === "month" ? segment.days : null,
    }));
  } catch {
    return [];
  }
}

export function currentDatePickerState(definition: CalendarDefinition | null, currentDay: number) {
  if (!definition) return { input: null, options: [], error: null };
  try {
    const label = dayToDate(definition, currentDay);
    return {
      input: {
        year: String(label.year),
        segment: "month" in label ? `month:${label.month}` : `special:${label.special}`,
        day: "month" in label ? String(label.day) : "1",
      },
      options: currentDateSegmentOptions(definition, label.year),
      error: null,
    };
  } catch {
    // Keep the picker usable so an explicit pick can recover an out-of-range day.
    try {
      const label = dayToDate(definition, 0);
      return {
        input: {
          year: String(label.year),
          segment: "month" in label ? `month:${label.month}` : `special:${label.special}`,
          day: "month" in label ? String(label.day) : "1",
        },
        options: currentDateSegmentOptions(definition, label.year),
        error: "Current date is outside the supported range of this calendar. Choose a new date.",
      };
    } catch {
      return { input: null, options: [], error: null };
    }
  }
}

export function pickerInputToDay(
  definition: CalendarDefinition,
  input: CurrentDatePickerInput
): { day: number; error?: never } | { day?: never; error: string } {
  try {
    const year = parseCalendarSafeInteger(input.year);
    if (year == null) return { error: "Enter a whole year." };
    if (input.segment.startsWith("special:"))
      return { day: dateToDay(definition, { year, special: input.segment.slice(8) }) };
    const month = parseCalendarSafeInteger(input.segment.slice(6));
    const day = parseCalendarSafeInteger(input.day);
    if (!input.segment.startsWith("month:") || month == null || day == null)
      return { error: "Choose a segment and enter a whole day." };
    return { day: dateToDay(definition, { year, month, day }) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "This date does not exist in the edited calendar." };
  }
}

export function toFormValues(definition: CalendarDefinition | null, currentDay = 0): CalendarFormValues {
  if (!definition) {
    return {
      current_day: currentDay,
      name: "",
      weekdays: [{ value: "Day 1" }],
      months: [{ name: "Month 1", days: 30, leap_days: null }],
      special_days: [],
      leap_enabled: false,
      leap_interval: 4,
      leap_start_year: 0,
      timeline_start_year: 1,
    };
  }

  return {
    current_day: currentDay,
    name: definition.name,
    weekdays: definition.weekdays.map((value) => ({ value })),
    months: definition.months.map((month) => ({
      name: month.name,
      days: month.days,
      leap_days: month.leap_days ?? null,
    })),
    special_days: (definition.special_days ?? []).map((special) => ({
      slug: special.slug,
      name: special.name,
      after_month: special.after_month,
      leap_only: special.leap_only ?? false,
    })),
    leap_enabled: definition.leap != null,
    leap_interval: definition.leap?.interval ?? 4,
    leap_start_year: definition.leap?.start_year ?? 0,
    timeline_start_year: definition.timeline_start_year,
  };
}

export function toDefinition(values: z.infer<typeof definitionFormSchema>): CalendarDefinition {
  return {
    schema_version: 1,
    name: values.name,
    weekdays: values.weekdays.map((weekday) => weekday.value),
    months: values.months.map((month) => ({
      name: month.name,
      days: month.days,
      ...(month.leap_days != null ? { leap_days: month.leap_days } : {}),
    })),
    special_days: values.special_days.map((special) => ({
      slug: special.slug,
      name: special.name,
      after_month: special.after_month,
      leap_only: special.leap_only,
    })),
    leap: values.leap_enabled
      ? {
          interval: values.leap_interval,
          start_year: values.leap_start_year,
        }
      : null,
    timeline_start_year: values.timeline_start_year,
  };
}

export function validationPath(location: (string | number)[], values: CalendarFormValues): string | null {
  if (location[0] !== "body") return null;

  const path = location[1] === "definition" ? location.slice(2) : location.slice(1);
  if (path.length === 1 && ["name", "timeline_start_year", "current_day"].includes(String(path[0]))) {
    return String(path[0]);
  }
  if (path[0] === "weekdays") {
    if (path.length === 1) return "weekdays";
    if (path.length === 2 && typeof path[1] === "number" && path[1] >= 0 && path[1] < values.weekdays.length) {
      return `weekdays.${path[1]}.value`;
    }
    return null;
  }
  if (path[0] === "months") {
    if (path.length === 1) return "months";
    if (
      path.length === 3 &&
      typeof path[1] === "number" &&
      path[1] >= 0 &&
      path[1] < values.months.length &&
      ["name", "days", "leap_days"].includes(String(path[2]))
    ) {
      return `months.${path[1]}.${path[2]}`;
    }
    return null;
  }
  if (
    path[0] === "special_days" &&
    path.length === 3 &&
    typeof path[1] === "number" &&
    path[1] >= 0 &&
    path[1] < values.special_days.length &&
    ["slug", "name", "after_month", "leap_only"].includes(String(path[2]))
  ) {
    return `special_days.${path[1]}.${path[2]}`;
  }
  if (path[0] === "leap") {
    if (path.length === 1) return "leap_enabled";
    if (!values.leap_enabled || path.length !== 2) return null;
    if (path[1] === "interval") return "leap_interval";
    if (path[1] === "start_year") return "leap_start_year";
  }
  return null;
}
