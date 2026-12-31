import assert from "node:assert/strict";
import test from "node:test";
import {
  clampPeekWidth,
  DEFAULT_PEEK_WIDTH,
  MIN_PEEK_WIDTH,
  parseStoredPeekWidth,
} from "../src/lib/entity-peek-width.ts";

test("peek width stays between the minimum and 95% of the viewport", () => {
  assert.equal(clampPeekWidth(700, 1280), 700);
  assert.equal(clampPeekWidth(100, 1280), MIN_PEEK_WIDTH);
  assert.equal(clampPeekWidth(5000, 1280), 1216);
  assert.equal(clampPeekWidth(500, 300), MIN_PEEK_WIDTH);
});

test("stored peek width falls back to the default when missing or invalid", () => {
  assert.equal(parseStoredPeekWidth("720"), 720);
  for (const value of [null, "", "wide", "12", "Infinity"]) {
    assert.equal(parseStoredPeekWidth(value), DEFAULT_PEEK_WIDTH);
  }
});
