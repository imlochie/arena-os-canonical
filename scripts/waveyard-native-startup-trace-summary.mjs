// Generated browser regression evidence only. No media bytes, URLs, alert
// text, arbitrary identifiers, or user data belong in this bounded summary.
const ROLE_NAMES = ["vocals", "drums", "bass", "other", "guitar", "piano"];
const ROW_KINDS = new Set(["armed", "user-dispatch", "poll", "before-play", "before-pause", "before-load", "before-seek", "exact-fetch", "finished"]);
const rounded = n => Number.isFinite(n) ? Math.round(n * 100000) / 100000 : null;
const bool = n => typeof n === "boolean" ? n : null;

export function summarizeGeneratedNativeStartup({ trace, requestedCue, types, firstNativeDispatch, firstPause, firstStop, firstFetch, initialNative, full, fullBad, partialBad, bad, good, reportedImpossible }) {
  const elapsed = r => Number.isFinite(r?.at) && Number.isFinite(trace.click) ? rounded(r.at - trace.click) : null;
  const labels = new Map();
  function add(label, row) {
    if (!row) return;
    const previous = labels.get(row);
    if (previous) previous.push(label);
    else if (labels.size < 24) labels.set(row, [label]);
  }
  add("first-native", initialNative[0]);
  add("last-native-before-fetch-or-stop", initialNative.at(-1));
  add("first-full-bad", fullBad[0]);
  add("first-partial-bad", partialBad[0]);
  add("first-full-good", good[0]);
  add("last-full-good", good.at(-1));
  add("first-impossible-report", reportedImpossible[0]);
  add("last-impossible-report", reportedImpossible.at(-1));
  if (firstPause) add("last-observation-before-pause", trace.rows.filter(r => r.at <= firstPause.at).at(-1));
  add("first-exact-fetch", trace.requests[0]?.row);
  // Preserve both ends of the disjoint independent bad-window sequence while
  // bounding the diagnostic irrespective of runner delay or poll count.
  const sampledBad = bad.length <= 12 ? bad : [...bad.slice(0, 6), ...bad.slice(-6)];
  for (const row of sampledBad) add(`disjoint-bad-${bad.indexOf(row) + 1}`, row);
  const expected = types.length === 6 ? ROLE_NAMES : ROLE_NAMES.slice(0, 4);
  return {
    schemaVersion: 1,
    scope: "generated-44.1k-stereo-source-bound-native-startup-diagnostic-only",
    roles: expected,
    requestedCue: rounded(requestedCue),
    firstNativeDispatchMs: elapsed({ at: firstNativeDispatch }),
    firstPauseMs: elapsed(firstPause),
    firstStopMs: elapsed(firstStop),
    firstFetchMs: elapsed({ at: firstFetch }),
    counts: { native: initialNative.length, full: full.length, fullBad: fullBad.length, partialBad: partialBad.length, disjointBad: bad.length, good: good.length, reportedImpossible: reportedImpossible.length },
    sampledBad: sampledBad.length,
    rows: [...labels].sort((a, b) => a[0].at - b[0].at).map(([row, rowLabels]) => ({
      labels: rowLabels,
      kind: ROW_KINDS.has(row.kind) ? row.kind : "other",
      elapsedMs: elapsed(row),
      clockDisagreementAlert: row.alerts.some(a => /clocks no longer agree/.test(a ?? "")),
      pressed: row.pressed === "true" ? true : row.pressed === "false" ? false : null,
      sharedClock: row.status === "shared" ? true : null,
      roles: expected.map((role, lane) => {
        const m = row.marks.find(m => m.lane === lane && m.id === `a-${role}`);
        if (!m) return { role, observed: false };
        return { role, observed: true, dom: rounded(m.dom), pcm: rounded(m.t), rms: rounded(m.rms), context: rounded(m.context),
          sinceNativePlay: rounded(Number.isFinite(m.context) && Number.isFinite(m.play?.context) ? m.context - m.play.context : null),
          sampleRate: rounded(m.rate), ready: rounded(m.ready), paused: bool(m.paused), seeking: bool(m.seeking), ended: bool(m.ended), gate: rounded(m.gate) };
      }),
    })),
  };
}
