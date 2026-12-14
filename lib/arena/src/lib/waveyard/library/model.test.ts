/**
 * Listening-layer domain model tests (docs/waveyard-evolution-plan.md P1).
 *
 * These rules are the ONE definition shared by the player, session, and API
 * layers — so their edge cases are pinned here: the four-default-channel
 * view (N-stem capable), honest stem availability (including the engine's
 * passthrough-unseparated bridge), stem-mix validation/clamping/persistence
 * round-trips, and intake metadata derivation.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_STEM_CHANNEL_TYPES,
  PASSTHROUGH_ENGINE,
  buildStemChannels,
  deriveTrackMetadata,
  formatPlayClock,
  isMultiPassSeparationPhase,
  libraryContainerProjectName,
  normalizeStemMix,
  parseStemMix,
  playCountThreshold,
  resolveStemAvailability,
  serializeStemMix,
  shouldCountPlay,
  withUnityDefaults,
} from "./model";

test("multi-pass detection works for raw phases and user-facing phase labels", () => {
  assert.equal(isMultiPassSeparationPhase("2/4"), true);
  assert.equal(isMultiPassSeparationPhase("pass 2/4 · Drums · chunk 2 of 3"), true);
  assert.equal(isMultiPassSeparationPhase("pass 1/1 · Vocals"), false);
});

test("buildStemChannels: the four defaults render in stable order, all available when separated", () => {
  const channels = buildStemChannels(["drums", "other", "vocals", "bass"]);
  assert.deepEqual(
    channels.map((channel) => channel.stemType),
    ["vocals", "drums", "bass", "other"],
  );
  assert.ok(channels.every((channel) => channel.available));
  assert.equal(channels[3].label, "Melody", "the 'other' stem is displayed as Melody");
});

test("buildStemChannels: missing stems stay visible but honestly unavailable", () => {
  const channels = buildStemChannels(["vocals", "bass"]);
  const byType = Object.fromEntries(channels.map((channel) => [channel.stemType, channel]));
  assert.equal(byType.vocals.available, true);
  assert.equal(byType.drums.available, false);
  assert.equal(byType.bass.available, true);
  assert.equal(byType.other.available, false);
});

test("buildStemChannels: extra stem types beyond the four are appended (no four-stem hard-coding)", () => {
  const channels = buildStemChannels(["vocals", "drums", "bass", "other", "piano"]);
  assert.equal(channels.length, 5);
  const piano = channels[channels.length - 1];
  assert.equal(piano.stemType, "piano");
  assert.equal(piano.label, "Piano");
  assert.equal(piano.available, true);
});

test("resolveStemAvailability: real separated stems", () => {
  const availability = resolveStemAvailability({
    stems: [
      { stemType: "vocals", engine: "demucs" },
      { stemType: "drums", engine: "demucs" },
      { stemType: "bass", engine: "demucs" },
      { stemType: "other", engine: "demucs" },
      { stemType: "mix-correction", engine: "waveyard-source-residual" },
    ],
  });
  assert.deepEqual(availability, {
    status: "separated",
    stemCount: 4,
    stemTypes: ["bass", "drums", "other", "vocals"],
  });
});

test("resolveStemAvailability: passthrough bridge = source-only, with the honest reason", () => {
  const availability = resolveStemAvailability({
    stems: [{ stemType: "source", engine: PASSTHROUGH_ENGINE }],
  });
  assert.equal(availability.status, "source-only");
  assert.match(availability.reason, /unseparated source/);
});

test("resolveStemAvailability: separation pending = processing", () => {
  const availability = resolveStemAvailability({ stems: [], separationPending: true });
  assert.equal(availability.status, "processing");
  assert.match(availability.reason, /running/);
});

test("resolveStemAvailability exposes the stop control for active deep separation", () => {
  const availability = resolveStemAvailability({
    stems: [],
    separationPending: true,
    separationJob: {
      id: "job-deep-active",
      model: "deep_6s",
      status: "processing",
      stage: "separating",
      errorCode: null,
    },
  });
  assert.equal(availability.status, "processing");
  if (availability.status !== "processing") throw new Error("Expected an active deep separation.");
  assert.equal(availability.cancelJobId, "job-deep-active");
});

test("resolveStemAvailability distinguishes queued separation from active work", () => {
  const queued = resolveStemAvailability({
    stems: [],
    separationPending: true,
    separationJob: {
      id: "job-queued",
      status: "queued",
      stage: "queued",
      errorCode: null,
    },
  });
  assert.equal(queued.status, "processing");
  if (queued.status !== "processing") throw new Error("Expected a queued separation.");
  assert.equal(queued.stage, "queued");
  assert.match(queued.reason, /queued/i);
  assert.match(queued.reason, /playable/i);
});

test("resolveStemAvailability exposes current progress, but ignores stale progress before separation starts", () => {
  const running = resolveStemAvailability({
    stems: [],
    separationPending: true,
    separationJob: {
      id: "job-progress",
      status: "processing",
      stage: "separating",
      errorCode: null,
      metadata: JSON.stringify({
        progress: {
          done: 2,
          total: 3,
          percent: 42.4,
          phase: "2/4",
          model: "kuielab_b_drums",
          kind: "chunk",
        },
      }),
    },
  });
  assert.equal(running.status, "processing");
  if (running.status !== "processing") throw new Error("Expected a processing track.");
  assert.deepEqual(running.progress, { percent: 42, phase: "pass 2/4 · Drums · chunk 2 of 3" });

  const unknownPass = resolveStemAvailability({
    stems: [],
    separationPending: true,
    separationJob: {
      id: "job-unknown-model",
      status: "processing",
      stage: "separating",
      errorCode: null,
      metadata: JSON.stringify({ progress: { percent: 25, phase: "1/4", model: "unrecognized_model_id" } }),
    },
  });
  assert.equal(unknownPass.status, "processing");
  if (unknownPass.status !== "processing") throw new Error("Expected a processing track.");
  assert.deepEqual(unknownPass.progress, { percent: 25, phase: "pass 1/4" });

  const preparing = resolveStemAvailability({
    stems: [],
    separationPending: true,
    separationJob: {
      id: "job-retried",
      status: "preparing",
      stage: "preparing",
      errorCode: null,
      metadata: JSON.stringify({ progress: { percent: 100, phase: "1/1" } }),
    },
  });
  assert.equal(preparing.status, "processing");
  if (preparing.status !== "processing") throw new Error("Expected a processing track.");
  assert.equal(preparing.progress, undefined, "a retry must not display its previous attempt's progress");
});

test("resolveStemAvailability: no separation job = not started", () => {
  const availability = resolveStemAvailability({ stems: [] });
  assert.equal(availability.status, "not-started");
  assert.match(availability.reason, /has not started/);
});

test("resolveStemAvailability: queue rejection exposes a retryable job", () => {
  assert.deepEqual(resolveStemAvailability({
    stems: [],
    separationJob: { id: "job-rejected", status: "failed", errorCode: "queue_unavailable" },
  }), {
    status: "rejected",
    reason: "The stem worker rejected this separation job. Retry it from the library.",
    retryJobId: "job-rejected",
  });
});

test("resolveStemAvailability: worker failure exposes a retryable job", () => {
  const availability = resolveStemAvailability({
    stems: [],
    separationJob: { id: "job-failed", status: "failed", errorCode: "worker_error" },
  });
  assert.equal(availability.status, "failed");
  assert.equal(availability.retryJobId, "job-failed");
});

test("normalizeStemMix: clamps to 0..2, drops junk, keeps valid values", () => {
  const mix = normalizeStemMix({
    vocals: 0.8,
    drums: 10, // clamped down
    bass: -3, // clamped to 0
    other: "0.5", // numeric string tolerated
    garbage: "not-a-number",
    "": 1,
  });
  assert.deepEqual(mix, { vocals: 0.8, drums: 2, bass: 0, other: 0.5 });
});

test("normalizeStemMix: non-object input yields an empty mix, never throws", () => {
  assert.deepEqual(normalizeStemMix(null), {});
  assert.deepEqual(normalizeStemMix(undefined), {});
  assert.deepEqual(normalizeStemMix("vocals"), {});
  assert.deepEqual(normalizeStemMix(42), {});
  assert.deepEqual(normalizeStemMix(Number.NaN), {});
});

test("withUnityDefaults: complete mix for every channel without inventing gains", () => {
  const mix = withUnityDefaults({ vocals: 0.4 }, DEFAULT_STEM_CHANNEL_TYPES);
  assert.deepEqual(mix, { vocals: 0.4, drums: 1, bass: 1, other: 1 });
});

test("stem-mix persistence round-trip is lossless for valid mixes", () => {
  const original = { vocals: 0.8, drums: 0, bass: 1.5, other: 1 };
  const parsed = parseStemMix(serializeStemMix(original));
  assert.deepEqual(parsed, original);
});

test("parseStemMix: corrupt persisted JSON degrades to empty (unity), never crashes playback", () => {
  assert.deepEqual(parseStemMix("{not json"), {});
  assert.deepEqual(parseStemMix(null), {});
  assert.deepEqual(parseStemMix(""), {});
  assert.deepEqual(parseStemMix('{"vocals": "louder please"}'), {});
});

test("deriveTrackMetadata: 'Artist - Title' split on the first separator only", () => {
  assert.deepEqual(deriveTrackMetadata("Aphex Twin - Windowlicker.mp3"), {
    artist: "Aphex Twin",
    title: "Windowlicker",
  });
  // Second separator stays in the title (feat./remix text is part of it).
  assert.deepEqual(deriveTrackMetadata("Artist - Song - Live.mp3"), {
    artist: "Artist",
    title: "Song - Live",
  });
});

test("deriveTrackMetadata: leading track numbers are stripped", () => {
  assert.deepEqual(deriveTrackMetadata("07 - Artist - Title.wav"), { artist: "Artist", title: "Title" });
  assert.deepEqual(deriveTrackMetadata("07. Artist - Title.flac"), { artist: "Artist", title: "Title" });
  assert.deepEqual(deriveTrackMetadata("07_Title.mp3"), { title: "07_Title", artist: "" });
});

test("deriveTrackMetadata: no separator = filename (minus extension) as title", () => {
  assert.deepEqual(deriveTrackMetadata("Windowlicker.mp3"), { title: "Windowlicker", artist: "" });
  assert.deepEqual(deriveTrackMetadata("some.dir/track name.ogg"), { title: "some.dir/track name", artist: "" });
});

test("deriveTrackMetadata: degenerate inputs never throw", () => {
  assert.deepEqual(deriveTrackMetadata(".mp3"), { title: ".mp3", artist: "" });
  assert.deepEqual(deriveTrackMetadata(""), { title: "", artist: "" });
  assert.deepEqual(deriveTrackMetadata("   "), { title: "   ", artist: "" });
});

test("libraryContainerProjectName: library containers are recognizably named", () => {
  assert.equal(libraryContainerProjectName("Windowlicker"), "Library · Windowlicker");
});

test("play count threshold: 30s of listening, or half a short track, whichever comes first", () => {
  assert.equal(playCountThreshold(240), 30); // normal song: 30s
  assert.equal(playCountThreshold(20), 10); // short clip: half
  assert.equal(playCountThreshold(4), 2); // very short: half, min 1s floor respected
  assert.equal(playCountThreshold(0), 30); // unknown duration: flat 30s
  assert.equal(playCountThreshold(null), 30);
  assert.equal(playCountThreshold(Number.NaN), 30);
});

test("shouldCountPlay: fires only after real listening, never on the click itself", () => {
  assert.equal(shouldCountPlay(0, 240), false, "the play-button click never counts");
  assert.equal(shouldCountPlay(29.9, 240), false);
  assert.equal(shouldCountPlay(30, 240), true);
  assert.equal(shouldCountPlay(15, 20), true, "half of a 20s clip counts");
  assert.equal(shouldCountPlay(3.9, 8), false);
  assert.equal(shouldCountPlay(4, 8), true, "exactly at the threshold counts");
  assert.equal(shouldCountPlay(-5, 240), false, "negative positions never count");
});

test("formatPlayClock: deterministic m:ss display", () => {
  assert.equal(formatPlayClock(0), "0:00");
  assert.equal(formatPlayClock(83.4), "1:23");
  assert.equal(formatPlayClock(600), "10:00");
  assert.equal(formatPlayClock(null), "0:00");
  assert.equal(formatPlayClock(Number.NaN), "0:00");
});
