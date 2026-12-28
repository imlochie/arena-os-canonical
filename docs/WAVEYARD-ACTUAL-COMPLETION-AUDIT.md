# Waveyard completion audit — 2026-12-28

Audited exact published development head `361368162d78aac5fe20518207e0e9aa590f4caf` of `waveyard/moses-native-vocal-intensity-20261228`. GitHub compare against `waveyard/shared-handoff` (`1c7a3bd3`) returned seven commits ahead, zero behind. Main (`33c876ae`) and shared stayed unchanged. This active head, not another milestone branch, is the integration reference. No production deployment or matched listening-quality verdict is asserted.

## What actually exists, and the gap

| Area | Present in the audited tree | Still required |
|---|---|---|
| Full-track intelligence | `projects/[id]/mashup/route.ts` calls the native clock, coherent rhythm, harmony, intensity, local phrase and other guarded planners. `MashupStudio` exposes the fingerprinted `NativeSourceAudition` and `NativeRoutingPlayer`. | Extend validated musical coverage beyond supported presets and narrow eligibility; avoid unverified fits without treating refusals as musical success. Generalize protected coherent same-source stretching and local groove decisions to genuine varied material. |
| Listening player | `SessionExperience.tsx` owns separate live Fit, key, tempo, transitions, retained stems and compatibility checks; the new full-track native audition is reached in Studio, not this ordinary queue player. | Bring the exact supported full-song planner/render contract into listening and instant selection without switching clocks or silently replacing a selection. Keep continuous native performance and saved state. |
| Discovery | `DiscoverCatalog.tsx` is public project catalogue search, not music-pair discovery. `library/player-logic.ts` chooses a random other queue item for shuffle; session has configurable manual/beat/bar auto-crossfade. | Context-ranked next-track/pair recommendations from authorized analyzed tracks; evidence-based ranking with uncertainty, role/lead choices, one-click audition, queue continuation and held-out session validation. Do not equate key/BPM compatibility with musical quality. |
| Routing & separation | Explicit four-stem banks and limited Deep six-lane presets; no silent substitution. | Cover independently chosen roles and both lead orientations with no missing guitar/piano or incorrect phase. Benchmark real Standard/Deep separation against original sources, including bass rests and active notes. |
| Creative control | Studio versioning, exact prepared spans, manual vocal-section editor, fitted-vocal refinement, handoff/export. | Non-affine live clock export is currently refused rather than flattened incorrectly; implement exact accepted geometry. Draft-to-refine must respect user placement; feedback learning is not yet established. |
| Full validation | Selected real local runs and generated current native database/preview/export proofs; parity checklist exists. | Freeze a 10–30 pair corpus of authorized full tracks covering genres, structures, distinct roles and both directions. Compare matched existing authorized reference renders with independent real listening. Record pass/fail/unverified per case. No synthetic or PCM result establishes listening parity. |

## Actual release status at audited head

- [Linux worker-local DB acceptance](https://github.com/imlochie/arena-os-canonical/actions/runs/52243901701): success.
- [Linux mashup acceptance](https://github.com/imlochie/arena-os-canonical/actions/runs/52243901677): success.
- [Generated musical oracle sensitivity](https://github.com/imlochie/arena-os-canonical/actions/runs/52243901710): failure; control tests passed, route test couldn't find drizzle-orm, and Vite CLI was missing. Fix workflow dependency provisioning, not scoring thresholds.
- [Browser timing](https://github.com/imlochie/arena-os-canonical/actions/runs/52243901697): failure; persistence/recovery checks passed, Chromium timed out after 30s at live swap POST waiter (script line 3411); determine why the swap wasn't submitted, don't increase timeout blindly.
- [Windows package](https://github.com/imlochie/arena-os-canonical/actions/runs/52243901690): installer build exited 1 after native helper compilation; cause not yet established.
- [Windows recovered stack](https://github.com/imlochie/arena-os-canonical/actions/runs/52243901661): pinned FFmpeg download HTTP 404; verify replacement pinned source/checksum and Windows acceptance.
- Vercel combined status failure; no deployment inspected.

## Priority and sequencing

P0: independently repair the failing CI infrastructure and live swap browser assertion; prove currently integrated source is green, without counting unrelated fixes as listening parity. Work on local task branches if needed but publish only reviewed single-parent fast-forwards to the same official active branch; preserve stable baseline.
P0: unify everyday instant/listening experience with full-song native intelligence, retaining existing supported safe fallbacks. Carry phrase placement, whole-performance groove/harmony, independent roles and exact complete lengths through the planner and actual player.
P0: real authorized full-song matched benchmark and listening, fix largest reproducible audible failure and replay held-out genres. Keep negative cases rather than cherry-picking.
P1: intelligent discovery and continuous listening: rank next candidates by measured analysis, context/energy, native pocket and complementary phrase/harmony. Make the top choices audible and editable, allow ordinary shuffle as a separate explicit mode.
P1: complete save/reopen/Studio/update/export matrix. Draft-to-refine with reversible advice first; learn from explicit accepted decisions only after validating against held-out material.
P2: release/performance/installer/deployment readiness. Never claim a percentage or cancellation-ready status from a test count alone.

The user finish line: open Waveyard to discover music, build consistently convincing mashups automatically, keep and edit the exact blend, and export without needing Stem.fm for musically important behavior.

## Scoped remediation after the audit (CI recheck pending)

- Reconciled divergent `waveyard/mote-deep-benchmark-device` at `a7bf1fbd` by porting only Deep device selection and requested/resolved device provenance, invalid-device regression, and usage documentation. Did not replace the newer session service, remove benchmark exports, or merge older branches. Sixteen benchmark/fidelity/import tests passed; no actual separator inference was run.
- The quality-lab workflow now installs the API, desktop and UI workspace dependencies, validates that PostgreSQL server binaries and FFmpeg are present, and installs Chromium; no evidence gate is disabled. Hosted CI remains to be rerun.
- The original dated FFmpeg archive had expired (HTTP 404). The replacement [upstream dated release](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/tag/autobuild-2026-12-27-12-42) is Windows x64 LGPL shared. Downloaded exact archive bytes matched upstream SHA-256 `261d78eceeebc076cac86ef2fb519b5780b1c7b2a8fbece34b502bed10e1529c`. Staged two PE x64 executables and seven DLLs on Linux, without executing them; four bundle tests passed. Both Windows jobs cache the archive but recheck its digest before use. No Windows execution or installer success claimed.
- Fresh native drum-attack decisions now require simultaneous independent stereo band and rapid-pattern preservation in addition to the existing aggregate proof. Generated PCM controls catch actual high-band loss and a prior aggregate-positive candidate that loses a band event; a separate aggregate-positive candidate still passes. Legacy saved renderer unchanged. Thirteen focused regression checks passed. This is preparation-safety evidence, not musical-quality certification.
- Updated the authoritative starting ref in agent instructions and active resume plans. The audit and local repairs are not a release.

### Second release-integrity pass

Published the first remediation on the same development ref at `071026c`.
Its hosted Linux mashup and worker DB workflows passed. The generated quality
lab now reached production route **pass** and browser swap **pass**, then
failed in its local-analysis evidence gate. The previous parser recognized
only the spec reporter's Unicode summary; hosted Node emits TAP. The revised
parser accepts either exact complete summary and still refuses skipped,
failed, incomplete or duplicate summaries. Local execution of the production
stem-analysis suite with TAP returned 3/3 tests, no skip/failure, and passed
the new parser; two parser regressions passed. Evidence is uploaded even when
the gate fails. The full generated route replay separately completed on Linux,
including render/save/reopen/export (one test, no skips); 51 quality controls passed.

Windows recovered-stack CI progressed past the old archive HTTP 404, then
failed in PowerShell Expand-Archive (.NET ExtractToDirectory overload).
Replaced it with the existing bounded path-validated ZIP reader; actual
production staging of the checksum-pinned archive succeeded on Linux with two
PE x64 tools, seven DLLs and the publisher license. Four bundle tests and
the existing ZIP traversal/symlink/duplicate/budget regression passed.
The workflow now installs the desktop workspace needed by that reader.
Windows execution is pending. The installer still fails after native helper
compilation in CI; explicit build phase logs and full error stack will
identify the exact remaining fault on the next run. No build stage is skipped.

Live timing tests are still red. The synthetic constant-tone fixtures lack
verified phrase evidence and the newer vocal candidate click can correctly
stage an entry instead of POSTing a swap. An isolated local candidate tests
manual apply without weakening the musical gate, but the cloud's diagnostic
Chromium could not reliably pass even the initial media/readiness controls.
The unverified browser change is **not** part of this checkpoint. Next:
reproduce with hosted Chromium, verify the exact automatic abstention vs
explicit apply contract against a full generated control and run the actual
cross-browser suite. Do not mark timing acceptance complete on speculation.

### Third release-integrity pass

At published `2b981ff`, Linux mashup and worker DB acceptance are green
and **Windows recovered-stack acceptance is green** after the verified ZIP
reader repair. Hosted quality-lab production route, browser swap and local
analysis are now green; the overall gate still fails for two concrete reasons:
the pinned-corpus report omitted source identity and explicit quality
abstention required by its consumer, and the mandatory model inference tier
had accidentally remained opt-in in that workflow. Neither gate is removed.

The existing three CC0 recordings were verified against their exact upstream
catalog, license and saved per-track proof before any recording was retrieved.
The real-source robustness runner decoded all three, tested all six ordered
planner directions, verified three source SHA identities, and abstained from
musical-quality judgment. It now emits those exact identities and rights
references, not invented labels. This is real full-mix robustness evidence,
not stem separation or matched listening. Corpus/source and reporter
regressions pass. The CI job explicitly invokes the actual checksum-pinned
local-separation tier; it caches only the verified CC0 corpus, never model
weights or private recordings. Model downloads and inference still require
successful hosted evidence; no substitute weights or quality-gate relaxation.

The Windows installer phase log localized its remaining failure to the
independent SDL fixture builder. Its original 608,965-byte official SDL ZIP
was downloaded and independently checksum-matched to the existing pin.
Replaced fragile PowerShell extraction with the shared bounded ZIP reader;
only SDL2.dll and the publisher README are selected. Actual archive extraction
and x64 PE inspection passed, and actual deterministic runtime TAR packaging
passed with those two files. Wrong-digest rejection and four FFmpeg tests
passed. Explicit compilation output and phase markers now isolate the next
Windows fault if any; installer execution is not yet verified.

The browser timing fixture repair is being tested independently: the full
local Chromium calibration ran through all individual selection, save,
audible timing and restore assertions, but exceeded the tempo-match latency
budget on the constrained browser. Do not relax the budget. A bounded
existing-cache warm-up when comparing a tempo-matched vocal is under separate
evaluation, not included in this checkpoint. Continue toward hosted
cross-browser acceptance.

At `e0f1358`, the hosted quality lab now passed pinned real-corpus
robustness, production route, actual browser swap, and local analysis.
Its only remaining gate is local separation. Four exact production Standard
MDX checkpoints were separately downloaded and checksum-verified on the
cloud machine. The first actual worker test failed because the API build
had not produced the isolated worker entry. Building the production API
generated `dist/waveyard-separation-worker.mjs` successfully; the quality
workflow now explicitly builds and checks that entry before dispatching
real inference. The actual inference replay is pending; the missing-entry
failure is not a model quality result. No Deep inference result yet.

Browser calibration repair: the synthetic tone fixtures intentionally have
no verified musical phrase. They now check that an unverified auto choice
opens review without saving, then apply an explicit known manual donor entry.
Tempo-matched review can prepare the existing donor cache while the user
decides (respects Data Saver; no save/install), instead of waiting until
Apply. A full diagnostic Chromium run completed all individual manual
swap/save/audibility/restore/tempo/delay assertions before failing the
unchanged latency budget. A targeted actual built-player check with the
warm review showed a reused prepared tempo-matched buffer at 480.9 ms
observed Apply-to-audible; the native sample on the local Lambda Chromium
was slow (3.57 s), so hosted cross-browser median acceptance remains open.
The fixture keeps the exact 5+5+delayed cases and every original latency,
transfer, pitch/clock and persistence assertion. It logs measurements even
on budget failure. Vite production frontend build succeeded and all three
latency-budget regression tests passed. No musical-fit gate is weakened.
