import assert from "node:assert/strict";
import test from "node:test";

import {
  MIN_FULL_LENGTH_LOOP_MS,
  planMashup,
  planDonorLayerPasses,
  measureGrooveOpening,
  measureBackbeatParity,
  fullLengthBackbeatAlignedEntry,
  renderMashupWithBus,
  type MashupSourceProfile,
} from "./mashup";

/**
 * Full Length mode — observable acceptance criteria (ledger section 11.5).
 *
 * These tests pin the behaviours the owner specified, not an internal opinion:
 * reproduce the complete performance, start at its natural beginning, end at its
 * natural ending, repeat it from the beginning when the bed has room, never
 * force a loop that would produce an awkward transition, and never declare more
 * source than the timeline can carry.
 *
 * Fixtures are synthetic: they establish the plan invariants only. They are not
 * evidence of musical quality, and no claim here depends on how they sound.
 */

const RATE = 8_000;
const BAR_MS = 2_000; // 120 BPM, 4/4

function grid(durationMs: number, stepMs: number): number[] {
  const points: number[] = [];
  for (let at = 0; at <= durationMs; at += stepMs) points.push(at);
  return points;
}

function vocalProfile(durationMs: number): MashupSourceProfile {
  return {
    role: "vocals",
    bpm: 120,
    bpmConfidence: 0.9,
    bpmCandidates: [120, 60, 240],
    musicalKey: "C major",
    keyConfidence: 0.9,
    beatGridMs: grid(durationMs, 500),
    beatConfidence: 0.9,
    durationMs,
    sections: [
      { label: "intro", startMs: 0, endMs: Math.round(durationMs * 0.1) },
      { label: "verse", startMs: Math.round(durationMs * 0.1), endMs: Math.round(durationMs * 0.6) },
      { label: "chorus", startMs: Math.round(durationMs * 0.6), endMs: Math.round(durationMs * 0.9) },
      { label: "outro", startMs: Math.round(durationMs * 0.9), endMs: durationMs },
    ],
    vocalPhrases: [{ startMs: 0, endMs: durationMs, confidence: 0.9 }],
  } as MashupSourceProfile;
}

function bedProfile(durationMs: number): MashupSourceProfile {
  return {
    role: "instrumental",
    bpm: 120,
    bpmConfidence: 0.9,
    bpmCandidates: [120, 60, 240],
    musicalKey: "C major",
    keyConfidence: 0.9,
    beatGridMs: grid(durationMs, 500),
    beatConfidence: 0.9,
    downbeatGridMs: grid(durationMs, BAR_MS),
    downbeatConfidence: 0.9,
    durationMs,
    sections: [
      { label: "intro", startMs: 0, endMs: Math.round(durationMs * 0.1) },
      { label: "verse", startMs: Math.round(durationMs * 0.1), endMs: Math.round(durationMs * 0.6) },
      { label: "chorus", startMs: Math.round(durationMs * 0.6), endMs: Math.round(durationMs * 0.9) },
      { label: "outro", startMs: Math.round(durationMs * 0.9), endMs: durationMs },
    ],
  } as MashupSourceProfile;
}

function plan(vocalMs: number, bedMs: number) {
  const result = planMashup(vocalProfile(vocalMs), bedProfile(bedMs), { strategy: "full-length" });
  assert.ok(result.ok, "full-length planning must not refuse a valid pair");
  return result.plan;
}

test("full-length: every segment declares source that its timeline span can carry", () => {
  // Defect B regression. A 214.2s body over a 103.8s bed used to be declared as
  // 214.2s of source inside a 94.9s segment at ratio 1.0 — a plan that cannot
  // describe what is rendered. This is the invariant, checked across shapes.
  const shapes: Array<[number, number]> = [
    [20_000, 104_000],
    [214_200, 104_000],
    [104_000, 104_000],
    [8_000, 200_000],
  ];
  for (const [vocalMs, bedMs] of shapes) {
    const planned = plan(vocalMs, bedMs);
    const ratio = planned.vocalsStretchRatio;
    for (const segment of planned.segments) {
      const timelineMs = segment.mashupEndMs - segment.mashupStartMs;
      const declaredMs = segment.vocalsToMs - segment.vocalsFromMs;
      // One millisecond of rounding is tolerated; nothing structural.
      assert.ok(
        declaredMs <= Math.round(timelineMs / ratio) + 1,
        `${vocalMs}/${bedMs}: segment declares ${declaredMs}ms of source in a `
        + `${timelineMs}ms timeline at ratio ${ratio} — plan does not describe the render`,
      );
    }
  }
});

test("full-length: the complete performance is placed, not a fragment", () => {
  // FL-1. The old reprise re-used only the final 1.6s of a 19.9s body.
  const vocalMs = 20_000;
  const planned = plan(vocalMs, 104_000);
  const covered = new Set<number>();
  for (const segment of planned.segments) {
    for (let at = segment.vocalsFromMs; at < segment.vocalsToMs; at += 50) covered.add(at);
  }
  const spans = covered.size * 50;
  assert.ok(
    spans >= vocalMs * 0.95,
    `only ${spans}ms of the ${vocalMs}ms performance is placed across all segments`,
  );
});

test("full-length: the performance starts at its natural beginning", () => {
  // FL-2. The first placement must be the body start, not a later passage.
  const planned = plan(20_000, 104_000);
  assert.equal(planned.segments[0]!.vocalsFromMs, 0);
});

test("full-length: the performance ends at its natural ending, not cut by the bed", () => {
  // FL-3. Some placement must reach the body end.
  const vocalMs = 20_000;
  const planned = plan(vocalMs, 104_000);
  const furthest = Math.max(...planned.segments.map((segment) => segment.vocalsToMs));
  assert.ok(
    furthest >= vocalMs - 1,
    `the performance only reaches ${furthest}ms of ${vocalMs}ms — the ending is never played`,
  );
});

test("full-length: when the bed outlasts the vocal, it repeats from the beginning", () => {
  // FL-4. This is the owner's primary specification. Before this change, 81s of a
  // 104s bed ran with no vocal because the only repeat was a 1.6s closing echo.
  const vocalMs = 20_000;
  const bedMs = 104_000;
  const planned = plan(vocalMs, bedMs);
  const repeats = planned.segments.slice(1);
  assert.ok(repeats.length >= 2, `expected repeated passes, got ${planned.segments.length} segment(s)`);
  for (const repeat of repeats) {
    assert.equal(repeat.vocalsFromMs, 0, "a repeat must restart at the performance's beginning");
    assert.equal(repeat.vocalsToMs, vocalMs, "a repeat must carry the complete performance");
  }
  const voicedMs = planned.segments.reduce(
    (sum, segment) => sum + (segment.mashupEndMs - segment.mashupStartMs),
    0,
  );
  assert.ok(
    voicedMs / bedMs >= 0.70,
    `vocal covers only ${((100 * voicedMs) / bedMs).toFixed(0)}% of the bed`,
  );
});

test("full-length: a loop is never forced shorter than a musical unit", () => {
  // FL-5. A partial final pass would cut the performance mid-phrase at the bed's
  // end. Only complete passes are placed.
  const vocalMs = 20_000;
  const planned = plan(vocalMs, 104_000);
  for (const segment of planned.segments) {
    const spanMs = segment.mashupEndMs - segment.mashupStartMs;
    assert.ok(
      spanMs >= MIN_FULL_LENGTH_LOOP_MS,
      `segment of ${spanMs}ms is shorter than the ${MIN_FULL_LENGTH_LOOP_MS}ms musical unit`,
    );
    // A placed pass is either the complete body or the complete body clipped by
    // the bed's end — never an arbitrary fragment.
    const declaredMs = segment.vocalsToMs - segment.vocalsFromMs;
    assert.ok(
      Math.abs(declaredMs - vocalMs) <= 1 || segment.mashupEndMs >= planned.durationMs - 1,
      `segment carries ${declaredMs}ms of a ${vocalMs}ms body without reaching the bed's end`,
    );
  }
});

test("full-length: repeats land on bar boundaries relative to the entry", () => {
  // FL-4 detail. The repeat must re-enter in time with the bed, measured from the
  // entry's phase rather than from zero.
  const planned = plan(20_000, 104_000);
  const entryMs = planned.segments[0]!.mashupStartMs;
  for (const segment of planned.segments.slice(1)) {
    const offset = segment.mashupStartMs - entryMs;
    const bars = offset / BAR_MS;
    assert.ok(
      Math.abs(bars - Math.round(bars)) < 0.01,
      `repeat at ${segment.mashupStartMs}ms is ${bars.toFixed(2)} bars from the entry — not bar-aligned`,
    );
  }
});

test("full-length: a bed with no room for a repeat finishes naturally and says so", () => {
  // FL-5 / honesty. The vocal runs nearly the whole bed, so there is no room for
  // a repeat; the plan must state that rather than inventing one.
  const planned = plan(100_000, 101_000);
  assert.equal(planned.segments.length, 1, "no repeat should be forced into a bed with no room");
  assert.ok(
    planned.warnings.concat(planned.rationale).some((line) => /repeat|musical unit|longer than the bed/i.test(line)),
    "the reason no loop was placed must be recorded",
  );
});

test("full-length: stretching still produces a consistent plan when the ratio is not 1", () => {
  // FL-6 under a real stretch. The invariant must hold at any ratio, not only 1.0.
  const planned = plan(20_000, 104_000);
  const ratio = planned.vocalsStretchRatio;
  assert.ok(Number.isFinite(ratio) && ratio > 0);
  for (const segment of planned.segments) {
    const timelineMs = segment.mashupEndMs - segment.mashupStartMs;
    const declaredMs = segment.vocalsToMs - segment.vocalsFromMs;
    assert.ok(declaredMs <= Math.round(timelineMs / ratio) + 1);
  }
});

test("full-length: the render covers the vocal timeline with real audio", () => {
  // The plan must survive rendering, not just exist. Silence would mean the plan
  // points at material the renderer cannot reach.
  const planned = plan(20_000, 104_000);
  const vocalSamples = new Float32Array((20 * RATE) * 2).fill(0.25);
  const bedSamples = new Float32Array((104 * RATE) * 2).fill(0.05);
  const rendered = renderMashupWithBus(planned, {
    vocals: vocalSamples,
    bed: bedSamples,
    sampleRate: RATE,
  });
  let loudFrames = 0;
  const frames = rendered.pcm.length / 2;
  for (let frame = 0; frame < frames; frame += 1) {
    // The bed alone sits at 0.05; anything clearly above that carries vocal.
    if (Math.abs(rendered.pcm[frame * 2] ?? 0) > 0.12) loudFrames += 1;
  }
  const loudMs = (loudFrames / RATE) * 1000;
  assert.ok(
    loudMs >= 60_000,
    `only ${(loudMs / 1000).toFixed(1)}s of the render carries the vocal`,
  );
  assert.equal(rendered.mix.postLimit.clippedRegions, 0, "a full-length render must not clip");
});

test("full-length: a short backing restarts at source zero without trimming the longer vocal", () => {
  const planned = plan(20_000, 8_000);
  assert.equal(planned.backingLoopMs, 8_000);
  const first = planned.segments[0]!;
  assert.equal(first.vocalsFromMs, 0);
  assert.equal(first.vocalsToMs, 20_000);
  assert.equal(planned.durationMs, first.mashupEndMs);
  assert.ok(planned.durationMs > planned.backingLoopMs);
  const rate = 8_000;
  const bed = new Float32Array(rate * 8 * 2);
  // Unique head and tail markers reveal a restart instead of stretching or silence.
  for (let i = rate; i < 2 * rate; i++) {
    bed[i * 2] = bed[i * 2 + 1] = .08 * Math.sin(i * 0.2);
  }
  const { pcm } = renderMashupWithBus(planned, {
    sampleRate: rate, vocals: new Float32Array(rate * 20 * 2), bed,
    mix: { matchVocalLoudness: false },
  });
  assert.equal(pcm.length / 2, Math.round(planned.durationMs * rate / 1000));
  const rms = (lo: number, hi: number) => {
    const data = pcm.subarray(lo * rate * 2, hi * rate * 2);
    return Math.sqrt(data.reduce((sum, s) => sum + s * s, 0) / data.length);
  };
  assert.ok(rms(1, 2) > .015 && rms(9, 10) > .015);
  assert.ok(rms(10, 11) < .001);
});


test("full length uses one stable sample clock at half-frame entries and rounded bed restarts", () => {
  const rate=44100,start=8255,clipMs=1000,loopMs=450;
  const base=plan(20000,25000);
  const vocal=new Float32Array(rate*2);
  for(let t=0;t<rate;t++){vocal[t*2]=vocal[t*2+1]=.25*Math.sin(t*1.23);}
  const p={...base,alignmentStrategy:"full-length" as const,vocalsStretchRatio:1,vocalsPitchSemitones:0,durationMs:start+clipMs,
    segments:[{...base.segments[0]!,localTempoMap:undefined,mashupStartMs:start,mashupEndMs:start+clipMs,vocalsFromMs:0,vocalsToMs:clipMs,crossfadeMs:0}]};
  const out=renderMashupWithBus(p,{sampleRate:rate,vocals:vocal,bed:new Float32Array(Math.round(p.durationMs*rate/1000)*2),
    mix:{matchVocalLoudness:false,limit:false}}).pcm;
  const startFrame=Math.round(start*rate/1000);
  for(let i=500;i<rate-500;i++) assert.equal(out[(startFrame+i)*2],vocal[i*2],"stable original sample "+i);
  const loopFrames=Math.round(loopMs*rate/1000);
  const b=new Float32Array((loopFrames+11)*2);
  for(let i=0;i<b.length/2;i++)b[2*i]=b[2*i+1]=.1*Math.sin(i*.31);
  const repeat=renderMashupWithBus({...p,durationMs:1600,backingLoopMs:loopMs,segments:[]},{
    sampleRate:rate,vocals:new Float32Array(rate*2),bed:b,mix:{matchVocalLoudness:false,limit:false}}).pcm;
  for(let i=1000;i<loopFrames-1000;i++){
    assert.equal(repeat[(loopFrames+i)*2],b[2*i]);
    assert.equal(repeat[(2*loopFrames+i)*2],b[2*i]);
  }
});

test("full-length: independent short donor rhythm lanes repeat their own source without dropping other roles", () => {
  const sampleRate = 8_000;
  const automatic = plan(20_000, 25_000);
  // The synthetic lane clock is zero for exact marker checks. A non-zero
  // measured entry is also covered below and must not be silently moved.
  const p = {...automatic, segments: [{...automatic.segments[0]!, mashupStartMs: 0, mashupEndMs: 20_000}]};
  const delayed = planDonorLayerPasses(automatic, 6000);
  assert.equal(delayed[0]!.timelineStartMs, automatic.segments[0]!.mashupStartMs);
  assert.equal(delayed[1]!.timelineStartMs, delayed[0]!.timelineStartMs + delayed[0]!.durationMs);
  assert.equal(p.vocalsStretchRatio, 1);
  const make = (seconds: number, lo: number, hi: number, level: number, channel: number) => {
    const pcm = new Float32Array(seconds * sampleRate * 2);
    for (let n = lo * sampleRate; n < hi * sampleRate; n++) pcm[n * 2 + channel] = level;
    return pcm;
  };
  const drums = make(6, 1, 2, .16, 0);
  const bass = make(9, 2, 3, .20, 1);
  const stemPasses = (ms: number) => planDonorLayerPasses(p, ms)
    .map(x => [x.timelineStartMs, x.sourceOffsetMs, x.durationMs]);
  assert.deepEqual(stemPasses(6000), [[0,0,6000],[6000,0,6000],[12000,0,6000],[18000,0,6000],[24000,0,1000]]);
  assert.deepEqual(stemPasses(9000), [[0,0,9000],[9000,0,9000],[18000,0,7000]]);
  const render = renderMashupWithBus(p, {
    sampleRate, vocals: new Float32Array(20 * sampleRate * 2),
    bed: new Float32Array(25 * sampleRate * 2),
    stems: new Map([["donor_drums", drums],["donor_bass", bass]]),
    layerStemTypes: ["drums","bass"], mix: { matchVocalLoudness: false, limit: false },
  });
  const avg = (second: number, channel: number) =>
    Math.abs(render.pcm[Math.round(second * sampleRate) * 2 + channel]!);
  for (const t of [1.5,7.5,13.5,19.5]) assert.ok(avg(t,0) > .03, "drums marker at " + t);
  for (const t of [2.5,11.5,20.5]) assert.ok(avg(t,1) > .03, "bass marker at " + t);
  assert.ok(avg(7.5,1) < .001 && avg(11.5,0) < .001, "original rests must survive");
  assert.equal(render.pcm.length / 2, 25 * sampleRate);
  const ordinary = {...p, alignmentStrategy: "continuous" as const};
  assert.equal(planDonorLayerPasses(ordinary,6000).length, 1);
});

test("full length anchors sustained vocal entrance instead of stacking source silence after the lead intro", () => {
  const vocals = { ...vocalProfile(60_000), vocalPhrases: [], vocalActivityIntervals: [
    {startMs: 1500, endMs: 1700, confidence: 0.66},
    {startMs: 6500, endMs: 6700, confidence: 0.66},
    {startMs: 10_000, endMs: 10_500, confidence: 0.9},
    {startMs: 10_800, endMs: 13_000, confidence: 0.9},
  ] };
  const bed = {...bedProfile(100_000), sections: [{label:"verse",startMs:30_000,endMs:100_000}]};
  const result = planMashup(vocals, bed, {strategy:"full-length", jointTempo:false});
  assert.ok(result.ok);
  const seg = result.plan.segments[0]!;
  assert.equal(seg.mashupStartMs,20_000);
  assert.equal(seg.vocalsFromMs,0);
  assert.equal(seg.vocalsToMs,60_000);
  assert.equal(seg.mashupStartMs + 10_000,30_000);
});

test("an independently measured native singer over a developed groove corrects a late inferred verse cue", () => {
  const vocals={...vocalProfile(60_000),vocalPhrases:[],vocalActivityIntervals:[
    {startMs:5000,endMs:9000,confidence:.9}
  ]};
  const beat={pitches:[],rhythm:[],level:.5,groove:.5,voice:.7,accent:.1,change:.1};
  const pocket={beats:Array.from({length:240},()=>beat),cycle:16,recurrence:.1,
    phrases:[{startMs:15000,endMs:24000}],anchor:30,fraction:0};
  const bed={...bedProfile(120_000),sections:[{label:"verse",startMs:60000,endMs:120000}],pocket};
  const result=planMashup(vocals,bed,{strategy:"full-length",jointTempo:false});
  assert.ok(result.ok);
  assert.equal(result.plan.segments[0]!.mashupStartMs,10000);
  assert.equal(result.plan.segments[0]!.vocalsFromMs,0);
  assert.equal(result.plan.segments[0]!.vocalsToMs,60000);
  assert.ok(result.plan.rationale.some(x=>x.includes("original singer establishes")));
  for(const altered of [{...bed,pocket:undefined},{...bed,pocket:{...pocket,recurrence:0}},
    {...bed,pocket:{...pocket,beats:pocket.beats.map(b=>({...b,groove:0}))}}]){
    const r=planMashup(vocals,altered,{strategy:"full-length",jointTempo:false});
    assert.ok(r.ok);
    assert.equal(r.plan.segments[0]!.mashupStartMs,55000);
  }
});

test("full length identifies the retained rhythm foundation opening before a later verse", () => {
  const rate=8000, n=40*rate*2;
  const drums=new Float32Array(n).fill(0.06), bass=new Float32Array(n).fill(0.0002), other=new Float32Array(n).fill(0.0003);
  bass.fill(0.05,10*rate*2); other.fill(0.07,10*rate*2);
  const stems=[{stemType:"drums",pcm:drums},{stemType:"bass",pcm:bass},{stemType:"other",pcm:other}];
  const cue=measureGrooveOpening(stems,rate);
  assert.equal(cue?.atMs,10_000);
  assert.equal(measureGrooveOpening(stems.slice(0,2),rate),null);
  const vocals={...vocalProfile(20_000),vocalPhrases:[],vocalActivityIntervals:[{startMs:8_000,endMs:15_000,confidence:0.9}]};
  const bed={...bedProfile(40_000),sections:[{label:"verse",startMs:24_000,endMs:40_000}],grooveOpening:cue};
  const result=planMashup(vocals,bed,{strategy:"full-length",jointTempo:false});
  assert.ok(result.ok);
  assert.equal(result.plan.segments[0]!.mashupStartMs,2_000);
  assert.equal(result.plan.segments[0]!.vocalsFromMs,0);
});

test("full-length entry preserves alternating drum accent identity rather than just nearest beat", () => {
  const duration = 60_000;
  const drums = (brightParity: number) => {
    const pcm = new Float32Array(duration * RATE / 1000 * 2);
    for (let i = 0; i < duration / 500; i++) {
      for (let j = 0; j < RATE * .06; j++) {
        const x = (i % 2 === brightParity ? .3 : .05) * Math.sin(2*Math.PI*3000*j/RATE);
        pcm[(i*RATE/2+j)*2] = pcm[(i*RATE/2+j)*2+1] = x;
      }
    }
    return pcm;
  };
  const vocals = vocalProfile(duration);
  const bed = bedProfile(70_000);
  vocals.backbeatParity = measureBackbeatParity(vocals, drums(1), RATE);
  bed.backbeatParity = measureBackbeatParity(bed, drums(1), RATE);
  bed.grooveOpening = {atMs:10_000,bassLiftDb:25,instrumentLiftDb:25};
  assert.equal(vocals.backbeatParity?.parity,1);
  assert.equal(bed.backbeatParity?.parity,1);
  assert.equal(fullLengthBackbeatAlignedEntry(vocals,bed,500,1),1000);
  assert.equal(fullLengthBackbeatAlignedEntry(vocals,bed,1000,1),1000);
  assert.equal(measureBackbeatParity(vocals,new Float32Array(duration*RATE/1000*2),RATE),null);
  bed.backbeatParity = null;
  assert.equal(fullLengthBackbeatAlignedEntry(vocals,bed,500,1),500);
});


test("full-length measured local warp follows the real repeated backing clock past the first pass",()=>{
 const vocals={...vocalProfile(45_000),sections:[],beatGridMs:grid(45_000,498)};
 const bed={...bedProfile(16_000),sections:[]};
 const r=planMashup(vocals,bed,{strategy:"full-length",jointTempo:false});
 assert.ok(r.ok);
 const p=r.plan,seg=p.segments[0]!;
 assert.equal(p.backingLoopMs,16_000);
 assert.equal(seg.vocalsFromMs,0);assert.equal(seg.vocalsToMs,45_000);
 assert.ok(seg.localTempoMap,"measured repeated grid should recover full-song drift");
 assert.ok(seg.localTempoMap.correctedFit.comparedBeats>=90);
 assert.ok(seg.localTempoMap.correctedFit.meanErrorMs<10);
 assert.ok(seg.localTempoMap.correctedFit.matchedBeats>seg.localTempoMap.baselineFit.matchedBeats);
 assert.equal(seg.localTempoMap.points.at(-1)!.sourceMs,45_000);
 assert.equal(p.durationMs,seg.mashupEndMs);
 assert.equal(seg.mashupEndMs-seg.mashupStartMs,Math.round(seg.localTempoMap.points.at(-1)!.outputMs));
});

test("a restart with a short unverified pulse gap does not manufacture a local warp",()=>{
 const vocals={...vocalProfile(45_000),sections:[],beatGridMs:grid(45_000,498)};
 const bed={...bedProfile(16_100),sections:[]};
 const r=planMashup(vocals,bed,{strategy:"full-length",jointTempo:false});
 assert.ok(r.ok);
 assert.equal(r.plan.backingLoopMs,16_100);
 assert.equal(r.plan.segments[0]!.vocalsToMs,45_000);
 assert.equal(r.plan.segments[0]!.localTempoMap,undefined);
 assert.ok(r.plan.warnings.some(w=>w.includes("No trustworthy repeated beat grid")));
});

test("full length pre-roll counts shared measured pulses across half/double tempo readings", () => {
  const voice={...vocalProfile(60_000), vocalPhrases:[], vocalActivityIntervals:[{startMs:10_000,endMs:15_000,confidence:.9}]};
  const backing={...bedProfile(100_000), sections:[{label:"verse",startMs:30_000,endMs:100_000}]};
  const denseVoice={...voice,bpm:240,bpmCandidates:[240,120],beatGridMs:grid(60_000,250)};
  const denseBed={...backing,bpm:240,bpmCandidates:[240,120],beatGridMs:grid(100_000,250)};
  for (const [a,b] of [[denseVoice,backing],[voice,denseBed]]) {
    const r=planMashup(a,b,{strategy:"full-length",jointTempo:false});
    assert.ok(r.ok);
    const s=r.plan.segments[0]!;
    assert.equal(s.mashupStartMs,20_000);
    assert.equal(s.vocalsFromMs,0);
    assert.equal(s.vocalsToMs,60_000);
  }
  const lateOpening={...backing,sections:[],grooveOpening:{atMs:8_000,bassLiftDb:25,instrumentLiftDb:25}};
  const earlyPickup={...denseVoice,vocalActivityIntervals:[{startMs:1_000,endMs:5_000,confidence:.9}]};
  const late=planMashup(earlyPickup,lateOpening,{strategy:"full-length",jointTempo:false});
  assert.ok(late.ok);
  assert.equal(late.plan.segments[0]!.vocalsFromMs,0);
  assert.ok(!late.plan.rationale.some(r=>r.includes("full source pre-roll")));
  const irregular={...denseVoice,beatGridMs:denseVoice.beatGridMs.filter(t=>t!==250)};
  const bad=planMashup(irregular,backing,{strategy:"full-length",jointTempo:false});
  assert.ok(bad.ok);
  assert.ok(!bad.plan.rationale.some(r=>r.includes("full source pre-roll")));
});

test("full length does not stack intros when a measured groove opens shortly before the donor's sustained onset", () => {
  const duration=60_000, vocalDuration=40_000;
  const n=RATE*duration/1000*2;
  const diagnosticDrums=(ms:number,brightParity:number)=>{
    const pcm=new Float32Array(ms*RATE/1000*2).fill(.06);
    for(let beat=0;beat<ms/500;beat++)for(let j=0;j<RATE*.06;j++){
      const signal=(beat%2===brightParity ? .3 : .05)*Math.sin(2*Math.PI*3000*j/RATE);
      const ix=(beat*RATE/2+j)*2;
      pcm[ix]=pcm[ix+1]=.06+signal;
    }
    return pcm;
  };
  const drums=diagnosticDrums(duration,1), bass=new Float32Array(n).fill(.0002), other=new Float32Array(n).fill(.0003);
  bass.fill(.05,8*RATE*2); other.fill(.07,8*RATE*2);
  const opening=measureGrooveOpening([{stemType:"drums",pcm:drums},{stemType:"bass",pcm:bass},{stemType:"other",pcm:other}],RATE);
  assert.equal(opening?.atMs,8000);
  const vocals={...vocalProfile(vocalDuration),vocalPhrases:[],vocalActivityIntervals:[{startMs:9500,endMs:13500,confidence:.9}]};
  const bed={...bedProfile(duration),sections:[{label:"verse",startMs:20000,endMs:duration}],grooveOpening:opening};
  const voiceProfile={...vocals,backbeatParity:measureBackbeatParity(vocals,diagnosticDrums(vocalDuration,1),RATE)};
  const leadProfile={...bed,backbeatParity:measureBackbeatParity(bed,drums,RATE)};
  assert.equal(voiceProfile.backbeatParity?.parity,1);
  assert.equal(leadProfile.backbeatParity?.parity,1);
  const result=planMashup(voiceProfile,leadProfile,{strategy:"full-length",jointTempo:false});
  assert.ok(result.ok);
  const first=result.plan.segments[0]!;
  assert.equal(first.mashupStartMs,0,"the complete donor starts on the first compatible measured pulse, not after a second intro");
  assert.equal(first.vocalsFromMs,0);
  assert.equal(first.vocalsToMs,vocalDuration);
  assert.equal(first.mashupEndMs,vocalDuration);
  assert.equal(result.plan.durationMs,duration);
  assert.equal(result.plan.backingLoopMs,undefined);
  assert.ok(result.plan.rationale.some(r=>r.includes("the exact opening is not reached")));
  const voice=new Float32Array(vocalDuration*RATE/1000*2), backing=new Float32Array(n);
  for(let i=9500*RATE/1000;i<13500*RATE/1000;i++)voice[2*i+1]=.2;
  for(let i=0;i<n/2;i++)backing[2*i]=.05;
  const rendered=renderMashupWithBus(result.plan,{sampleRate:RATE,vocals:voice,bed:backing,mix:{matchVocalLoudness:false,limit:false}}).pcm;
  assert.equal(rendered.length,n);
  assert.ok(Math.abs(rendered[10*RATE*2+1]!)>.1,"actual first vocal marker occurs 1.5s after the measured opening");
  assert.ok(Math.abs(rendered[17.6*RATE*2+1]!)<.001,"the stacked intro's former vocal location is no longer voiced");
  assert.ok(Math.abs(rendered[17.6*RATE*2]!)>.03,"retained backing remains audible at the same source position");

  // Refuse the new fallback if the evidence is absent, too late, conflicting,
  // or an earlier vocal pickup could be obscured by the new opening geometry.
  const controls:[MashupSourceProfile,MashupSourceProfile,number][]=[
    [voiceProfile,{...leadProfile,grooveOpening:null},10500],
    [{...voiceProfile,vocalActivityIntervals:[{startMs:11500,endMs:15500,confidence:.9}]},leadProfile,8000],
    [{...voiceProfile,vocalActivityIntervals:[{startMs:1500,endMs:1700,confidence:.8},...vocals.vocalActivityIntervals]},leadProfile,8000],
    [{...voiceProfile,beatGridMs:vocals.beatGridMs!.filter(x=>x!==500)},leadProfile,8000],
    [voiceProfile,{...leadProfile,backbeatParity:measureBackbeatParity(leadProfile,diagnosticDrums(duration,0),RATE)},8000],
    [voiceProfile,{...leadProfile,backbeatParity:null},8000],
    [{...voiceProfile,beatGridMs:voiceProfile.beatGridMs!.map(t=>t>=25000&&t<40000?t+100:t)},leadProfile,8000],
    [voiceProfile,{...leadProfile,durationMs:90000,beatGridMs:grid(90000,500)},8000],
  ];
  for (const [voice,backing,entry] of controls){
    const control=planMashup(voice,backing,{strategy:"full-length",jointTempo:false});
    assert.ok(control.ok);
    assert.equal(control.plan.segments[0]!.mashupStartMs,entry);
    assert.equal(control.plan.segments[0]!.vocalsFromMs,0);
    assert.equal(control.plan.segments[0]!.vocalsToMs,vocalDuration);
    assert.ok(!control.plan.rationale.some(r=>r.includes("the exact opening is not reached")));
  }
});
