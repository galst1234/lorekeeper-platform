import assert from "node:assert/strict";
import test from "node:test";
import { ENTITY_KINDS } from "../src/components/markdown/entity-registry.ts";
import { getErrorStatus, withErrorStatus } from "../src/lib/api-error.ts";
import { findEntityKindForRoute, isPageNotFound } from "../src/lib/route-error.ts";

test("failed responses keep their body and gain a status", () => {
  const error = withErrorStatus({ detail: "Character not found" }, new Response(null, { status: 404 }));
  assert.deepEqual(error, { detail: "Character not found", status: 404 });
});

test("failed responses without a JSON body still have a status", () => {
  for (const body of ["Bad Gateway", "", undefined]) {
    assert.equal(getErrorStatus(withErrorStatus(body, new Response(null, { status: 502 }))), 502);
  }
});

test("errors without a failed response are left alone", () => {
  const error = new TypeError("Failed to fetch");
  assert.equal(withErrorStatus(error, undefined), error);
  assert.equal(withErrorStatus(error, new Response()), error);
  assert.equal(getErrorStatus(error), undefined);
});

test("detail and edit routes resolve to their entity kind", () => {
  for (const kind of ENTITY_KINDS) {
    assert.equal(findEntityKindForRoute(kind.routeTo), kind);
    assert.equal(findEntityKindForRoute(`${kind.routeTo}_/edit`), kind);
    assert.equal(findEntityKindForRoute(`${kind.listRouteTo}/`), undefined);
    assert.equal(findEntityKindForRoute(`${kind.listRouteTo}/new`), undefined);
  }
});

test("only a 404 makes an entity page not found", () => {
  const routeId = ENTITY_KINDS[0].routeTo;
  assert.equal(isPageNotFound(routeId, { status: 404 }), true);
  assert.equal(isPageNotFound(routeId, { status: 403 }), false);
  assert.equal(isPageNotFound(routeId, { status: 500 }), false);
  assert.equal(isPageNotFound(routeId, new TypeError("Failed to fetch")), false);
});

test("nonexistent and inaccessible campaigns are both not found", () => {
  assert.equal(isPageNotFound("/campaigns/$slug", { status: 404 }), true);
  assert.equal(isPageNotFound("/campaigns/$slug", { status: 403 }), true);
  assert.equal(isPageNotFound("/campaigns/$slug", { status: 500 }), false);
});

test("a 404 outside campaigns is an ordinary error", () => {
  assert.equal(isPageNotFound("/", { status: 404 }), false);
});
