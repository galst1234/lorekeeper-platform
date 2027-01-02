import assert from "node:assert/strict";
import test from "node:test";
import { pinForeground } from "../src/components/map/common/pin-color.ts";

test("default pins use the theme foreground", () => {
  assert.equal(pinForeground(null), "var(--primary-foreground)");
});

test("pin glyphs choose the higher contrast black or white using linear luminance", () => {
  assert.equal(pinForeground("#000000"), "#ffffff");
  assert.equal(pinForeground("#ffffff"), "#000000");
  assert.equal(pinForeground("#ff0000"), "#000000");
  assert.equal(pinForeground("#0000ff"), "#ffffff");
  assert.equal(pinForeground("#757575"), "#ffffff");
  assert.equal(pinForeground("#767676"), "#000000");
});
