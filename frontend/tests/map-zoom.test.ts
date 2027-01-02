import assert from "node:assert/strict";
import test from "node:test";
import { getMaximumMapZoom } from "../src/components/map/common/map-zoom.ts";

test("large images stop zooming at twice their native resolution", () => {
  for (const fitZoom of [-5, -2.5, -1, 0]) {
    assert.equal(getMaximumMapZoom(fitZoom), 1);
  }
});

test("small images allow one zoom level beyond fit", () => {
  for (const fitZoom of [0.25, 1, 2.5, 4]) {
    assert.equal(getMaximumMapZoom(fitZoom), fitZoom + 1);
  }
});
