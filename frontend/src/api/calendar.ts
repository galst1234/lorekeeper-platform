import { queryOptions } from "@tanstack/react-query";
import { getCalendar } from "@/api/generated/sdk.gen";
import type { CalendarResponse } from "@/api/generated/types.gen";

export async function fetchCalendar(slug: string): Promise<CalendarResponse | null> {
  const result = await getCalendar({ path: { slug }, throwOnError: false });
  if (result.error) {
    if (result.response?.status === 404) return null;
    throw result.error;
  }
  if (!result.data) {
    throw new Error("Calendar response did not include data");
  }

  return result.data;
}

export function calendarQueryOptions(slug: string) {
  return queryOptions({
    queryKey: ["campaign", slug, "calendar"],
    queryFn: () => fetchCalendar(slug),
  });
}
