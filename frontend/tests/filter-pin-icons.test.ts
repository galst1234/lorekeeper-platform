import assert from "node:assert/strict";
import test from "node:test";
import { filterPinIcons } from "../src/components/map/common/filter-pin-icons.ts";

test("icon matches rank exact, prefix, then substring with alphabetical ties", () => {
  assert.deepEqual(filterPinIcons(["x-map", "map-pin", "map", "map-check", "camera"], "map"), [
    "map",
    "map-check",
    "map-pin",
    "x-map",
  ]);
});

test("icon search normalizes case, spaces, and hyphens and preserves aliases", () => {
  assert.deepEqual(filterPinIcons(["map-pin", "map-pin-check", "pin-map", "map-pinned"], " MAP PIN "), [
    "map-pin",
    "map-pin-check",
    "map-pinned",
  ]);
  assert.deepEqual(filterPinIcons(["alarm-clock", "alarm-check", "alarm-clock-check"], "clock check"), [
    "alarm-clock-check",
  ]);
  assert.deepEqual(filterPinIcons(["alarm-check", "alarm-clock-check"], "alarm"), ["alarm-check", "alarm-clock-check"]);
});

test("icon search returns every match for incremental loading", () => {
  const names = Array.from({ length: 75 }, (_, index) => `icon-${index}`);
  assert.equal(filterPinIcons(names, "").length, 75);
  assert.deepEqual(filterPinIcons(names, "missing"), []);
  assert.equal(names.length, 75);
});
