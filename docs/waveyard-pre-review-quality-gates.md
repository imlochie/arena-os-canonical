# Waveyard pre-review quality gate

## Local test commands

```sh
pnpm --filter @workspace/scripts run waveyard-quality-fast
pnpm --filter @workspace/scripts run waveyard-live-stem-fast
pnpm --filter @workspace/scripts run waveyard-mashup-route-acceptance
```

The route acceptance starts a disposable local PostgreSQL database and uses
temporary project storage. To retain its exact rendered and exported audio,
set `WAVEYARD_ACCEPTANCE_ARTIFACT_DIR` to a directory under the ignored
`generated-artifacts/` tree before running it.

## Current implementation

`scripts/waveyard-quality-lab.ts --run <slug>` runs deterministic generated
cross-song controls, fetches and verifies the pinned real-audio corpus, and
exercises isolated import/decode, local analysis, Studio render/export, and
Chromium live swap/restore. It writes a machine-readable candidate evidence
bundle and gate result. The heavy real-model tier is explicit:

```sh
pnpm --filter @workspace/scripts run waveyard-quality-lab -- \
  --with-local-separation --run before-review-001
```

That tier downloads the four SHA-pinned models into the ignored local quality
lab cache (160 MiB total cap, 120-second timeout per model) and runs the real
production separation worker on generated audio with exact construction truth.
The acceptance report verifies that reference stems sum to the source, records
per-role SI-SDR against both the truth stem and original-mix baseline, and
fails the workflow when any role does not improve on the original mix.
`--separation-only --run
<slug>` replays just that tier. Model assets stay out of the repository and
the run never reads a user library or source media. Without the opt-in tier,
local-separation is recorded unavailable and blocks readiness.
`scripts/waveyard-review-gate.ts` separately validates a bundle and reports
`ready-for-review` or `blocked`.

Historical measured result: `integrated-final-current-20261216` is blocked. On the
seed-659 construction-truth quartet, vocals improved by 23.41 dB, drums by
12.15 dB, and other by 12.65 dB; bass regressed by 6.47 dB versus the original
mix. The report pins aligned source and estimate hashes. This prevents a
successful model run or decodable stems from being counted as separation
quality. A candidate must resolve this bass failure and pass the same gate
across the generated controls before it can advance.

Run it with:

```sh
pnpm --filter @workspace/scripts run waveyard-review-gate -- \
  --evidence generated-artifacts/waveyard-quality-lab/candidate-evidence.json \
  --out generated-artifacts/waveyard-quality-lab/review-gate.json
```

The candidate defaults to `git rev-parse HEAD`; `--candidate <full-sha>` can
select an explicit revision. If the evidence file is omitted, missing, or
invalid, the command still writes a blocked report and exits nonzero.
The checked-out revision must match the selected SHA, and the worktree must be
clean; uncommitted or untracked candidate changes block readiness.

## Required evidence

Evidence uses schema version 2. Every bundle must match the candidate's full
Git SHA and be no more than 24 hours old. It must identify generated known-good and known-bad
song-pair scenarios, plus realistic pairings from a pinned corpus. Generated
known-good and known-bad controls render vocals, drums, bass, and other-stem swaps
for at least an eight-second passage on the same identified pair. Unlabelled
realistic corpus inputs identify the source pair and passage, use a null stem
role when no verified stem labels exist, and must abstain. A scenario names its
source artifacts and hashes, passage window, and rendered or analysis output.
Melodic fit is measured separately from the `other` stem role. The gate rejects
evidence assembled across unrelated pairs. Controls pass only
when expected and observed verdicts match.
A realistic recording without verified musical labels is expected to abstain.
Each scenario and workflow coverage entry carries an artifact reference and
its SHA-256. The CLI resolves references relative to
the evidence bundle, requires regular files under the repository's ignored
`generated-artifacts/` directory, rejects symlinks and path escapes, and
verifies the actual bytes against each declared digest. Workflow coverage
records the platform used.

Required workflow coverage includes generated controls, pinned-corpus
robustness, import/decode, local analysis, local separation, live swap and
restore, Studio render, export, browser playback, output safety, and
performance budgets. Required independent dimensions are tempo/local phase, phrase/bar
entry, chord progression, melody against active harmony, unexplained pitched
content, separate unexplained-pitch checks for vocal, drum, bass, and other
role swaps, role assignment, section transitions, energy/masking, source
fidelity, output safety, playback, and performance. The fast generated tier
injects an extra sustained pitched note with no construction-truth counterpart
and proves the arrangement is rejected. Production-render tests also run
per-role pitched-artifact scans against exact generated note truth.

Each dimension keeps its own status, reference, content hash, measured value,
threshold/operator, confidence, and failure location. Numeric `gte`, `lte`, and
`eq` results are checked against the reported threshold; `observed` is for
categorical evidence such as playback. The initial confidence floor is 0.8 and
should be calibrated against the seeded known-good and adversarial fixtures.
The bundle also names the actual candidate song pair and carries a verified
render for each of the four actual Waveyard stem roles (`vocals`, `drums`,
`bass`, `other`) over a full passage. Candidate musical dimensions must
reference that same pair; isolated workflow coverage names its own tested pair
and cannot substitute for candidate-pair measurements.
An unavailable dimension, failed gate, missing or malformed artifact,
revision mismatch, stale evidence, or declared unsupported case blocks review.
No dimensions are averaged into one quality score.

Pinned real recordings are robustness inputs only unless independent musical
truth exists. Their publisher BPM/key labels and agreement between analyzers do
not count as musical ground truth.

## Fast generated tier

The deterministic fixture generator writes four stereo WAV stems, exact event,
chord, grid, phrase and section truth, and a `suite.json` with expected/observed
verdicts and SHA-256 hashes. Its `--out` must resolve under the repository's
ignored `generated-artifacts/waveyard-quality-lab/` directory; it refuses paths
outside that disposable output area.

```sh
pnpm --filter @workspace/scripts exec tsx ./waveyard-musical-fixtures.ts \
  --out generated-artifacts/waveyard-quality-lab/seed-659 --seed 659
```

This fast tier also runs generated controls through Waveyard's production
planner and mix-bus renderer, then measures planned vocal-to-chord fit,
phrase-entry timing, and output safety against construction truth. It remains
synthetic signal evidence: it does not exercise import/separation, live-session
routes, export, browser playback, or real-song quality. Its known-good and
known-bad controls are useful calibration evidence; they do not fill the
remaining end-to-end workflow coverage above. The
`Waveyard generated musical oracle sensitivity` workflow runs these tests and
typecheck on pushes and pull requests, then retains the WAVs and truth bundle
for seven days. A green result from this workflow alone never means
`ready-for-review`.
The production-render tests include a distinct donor and recipient song, a
donor tempo eight percent faster than the recipient, exact cumulative pulse
drift and source-event timing checks, vocal-to-active-chord fit, a sustained
pitched-artifact scan, output safety, and donor drum/bass/other role swaps. A
matched-pulse dissonant donor and deliberately late source events must fail.
All cases are generated with exact construction truth and run through the
production planner and mix bus.
The full-passage pitched-artifact scan covers 20 Hz–6 kHz, tracks multiple
simultaneous peaks per FFT window, and matches truth to the samples within that
window. Regression controls reject both a quieter wrong pitch under a louder
valid melody and unexplained 55 Hz and 27.5 Hz bass tones. Recipient note truth stays on
the bed's source timeline; the donor melody follows its planned placement and
tempo map. Results retain suspicious peak time, frequency, prominence, and mix
share for diagnosis. Detector confidence is bounded by the supplied note-truth
confidence; low-confidence or malformed truth produces `unavailable`.

For a replay bundle rather than test output alone, run:

```sh
pnpm --filter @workspace/scripts run waveyard-quality-lab -- --run before-review-001
```

The command writes each pair's four source stems, construction truth, rendered
mix, role-swap renders, SHA-256 digests, and per-dimension observed results to
`generated-artifacts/waveyard-quality-lab/runs/<run>/`. It also captures the
rights-linked realistic abstention pair, isolated route and import evidence,
local-analysis evidence, browser swap captures, and review-gate report. With
`--with-local-separation`, it adds checksummed model provenance and production
worker evidence. It identifies the Git revision and blocks evidence while the
candidate worktree is dirty.

The `scripts/waveyard-mashup-route-acceptance.test.ts` passes against a
disposable Postgres database and temporary storage. The integrated quality-lab
invokes it, preserves both exact audio outputs and the evidence report, and
adds Studio-render/export results to the review bundle after checking their
hashes and pitched-artifact scans. This route uses synthetic fixtures; its
success is workflow evidence, not a real-song quality verdict.
The route acceptance uncovered and fixed persisted drum evidence being
treated as stale: the route now recognizes the local drum engine and selects a
complete checksum-current analysis when duplicate rows exist.

## Current gate status

The full local tier reported passing generated good/bad controls, realistic-pair
abstention, three-format import and browser playback, local analysis, four
model separation, all four live swaps and restores, Studio save/reopen/render,
export, output safety, and performance on 2026-12-16. That bundle predates the
Replit readiness-runner merge and the 2026-12-19 WSOLA fix, so its revision and
measurements are stale for the current candidate. The current fast generated
quality/readiness tests pass 51/51, the elastic suite passes 17/17, and the
scripts TypeScript check passes. This proves the fixture gates and the added
32.7 Hz pitch-preservation regression, not current production-model quality.
The previously observed exact-truth separation bass regression and offline
harmonic-candidate abstention remain unresolved; rerun those workflows against
a clean committed revision before review readiness can pass.

The real model tier proves the production worker runs the pinned models,
persists four role stems and the hidden mix-correction asset, and preserves
playback responsiveness on a generated probe. This execution check is separate
from the known-truth musical oracle: that oracle scores cross-song rendered
passages and rejects deliberate timing, harmonic, masking, and pitched-content
defects without averaging those dimensions together. The pinned real corpus
remains robustness input and abstains where verified musical truth is absent.
