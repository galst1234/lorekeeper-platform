import assert from "node:assert/strict";
import test from "node:test";
import { filterEntities, parseEntityListSearch } from "../src/lib/entity-list-search.ts";
import {
  createTagMatcher,
  describeParenthesesProblem,
  detachTokens,
  parseTagFilter,
  serializeTagFilter,
  type TagFilterSymbol,
  type TagFilterToken,
} from "../src/lib/tag-filter.ts";

const tag = (name: string): TagFilterToken => ({ kind: "tag", tag: name });
const symbol = (name: TagFilterSymbol): TagFilterToken => ({ kind: "symbol", symbol: name });

function assertMatches(filter: string, matching: string[][], excluded: string[][]) {
  const matches = createTagMatcher(filter);
  for (const tags of matching) assert.equal(matches(tags), true, `${filter} should match [${tags}]`);
  for (const tags of excluded) assert.equal(matches(tags), false, `${filter} should not match [${tags}]`);
}

test("filters support and, or, not and implicit and", () => {
  assertMatches("a and b", [["a", "b"]], [["a"], ["b"], []]);
  assertMatches("a b", [["a", "b"]], [["a"], ["b"]]);
  assertMatches("a or b", [["a"], ["b"]], [["c"], []]);
  assertMatches("not a", [["b"], []], [["a"]]);
  assertMatches("not not a", [["a"]], [[]]);
  assertMatches("a and not b", [["a"]], [["a", "b"], []]);
});

test("and binds tighter than or unless parentheses say otherwise", () => {
  assertMatches("a or b and c", [["a"], ["b", "c"]], [["b"], ["c"]]);
  assertMatches(
    "(a or b) and c",
    [
      ["a", "c"],
      ["b", "c"],
    ],
    [["a"], ["b"], ["c"]]
  );
  assertMatches("not (a or (b and c))", [["b"], ["c"]], [["a"], ["b", "c"]]);
});

test("unfinished filters ignore the incomplete part", () => {
  for (const filter of ["", "and", "not", "()", "(", ")", "or and not ("]) assertMatches(filter, [["a"], []], []);
  for (const filter of ["a or", "a and", "a and not", "or a", "(a", "a)", "a and ("]) {
    assertMatches(filter, [["a"]], [["b"]]);
  }
  assertMatches("a ) or b", [["a"], ["b"]], [["c"]]);
});

test("parenthesis problems are described", () => {
  assert.equal(describeParenthesesProblem(parseTagFilter("(a or b) and c")), null);
  assert.match(describeParenthesesProblem(parseTagFilter("(a or b")) ?? "", /closing/);
  assert.match(describeParenthesesProblem(parseTagFilter("a) and (b)")) ?? "", /opening/);
});

test("tokens round trip through the URL text", () => {
  const tokens = [
    symbol("("),
    tag("red dragon"),
    symbol("or"),
    tag("and"),
    symbol(")"),
    symbol("not"),
    tag('the "old" (dead) \\ king'),
    tag("villain"),
  ];
  assert.deepEqual(parseTagFilter(serializeTagFilter(tokens)), tokens);
  assert.equal(serializeTagFilter([tag("villain")]), "villain");
});

test("keywords detach once followed by a space and take a known tag with them", () => {
  const availableTags = ["villain", "red dragon", "sword and shield", "android"];
  assert.deepEqual(detachTokens("and", availableTags), { tokens: [], draft: "and" });
  assert.deepEqual(detachTokens("AND ", availableTags), { tokens: [symbol("and")], draft: "" });
  assert.deepEqual(detachTokens("android ", availableTags), { tokens: [], draft: "android " });
  assert.deepEqual(detachTokens("Red Dragon and not vil", availableTags), {
    tokens: [tag("red dragon"), symbol("and"), symbol("not")],
    draft: "vil",
  });
  assert.deepEqual(detachTokens("(villain)", availableTags), {
    tokens: [symbol("("), tag("villain"), symbol(")")],
    draft: "",
  });
});

test("keywords inside a tag name stay in the typed text", () => {
  const availableTags = ["villain", "sword and shield"];
  assert.deepEqual(detachTokens("sword and sh", availableTags), { tokens: [], draft: "sword and sh" });
  assert.deepEqual(detachTokens("sword and shield or vil", availableTags), {
    tokens: [tag("sword and shield"), symbol("or")],
    draft: "vil",
  });
});

test("name and tag filters combine and blank search values are dropped", () => {
  const entities = [
    { name: "Strahd", tags: ["villain"] },
    { name: "Strahd's Brother", tags: ["ally"] },
    { name: "Rahadin", tags: ["villain"] },
  ];
  const search = parseEntityListSearch({ q: "strahd", tags: "villain", other: "x" });
  assert.deepEqual(
    filterEntities(entities, search, (entity) => entity.name),
    [entities[0]]
  );
  assert.deepEqual(parseEntityListSearch({ q: " ", tags: "" }), {});
});
