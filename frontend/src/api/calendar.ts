import { queryOptions } from "@tanstack/react-query";
import { getCalendar } from "@/api/generated/sdk.gen";
import type { CalendarDefinition, CalendarResponse } from "@/api/generated/types.gen";
import { calendarDefinitionSchema } from "@/lib/calendar";

export async function fetchCalendar(slug: string): Promise<CalendarResponse | null> {
  const result = await getCalendar({ path: { slug }, throwOnError: false });
  if (result.error) {
    if (result.response?.status === 404) return null;
    throw result.error;
  }
  if (!result.data) {
    throw new Error("Calendar response did not include data");
  }

  const definition: CalendarDefinition = calendarDefinitionSchema.parse(result.data.definition);
  return { ...result.data, definition };
}

export function calendarQueryOptions(slug: string) {
  return queryOptions({
    queryKey: ["campaign", slug, "calendar"],
    queryFn: () => fetchCalendar(slug),
  });
}
