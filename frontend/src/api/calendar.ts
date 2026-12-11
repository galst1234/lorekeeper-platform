import { queryOptions } from "@tanstack/react-query";
import { getCalendarEntriesQueryKey } from "@/api/generated/@tanstack/react-query.gen";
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

export function calendarEntriesQueryKey(slug: string) {
  const [queryKey] = getCalendarEntriesQueryKey({ path: { slug }, query: { start_day: 0, end_day: 0 } });
  // Omit the range so invalidation matches every cached range for this campaign.
  return [{ _id: queryKey._id, baseUrl: queryKey.baseUrl, path: queryKey.path }];
}
