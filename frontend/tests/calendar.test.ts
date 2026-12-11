import assert from "node:assert/strict";
import test from "node:test";
import type { CalendarDefinition } from "../src/api/generated/types.gen.ts";
import type { MonthDate, ResolvedSegment, SpecialDate } from "../src/lib/calendar.ts";
import * as calendar from "../src/lib/calendar.ts";
import { entriesCoveringDay } from "../src/lib/calendar-entries.ts";
import {
  calendarFormSchema,
  currentDatePickerState,
  editedCalendarDefinition,
  pickerInputToDay,
  toDefinition,
  toFormValues,
  validationPath,
} from "../src/lib/calendar-settings.ts";

test("calendar entries cover inclusive endpoints and preserve server ordering", () => {
  const entries = [
    { slug: "spanning", in_world_date: { start_day: -2, end_day: 2 } },
    { slug: "single", in_world_date: { start_day: 0, end_day: 0 } },
    { slug: "later", in_world_date: { start_day: 2, end_day: 4 } },
  ];
  assert.deepEqual(entriesCoveringDay(entries, -3), []);
  assert.deepEqual(entriesCoveringDay(entries, -2), [entries[0]]);
  assert.deepEqual(entriesCoveringDay(entries, 0), [entries[0], entries[1]]);
  assert.deepEqual(entriesCoveringDay(entries, 2), [entries[0], entries[2]]);
  assert.deepEqual(entriesCoveringDay(entries, 5), []);
  assert.deepEqual(entriesCoveringDay([], 0), []);
});

const dateRangeLabels: [MonthDate | SpecialDate, MonthDate | SpecialDate, string][] = [
  [{ year: 1372, month: 3, day: 3 }, { year: 1372, month: 3, day: 3 }, "Ches 3, 1372"],
  [{ year: 1372, month: 3, day: 3 }, { year: 1372, month: 3, day: 5 }, "Ches 3 – 5, 1372"],
  [{ year: 1372, month: 3, day: 30 }, { year: 1372, month: 4, day: 2 }, "Ches 30, 1372 – Tarsakh 2, 1372"],
  [{ year: 1372, month: 12, day: 30 }, { year: 1373, month: 1, day: 1 }, "Nightal 30, 1372 – Hammer 1, 1373"],
  [{ year: 1372, month: 3, day: 3 }, { year: 1373, month: 3, day: 5 }, "Ches 3, 1372 – Ches 5, 1373"],
  [{ year: 1372, special: "shieldmeet" }, { year: 1372, special: "shieldmeet" }, "Shieldmeet, 1372"],
  [{ year: 1372, special: "midsummer" }, { year: 1372, special: "shieldmeet" }, "Midsummer, 1372 – Shieldmeet, 1372"],
  [{ year: 1372, month: 7, day: 30 }, { year: 1372, special: "shieldmeet" }, "Flamerule 30, 1372 – Shieldmeet, 1372"],
  [{ year: 1372, special: "shieldmeet" }, { year: 1372, month: 8, day: 2 }, "Shieldmeet, 1372 – Eleasis 2, 1372"],
];
for (const [startDate, endDate, expectedLabel] of dateRangeLabels) {
  test(`in-world date label: ${expectedLabel}`, () => {
    const definition = harptos();
    assert.equal(
      calendar.formatInWorldDateRange(definition, {
        start_day: calendar.dateToDay(definition, startDate),
        end_day: calendar.dateToDay(definition, endDate),
      }),
      expectedLabel
    );
  });
}

test("in-world date labels support negative years and supported day boundaries", () => {
  const definition = gregorian();
  const [minimumDay, maximumDay] = calendar.supportedDayRange(definition);
  assert.equal(
    calendar.formatInWorldDateRange(definition, { start_day: minimumDay, end_day: maximumDay }),
    "January 1, -997976 – December 31, 1002024"
  );
});

test("settings retain timeline position while definition edits relabel the current date", () => {
  const values = toFormValues(gregorian(), 60);
  assert.equal(values.current_day, 60);
  assert.deepEqual(currentDatePickerState(toDefinition(values), values.current_day).input, {
    year: "2024",
    segment: "month:3",
    day: "1",
  });
  values.months[0].days = 32;
  assert.deepEqual(currentDatePickerState(toDefinition(values), values.current_day).input, {
    year: "2024",
    segment: "month:2",
    day: "29",
  });
  values.timeline_start_year = 2025;
  assert.deepEqual(currentDatePickerState(toDefinition(values), values.current_day).input, {
    year: "2025",
    segment: "month:3",
    day: "1",
  });
  assert.equal(values.current_day, 60);
});

test("new settings start on day zero, including a special day before the first month", () => {
  assert.equal(toFormValues(null).current_day, 0);
  const state = currentDatePickerState(small(4), 0);
  assert.deepEqual(state.input, { year: "4", segment: "special:leap", day: "1" });
  assert.deepEqual(
    state.options.map((option) => option.value),
    ["special:leap", "special:start", "month:1", "special:middle", "month:2", "special:end"]
  );
  assert.equal(pickerInputToDay(small(4), state.input).day, 0);
});

test("special-day and leap-rule edits relabel the stored day without moving it", () => {
  const values = toFormValues(harptos(), 213);
  assert.deepEqual(currentDatePickerState(toDefinition(values), values.current_day).input, {
    year: "1372",
    segment: "special:shieldmeet",
    day: "1",
  });
  values.leap_start_year = 1;
  assert.deepEqual(currentDatePickerState(toDefinition(values), values.current_day).input, {
    year: "1372",
    segment: "month:8",
    day: "1",
  });
  values.special_days = values.special_days.filter((special) => special.slug !== "midsummer");
  assert.deepEqual(currentDatePickerState(toDefinition(values), values.current_day).input, {
    year: "1372",
    segment: "month:8",
    day: "2",
  });
  assert.equal(values.current_day, 213);
});

test("picker rejects nonexistent labels without throwing and only offers active segments", () => {
  const definition = harptos();
  assert.ok(pickerInputToDay(definition, { year: "1373", segment: "special:shieldmeet", day: "1" }).error);
  for (const day of ["", "31", "NaN", "1.5"])
    assert.ok(pickerInputToDay(definition, { year: "1372", segment: "month:1", day }).error);
  assert.ok(pickerInputToDay(definition, { year: "", segment: "month:1", day: "1" }).error);
  assert.ok(pickerInputToDay(definition, { year: "1001373", segment: "month:1", day: "1" }).error);
  assert.equal(pickerInputToDay(definition, { year: "1372", segment: "special:shieldmeet", day: "" }).day, 213);
  assert.equal(
    currentDatePickerState(definition, 366).options.some((option) => option.value === "special:shieldmeet"),
    false
  );
});

test("settings reject out-of-range current dates and disable invalid in-progress definitions", () => {
  const values = toFormValues(gregorian(), 0);
  const [minimumDay, maximumDay] = calendar.supportedDayRange(toDefinition(values));
  for (const currentDay of [minimumDay, maximumDay])
    assert.equal(calendarFormSchema.safeParse({ ...values, current_day: currentDay }).success, true);
  for (const currentDay of [minimumDay - 1, maximumDay + 1]) {
    const result = calendarFormSchema.safeParse({ ...values, current_day: currentDay });
    assert.equal(result.success, false);
    assert.ok(result.error?.issues.some((issue) => issue.path.join(".") === "current_day"));
    assert.ok(currentDatePickerState(toDefinition(values), currentDay).error);
  }
  const shortenedCalendar = { ...values, current_day: maximumDay, months: [{ name: "Short month", days: 1 }] };
  const shortenedResult = calendarFormSchema.safeParse(shortenedCalendar);
  assert.equal(shortenedResult.success, false);
  assert.ok(shortenedResult.error?.issues.some((issue) => issue.path.join(".") === "current_day"));
  const recoveryState = currentDatePickerState(toDefinition(shortenedCalendar), maximumDay);
  assert.ok(recoveryState.error);
  assert.ok(recoveryState.input);
  assert.equal(pickerInputToDay(toDefinition(shortenedCalendar), recoveryState.input).day, 0);
  assert.equal(currentDatePickerState(null, 0).input, null);
  for (const invalidValues of [
    { ...values, months: [{ name: "", days: 30 }] },
    { ...values, months: [{ name: "Month", days: Number.NaN }] },
    { ...values, months: [] },
    { ...values, leap_interval: 0 },
    { ...values, special_days: [{ slug: "festival", name: "Festival", after_month: 100, leap_only: false }] },
  ]) {
    assert.equal(calendarFormSchema.safeParse(invalidValues).success, false);
    assert.equal(editedCalendarDefinition(invalidValues), null);
  }
  assert.equal(validationPath(["body", "current_day"], values), "current_day");
});

function harptos(): CalendarDefinition {
  return {
    schema_version: 1,
    name: "Calendar of Harptos",
    timeline_start_year: 1372,
    weekdays: Array.from({ length: 10 }, (_, index) => `${index + 1}th`),
    months: [
      "Hammer",
      "Alturiak",
      "Ches",
      "Tarsakh",
      "Mirtul",
      "Kythorn",
      "Flamerule",
      "Eleasis",
      "Eleint",
      "Marpenoth",
      "Uktar",
      "Nightal",
    ].map((name) => ({ name, days: 30 })),
    special_days: [
      { slug: "midwinter", name: "Midwinter", after_month: 1, leap_only: false },
      { slug: "greengrass", name: "Greengrass", after_month: 4, leap_only: false },
      { slug: "midsummer", name: "Midsummer", after_month: 7, leap_only: false },
      { slug: "shieldmeet", name: "Shieldmeet", after_month: 7, leap_only: true },
      { slug: "highharvestide", name: "Highharvestide", after_month: 9, leap_only: false },
      { slug: "feast-of-the-moon", name: "Feast of the Moon", after_month: 11, leap_only: false },
    ],
    leap: { interval: 4, start_year: 0 },
  };
}

function gregorian(): CalendarDefinition {
  const names = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return {
    schema_version: 1,
    name: "Gregorian",
    timeline_start_year: 2024,
    weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    months: names.map((name, index) => ({ name, days: lengths[index], ...(index === 1 ? { leap_days: 29 } : {}) })),
    special_days: [],
    leap: { interval: 4, start_year: 0 },
  };
}

function small(startYear = 2, interval = 4): CalendarDefinition {
  return {
    schema_version: 1,
    name: "Small",
    timeline_start_year: startYear,
    weekdays: ["A", "B", "C", "D", "E"],
    months: [
      { name: "First", days: 2, leap_days: 4 },
      { name: "Last", days: 3 },
    ],
    // Deliberately unordered slots, preserving order within slot zero.
    special_days: [
      { slug: "end", name: "End", after_month: 2 },
      { slug: "leap", name: "Leap", after_month: 0, leap_only: true },
      { slug: "start", name: "Start", after_month: 0 },
      { slug: "middle", name: "Middle", after_month: 1 },
    ],
    leap: { interval, start_year: 0 },
  };
}

function month(segments: ResolvedSegment[], ordinal: number) {
  const segment = segments.find((segment) => segment.kind === "month" && segment.ordinal === ordinal);
  assert.ok(segment?.kind === "month");
  return segment;
}

for (const [year, isLeap] of [
  [1372, true],
  [1373, false],
] as const) {
  test(`Harptos segments and weekdays in ${year}`, () => {
    const resolved = calendar.resolveYear(harptos(), year);
    assert.equal(resolved.isLeap, isLeap);
    assert.equal(resolved.weekLength, 10);
    assert.equal(resolved.firstDay, isLeap ? 0 : 366);
    assert.deepEqual(
      resolved.segments.filter((segment) => segment.kind === "month").map((segment) => segment.ordinal),
      Array.from({ length: 12 }, (_, index) => index + 1)
    );
    const specials = resolved.segments.filter((segment) => segment.kind === "special");
    assert.deepEqual(
      specials.map((segment) => segment.slug),
      ["midwinter", "greengrass", "midsummer", ...(isLeap ? ["shieldmeet"] : []), "highharvestide", "feast-of-the-moon"]
    );
    assert.deepEqual(
      specials.map((segment) => segment.day - resolved.firstDay),
      isLeap ? [30, 121, 212, 213, 274, 335] : [30, 121, 212, 273, 334]
    );
    for (let ordinal = 1; ordinal <= 12; ordinal++)
      assert.equal(month(resolved.segments, ordinal).firstWeekdayIndex, 0);
    assert.equal(month(resolved.segments, 8).firstDay, resolved.firstDay + (isLeap ? 214 : 213));
  });
}

for (const [year, firstDay, februaryDays, marchWeekday] of [
  [2023, -365, 28, 2],
  [2024, 0, 29, 4],
  [2025, 366, 28, 5],
]) {
  test(`Gregorian resolution in ${year}`, () => {
    const resolved = calendar.resolveYear(gregorian(), year);
    assert.equal(resolved.firstDay, firstDay);
    assert.equal(resolved.weekLength, 7);
    assert.equal(month(resolved.segments, 2).days, februaryDays);
    assert.equal(month(resolved.segments, 3).firstWeekdayIndex, marchWeekday);
    assert.equal(month(resolved.segments, 3).firstDay, firstDay + 31 + februaryDays);
  });
}

const gregorianDays: [MonthDate, number][] = [
  [{ year: 2024, month: 1, day: 1 }, 0],
  [{ year: 2023, month: 12, day: 31 }, -1],
  [{ year: 2024, month: 2, day: 29 }, 59],
  [{ year: 2024, month: 3, day: 1 }, 60],
  [{ year: 2025, month: 1, day: 1 }, 366],
  [{ year: 2028, month: 1, day: 1 }, 1461],
  [{ year: 2020, month: 1, day: 1 }, -1461],
];
for (const [label, expected] of gregorianDays) {
  test(`Gregorian hand-derived day ${expected}`, () => {
    assert.equal(calendar.dateToDay(gregorian(), label), expected);
    assert.deepEqual(calendar.dayToDate(gregorian(), expected), label);
  });
}

for (const [startYear, firstLabel, firstMonthDay] of [
  [2, { year: 2, special: "start" }, 1],
  [4, { year: 4, special: "leap" }, 2],
] as const) {
  test(`day zero and month weekday anchor at ${startYear}`, () => {
    const definition = small(startYear);
    assert.deepEqual(calendar.dayToDate(definition, 0), firstLabel);
    assert.equal(calendar.dateToDay(definition, firstLabel), 0);
    const firstMonth = month(calendar.resolveYear(definition, startYear).segments, 1);
    assert.equal(firstMonth.firstDay, firstMonthDay);
    assert.equal(firstMonth.firstWeekdayIndex, 0);
    assert.equal(month(calendar.resolveYear(definition, startYear - 1).segments, 1).firstWeekdayIndex, 0);
  });
}

const harptosDays: [MonthDate | SpecialDate, number][] = [
  [{ year: 1372, special: "midsummer" }, 212],
  [{ year: 1372, special: "shieldmeet" }, 213],
  [{ year: 1372, month: 8, day: 1 }, 214],
  [{ year: 1371, special: "feast-of-the-moon" }, -31],
];
for (const [label, expected] of harptosDays) {
  test(`Harptos hand-derived day ${expected}`, () => {
    assert.equal(calendar.dateToDay(harptos(), label), expected);
    assert.deepEqual(calendar.dayToDate(harptos(), expected), label);
  });
}

for (const startYear of [-3_000_000, 0, 3_000_000]) {
  test(`supported range and extreme round trips at ${startYear}`, () => {
    const definition = { ...gregorian(), timeline_start_year: startYear };
    const [minimumYear, maximumYear] = calendar.supportedYearRange(definition);
    assert.deepEqual([minimumYear, maximumYear], [startYear - 1_000_000, startYear + 1_000_000]);
    const [minimumDay, maximumDay] = calendar.supportedDayRange(definition);
    assert.equal(minimumDay, -365_250_000);
    assert.equal(maximumDay, 365_250_365);
    for (const day of [minimumDay, minimumDay + 1, -1461, -1, 0, 59, 60, 365, 366, 1461, maximumDay - 1, maximumDay])
      assert.equal(calendar.dateToDay(definition, calendar.dayToDate(definition, day)), day);
    assert.deepEqual(calendar.dayToDate(definition, minimumDay), { year: minimumYear, month: 1, day: 1 });
    assert.deepEqual(calendar.dayToDate(definition, maximumDay), { year: maximumYear, month: 12, day: 31 });
    for (const year of [minimumYear - 1, maximumYear + 1]) {
      for (const operation of [calendar.isLeapYear, calendar.yearStartDay, calendar.resolveYear])
        assert.throws(() => operation(definition, year), Error);
      assert.throws(() => calendar.dateToDay(definition, { year, month: 1, day: 1 }), Error);
      assert.throws(() => calendar.dateToDay(definition, { year, special: "missing" }), Error);
    }
    for (const day of [minimumDay - 1, maximumDay + 1]) assert.throws(() => calendar.dayToDate(definition, day), Error);
  });
}

const nonexistentLabels: (MonthDate | SpecialDate)[] = [
  { year: 2024, month: 0, day: 1 },
  { year: 2024, month: 13, day: 1 },
  { year: 2024, month: 1, day: 0 },
  { year: 2024, month: 1, day: -1 },
  { year: 2024, month: 1, day: 32 },
  { year: 2023, month: 2, day: 29 },
  { year: 2024, month: 2, day: 30 },
  { year: 2024, special: "unknown" },
];
for (const label of nonexistentLabels)
  test(`rejects nonexistent label ${JSON.stringify(label)}`, () =>
    assert.throws(() => calendar.dateToDay(gregorian(), label), Error));
test("rejects inactive special day", () =>
  assert.throws(() => calendar.dateToDay(harptos(), { year: 1373, special: "shieldmeet" }), Error));

for (const [year, expected] of [
  [-4, true],
  [-1, false],
  [0, true],
  [1, false],
  [2024, true],
] as const)
  test(`signed leap year ${year}`, () => assert.equal(calendar.isLeapYear(gregorian(), year), expected));

for (const interval of [1, 4, 2_000_003]) {
  for (const leapStartYear of [-7, 0, 5]) {
    test(`closed form matches naive enumeration: interval ${interval}, leap start ${leapStartYear}`, () => {
      const definition = { ...small(-2, interval), leap: { interval, start_year: leapStartYear } };
      const labels: (MonthDate | SpecialDate)[] = [];
      const yearOffsets = new Map<number, number>();
      const monthOffsets = new Map<string, number>();
      let monthDayCount = 0;
      for (let year = -24; year <= 24; year++) {
        yearOffsets.set(year, labels.length);
        const isLeap = (year - leapStartYear) % interval === 0;
        for (let slot = 0; slot < 3; slot++) {
          if (slot) {
            monthOffsets.set(`${year},${slot}`, monthDayCount);
            const length = slot === 1 ? (isLeap ? 4 : 2) : 3;
            for (let day = 1; day <= length; day++) {
              labels.push({ year, month: slot, day });
              monthDayCount++;
            }
          }
          for (const special of definition.special_days ?? [])
            if (special.after_month === slot && (!special.leap_only || isLeap))
              labels.push({ year, special: special.slug });
        }
      }
      const origin = yearOffsets.get(-2);
      const weekdayOrigin = monthOffsets.get("-2,1");
      assert.notEqual(origin, undefined);
      assert.notEqual(weekdayOrigin, undefined);
      for (const [year, offset] of yearOffsets) {
        assert.equal(calendar.yearStartDay(definition, year), offset - origin);
        const resolved = calendar.resolveYear(definition, year);
        assert.equal(resolved.firstDay, offset - origin);
        for (const ordinal of [1, 2]) {
          const monthOffset = monthOffsets.get(`${year},${ordinal}`);
          assert.notEqual(monthOffset, undefined);
          assert.equal(
            month(resolved.segments, ordinal).firstWeekdayIndex,
            (((monthOffset - weekdayOrigin) % 5) + 5) % 5
          );
        }
      }
      labels.forEach((label, offset) => {
        assert.equal(calendar.dateToDay(definition, label), offset - origin);
        assert.deepEqual(calendar.dayToDate(definition, offset - origin), label);
      });
    });
  }
}

test("calendar without leap rule", () => {
  const definition = {
    ...small(),
    leap: null,
    special_days: [],
    months: [
      { name: "First", days: 2 },
      { name: "Last", days: 3 },
    ],
  };
  assert.equal(calendar.isLeapYear(definition, 0), false);
  assert.equal(calendar.yearStartDay(definition, 0), -10);
  assert.deepEqual(calendar.dayToDate(definition, -1), { year: 1, month: 2, day: 3 });
  assert.equal(calendar.dateToDay(definition, { year: 0, month: 1, day: 1 }), -10);
});

test("returned labels are frozen", () => {
  for (const label of [calendar.dayToDate(small(), 0), calendar.dayToDate(small(), 1)])
    assert.throws(() => {
      Object.assign(label, { year: 3 });
    }, TypeError);
});

test("special days are bucketed in one pass", () => {
  const definition = small(4);
  const specialDays = definition.special_days;
  assert.ok(specialDays);
  let iterated = false;
  specialDays[Symbol.iterator] = function* () {
    assert.equal(iterated, false, "resolveYear iterated special_days more than once");
    iterated = true;
    for (let index = 0; index < this.length; index++) yield this[index];
  };
  assert.deepEqual(
    calendar
      .resolveYear(definition, 4)
      .segments.filter((segment) => segment.kind === "special")
      .map((segment) => segment.slug),
    ["leap", "start", "middle", "end"]
  );
});

test("changing year preserves the canonical month and highlighted day", () => {
  assert.deepEqual(calendar.calendarSearchForYear(harptos(), { year: 1372, month: 7, day: 12 }, 1373), {
    year: 1373,
    month: 7,
    day: 12,
  });
});
test("changing year preserves an inactive leap-only special", () => {
  const definition = harptos();
  const targetSearch = calendar.calendarSearchForYear(definition, { year: 1372, special: "shieldmeet" }, 1373);
  assert.equal(
    calendar
      .resolveYear(definition, 1373)
      .segments.some((segment) => segment.kind === "special" && segment.slug === "shieldmeet"),
    false
  );
  assert.deepEqual(targetSearch, { year: 1373, special: "shieldmeet" });
  assert.deepEqual(calendar.computeCanonicalSearch(definition, targetSearch, 0), targetSearch);
});
test("year and segment neighbors stop at definition-relative bounds", () => {
  const definition = small(3_000_000);
  assert.deepEqual(calendar.getYearNeighbors(definition, 2_000_000), { prev: null, next: 2_000_001 });
  assert.deepEqual(calendar.getYearNeighbors(definition, 4_000_000), { prev: 3_999_999, next: null });
  assert.equal(calendar.getSegmentNeighbors(definition, 2_000_000, 0).prev, null);
  assert.equal(
    calendar.getSegmentNeighbors(definition, 4_000_000, calendar.resolveYear(definition, 4_000_000).segments.length - 1)
      .next,
    null
  );
  assert.throws(() => calendar.calendarSearchForYear(definition, {}, 1_999_999), Error);
});
test("URL integers have a bounded parse guard and canonical years use the supported range", () => {
  for (const value of ["1".repeat(10000), "9007199254740992", "1.5", Number.NaN, Number.POSITIVE_INFINITY])
    assert.equal(calendar.parseCalendarSafeInteger(value), undefined);
  assert.equal(calendar.parseCalendarSafeInteger(" -3000000 "), -3_000_000);
  assert.deepEqual(calendar.computeCanonicalSearch(gregorian(), { year: 1_002_025, month: 1 }, 0), {
    year: 2024,
    month: 1,
  });
});

test("current-date searches select a month day or a special-day panel", () => {
  assert.deepEqual(calendar.currentDateSearch(gregorian(), 60), { year: 2024, month: 3, day: 1 });
  assert.deepEqual(calendar.currentDateSearch(harptos(), 213), { year: 1372, special: "shieldmeet" });
});

test("canonical search defaults to the campaign's current month day", () => {
  const definition = gregorian();
  const currentDay = calendar.dateToDay(definition, { year: 2025, month: 3, day: 12 });
  assert.deepEqual(calendar.computeCanonicalSearch(definition, {}, currentDay), { year: 2025, month: 3, day: 12 });
  assert.deepEqual(calendar.computeCanonicalSearch(definition, { month: 2 }, currentDay), { year: 2025, month: 2 });
  assert.deepEqual(calendar.computeCanonicalSearch(definition, { year: 2026, day: 15 }, currentDay), {
    year: 2026,
    month: 3,
    day: 15,
  });
});

test("canonical search opens on the current special day and defaults month views to month one", () => {
  const definition = harptos();
  assert.deepEqual(calendar.computeCanonicalSearch(definition, {}, 213), { year: 1372, special: "shieldmeet" });
  assert.deepEqual(calendar.computeCanonicalSearch(definition, { year: 1373 }, 213), { year: 1373, month: 1 });
  assert.deepEqual(calendar.computeCanonicalSearch(definition, { day: 2 }, 213), { year: 1372, month: 1, day: 2 });
  assert.deepEqual(calendar.computeCanonicalSearch(definition, { special: "unknown" }, 213), {
    year: 1372,
    month: 1,
  });
});

test("invalid URL years fall back to the current date's year", () => {
  const definition = gregorian();
  const currentDay = calendar.dateToDay(definition, { year: 2025, month: 3, day: 12 });
  for (const year of ["invalid", "1.5", "9007199254740992", -997977, 1002025]) {
    const search = calendar.calendarSearchSchema.parse({ year, month: 2, day: 28 });
    assert.deepEqual(calendar.computeCanonicalSearch(definition, search, currentDay), {
      year: 2025,
      month: 2,
      day: 28,
    });
  }
});

test("canonical searches remain idempotent for current dates and invalid positions", () => {
  for (const [definition, currentDay] of [
    [gregorian(), 60],
    [harptos(), 213],
  ] as const) {
    for (const input of [
      {},
      { year: "invalid" },
      { year: 1002025, month: 1000, day: 1501 },
      { month: -1, day: 0 },
      { special: "unknown" },
      { year: 1373, special: "shieldmeet" },
    ]) {
      const canonical = calendar.computeCanonicalSearch(
        definition,
        calendar.calendarSearchSchema.parse(input),
        currentDay
      );
      assert.deepEqual(calendar.computeCanonicalSearch(definition, canonical, currentDay), canonical);
    }
  }
});

test("maximum leap interval retains exact day lookup", () => {
  const definition = small(0, 1_000_000_000);
  assert.equal(calendar.yearStartDay(definition, -1), -8);
  assert.equal(calendar.yearStartDay(definition, 1), 11);
  assert.deepEqual(calendar.dayToDate(definition, -1), { year: -1, special: "end" });
  assert.deepEqual(calendar.dayToDate(definition, 0), { year: 0, special: "leap" });
  assert.deepEqual(calendar.dayToDate(definition, 10), { year: 0, special: "end" });
  assert.deepEqual(calendar.dayToDate(definition, 11), { year: 1, special: "start" });
});

test("special-day slugs enforce the backend length and full-string pattern", () => {
  assert.equal(calendar.slugSchema.safeParse("a".repeat(100)).success, true);
  for (const slug of ["a".repeat(101), "festival\n", "festival\r", "festival\u2028", "festival\u2029"]) {
    assert.equal(calendar.slugSchema.safeParse(slug).success, false);
  }
});
