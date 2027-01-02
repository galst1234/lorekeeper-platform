import assert from "node:assert/strict";
import test from "node:test";
import {
  audienceMemberName,
  audiencePlayerNames,
  secretAudienceLabel,
} from "../src/components/audience/audience-label.ts";

const members = [
  { user_id: "gm", display_name: "Keeper", role: "gm" },
  { user_id: "first", display_name: "Alex", role: "player" },
  { user_id: "second", display_name: null, role: "player" },
  { user_id: "third", display_name: "Sam", role: "player" },
];

test("audience names include selected players in member order, identifying the viewer", () => {
  assert.deepEqual(audiencePlayerNames(["second", "gm", "first", "missing"], members, "first"), [
    "Alex (you)",
    "second",
  ]);
  assert.equal(audienceMemberName(members[1], undefined), "Alex");
  assert.equal(audienceMemberName(members[2], "second"), "second (you)");
});

test("restricted secrets identify GM-only and specific audiences", () => {
  assert.equal(secretAudienceLabel(true, false, []), "GM only");
  assert.equal(secretAudienceLabel(true, true, []), "GM only");
  assert.equal(secretAudienceLabel(true, false, ["Alex (you)", "Sam"]), "GM, Alex (you), Sam");
  assert.equal(secretAudienceLabel(true, true, ["Alex"]), "GM, Alex");
});

test("unrestricted secret wording follows the parent entity audience", () => {
  assert.equal(secretAudienceLabel(false, false, ["Alex"]), "Everyone");
  assert.equal(secretAudienceLabel(false, true, []), "Everyone who can see this page");
});
