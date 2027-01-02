import assert from "node:assert/strict";
import test from "node:test";
import {
  loadPinIconBatch,
  nextPinIconIndex,
  PIN_ICON_BATCH_SIZE,
} from "../src/components/map/common/pin-icon-batches.ts";

test("batches load at most 100 names and preserve order after alias filtering", async () => {
  const names = Array.from({ length: 2506 }, (_, index) => `icon-${index}`);
  const requested: string[] = [];
  const batch = await loadPinIconBatch(names, 0, false, async (name) => {
    requested.push(name);
    return { name: name === "icon-1" ? "canonical" : name };
  });
  assert.equal(requested.length, PIN_ICON_BATCH_SIZE);
  assert.equal(batch.nextOffset, 100);
  assert.equal(batch.items.length, 99);
  assert.deepEqual(
    batch.items.slice(0, 2).map((item) => item.name),
    ["icon-0", "icon-2"]
  );
  const next = await loadPinIconBatch(names, batch.nextOffset, false, async (name) => ({ name }));
  assert.equal(next.items[0].name, "icon-100");
});

test("search includes aliases and failures remain as fallback cells", async () => {
  const load = async (name: string) => {
    if (name === "failed") throw new Error("failed");
    return name === "missing" ? null : { name: "canonical" };
  };
  const names = ["alias", "canonical", "failed", "missing"];
  assert.deepEqual(
    (await loadPinIconBatch(names, 0, false, load)).items.map((item) => item.name),
    ["canonical", "failed", "missing"]
  );
  assert.deepEqual(
    (await loadPinIconBatch(names, 0, true, load)).items.map((item) => item.name),
    names
  );
});

test("alias-only batches still advance and the final batch stops at the end", async () => {
  const names = Array.from({ length: 101 }, (_, index) => `alias-${index}`);
  const first = await loadPinIconBatch(names, 0, false, async () => ({ name: "canonical" }));
  assert.deepEqual(first.items, []);
  assert.equal(first.nextOffset, 100);
  const last = await loadPinIconBatch(names, first.nextOffset, false, async () => null);
  assert.equal(last.items.length, 1);
  assert.equal(last.nextOffset, names.length);
  assert.deepEqual(await loadPinIconBatch(names, last.nextOffset, false, async () => null), {
    items: [],
    nextOffset: names.length,
  });
});

test("grid arrows move one cell horizontally and one row vertically, clamped at boundaries", () => {
  assert.equal(nextPinIconIndex(5, "ArrowLeft", 10), 4);
  assert.equal(nextPinIconIndex(5, "ArrowRight", 10), 6);
  assert.equal(nextPinIconIndex(5, "ArrowUp", 10), 1);
  assert.equal(nextPinIconIndex(5, "ArrowDown", 10), 9);
  assert.equal(nextPinIconIndex(0, "ArrowUp", 10), 0);
  assert.equal(nextPinIconIndex(3, "ArrowUp", 10), 3);
  assert.equal(nextPinIconIndex(8, "ArrowDown", 10), 8);
  assert.equal(nextPinIconIndex(7, "ArrowDown", 10), 9);
  assert.equal(nextPinIconIndex(9, "ArrowDown", 10), 9);
});
