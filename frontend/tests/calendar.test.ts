import assert from "node:assert/strict";
import test from "node:test";
import {
  calendarDefinitionSchema,
  calendarSearchForYear,
  computeCanonicalSearch,
  resolveYear,
} from "../src/lib/calendar.ts";

test("changing year preserves the canonical month and highlighted day", () => {
  assert.deepEqual(calendarSearchForYear({ year: 1372, month: 7, day: 12 }, 1373), {
    year: 1373,
    month: 7,
    day: 12,
  });
});

test("changing year preserves a leap-only special when it does not occur in the target year", () => {
  const definition = calendarDefinitionSchema.parse({
    schema_version: 1,
    name: "Special-day test",
    weekdays: ["A", "B"],
    months: [{ name: "One", days: 10 }],
    special_days: [{ slug: "shieldmeet", name: "Shieldmeet", after_month: 1, leap_only: true }],
    leap: { interval: 4, start_year: 0 },
    default_year: 1372,
    default_month: 1,
  });
  const targetSearch = calendarSearchForYear({ year: 1372, special: "shieldmeet" }, 1373);

  assert.equal(
    resolveYear(definition, 1373).segments.some(
      (segment) => segment.kind === "special" && segment.slug === "shieldmeet"
    ),
    false
  );
  assert.deepEqual(targetSearch, { year: 1373, special: "shieldmeet" });
  assert.deepEqual(computeCanonicalSearch(definition, targetSearch), targetSearch);
});
