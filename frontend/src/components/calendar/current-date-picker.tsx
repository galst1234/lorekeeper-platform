import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import type { CalendarDefinition } from "@/api/generated/types.gen";
import { Form, FormControl, FormField, FormItem, FormLabel } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseCalendarSafeInteger, supportedYearRange } from "@/lib/calendar";
import {
  type CurrentDatePickerInput,
  currentDatePickerState,
  currentDateSegmentOptions,
  pickerInputToDay,
} from "@/lib/calendar-settings";

export function CurrentDatePicker({
  definition,
  currentDay,
  onChange,
  onValidation,
  yearLabel = "Current year",
}: {
  definition: CalendarDefinition | null;
  currentDay: number;
  onChange: (day: number) => void;
  onValidation: (message: string | null) => void;
  yearLabel?: string;
}) {
  const state = useMemo(() => currentDatePickerState(definition, currentDay), [definition, currentDay]);
  // Retain incomplete input text while editing; only successful conversions update current_day.
  const pickerForm = useForm<CurrentDatePickerInput>({
    defaultValues: state.input ?? { year: "", segment: "", day: "" },
  });
  const { reset } = pickerForm;
  useEffect(() => {
    reset(state.input ?? { year: "", segment: "", day: "" });
    onValidation(state.error);
  }, [reset, state, onValidation]);

  const input = pickerForm.watch();
  const year = parseCalendarSafeInteger(input.year);
  const options = definition && year != null ? currentDateSegmentOptions(definition, year) : [];
  const selectedSegment = options.find((option) => option.value === input.segment);
  const [minimumYear, maximumYear] = definition ? supportedYearRange(definition) : [undefined, undefined];

  function updateInput(name: keyof CurrentDatePickerInput, value: string) {
    const nextInput = { ...pickerForm.getValues(), [name]: value };
    pickerForm.setValue(name, value);
    if (!definition) return;
    const result = pickerInputToDay(definition, nextInput);
    onValidation(result.error ?? null);
    if (result.day != null) onChange(result.day);
  }

  if (!state.input) {
    return (
      <Input
        disabled
        value="Complete a valid calendar definition to choose the current date."
        aria-label="Current date unavailable"
      />
    );
  }

  return (
    <Form {...pickerForm}>
      {state.error && <p className="text-sm text-muted-foreground">{state.error}</p>}
      <div className="flex flex-wrap items-start gap-3">
        <FormField
          control={pickerForm.control}
          name="year"
          render={({ field }) => (
            <FormItem className="w-40">
              <FormLabel>{yearLabel}</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  type="number"
                  step={1}
                  min={minimumYear}
                  max={maximumYear}
                  onChange={(event) => updateInput("year", event.target.value)}
                />
              </FormControl>
            </FormItem>
          )}
        />
        <FormField
          control={pickerForm.control}
          name="segment"
          render={({ field }) => (
            <FormItem className="min-w-48">
              <FormLabel>Month or special day</FormLabel>
              <Select
                value={selectedSegment ? field.value : ""}
                onValueChange={(value) => updateInput("segment", value)}
                disabled={options.length === 0}
              >
                <FormControl>
                  <SelectTrigger onBlur={field.onBlur} ref={field.ref}>
                    <SelectValue placeholder="Choose a month or special day" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          )}
        />
        {input.segment.startsWith("month:") && (
          <FormField
            control={pickerForm.control}
            name="day"
            render={({ field }) => (
              <FormItem className="w-24">
                <FormLabel>Day</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type="number"
                    step={1}
                    min={1}
                    max={selectedSegment?.days ?? undefined}
                    onChange={(event) => updateInput("day", event.target.value)}
                  />
                </FormControl>
              </FormItem>
            )}
          />
        )}
      </div>
    </Form>
  );
}
