import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import {
  type DraftStorage,
  draftLifetime,
  type FormDraft,
  formDraftKey,
  hasUnsavedChanges,
  parseFormDraft,
  pruneFormDrafts,
  readFormDraft,
  removeFormDraft,
  writeFormDraft,
} from "../src/lib/form-draft.ts";

class MemoryStorage implements DraftStorage {
  values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

const schema = z
  .object({
    name: z.string().trim().min(1),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z]+$/)
      .refine((value) => value !== "new"),
    character_type: z.enum(["pc", "npc"]),
    tags: z.array(z.string()),
    restricted: z.boolean(),
    startDay: z.number().nullable(),
    endDay: z.number().nullable(),
  })
  .refine((values) => values.startDay === null || values.endDay === null || values.startDay <= values.endDay);

const now = 1_800_000_000_000;
const draft: FormDraft<z.infer<typeof schema>> = {
  savedAt: now,
  baseUpdatedAt: "2027-01-01T00:00:00Z",
  values: {
    name: "  Ada  ",
    slug: "ada",
    character_type: "npc",
    tags: ["friend"],
    restricted: false,
    startDay: null,
    endDay: null,
  },
  slugEdited: true,
  image: "removed",
};

test("draft keys separate entity kinds, modes, entities, and campaigns", () => {
  const keys = [
    formDraftKey("first", "character", "ada"),
    formDraftKey("first", "location"),
    formDraftKey("first", "character"),
    formDraftKey("second", "character", "ada"),
    formDraftKey("first", "character", "bea"),
  ];
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys[0], "draft:first:character:edit:ada");
  assert.equal(keys[1], "draft:first:location:new");
  assert.equal(keys[2], "draft:first:character:new");
});

test("round trips preserve raw values, image metadata, and create timestamps", () => {
  const storage = new MemoryStorage();
  const key = formDraftKey("first", "character", "ada");
  writeFormDraft(storage, key, draft);
  assert.deepEqual(readFormDraft(storage, key, schema, now), draft);
  assert.equal(readFormDraft(storage, "missing", schema, now), null);
  const createDraft = { ...draft, baseUpdatedAt: null, image: "selected", canAdvance: false };
  assert.deepEqual(parseFormDraft(JSON.stringify(createDraft), schema, now), createDraft);
  removeFormDraft(storage, key);
  assert.equal(storage.length, 0);
});

test("incomplete and invalid content is accepted without trimming or applying refinements", () => {
  for (const slug of ["BAD slug !", "new", ""]) {
    const incomplete = { ...draft, values: { ...draft.values, name: "  ", slug, startDay: 10, endDay: 2 } };
    assert.deepEqual(parseFormDraft(JSON.stringify(incomplete), schema, now), incomplete);
  }
});

test("structural failures reject wrong types, missing fields, and unknown enum values", () => {
  for (const values of [
    { ...draft.values, name: 3 },
    { ...draft.values, name: undefined },
    { ...draft.values, character_type: "monster" },
    { ...draft.values, tags: [1] },
    { ...draft.values, restricted: null },
    { ...draft.values, startDay: "10" },
    null,
    [],
  ])
    assert.equal(parseFormDraft(JSON.stringify({ ...draft, values }), schema, now), null);
});

test("invalid envelopes and corrupt JSON are rejected", () => {
  for (const serialized of [
    "{",
    "null",
    "[]",
    "{}",
    ...[
      { ...draft, savedAt: "today" },
      { ...draft, baseUpdatedAt: undefined },
      { ...draft, slugEdited: "true" },
      { ...draft, image: "missing" },
      { ...draft, canAdvance: "false" },
    ].map((value) => JSON.stringify(value)),
  ])
    assert.equal(parseFormDraft(serialized, schema, now), null);
});

test("drafts expire at thirty days", () => {
  const serialized = JSON.stringify(draft);
  assert.deepEqual(parseFormDraft(serialized, schema, now + draftLifetime - 1), draft);
  assert.equal(parseFormDraft(serialized, schema, now + draftLifetime), null);
  assert.equal(parseFormDraft(serialized, schema, now + draftLifetime + 1), null);
});

test("pruning removes expired and corrupt draft envelopes and leaves foreign keys", () => {
  const storage = new MemoryStorage();
  storage.setItem("foreign", "{");
  storage.setItem("draft:expired", JSON.stringify({ ...draft, savedAt: now - draftLifetime }));
  storage.setItem("draft:corrupt", "{");
  storage.setItem("draft:invalid", "{}");
  writeFormDraft(storage, "draft:valid", draft);
  pruneFormDrafts(storage, now);
  assert.deepEqual([...storage.values.keys()], ["foreign", "draft:valid"]);
});

test("unavailable, quota-limited, and throwing storage is harmless", () => {
  const unavailable: DraftStorage = {
    get length(): number {
      throw new Error("unavailable");
    },
    key() {
      throw new Error("unavailable");
    },
    getItem() {
      throw new Error("unavailable");
    },
    setItem() {
      throw new Error("quota");
    },
    removeItem() {
      throw new Error("unavailable");
    },
  };
  for (const storage of [unavailable, null]) {
    assert.equal(readFormDraft(storage, "draft:test", schema, now), null);
    assert.doesNotThrow(() => writeFormDraft(storage, "draft:test", draft));
    assert.doesNotThrow(() => removeFormDraft(storage, "draft:test"));
    assert.doesNotThrow(() => pruneFormDrafts(storage, now));
  }
});

test("unsaved changes ignore the automatic advance-date tick but keep an explicit untick", () => {
  const baseline = { title: "Arrival", advanceCurrentDate: false };
  const unchanged = { image: "unchanged", canAdvance: true } as const;
  assert.equal(hasUnsavedChanges(baseline, { ...baseline, advanceCurrentDate: true }, unchanged), false);
  assert.equal(hasUnsavedChanges(baseline, baseline, unchanged), true);
  assert.equal(hasUnsavedChanges(baseline, baseline, { ...unchanged, canAdvance: false }), false);
  assert.equal(hasUnsavedChanges(baseline, { ...baseline, title: "Departure" }, { image: "unchanged" }), true);
  assert.equal(hasUnsavedChanges(baseline, baseline, { image: "removed" }), true);
  assert.equal(hasUnsavedChanges(baseline, baseline, { image: "selected" }), false);
});
