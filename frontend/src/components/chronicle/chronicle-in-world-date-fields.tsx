import { useCallback } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { CalendarResponse } from "@/api/generated";
import { CurrentDatePicker } from "@/components/calendar/current-date-picker";
import type { EditorFormValues } from "@/components/chronicle/chronicle-entry-page-editor";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

interface ChronicleInWorldDateFieldsProps {
  form: UseFormReturn<EditorFormValues>;
  calendar: CalendarResponse;
  canAdvance: boolean;
  onValidation: (fieldName: "startDay" | "endDay", message: string | null) => void;
}

export function ChronicleInWorldDateFields({
  form,
  calendar,
  canAdvance,
  onValidation,
}: ChronicleInWorldDateFieldsProps) {
  const startDay = form.watch("startDay");
  const endDay = form.watch("endDay");
  const onStartValidation = useCallback((message: string | null) => onValidation("startDay", message), [onValidation]);
  const onEndValidation = useCallback((message: string | null) => onValidation("endDay", message), [onValidation]);

  return (
    <section className="space-y-3" aria-labelledby="in-world-date-heading">
      <div className="flex items-center gap-3">
        <h2 id="in-world-date-heading" className="text-sm font-medium">
          In-world date
        </h2>
        {startDay !== null && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              form.setValue("startDay", null);
              form.setValue("endDay", null);
              onValidation("startDay", null);
              onValidation("endDay", null);
              form.clearErrors(["startDay", "endDay"]);
            }}
          >
            Clear date
          </Button>
        )}
      </div>
      {startDay === null && (
        <Button type="button" variant="outline" onClick={() => form.setValue("startDay", calendar.current_day)}>
          Set in-world date
        </Button>
      )}
      {startDay !== null && (
        <>
          <FormField
            control={form.control}
            name="startDay"
            render={() => (
              <FormItem>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Starts on</legend>
                  <CurrentDatePicker
                    definition={calendar.definition}
                    currentDay={startDay}
                    yearLabel="Year"
                    onChange={(day) => form.setValue("startDay", day, { shouldValidate: true })}
                    onValidation={onStartValidation}
                  />
                </fieldset>
                <FormMessage />
              </FormItem>
            )}
          />
          {endDay === null && (
            <Button type="button" variant="outline" onClick={() => form.setValue("endDay", startDay)}>
              Add end date
            </Button>
          )}
          {endDay !== null && (
            <FormField
              control={form.control}
              name="endDay"
              render={() => (
                <FormItem>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">Ends on</legend>
                    <CurrentDatePicker
                      definition={calendar.definition}
                      currentDay={endDay}
                      yearLabel="Year"
                      onChange={(day) => form.setValue("endDay", day, { shouldValidate: true })}
                      onValidation={onEndValidation}
                    />
                  </fieldset>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      form.setValue("endDay", null, { shouldValidate: true });
                      onValidation("endDay", null);
                      form.clearErrors("endDay");
                    }}
                  >
                    Use start date as end
                  </Button>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          {canAdvance && (
            <FormField
              control={form.control}
              name="advanceCurrentDate"
              render={({ field }) => (
                <FormItem className="flex items-center gap-2 space-y-0">
                  <FormControl>
                    <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
                  </FormControl>
                  <FormLabel>Advance current date to this entry's end</FormLabel>
                </FormItem>
              )}
            />
          )}
        </>
      )}
    </section>
  );
}
