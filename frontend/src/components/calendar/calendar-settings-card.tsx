import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useMemo, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";
import { calendarQueryOptions } from "@/api/calendar";
import { deleteCalendar, putCalendar } from "@/api/generated/sdk.gen";
import type { CalendarDefinition, CalendarResponse } from "@/api/generated/types.gen";
import { CalendarLoadError } from "@/components/calendar/calendar-load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  MAX_CALENDAR_YEAR,
  MAX_DAYS_PER_MONTH,
  MIN_CALENDAR_YEAR,
  parseCalendarSafeInteger,
  slugSchema,
} from "@/lib/calendar";

const SAFE_INTEGER_MESSAGE = `Must be a whole number from ${MIN_CALENDAR_YEAR} to ${MAX_CALENDAR_YEAR}`;
const safeIntegerSchema = z
  .number()
  .int(SAFE_INTEGER_MESSAGE)
  .min(MIN_CALENDAR_YEAR, SAFE_INTEGER_MESSAGE)
  .max(MAX_CALENDAR_YEAR, SAFE_INTEGER_MESSAGE);
const monthDaysSchema = safeIntegerSchema
  .min(1, "Must be at least 1 day")
  .max(MAX_DAYS_PER_MONTH, `Must be at most ${MAX_DAYS_PER_MONTH} days`);

const monthSchema = z
  .object({
    name: z.string().min(1, "Required"),
    days: monthDaysSchema,
    leap_days: monthDaysSchema.nullable().optional(),
  })
  .refine((month) => month.leap_days == null || month.leap_days >= month.days, {
    message: "Leap days must be at least the regular days",
    path: ["leap_days"],
  });

const specialDaySchema = z.object({
  slug: slugSchema,
  name: z.string().min(1, "Required"),
  after_month: safeIntegerSchema.min(0, "Cannot be negative"),
  leap_only: z.boolean(),
});

const formSchema = z
  .object({
    name: z.string().min(1, "Required"),
    weekdays: z.array(z.object({ value: z.string().min(1, "Required") })).min(1, "Add at least one weekday"),
    months: z.array(monthSchema).min(1, "Add at least one month"),
    special_days: z.array(specialDaySchema),
    leap_enabled: z.boolean(),
    leap_interval: safeIntegerSchema.min(1, "Must be at least 1"),
    leap_start_year: safeIntegerSchema,
    default_year: safeIntegerSchema,
    default_month: safeIntegerSchema.min(1),
  })
  .superRefine((values, context) => {
    if (values.default_month > values.months.length) {
      context.addIssue({
        code: "custom",
        path: ["default_month"],
        message: "Outside configured months",
      });
    }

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

type CalendarFormValues = z.infer<typeof formSchema>;

interface ValidationDetail {
  loc?: (string | number)[];
  msg?: string;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function numericInputValue(value: string): number {
  return parseCalendarSafeInteger(value) ?? Number.NaN;
}

function toFormValues(definition: CalendarDefinition | null): CalendarFormValues {
  if (!definition) {
    return {
      name: "",
      weekdays: [{ value: "Day 1" }],
      months: [{ name: "Month 1", days: 30, leap_days: null }],
      special_days: [],
      leap_enabled: false,
      leap_interval: 4,
      leap_start_year: 0,
      default_year: 1,
      default_month: 1,
    };
  }

  return {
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
    default_year: definition.default_year,
    default_month: definition.default_month,
  };
}

function toDefinition(values: CalendarFormValues): CalendarDefinition {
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
    default_year: values.default_year,
    default_month: values.default_month,
  };
}

function validationPath(location: (string | number)[], values: CalendarFormValues): string | null {
  if (location[0] !== "body") return null;

  const path = location.slice(1);
  if (path.length === 1 && ["name", "default_year", "default_month"].includes(String(path[0]))) {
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

function validationDetails(error: unknown): ValidationDetail[] | null {
  if (typeof error !== "object" || error === null || !("detail" in error)) return null;
  const detail = (error as { detail?: unknown }).detail;
  return Array.isArray(detail) ? (detail as ValidationDetail[]) : null;
}

function arrayErrorMessage(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const message = (error as { message?: unknown }).message;
  if (typeof message === "string") return message;
  const rootMessage = (error as { root?: { message?: unknown } }).root?.message;
  return typeof rootMessage === "string" ? rootMessage : null;
}

function CalendarEditorForm({
  campaignSlug,
  calendar,
  onSaved,
}: {
  campaignSlug: string;
  calendar: CalendarResponse | null;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const lockedSlugs = useMemo(
    () => new Set((calendar?.definition.special_days ?? []).map((special) => special.slug)),
    [calendar]
  );

  const form = useForm<CalendarFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: toFormValues(calendar?.definition ?? null),
  });
  const weekdays = useFieldArray({ control: form.control, name: "weekdays" });
  const months = useFieldArray({ control: form.control, name: "months" });
  const specialDays = useFieldArray({ control: form.control, name: "special_days" });

  const saveMutation = useMutation({
    mutationFn: async (values: CalendarFormValues) => {
      form.clearErrors("root");
      await putCalendar({
        path: { slug: campaignSlug },
        body: toDefinition(values),
        throwOnError: true,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries(calendarQueryOptions(campaignSlug));
      onSaved();
    },
    onError: (error: unknown) => {
      const detail = validationDetails(error);
      if (!detail) {
        form.setError("root.server", { message: "Failed to save the calendar. Try again." });
        return;
      }

      const rootMessages: string[] = [];
      for (const item of detail) {
        const path = validationPath(item.loc ?? [], form.getValues());
        if (!path) {
          rootMessages.push(item.msg ?? "The calendar definition is invalid.");
          continue;
        }
        form.setError(path as never, { message: item.msg ?? "Invalid value" });
      }
      if (rootMessages.length > 0 || detail.length === 0) {
        form.setError("root.server", {
          message: [...new Set(rootMessages)].join(" ") || "The calendar definition is invalid.",
        });
      }
    },
  });

  const weekdayArrayError = arrayErrorMessage(form.formState.errors.weekdays);
  const monthArrayError = arrayErrorMessage(form.formState.errors.months);

  return (
    <Form {...form}>
      <form className="space-y-6" onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))} noValidate>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Calendar name</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <section className="space-y-3" aria-labelledby="calendar-weekdays-heading">
          <div className="flex items-center justify-between gap-3">
            <h3 id="calendar-weekdays-heading" className="text-sm font-medium">
              Weekdays
            </h3>
            <Button type="button" variant="outline" size="sm" onClick={() => weekdays.append({ value: "" })}>
              Add weekday
            </Button>
          </div>
          {weekdays.fields.map((item, index) => (
            <div key={item.id} className="flex items-start gap-2">
              <FormField
                control={form.control}
                name={`weekdays.${index}.value`}
                render={({ field }) => (
                  <FormItem className="flex-1">
                    <FormLabel className="sr-only">Weekday {index + 1}</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <ReorderButtons
                label={`weekday ${index + 1}`}
                index={index}
                count={weekdays.fields.length}
                move={weekdays.move}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Remove weekday ${index + 1}`}
                onClick={() => weekdays.remove(index)}
              >
                Remove
              </Button>
            </div>
          ))}
          {weekdayArrayError && (
            <p className="text-sm font-medium text-destructive" role="alert">
              {weekdayArrayError}
            </p>
          )}
        </section>

        <section className="space-y-3" aria-labelledby="calendar-months-heading">
          <div className="flex items-center justify-between gap-3">
            <h3 id="calendar-months-heading" className="text-sm font-medium">
              Months
            </h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => months.append({ name: "", days: 30, leap_days: null })}
            >
              Add month
            </Button>
          </div>
          {months.fields.map((item, index) => (
            <div key={item.id} className="flex flex-wrap items-start gap-2 rounded-md border border-border p-3">
              <FormField
                control={form.control}
                name={`months.${index}.name`}
                render={({ field }) => (
                  <FormItem className="min-w-40 flex-1">
                    <FormLabel>Name</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name={`months.${index}.days`}
                render={({ field }) => (
                  <FormItem className="w-28">
                    <FormLabel>Days</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={1}
                        max={MAX_DAYS_PER_MONTH}
                        step={1}
                        {...field}
                        value={Number.isNaN(field.value) ? "" : field.value}
                        onChange={(event) => field.onChange(numericInputValue(event.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name={`months.${index}.leap_days`}
                render={({ field }) => (
                  <FormItem className="w-32">
                    <FormLabel>Leap days</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={1}
                        max={MAX_DAYS_PER_MONTH}
                        step={1}
                        {...field}
                        value={field.value ?? ""}
                        onChange={(event) =>
                          field.onChange(event.target.value === "" ? null : numericInputValue(event.target.value))
                        }
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="flex items-start gap-2 pt-7">
                <ReorderButtons
                  label={`month ${index + 1}`}
                  index={index}
                  count={months.fields.length}
                  move={months.move}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove month ${index + 1}`}
                  onClick={() => months.remove(index)}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))}
          {monthArrayError && (
            <p className="text-sm font-medium text-destructive" role="alert">
              {monthArrayError}
            </p>
          )}
        </section>

        <section className="space-y-3" aria-labelledby="calendar-special-days-heading">
          <div className="flex items-center justify-between gap-3">
            <h3 id="calendar-special-days-heading" className="text-sm font-medium">
              Special days
            </h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                specialDays.append({
                  slug: "",
                  name: "",
                  after_month: 0,
                  leap_only: false,
                })
              }
            >
              Add special day
            </Button>
          </div>
          {specialDays.fields.map((item, index) => {
            const slugLocked = lockedSlugs.has(item.slug);
            return (
              <div key={item.id} className="flex flex-wrap items-start gap-2 rounded-md border border-border p-3">
                <FormField
                  control={form.control}
                  name={`special_days.${index}.name`}
                  render={({ field }) => (
                    <FormItem className="min-w-40 flex-1">
                      <FormLabel>Name</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          onChange={(event) => {
                            const currentSlug = form.getValues(`special_days.${index}.slug`);
                            const shouldSuggest = !slugLocked && (!currentSlug || currentSlug === slugify(field.value));
                            field.onChange(event);
                            if (shouldSuggest) {
                              form.setValue(`special_days.${index}.slug`, slugify(event.target.value), {
                                shouldDirty: true,
                                shouldValidate: form.formState.isSubmitted,
                              });
                            }
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`special_days.${index}.slug`}
                  render={({ field }) => (
                    <FormItem className="min-w-40 flex-1">
                      <FormLabel>Slug</FormLabel>
                      <FormControl>
                        <Input {...field} readOnly={slugLocked} aria-readonly={slugLocked} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`special_days.${index}.after_month`}
                  render={({ field }) => (
                    <FormItem className="w-36">
                      <FormLabel>After month</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={MAX_CALENDAR_YEAR}
                          step={1}
                          {...field}
                          value={Number.isNaN(field.value) ? "" : field.value}
                          onChange={(event) => field.onChange(numericInputValue(event.target.value))}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`special_days.${index}.leap_only`}
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2 space-y-0 pt-9">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(checked) => field.onChange(checked === true)}
                        />
                      </FormControl>
                      <FormLabel>Leap only</FormLabel>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="flex items-start gap-2 pt-7">
                  <ReorderButtons
                    label={`special day ${index + 1}`}
                    index={index}
                    count={specialDays.fields.length}
                    move={specialDays.move}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove special day ${index + 1}`}
                    onClick={() => specialDays.remove(index)}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            );
          })}
        </section>

        <section className="space-y-3" aria-labelledby="calendar-leap-rule-heading">
          <h3 id="calendar-leap-rule-heading" className="text-sm font-medium">
            Leap rule
          </h3>
          <FormField
            control={form.control}
            name="leap_enabled"
            render={({ field }) => (
              <FormItem className="flex flex-wrap items-center gap-2 space-y-0">
                <FormControl>
                  <Checkbox
                    checked={field.value}
                    onCheckedChange={(checked) => {
                      const enabled = checked === true;
                      field.onChange(enabled);
                      if (enabled) return;

                      const interval = form.getValues("leap_interval");
                      const startYear = form.getValues("leap_start_year");
                      if (!Number.isSafeInteger(interval) || interval < 1) {
                        form.setValue("leap_interval", 4);
                      }
                      if (!Number.isSafeInteger(startYear)) {
                        form.setValue("leap_start_year", 0);
                      }
                      form.clearErrors(["leap_interval", "leap_start_year"]);
                    }}
                  />
                </FormControl>
                <FormLabel>Enable leap rule</FormLabel>
                <FormMessage className="basis-full" />
              </FormItem>
            )}
          />
          {form.watch("leap_enabled") && (
            <div className="flex flex-wrap gap-3">
              <FormField
                control={form.control}
                name="leap_interval"
                render={({ field }) => (
                  <FormItem className="w-36">
                    <FormLabel>Every N years</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={1}
                        max={MAX_CALENDAR_YEAR}
                        step={1}
                        {...field}
                        value={Number.isNaN(field.value) ? "" : field.value}
                        onChange={(event) => field.onChange(numericInputValue(event.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="leap_start_year"
                render={({ field }) => (
                  <FormItem className="w-36">
                    <FormLabel>Start year</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={MIN_CALENDAR_YEAR}
                        max={MAX_CALENDAR_YEAR}
                        step={1}
                        {...field}
                        value={Number.isNaN(field.value) ? "" : field.value}
                        onChange={(event) => field.onChange(numericInputValue(event.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          )}
        </section>

        <section className="space-y-3" aria-labelledby="calendar-default-view-heading">
          <h3 id="calendar-default-view-heading" className="text-sm font-medium">
            Default view
          </h3>
          <div className="flex flex-wrap gap-3">
            <FormField
              control={form.control}
              name="default_year"
              render={({ field }) => (
                <FormItem className="w-36">
                  <FormLabel>Default year</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={MIN_CALENDAR_YEAR}
                      max={MAX_CALENDAR_YEAR}
                      step={1}
                      {...field}
                      value={Number.isNaN(field.value) ? "" : field.value}
                      onChange={(event) => field.onChange(numericInputValue(event.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="default_month"
              render={({ field }) => (
                <FormItem className="w-52">
                  <FormLabel>Default month</FormLabel>
                  <Select value={String(field.value)} onValueChange={(value) => field.onChange(Number(value))}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select a month" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {months.fields.map((item, index) => (
                        <SelectItem key={item.id} value={String(index + 1)}>
                          {form.watch(`months.${index}.name`) || `Month ${index + 1}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </section>

        {form.formState.errors.root?.server?.message && (
          <p className="text-sm font-medium text-destructive" role="alert">
            {form.formState.errors.root.server.message}
          </p>
        )}

        <Button type="submit" disabled={saveMutation.isPending}>
          {saveMutation.isPending ? "Saving…" : "Save calendar"}
        </Button>
      </form>
    </Form>
  );
}

function ReorderButtons({
  label,
  index,
  count,
  move,
}: {
  label: string;
  index: number;
  count: number;
  move: (from: number, to: number) => void;
}) {
  return (
    <fieldset className="flex flex-col">
      <legend className="sr-only">Reorder {label}</legend>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={index === 0}
        aria-label={`Move ${label} up`}
        onClick={() => move(index, index - 1)}
      >
        <ArrowUp className="size-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={index === count - 1}
        aria-label={`Move ${label} down`}
        onClick={() => move(index, index + 1)}
      >
        <ArrowDown className="size-4" />
      </Button>
    </fieldset>
  );
}

export function CalendarSettingsCard({ campaignSlug }: { campaignSlug: string }) {
  const queryClient = useQueryClient();
  const { data: calendar, isError, isSuccess, refetch, isFetching } = useQuery(calendarQueryOptions(campaignSlug));
  const [editOpen, setEditOpen] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await deleteCalendar({
        path: { slug: campaignSlug },
        throwOnError: true,
      });
    },
    onSuccess: () => queryClient.invalidateQueries(calendarQueryOptions(campaignSlug)),
  });

  if (isError) {
    return <CalendarLoadError retry={refetch} isRetrying={isFetching} />;
  }
  if (!isSuccess) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Calendar</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {calendar ? (
          <p className="text-sm text-muted-foreground">
            {calendar.definition.name} — {calendar.definition.months.length} months,{" "}
            {calendar.definition.weekdays.length}-day week.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No calendar configured yet.</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Dialog open={editOpen} onOpenChange={setEditOpen}>
            <DialogTrigger asChild>
              <Button>{calendar ? "Edit calendar" : "Set up calendar"}</Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{calendar ? "Edit calendar" : "Set up calendar"}</DialogTitle>
                <DialogDescription>
                  Configure the campaign&apos;s weekdays, months, special days, leap rule, and default view.
                </DialogDescription>
              </DialogHeader>
              <CalendarEditorForm
                campaignSlug={campaignSlug}
                calendar={calendar ?? null}
                onSaved={() => setEditOpen(false)}
              />
            </DialogContent>
          </Dialog>

          {calendar && (
            <RemoveCalendarDialog
              onConfirm={() => deleteMutation.mutateAsync()}
              pending={deleteMutation.isPending}
              failed={deleteMutation.isError}
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function RemoveCalendarDialog({
  onConfirm,
  pending,
  failed,
}: {
  onConfirm: () => Promise<void>;
  pending: boolean;
  failed: boolean;
}) {
  const [open, setOpen] = useState(false);

  async function confirmRemoval() {
    try {
      await onConfirm();
      setOpen(false);
    } catch {
      // The mutation exposes the failure below and keeps the confirmation open for retry.
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="destructive">
          Remove calendar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove calendar?</DialogTitle>
          <DialogDescription>
            This deletes the campaign&apos;s calendar configuration and cannot be undone.
          </DialogDescription>
        </DialogHeader>
        {failed && (
          <p className="text-sm font-medium text-destructive" role="alert">
            Failed to remove the calendar. Try again.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={confirmRemoval}>
            {pending ? "Removing…" : "Remove"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
