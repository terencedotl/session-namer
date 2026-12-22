import assert from "node:assert/strict";
import { test } from "node:test";
import { roamCheckpoints, roamDefaultTitle, type RoamNamingState } from "../src/roam-naming.ts";

test("Pi Roam uses the first-message title rules without leaving half a surrogate", () => {
  assert.equal(roamDefaultTitle("  Read\n\tthis\x00message  "), "Read this message");
  assert.equal(roamDefaultTitle(`${"a".repeat(99)}😀`), "a".repeat(99));
  assert.equal(roamDefaultTitle(`${"a".repeat(98)}😀x`), `${"a".repeat(98)}😀`);
});

test("Pi Roam protects custom titles and resumes checkpoints when the owned title is restored", () => {
  const untitled: RoamNamingState = { round: 1, firstMessage: "What is a sundial?", latestFromPerson: true, renamedAt: [] };
  assert.deepEqual(roamCheckpoints(untitled, "What is a sundial?"), [1]);
  assert.deepEqual(roamCheckpoints(untitled, "New session"), []);
  assert.deepEqual(roamCheckpoints({ ...untitled, attemptedRound: 1 }, untitled.firstMessage), []);
  assert.deepEqual(roamCheckpoints({ ...untitled, latestFromPerson: false }, untitled.firstMessage), []);

  const named = { ...untitled, round: 2, name: "Sundial", renamedAt: [1] };
  assert.deepEqual(roamCheckpoints(named, "Sundial"), []);
  assert.deepEqual(roamCheckpoints({ ...named, round: 3 }, "Manual name"), []);
  assert.deepEqual(roamCheckpoints({ ...named, round: 3 }, untitled.firstMessage), []);
  assert.deepEqual(roamCheckpoints({ ...named, round: 4 }, "Sundial"), [3]);
  assert.deepEqual(roamCheckpoints({ ...named, renamedAt: [1, 3], round: 6 }, "Sundial"), [6]);
});
