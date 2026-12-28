/**
 * Render helper tests — the exported FFmpeg filter construction must match
 * the worker's output shape (ports of tempo.ts / key.ts / automation.ts),
 * plus the desktop's explicit unnormalized mix strategy.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  atempoFilterChain,
  automatedTrackBusFilters,
  ffmpegAutomationExpression,
  ffmpegFadeFilters,
  ffmpegClipDelay,
  mixSumFilters,
  padToTimeline,
  pitchFilterChain,
  requiredSourceDurationMs,
  resolveKeySync,
  sourceDurationFits,
  tempoRatio,
  timelineSampleCount,
} from "@workspace/arena/lib/waveyard/worker-local/render-helpers";

test("atempoFilterChain chains stages within ffmpeg's 0.5–2 range", () => {
  assert.equal(atempoFilterChain(1.5), "atempo=1.50000000");
  assert.equal(atempoFilterChain(4), "atempo=2.00000000,atempo=2.00000000");
  assert.equal(atempoFilterChain(0.25), "atempo=0.50000000,atempo=0.50000000");
  assert.throws(() => atempoFilterChain(0));
});

test("tempoRatio and required duration math match the worker", () => {
  assert.equal(tempoRatio(120, 120), 1);
  assert.equal(tempoRatio(160, 80), 2);
  assert.equal(requiredSourceDurationMs(1000, 2), 2000);
  assert.equal(sourceDurationFits(0, 1000, 2, 2000), true);
  assert.equal(sourceDurationFits(100, 1000, 2, 2000), false);
  assert.throws(() => tempoRatio(120, 10));
});

test("source duration validation accepts only persisted whole-second rounding", () => {
  assert.equal(sourceDurationFits(0, 215_137, 1, 215_000), false);
  assert.equal(sourceDurationFits(0, 215_137, 1, 215_000, 500), true);
  assert.equal(sourceDurationFits(0, 215_501, 1, 215_000, 500), false);
});

test("pitchFilterChain shifts rate and restores duration", () => {
  const chain = pitchFilterChain(2, 44100);
  // 2 semitones up: asetrate ~49587 then aresample back, atempo ~0.891
  assert.ok(chain.startsWith("asetrate=49501,aresample=44100,atempo=0.89089"), chain);
  assert.throws(() => pitchFilterChain(12, 44100));
  assert.throws(() => pitchFilterChain(1, 0));
});

test("resolveKeySync distinguishes missing analysis from unusable keys", () => {
  assert.deepEqual(resolveKeySync("processing", "C major", "D major"), { errorCode: "key_sync_analysis_missing" });
  assert.deepEqual(resolveKeySync("complete", null, "D major"), { errorCode: "key_sync_key_unavailable" });
  const ok = resolveKeySync("complete", "C major", "D major");
  assert.deepEqual(ok, { semitones: 2 });
});

test("automation expression interpolates linear segments by time", () => {
  const points = [
    { id: "a", timelineMs: 0, value: 0.5 },
    { id: "b", timelineMs: 1000, value: 1.5 },
  ];
  const expression = ffmpegAutomationExpression(points, 1);
  assert.ok(expression.includes("if(lt(t\\,"), expression);
  assert.ok(expression.includes("*(t-0)/"), expression);
  // Empty lane falls back to the static default.
  assert.equal(ffmpegAutomationExpression([], 0.75), "0.75");
});

test("automatedTrackBusFilters builds the asplit/pan/join bus", () => {
  const filters = automatedTrackBusFilters(["[clip0]", "[clip1]"], "track0", [], [], 1, 0);
  assert.equal(filters.length, 7); // two normalizers + mixSum + asplit + 2 pan-volume + join
  assert.ok(filters[0].startsWith("[clip0]aformat=channel_layouts=stereo:sample_fmts=fltp"));
  assert.ok(filters[2].includes("amerge=inputs=2"));
  assert.ok(filters[3].includes("asplit=2"));
  assert.ok(filters[4].includes("pan=mono|c0=c0"));
  assert.ok(filters[6].includes("join=inputs=2:channel_layout=stereo"));
});

test("mixSumFilters chunks large label sets and sums unnormalized", () => {
  const labels = Array.from({ length: 40 }, (_, i) => `[c${i}]`);
  const all = mixSumFilters(labels, "mix");
  const filters = all.filter(filter => filter.includes("amerge="));
  assert.equal(all.filter(filter => filter.includes("aformat=channel_layouts=stereo:sample_fmts=fltp")).length, 42);
  // 40 labels → stage 0: chunks of 32 and 8; stage 1: their 2 sums → [mix]
  assert.equal(filters.length, 3);
  assert.ok(filters[0].includes("amerge=inputs=32"));
  assert.ok(filters[0].includes("c0=c0+c2+c4+c6"));
  assert.ok(filters[1].includes("amerge=inputs=8"));
  assert.ok(filters[2].includes("amerge=inputs=2"));
  assert.ok(filters[2].endsWith("[mix]"));
  // single stream passes through untouched
  assert.deepEqual(mixSumFilters(["[solo]"], "mix"), ["[solo]anull[mix]"]);
  assert.throws(() => mixSumFilters([], "mix"));
});

test("padToTimeline + timelineSampleCount compute exact render length", () => {
  const clips = [
    { timelineStartMs: 0, durationMs: 1000 },
    { timelineStartMs: 2000, durationMs: 1000 },
  ];
  assert.equal(timelineSampleCount(clips, 44100), 132300); // 3 s
  assert.equal(padToTimeline(44100, 132300, 1000), "apad=whole_len=132300"); // clip A reaches 3 s after its delay
  assert.equal(padToTimeline(44100, 132300, 3000), "apad=whole_len=132300"); // tempo-filter shortfalls are filled
});

test("ffmpegFadeFilters: linear clips produce the historical byte-identical filters", () => {
  assert.equal(
    ffmpegFadeFilters({ fadeInMs: 250, fadeOutMs: 250, durationMs: 1000, fadeShape: "linear" }),
    "afade=t=in:st=0:d=0.250,afade=t=out:st=0.750:d=0.250",
  );
  // Missing shape = linear (historical snapshots).
  assert.equal(
    ffmpegFadeFilters({ fadeInMs: 250, fadeOutMs: 250, durationMs: 1000 }),
    "afade=t=in:st=0:d=0.250,afade=t=out:st=0.750:d=0.250",
  );
});

test("ffmpegFadeFilters: shaped fades append the exact afade curve", () => {
  // qsin = sin(t·π/2) is EXACTLY our equal-power curve; hsin = (1−cos(tπ))/2
  // is exactly our s-curve — preview and export agree by construction.
  assert.equal(
    ffmpegFadeFilters({ fadeInMs: 100, fadeOutMs: 0, durationMs: 1000, fadeShape: "equal-power" }),
    "afade=t=in:st=0:d=0.100:curve=qsin",
  );
  assert.equal(
    ffmpegFadeFilters({ fadeInMs: 0, fadeOutMs: 300, durationMs: 900, fadeShape: "s-curve" }),
    "afade=t=out:st=0.600:d=0.300:curve=hsin",
  );
  assert.equal(ffmpegFadeFilters({ fadeInMs: 0, fadeOutMs: 0, durationMs: 1000, fadeShape: "equal-power" }), "");
});

test("mixSumFilters inputs must carry an explicit sample format for amerge", () => {
  // Regression: ffmpeg 4.1's amerge cannot negotiate a format when clips
  // reach it with different sample formats. `atrim`/`adelay` preserve the
  // source format (pcm_s16le), while the pitch chain (asetrate -> aresample
  // -> atempo) and `pan` emit fltp. Without a normalising aformat the graph
  // dies with "The following filters could not choose their formats:
  // Parsed_amerge" and the whole export fails — but only for clips that
  // actually change format, so no unit test saw it.
  //
  // The export graph must pin sample_fmts on every clip label it merges.
  const label = "[clip0]";
  const merge = mixSumFilters([label, "[clip1]"], "mix");
  assert.match(merge[0], /aformat=channel_layouts=stereo:sample_fmts=fltp/);
  assert.ok(merge.at(-1)!.includes("amerge=inputs=2"));

  // Every pre-merge aformat in the export graph names a sample format.
  const graph = readExportSource();
  const aformats = graph.match(/aformat=sample_rates=\$\{job\.sampleRate\}:channel_layouts=stereo[^`]*/g) ?? [];
  assert.ok(aformats.length > 0, "expected aformat segments in the export graph");
  for (const segment of aformats) {
    // Only the pre-merge normalisers need the format pinned; the early
    // aformats are followed by filters that renegotiate cleanly.
    if (segment.includes("sample_fmts=")) continue;
    // Early normalisers are fine: they precede pan/pitch/volume, not amerge.
    assert.ok(
      !segment.includes("clip${index}]"),
      `pre-merge aformat must pin sample_fmts: ${segment}`,
    );
  }
  // The terminal normaliser (immediately before [clipN]) pins fltp.
  const terminal = graph.match(/aformat=sample_rates=\$\{job\.sampleRate\}:channel_layouts=stereo:sample_fmts=fltp\[clip\$\{index\}\]/g) ?? [];
  assert.ok(terminal.length >= 1, "expected at least one terminal fltp normaliser before the merge label");
});

function readExportSource(): string {
  const here = new URL(".", import.meta.url);
  return readFileSync(new URL("./export.ts", here), "utf8");
}


test("new Instant clip delay uses nearest sample and leaves historical delay in milliseconds",()=>{
 assert.equal(ffmpegClipDelay(1648,44100,true),"72677S");
 assert.equal(ffmpegClipDelay(129925,44100,true),"5729693S");
 assert.equal(ffmpegClipDelay(1648,44100),"1648");
});

test("odd-millisecond timeline uses the same nearest-frame rounding as preview",()=>{
 const length=timelineSampleCount([{timelineStartMs:3104,durationMs:270019}],44100);
 assert.equal(length,12044724);
 assert.equal(padToTimeline(44100,length,273123),"apad=whole_len=12044724");
});

test("native clip and automated buses sum exact stereo samples through actual FFmpeg", () => {
  // Seven exact role clips, including three shorter backing repeats; test
  // independent left/right and sample-delayed repeats, not a musical fixture.
  const n=4410, split=3001;
  const args:string[]=["-hide_banner","-loglevel","error"];
  const filters:string[]=[];
  const expected=new Float32Array(n*2);
  for(let i=0;i<7;i++){
    const start=i>=4?split:0, frames=i===0?n:i<4?split:n-split;
    const left=(i+1)/100, right=-(i+1)/200;
    args.push("-f","lavfi","-i",`aevalsrc=${left}|${right}:s=44100:d=0.1`);
    filters.push(`[${i}:a]atrim=end_sample=${frames},asetpts=PTS-STARTPTS,aformat=sample_rates=44100:channel_layouts=stereo,pan=stereo|c0=c0|c1=c1,volume=1,adelay=${start}S|${start}S,apad=whole_len=${n},atrim=end_sample=${n},aformat=sample_fmts=fltp[c${i}]`);
    const gain=i===1||i===4?0.5:1;
    for(let f=start;f<start+frames;f++){expected[f*2]+=left*gain;expected[f*2+1]+=right*gain;}
  }
  args.push("-f","lavfi","-i","aevalsrc=0.5|0.5:s=44100:d=0.1");
  filters.push(...mixSumFilters(["[c1]","[c4]"],"raw"),"[7:a]aformat=sample_fmts=fltp:channel_layouts=stereo[gain]","[raw][gain]amultiply[bus]");
  filters.push(...mixSumFilters(["[c0]","[bus]","[c2]","[c3]","[c5]","[c6]"],"out"));
  const result=spawnSync(process.env.ARENA_FFMPEG_PATH||"ffmpeg",[...args,"-filter_complex",filters.join(";"),"-map","[out]","-f","f32le","-c:a","pcm_f32le","pipe:1"],{maxBuffer:1024*1024});
  assert.equal(result.status,0,result.stderr?.toString()||String(result.error));
  assert.equal(result.stdout.length,n*2*4);
  for(let i=0;i<expected.length;i++)assert.ok(Math.abs(result.stdout.readFloatLE(i*4)-expected[i])<1e-6,`sample ${i}`);
});
