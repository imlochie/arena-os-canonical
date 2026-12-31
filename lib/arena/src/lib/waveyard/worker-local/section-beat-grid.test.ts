import assert from "node:assert/strict";
import test from "node:test";

import { selectSectionBeatGrid } from "./section-beat-grid";

const reliableDrumGrid = Array.from({ length: 65 }, (_, index) => index * 490);

test("keeps a trusted full-mix source grid instead of replacing it with drum-only timing", () => {
  const sourceBeatGrid = Array.from({ length: 65 }, (_, index) => index * 500);
  const selected = selectSectionBeatGrid({
    sourceBeatGrid,
    sourceBeatConfidence: 0.9,
    isolatedDrum: {
      bpm: 122.449,
      bpmConfidence: 0.9,
      beatGrid: reliableDrumGrid,
      beatConfidence: 0.9,
    },
    durationMs: 33_000,
  });

  assert.equal(selected?.source, "source");
  assert.deepEqual(selected?.beatGridMs, sourceBeatGrid);
});

test("uses a validated isolated-drum grid when the full-mix grid is low confidence", () => {
  const drumGrid = reliableDrumGrid;
  const selected = selectSectionBeatGrid({
    sourceBeatGrid: Array.from({ length: 65 }, (_, index) => index * 530),
    sourceBeatConfidence: 0.2,
    isolatedDrum: {
      bpm: 122.449,
      bpmConfidence: 0.9,
      beatGrid: drumGrid,
      beatConfidence: 0.8,
    },
    durationMs: 33_000,
  });

  assert.equal(selected?.source, "isolated-drums");
  assert.deepEqual(selected?.beatGridMs, drumGrid);
  assert.equal(selected?.beatConfidence, 0.8);
});

test("rejects stale or malformed drum timing and keeps a usable source fallback", () => {
  const sourceBeatGrid = Array.from({ length: 65 }, (_, index) => index * 500);
  const selected = selectSectionBeatGrid({
    sourceBeatGrid,
    sourceBeatConfidence: 0.1,
    isolatedDrum: {
      bpm: 122.449,
      bpmConfidence: 0.49,
      beatGrid: reliableDrumGrid,
      beatConfidence: 0.9,
    },
    durationMs: 33_000,
  });

  assert.equal(selected?.source, "source");
  assert.equal(selected?.beatConfidence, 0.1);
  assert.deepEqual(selected?.beatGridMs, sourceBeatGrid);
});

test("returns no grid when neither source nor isolated drums has usable timing", () => {
  assert.equal(selectSectionBeatGrid({
    sourceBeatGrid: null,
    sourceBeatConfidence: null,
    isolatedDrum: {
      bpm: 120,
      bpmConfidence: 0.9,
      beatGrid: [0, 750, 1500, 2250],
      beatConfidence: 0.9,
    },
    durationMs: 3_000,
  }), null);
});

test("corrects a same-period clock only with independently repeated unique paired attacks", () => {
  const drums = Array.from({length:193},(_,i)=>100+i*500);
  const source = drums.map(t=>t+150);
  const evidence = (v: number[])=>v.map(timestampMs=>({timestampMs,strength:.8,confidence:.9}));
  const args={sourceBeatGrid:source,sourceBeatConfidence:.8,isolatedDrum:{bpm:120,bpmConfidence:.8,beatConfidence:.99,beatGrid:drums},durationMs:97_000};
  const supported=selectSectionBeatGrid({...args,pairedAttacks:{source:evidence(drums.map(t=>t+4)),drums:evidence(drums)}});
  assert.equal(supported?.source,"isolated-drums");
  assert.deepEqual(supported?.beatGridMs,drums);
  const rival = drums.flatMap(t=>[t,t+250]);
  assert.equal(selectSectionBeatGrid({...args,pairedAttacks:{source:evidence(rival),drums:evidence(rival)}})?.source,"source");
  const sparse=drums.filter(t=>Math.floor(t/16000)%2===0);
  assert.equal(selectSectionBeatGrid({...args,pairedAttacks:{source:evidence(sparse),drums:evidence(sparse)}})?.source,"source");
  assert.equal(selectSectionBeatGrid({...args,sourceBeatGrid:source.map((t,i)=>t+i*20),pairedAttacks:{source:evidence(drums),drums:evidence(drums)}})?.source,"source");
});
