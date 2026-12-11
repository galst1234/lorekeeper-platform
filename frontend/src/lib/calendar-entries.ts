export function entriesCoveringDay<Entry extends { in_world_date: { start_day: number; end_day: number } }>(
  entries: readonly Entry[],
  day: number
): Entry[] {
  return entries.filter((entry) => entry.in_world_date.start_day <= day && entry.in_world_date.end_day >= day);
}
