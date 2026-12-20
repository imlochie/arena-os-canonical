import assert from "node:assert/strict";
import test from "node:test";
import type { SourceSection } from "../types/source-sections";
import { isInRecipientDrumRest, planRecipientDrumRests } from "./recipient-drum-rests";

const grid = Array.from({length: 17}, (_, i) => i * 500);
function measured(levels: (number | null)[], asset = "donor-is-not-lead", checksum = "source") {
  return {
    startBeatIndex: 0,
    endBeatIndex: 16,
    sourceChecksumSha256: "source",
    passageFingerprint: {
      startBeatIndex: 0,
      endBeatIndex: 16,
      sourceChecksumSha256: checksum,
      stemActivity: {status: "measured", value: [{stemType: "drums", stemAssetId: asset, drumBeatRmsDb: levels}]},
    },
  } as unknown as SourceSection;
}

test("measured runs duck the drum bed, but confirmed quiet fills and unknown beats keep the donor", () => {
  const levels = [-17, -32, -33, -56, -80, -33, -55, null, -65, -32, -60, -74, -52, -43, -18, -82];
  const sections = [measured(levels, "lead")];
  const plan = planRecipientDrumRests(grid, sections, "lead");
  assert.deepEqual(plan, [{startMs: 1500, endMs: 2500}, {startMs: 5000, endMs: 6500}]);
  assert.equal(isInRecipientDrumRest(plan!, 2499), true);
  assert.equal(isInRecipientDrumRest(plan!, 2500), false);
  assert.equal(isInRecipientDrumRest(plan!, 3700), false);
  assert.equal(isInRecipientDrumRest(plan!, 7250), false);
  assert.equal(planRecipientDrumRests(grid, sections, "new-asset"), null);
  assert.equal(planRecipientDrumRests(grid, [measured(levels, "lead", "other-source")], "lead"), null);
  assert.equal(planRecipientDrumRests(grid, [measured(Array(16).fill(null), "lead")], "lead"), null);
  assert.deepEqual(planRecipientDrumRests(grid, [measured(Array(16).fill(-32), "lead")], "lead"), []);
});
