import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { calendarQueryOptions } from "@/api/calendar";
import { deleteCalendar, putCalendar } from "@/api/generated/sdk.gen";
import type { CalendarResponse } from "@/api/generated/types.gen";
import { CalendarLoadError } from "@/components/calendar/calendar-load-error";
import { CurrentDatePicker } from "@/components/calendar/current-date-picker";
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
import {
  MAX_DAYS_PER_MONTH,
  MAX_LEAP_INTERVAL,
  MAX_TIMELINE_START_YEAR_MAGNITUDE,
  parseCalendarSafeInteger,
} from "@/lib/calendar";
import {
  type CalendarFormValues,
  calendarFormSchema,
  editedCalendarDefinition,
  leapIntervalSchema,
  toDefinition,
  toFormValues,
  validationPath,
  yearSchema,
} from "@/lib/calendar-settings";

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

  const pickerError = useRef<string | null>(null);
  const form = useForm<CalendarFormValues>({
    resolver: async (values, context, options) => {
      const result = await zodResolver(calendarFormSchema)(values, context, options);
      return pickerError.current
        ? { values: {}, errors: { ...result.errors, current_day: { type: "picker", message: pickerError.current } } }
        : result;
    },
    defaultValues: toFormValues(calendar?.definition ?? null, calendar?.current_day ?? 0),
  });
  const definitionValuesKey = JSON.stringify({ ...form.watch(), current_day: undefined });
  const editedDefinition = useMemo(() => {
    return editedCalendarDefinition(JSON.parse(definitionValuesKey));
  }, [definitionValuesKey]);
  const onPickerValidation = useCallback(
    (message: string | null) => {
      pickerError.current = message;
      if (message) form.setError("current_day", { type: "picker", message });
      else if (form.getFieldState("current_day").error?.type === "picker") form.clearErrors("current_day");
    },
    [form]
  );
  const weekdays = useFieldArray({ control: form.control, name: "weekdays" });
  const months = useFieldArray({ control: form.control, name: "months" });
  const specialDays = useFieldArray({ control: form.control, name: "special_days" });

  const saveMutation = useMutation({
    mutationFn: async (values: CalendarFormValues) => {
      form.clearErrors("root");
      await putCalendar({
        path: { slug: campaignSlug },
        body: { definition: toDefinition(values), current_day: values.current_day },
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

        <section className="space-y-2" aria-labelledby="calendar-weekdays-heading">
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
                size="icon"
                className="text-muted-foreground hover:text-destructive"
                aria-label={`Remove weekday ${index + 1}`}
                onClick={() => weekdays.remove(index)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {weekdayArrayError && (
            <p className="text-sm font-medium text-destructive" role="alert">
              {weekdayArrayError}
            </p>
          )}
        </section>

        <section className="space-y-2" aria-labelledby="calendar-months-heading">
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
                  size="icon"
                  className="text-muted-foreground hover:text-destructive"
                  aria-label={`Remove month ${index + 1}`}
                  onClick={() => months.remove(index)}
                >
                  <Trash2 />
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

        <section className="space-y-2" aria-labelledby="calendar-special-days-heading">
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
                          max={months.fields.length}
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
                    size="icon"
                    className="text-muted-foreground hover:text-destructive"
                    aria-label={`Remove special day ${index + 1}`}
                    onClick={() => specialDays.remove(index)}
                  >
                    <Trash2 />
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

                      // Hidden leap fields still validate, so reset any value they would reject.
                      if (!leapIntervalSchema.safeParse(form.getValues("leap_interval")).success) {
                        form.setValue("leap_interval", 4);
                      }
                      if (!yearSchema.safeParse(form.getValues("leap_start_year")).success) {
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
                        max={MAX_LEAP_INTERVAL}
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
                        min={-MAX_TIMELINE_START_YEAR_MAGNITUDE}
                        max={MAX_TIMELINE_START_YEAR_MAGNITUDE}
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

        <section className="space-y-3" aria-labelledby="calendar-timeline-heading">
          <h3 id="calendar-timeline-heading" className="text-sm font-medium">
            Timeline
          </h3>
          <div className="flex flex-wrap gap-3">
            <FormField
              control={form.control}
              name="timeline_start_year"
              render={({ field }) => (
                <FormItem className="w-36">
                  <FormLabel>Timeline start year</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={-MAX_TIMELINE_START_YEAR_MAGNITUDE}
                      max={MAX_TIMELINE_START_YEAR_MAGNITUDE}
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
          <FormField
            control={form.control}
            name="current_day"
            render={({ field }) => (
              <FormItem>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Current date</legend>
                  <CurrentDatePicker
                    definition={editedDefinition}
                    currentDay={field.value}
                    onChange={field.onChange}
                    onValidation={onPickerValidation}
                  />
                  <FormMessage />
                </fieldset>
              </FormItem>
            )}
          />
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
    <fieldset className="flex h-10 flex-col">
      <legend className="sr-only">Reorder {label}</legend>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-5 w-6 [&_svg]:size-3"
        disabled={index === 0}
        aria-label={`Move ${label} up`}
        onClick={() => move(index, index - 1)}
      >
        <ArrowUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-5 w-6 [&_svg]:size-3"
        disabled={index === count - 1}
        aria-label={`Move ${label} down`}
        onClick={() => move(index, index + 1)}
      >
        <ArrowDown />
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
                  Configure the campaign&apos;s weekdays, months, special days, leap rule, timeline start year, and
                  current date.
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
            This deletes the campaign&apos;s calendar configuration and cannot be undone. Chronicle entries with
            in-world dates will have their dates hidden until a calendar is configured again.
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
