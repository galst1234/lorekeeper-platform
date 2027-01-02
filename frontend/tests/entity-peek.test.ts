import assert from "node:assert/strict";
import test from "node:test";
import { ENTITY_KINDS } from "../src/components/markdown/entity-registry.ts";
import {
  formatEntityPeek,
  isEditorPath,
  isPeekOnlyChange,
  nextPeekDepth,
  parseEntityPeek,
} from "../src/lib/entity-peek.ts";

test("peek values round trip for every entity kind", () => {
  for (const { type } of ENTITY_KINDS) {
    const peek = { type, slug: "old-tower-2" };
    assert.deepEqual(parseEntityPeek(formatEntityPeek(peek)), peek);
  }
});

test("peek parsing rejects malformed values", () => {
  for (const value of [
    undefined,
    null,
    42,
    {},
    [],
    "",
    "characters",
    "items",
    "entrya",
    "locationx",
    "quests",
    "unknown:hero",
    "character:",
    "character:Hero",
    "item:two words",
    "entry:-start",
    "location:end-",
    "quest:two--hyphens",
    "item:under_score",
    "character:hero:other",
    "character:hero\n",
    "character:hero\r",
    "character:hero\u2028",
    "character:../hero",
  ]) {
    assert.equal(parseEntityPeek(value), null, JSON.stringify(value));
  }
});

test("same path with changed peek is peek-only", () => {
  const previous = { pathname: "/campaigns/demo/characters/hero/edit", search: { q: "hero" } };
  const next = { ...previous, search: { q: "hero", peek: "character:hero" } };
  assert.equal(isPeekOnlyChange(previous, next), true);
  assert.equal(isPeekOnlyChange(next, previous), true);
  assert.equal(isPeekOnlyChange(next, { ...next, search: { peek: "item:sword" } }), true);
});

test("different path is not peek-only even when peek changes", () => {
  assert.equal(
    isPeekOnlyChange(
      { pathname: "/campaigns/demo/characters", search: {} },
      { pathname: "/campaigns/demo/items", search: { peek: "item:sword" } }
    ),
    false
  );
});

test("same path with same peek is not peek-only", () => {
  const location = { pathname: "/campaigns/demo/characters", search: { peek: "character:hero" } };
  assert.equal(isPeekOnlyChange(location, location), false);
  assert.equal(isPeekOnlyChange({ ...location, search: {} }, { ...location, search: { q: "hero" } }), false);
});

test("no previous location is not peek-only", () => {
  const location = { pathname: "/campaigns/demo", search: { peek: "character:hero" } };
  assert.equal(isPeekOnlyChange(undefined, location), false);
  assert.equal(isPeekOnlyChange(null, location), false);
});

test("editor paths end with edit or new", () => {
  for (const pathname of ["/campaigns/demo/characters/hero/edit", "/campaigns/demo/items/new", "/edit", "/new"]) {
    assert.equal(isEditorPath(pathname), true);
  }
  for (const pathname of [
    "/campaigns/demo/characters/hero",
    "/campaigns/demo/new-tower",
    "/campaigns/demo/edit/history",
    "/campaigns/demo/items/new/",
  ]) {
    assert.equal(isEditorPath(pathname), false);
  }
});

test("peek depth counts drawer entries opened from a page", () => {
  assert.equal(nextPeekDepth(undefined, undefined), 1);
  assert.equal(nextPeekDepth("character:mira", 1), 2);
});

test("peek depth stays unknown when the drawer was opened directly by URL", () => {
  assert.equal(nextPeekDepth("character:mira", undefined), undefined);
});

test("maps support drawer links and linked location history", () => {
  assert.deepEqual(parseEntityPeek("map:world-map"), { type: "map", slug: "world-map" });
  const kind = ENTITY_KINDS.find((candidate) => candidate.type === "map");
  assert.equal(kind?.singularLabel, "Map");
  assert.deepEqual(kind?.buildParams("demo", "world-map"), { slug: "demo", mapSlug: "world-map" });
  assert.equal(
    isPeekOnlyChange(
      { pathname: "/campaigns/demo/maps/world-map", search: { peek: "map:world-map" } },
      { pathname: "/campaigns/demo/maps/world-map", search: { peek: "location:old-tower" } }
    ),
    true
  );
  assert.equal(nextPeekDepth("map:world-map", 1), 2);
  assert.equal(parseEntityPeek("map:two--hyphens"), null);
});
