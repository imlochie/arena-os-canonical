# Arena handoff — read this first

> **2026-12-28 authoritative development:** Fetch `origin/waveyard/moses-native-vocal-intensity-20261228` at its exact current tip. Read [actual completion audit](WAVEYARD-ACTUAL-COMPLETION-AUDIT.md) and [the intelligence plan](WAVEYARD-INTELLIGENCE-NEXT.md). Only the coordinating agent advances this same remote development branch after verification; no new remote milestone branches and no changes to stable/main. Everything below that describes older refs, assignments, or results is historical evidence.

## 2027-01-02 AEST: generated Full Length source-start regression

From authoritative base `2b3f5ddeff7b8e7ebb8e2c0b26f36b13c32975cb`,
repair a narrow generic Full Length entrance defect: when the measured
retained groove opens at 8 s but the donor’s sustained vocal onset is at
9.5 s, the old negative-pre-roll fallback delayed the entire donor by
another 8 s. The new decision starts the complete source at 0 s only with
matching measured alternating accents, complete-performance pulse
correspondence, a retained-role groove opening and no earlier qualified
vocal activity. No source trim, repeat-policy change or saved-plan
reinterpretation. Stronger existing whole-phrase placement keeps priority.

The generated control fails on the base and passes on the candidate;
actual renderer markers place vocal onset at 9.5 s rather than 17.5 s,
with all 40 s of donor and 60 s of backing retained. Eight missing or
conflicting evidence controls retain their previous placement. Independent
33 focused tests and touched-file strict TypeScript check passed. This
is planner/PCM regression evidence only: the ordinary HTTP route, actual
held-out audio and matched listener judgement have not been replayed here.
See EXP-065 in the [musical intelligence fingerprint](WAVEYARD-MUSICAL-INTELLIGENCE-FINGERPRINT.md).

## 2027-01-01 AEST: measured timing, vocal repetition and native outro

Read [the January 1 measured decision replay](WAVEYARD-JAN01-DECISION-REPLAY.md) for the latest cumulative verified local source timing, vocal-rate conflict, exact ordinary ending preservation, Windows runtime, and browser acceptance limits. Existing release and matched listening gates remain outstanding; preserve the same authoritative branch.

## 2027-01-01 AEST: measured library fit for vocals and drums

On task branch `replit/waveyard-experience-20270101`, base
`9452d7f66c8fdea94b2fa4be44cb9859cb0fb865`, implementation commit
`99350dbcf3dce8c7c12318866b003f5bcbed0ebd`. The player now exposes the
existing explicit source-fit action for eligible library-only candidates.
Clicking it loads current source analysis, runs the existing role fit against
the active lead and backing, and saves only the selected role after a positive
fit. It refuses a saved donor when that role's selected source asset has
changed. It does not add/reorder tracks, move the player, start playback, or
change ranking or matching logic.

Generated-audio Chromium acceptance saved a library vocal at donor 7.8 s / lead
3.8 s and drums at donor 4.0 s / lead 0 s. Both retained the exact role asset,
unity stretch, pitch and gain; the player stayed paused at 0 s and the other
roles were untouched. This proves the UI-to-fit/save path on synthetic signals,
not musical compatibility or listening quality.

The native PCM reader now handles rejected stream-cancellation cleanup promises
while still rejecting the canceled read itself. This removed an unhandled
`AbortError` after an intentionally refused recovery range. The regression
reproduces an abort while a bounded body read is pending and a rejected
`reader.cancel()` cleanup.

Local verification passed: workspace typecheck; 45 focused passage/range/matrix
tests; five startup classification/trace tests; both browser scripts passed
`node --check`; `git diff --check`; generated-audio Chromium library-fit and
preflight-recovery replays. The preflight replay verified exact recovered PCM,
shared stem clocks, explicit range refusal, and retry. Exact commands:

```sh
pnpm run typecheck
pnpm --filter @workspace/scripts exec tsx --test ../lib/arena/src/lib/waveyard/library/live-passage.test.ts ../lib/arena/src/lib/waveyard/pcm16-wav-range-reader.test.ts ../scripts/waveyard-browser-acceptance-matrix.test.mjs
node --test scripts/waveyard-native-startup-fault-classification.test.mjs scripts/waveyard-native-startup-trace-summary.test.mjs
PORT=19745 BASE_PATH=/ pnpm --filter @workspace/arenaforge run dev
WAVEYARD_APP_BASE_URL=http://localhost:19745 WAVEYARD_REQUIRE_BROWSER_ENGINES=1 node scripts/waveyard-live-stems.mjs --session-controls-only --library-fit-check-only --engine=chromium
WAVEYARD_APP_BASE_URL=http://localhost:19745 WAVEYARD_REQUIRE_BROWSER_ENGINES=1 node scripts/waveyard-live-stems.mjs --session-controls-only --inject-preflight-drift --engine=chromium
node --check scripts/waveyard-live-stems.mjs && node --check scripts/waveyard-native-fault-acceptance.mjs && git diff --check
```

The preceding Actions run `53038436445` passed WebKit's healthy timing,
four-/six-role banks, protected vocal, and paused-Next controls. It did not pass
the full matrix: Firefox preflight cancellation raised an unhandled range-reader
cleanup error, and five Firefox native-fault cases waited for a WebKit-only
preference control. The reader cleanup and browser-specific control checks are
fixed locally. The WebKit-enabled workflow has not yet rerun this commit; its
Firefox fault controls and WebKit native recovery remain the next verification
gate. No real-song or human listening comparison was run.

## 2027-01-01 AEST: continuous selected-drum discovery and WebKit startup evidence

Local task branch `replit/waveyard-experience-20270101` starts at
`ce8361bc32a0f4d9f5fb810b58c4babf8992d61d`; the scoped implementation is
commit `fb10e47615b82121f16ba7f0a8641016c4141349`. The existing Camelot discovery
now compares exact, bank-bound selected drum profiles over the complete
source and four quarters. It orders candidates by normalized event-rate,
activity, relative-band-level and event-gap distance only inside the existing
key/tempo tier. The UI offers closer, more-contrast, or unsorted drum-texture
views; missing or stale evidence remains unknown. This is not a musical-fit
or quality score, and no matcher, player, lead clock, cue persistence, or
automatic mix selection changed.

Verification: 19 focused discovery tests pass; ArenaForge typecheck passes;
the real Chromium discovery UI test passes with generated exact profile
receipts. It confirmed that changing the selected active drum profile changes
the same candidate's displayed distance without starting playback or
changing the queue. Two locally supplied Stem.fm drum exports were measured
offline as an example: the old broad relation was `contrasting`; the new
source-time distance was `0.259` on the normalized 0–1 scale. These are
not Waveyard-bound separation receipts, do not change product ranking, and
do not establish compatibility or listening quality. The development
database had zero exact selected-drum profile jobs, so the prior six-profile,
15-pair pool and the 18 locked unseen pairs were not rerun or changed.

Exact commands:

```sh
pnpm --filter @workspace/scripts exec tsx --test ../lib/arena/src/lib/waveyard/library/discovery-drum-texture.test.ts ../lib/arena/src/lib/waveyard/library/camelot-wheel.test.ts
pnpm --filter @workspace/arenaforge run typecheck
node --test scripts/waveyard-native-startup-fault-classification.test.mjs
WAVEYARD_APP_BASE_URL=http://127.0.0.1:5190 CHROMIUM_PATH=/repl/tools/bin/chromium node scripts/waveyard-live-stems.mjs --session-controls-only --discovery-bank-only --engine=chromium
WAVEYARD_APP_BASE_URL=http://127.0.0.1:5190 node scripts/waveyard-live-stems.mjs --session-controls-only --native-real-start-fault --engine=webkit
```

The first three commands passed (19/19, typecheck, 3/3). The Chromium
discovery browser command passed. The WebKit command is incomplete (exit 3)
because the host lacks its runtime libraries.

For CI run `52937809854`, WebKit's generated exact-source startup fixture
showed a relative audio-clock split: separate role markers spread by 200 ms
across repeated bad PCM windows, while the DOM did not show the impossible
all-role source jump the native-start test required. The existing app stopped
rather than continuing out of sync. Four-role and six-role diagnostics saw
the first exact-range fetch at 3.348 s and 3.883 s, respectively, but the old
assertion stopped before exact recovered PCM was verified; these fetches are
not recovery proof. The test now classifies either repeated PCM split or an
impossible source origin, then retains strict stop, exact-range, cue, and
recovery checks. The test correction does not fix WebKit's native startup or
make the 11 session-control cases pass. Local
WebKit could not launch because the Free Mode host lacks GStreamer, GTK 4,
Pango/Cairo, HarfBuzz, Vulkan, GLib/GIO, ICU 74, and related libraries; the
native-recovery path must be rerun in a browser host with those dependencies.

## 2026-12-30 AEST: separate verified repeated drum pocket

A short-prepared incoming drum can now refine its physical rate, first entry
and repeat gap from full original/isolated witnesses and independently scored
actual preparation. Full first drum pass, unchanged native backing and exact
Studio/export geometry are verified. See [independent drum repeat](WAVEYARD-INDEPENDENT-DRUM-REPEAT.md).
This remains technical evidence until matched listening is available.

## 2026-12-30 AEST: coherent Instruments preparation and selective percussion repair

The accepted Instruments phase-pocket geometry now has an independently verified
single-stage spectral preparation mode. See [fused instrument preparation](WAVEYARD-FUSED-INSTRUMENT-SPECTRAL.md).
The actual full ordinary save/reopen/export route passed; musical review is pending.
A separate [corroborated percussion cleanup](WAVEYARD-CORROBORATED-PERCUSSION.md)
uses independent complete-bank evidence to propose an explicitly selectable,
source-identical alternative without changing original jobs or automatic defaults.

## 2026-12-30 AEST: independently verified Instruments source-rate correction

The ordinary complete Standard arrangement with one incoming Instruments
role may retain a fractional error after a regression on the source beat
grid. This narrowly scoped candidate keeps the accepted entry, pitch,
source identity, first whole performance and native singer, drums and bass.
It only uses an independently corroborated physical double-pulse frequency
from complete original and isolated drums, fixed spectral groups, and a
same-family bounded 0.3-percent rate correction. It does not infer a new
metrical origin. The actual before/after prepared Instruments must improve
timing on the same held-out active source windows without materially losing
retained bass or singer support or active coverage. No rate proposal is
accepted solely from a BPM estimate.

A complete private real-source Instruments-only comparison reduced median
held-out preparation drift from 35 ms to below the 10 ms analysis resolution
and P90 from 85 ms to below that resolution (19 shared windows, 9 held out).
The ordinary API planned and rendered the verified correction, Keep and
reopen retained five exact editable clips; full 44.1 kHz export reproduced
the preview within 0.36 of one 16-bit audio sample level on average, without
clipping. An independent previously accepted full-song melodic-pair render
remained byte-identical. This is actual source-timing evidence, not a claim
of listening parity. Initial phrase placement, repetition and perceived
groove are still independent open musical decisions; no reference song
or song-specific offset is used by the planner. Private source recordings,
private diagnostic fixtures and output audio are not in the repository.

## 2026-12-30 AEST: cross-meter melodic group with exact drum continuation

An out-of-domain ordinary fit may miss a physically supported near-unity
2:3 or 3:2 group relationship. Fixed, independently active source bands
of the actual retained drums, incoming bass and incoming Instruments must
corroborate the same candidate in all four quarters. The exact selected
roles and source clocks remain bound. Previously admissible ordinary rates
are not changed; no reference recording enters the proposed arrangement.

When the complete melodic donor is longer than the native lead and the
existing constant physical restart is refused, an independently verified
triplet source grid may support a contiguous quiet-edge drum prefix repeat.
Require the original mix and isolated drums to independently establish
triplet phase in fixed low and upper bands against straight-subdivision
controls. Preserve the original non-affine beat geometry, choose the
earliest physical-boundary-compatible safe restart, and require complete
actual incoming role phase, pitch, dynamics and relative attack evidence.
Grouped beat units retain the original per-native-beat phase tolerance.
The native vocalist plays once, the complete two-role donor is retained,
and all source identities and exact clip frame geometry remain explicit.

A private already-separated real source comparison formerly refused the
ordinary route. The revised ordinary API completed the full arrangement
and kept five editable exact source clips; cold reopen and 44.1kHz export
reproduced the preview within one 16-bit audio sample level on average.
This is engineering evidence, not a listening or commercial parity
claim. The reference endpoint is different; broader held-out listening
and actual browser audition still need verification. Only numerical
regression tests are published, not the private music or captures.

## 2026-12-30 AEST: separate release and echo ending audition

A technically aligned final prefix can still interrupt an audible word.
The explicit quiet-arrangement preview now offers a second optional ending
audition when strongly audible vocal energy exists on both sides of its
final cutoff. The added continuation must be actual prepared source vocal,
before any compacted tail. A bounded local release valley suggests a short
extension, independently rechecked in the current source and prepared
geometry. It is only an acoustic hypothesis, not lexical transcription;
the user must audition the ending. The original complete backing and every
pre-cut sample remain unchanged. A restrained tempo-related echo fades
after the actual vocal continuation, preserving previous master headroom.

The alternative requires explicit frequency, quiet-arrangement and
outro flags, separate composite plan receipt, exact preview frame count,
and a revalidated actual source-bound witness. No Keep, ordinary render,
or automatic word-completion claim. Browser verification uses generated
diagnostic silence, not any private benchmark audio. User creative feedback
confirmed one actual diagnostic ending; broader listening generalization
remains outstanding.

## 2026-12-30 AEST: separately requested quiet-arrangement preview (development)

A frequency-only audition intentionally preserves source-zero entry and full
prepared donor length. A separately requested drum-anchor alternative can
use the stable first-half spectral pulse to propose an earlier entry only
where the removed pre-roll is strictly quiet and three independent spectral
bands corroborate reduced held-out drum phase error. Bass accents, harmonic
compatibility and weak uncovered sections are not deemed verified.

For the repeat cycle, only the earliest bounded whole-bar interval within
two bars of the complete prepared vocalist may be considered, and only
strictly quiet 10ms windows after the measured end of the active performance
can be shortened. All other samples remain exactly unchanged. Interior
quiet runs preserve 20ms at both edges and use area-averaging with a minimum
0.4 duration ratio, accounting for every source frame. If strict level,
phase, coverage, or geometry evidence fails, no alternative is offered.
The unchanged frequency-only option is still accessible.

The quiet alternative requires a separate explicit preview request and is
never a normal native plan or savable Studio version. Its SHA receipt binds
the original frequency geometry plus the independently remeasured quiet map.
The frontend verifies this separate geometry; API plan and render
recalculate current role evidence and prevent stale receipt reuse. All
three original native backing lanes continue on the original source clock.
No protected recording, catalog information, source-specific offset or
private benchmark data is in the implementation.

On one authorized local comparison, a source-only rate, pre-roll and
quiet repeat diagnostic improved alignment of all three archived measured
vocal passes, and the actual full mix was separately compared. This is a
specific tested candidate, not human listening parity or a license to
automatically apply it across songs. The diagnostic remains preview-only
until direct browser and independent creative lifecycle evidence are
available; user and held-out musical evaluation remain required.

## 2026-12-30 AEST: selected-vocal frequency preview (development)

When the source clock rejects a complete incoming vocalist on a native
Standard backing, the selected voice can have a distinct, independently
observed subdivision. The frequency suggestion is deliberately narrow:
out-of-domain ordinary ratio, one plausible three-to-two relationship,
actual retained drum AND bass physical clock agreement, a fixed
energy-defined vocal analysis interval, three disjoint/broadband spectral
witnesses and near-unity ratio. It does not authorize phase, pitch, musical
quality or an automatic plan. The ordinary refusal remains intact.

If source/bank identities and measured evidence agree, the refusal offers
a separate, explicit preview-only audition at the selected frequency and
original levels/pitch, with source-zero entry and complete first donor pass.
All three native backing performances remain sample-clock intact. The final
vocal repeat is an exact prepared-source prefix. The API requires the
verified bank and exact plan fingerprint; renderer and frontend reject
changed role identities or geometry. This alternative cannot be saved,
because exact product Keep/cold-reopen/Studio acceptance is not yet
established. Existing automatic plans and Keep are unaffected.

Actual authorized-file development evidence (not a production shared bank):
one pair's whole-source ratio was refused at 1.355; independently measured
selected frequency suggested 1.007109, and the complete source-only preview
rendered 12,005,376 frames without clipping. Four other actual pair
directions abstained. An archived reference estimate supports the near-unity
first two vocal passes; repeat phase still differs. Frequency-only does not
mean listening parity. No private audio, reference recordings, song metadata,
or local paths are part of this change.

Next acceptance: explicit route/browser preview, stale receipts/refusal
controls, and a separately verified complete creative lifecycle before
allowing Keep. Investigate repeat boundaries without truncating the vocal.

## 2026-12-29 AEST: exact, opt-in alternate backing repeat source

A complete CC0 native Standard arrangement repeats its backing at 199.46s.
Separate pinned role inference exposed 26s of bassless intro, including 18s
where the mapped singer and drums are active. The original bass is active
133s elsewhere. Independent drum-band and bass-pluck timing investigations
could not establish a reliable new vocal shift or a compatible repeat phase.
The automatic repeat and vocalist clock therefore remain untouched.

The Studio audition now accepts an explicit repeat source position for the
intact Standard three-role native backing. The complete first backing pass,
complete singer, timeline/length of the repeat and comparison faders do not
change. All three backing stems read the same exact new source offset, with
an independent clip-edge taper, persisted in the clip timing map for exact
range preview/Studio/export. This is not use of a draft-vocal parent crop.
An optional measured sustained bass-and-Instruments expansion can be offered
as an audition, not silently selected. On the actual independently separated
CC0 pair the proposal at 110.800s restores bass and drums in 14 of the 18
previously bassless overlap seconds. All 72,682,832 tested retained stereo
sample values are identical before gain, and the 225.684s alternative has no
clipped samples. These independent role files are not a production shared
bank; rhythm, harmony and actual listening quality are still unverified.
Explicit A/B retains the exact prior audio and receipt; unsafe geometry
refuses without changing the last valid audition.
Local actual-component WebKit verified same-timestamp A/B and exact Keep;
a disposable PostgreSQL route control reopens all three sample-exact source
spans, reads the disk-backed ranges and exports within 0.233 of one 16-bit
sample level on average. The hosted full CC0 route adds the actual complete
production bank as a distinct acceptance gate.

## 2026-12-29 AEST: reversible manual whole-vocal entry before Keep

The source-clock audition now offers a millisecond start cue for a complete
incoming vocalist over a checksum-current Standard backing. Leave it blank
for automatic placement, or choose a new exact start and compare the two
renders at the same playback position. A shorter singer with repetitions can
first be selected to play once. No source is cut, no original backing clock
changes, and no new repeat is introduced; only the existing final backing
prefix may change length. Harmony and balance are evaluated independently at
the explicit placement. Unsupported geometry is refused without discarding
the previous audible reference. Promoting the reference restores both the
cue and its exact preview receipt; Keep saves only that chosen arrangement.

The explicit cue is validated by the planner, renderer and frontend rather
than accepted on the strength of its fingerprint alone. It is a creative
choice, not automatic timing evidence. Tests cover complete voice, intact
native tracks and repeat boundaries, malformed cues, exact saved geometry,
stale fingerprints, and full preview/export agreement. The actual NativeSourceAudition component passed local WebKit playback with
matching plan/receipt fixtures, including same-position comparison, explicit
promotion, Keep, refusal recovery and Auto reset. Full application and DB
acceptance remain separate gates. Two full CC0 production profiles target
longer and shorter singers with a 375 ms cue.
Independent local real-model vocal and drum PCM checks retained every tested
sample under exactly the intended cue shift (over 32 million vocal stereo
sample values across two pairings); the complete bank lifecycle and listening
quality still require acceptance. Automatic placement remains unchanged.

## 2026-12-29 AEST: discovery follows the active key-matching mode

The automatic shortlist previously filtered known non-neighbor original
keys even if the selected live Camelot mode could adapt them by a small
pitch shift. It could also rank the original relative major as supported
when Match Key would shift it into a non-neighbor major at the lead tonic.
The actual player's existing key resolver now supplies discovery projections
only when live correction is enabled and both key estimates are confident.
The automatic shortlist can include a resulting compatible key within
three semitones, visibly marked as an audition adaptation, not a native
or verified chord fit. Off/Preserve retain the original shortlist;
manual wheel browsing still filters the original key. Changed backing,
stale/unknown keys and uncertain confidence cannot borrow an adaptation.

A real WebKit player regression switched Off → Camelot → Match Key:
D major appeared with a -2 semitone C major audition proposal, the
original relative-major C major was correctly downgraded under Match Key
to an unverified A major, and manual browsing still filtered source
keys. No playback or queue reorder occurred; both mode choices persisted.
All 16 focused key/discovery tests passed, including every 24 × 24 key
pair in both active modes; UI typecheck passed. This is a stronger
discovery shortlist, not proof of harmonic or listening parity.

## 2026-12-29 AEST: ordinary Full Length frequency agreement and bounded isolated PCM recovery

The same complete rights-verified CC0 Deep banks exposed an ordinary Full
Length duration ratio of 0.833335 versus native 1.230779: both earlier
arrangements rendered and persisted accurately, but the pacing decision
disagreed. The ordinary planner now uses the same independently corroborated
original/isolated-drum physical frequency only for an intact, checksum-matching
Deep bed and complete donor with a rejected donor three-to-two family. It does
not reuse the rejected donor grid as phase, meter, phrase or local-warp proof.
A fresh actual production Deep pair selected 1.230856 in both paths. Ordinary
Full Length rendered 10,038,351 frames, retained six editable tracks, and its
cold reopen/export matched length with mean PCM16 deviation 0.6184 levels.
Native rendered 9,936,968 frames with 11 editable clips, 0.3432 levels mean
deviation after edit/restore/export. Ordinary has a different unverified
2.299-second entry, not proof of better pocket. Both preserved the complete
vocal, and the backing remains at its original sample clock. Compare and
direct ordinary plans now carry the same structural-entry warning. This is
frequency agreement and lifecycle fidelity, **not sonic or listening parity**.

The exact source-duration resolver retains current, unanimously decoded
section bounds, rather than rounding away closing structural evidence. The
fresh real backing admitted all 45 persisted sections through 199461ms and
the voice all 39; stale/mixed claims and out-of-bound tails fail the complete
evidence gate. The DB tests cover both upward and downward catalog rounding.
The optional real-bank acceptance test can compare ordinary/native routes
using the same verified local complete bank manifest and an explicitly
measured expected physical ratio; no external protected music is acquired.

WebKit's HTML media decoder previously reported an isolated false-EOF
recovery over a second ahead of retained peers. A timestamp-coded diagnostic
showed the subsequent media clock and decoded signal could disagree, so no
fixed browser offset is assumed. The unity-tempo recovery now starts exact,
bounded PCM windows for the failed lane only on the existing AudioContext,
while its terminal media decoder stays gated. Retained peers are untouched.
The permanent real WebKit control recovered audible exact source samples in
81ms, then the second window was contiguous and within the existing 150ms peer
bound; explicit pause silenced output and resumed real session playback,
live-swap continuity and Studio handoff passed. The test also retains the
400ms recovery bound and verifies source-frame samples rather than accepting
an unpaused stale decoder. A deliberate user seek/pause/rate change supersedes
the recovery; a non-unity or unsupported PCM recovery fails visibly instead
of playing an unverified role. Cross-browser hosted acceptance remains
required on the combined revision.

## 2026-12-29 AEST: five complete production lifecycles, musical decisions open

On verified public b4dfb8d, all seven hosted workflows passed. The pinned
CC0 production matrix passed all five full source separations/arrangements
through actual database-backed save, Studio edit, restore and WAV export.
The three genre contrasts are exact-length native renders: hiphop/beat
9,952,654 frames, postpunk/beat 8,796,254 frames, hiphop/postpunk 8,734,464
frames (44.1 kHz); mean PCM16 deviations were 0.342, 0.344, and 0.342
levels respectively. Baseline and acoustic fallback passed again.
These are **not** listening parity. The three genre routes reported no
whole-performance vocal pocket assessment; harmony abstained in all
three, and two partial vocal repeats reported audible ending cuts.

The next candidate exposes independently measured local evidence on
refined clocks and the first complete vocal pass even when a shorter
vocal repeats, without editing those clocks or claiming the repeated
prefix passed. The quiet-ending fitter can test exact unchanged unity
balance candidates while continuing to reject non-unity gain changes.
Test the independently suggested 3:2 common cycle/subdivision using the
existing held-out original/drum physical pulse verifier, never as meter
or a downbeat. Ordinary Full Length separated previews now bind editable
source identities and the actual render recipe before save; stale receipts
must refuse without creating any remix. Whole-song hosted and browser
acceptance are required for this candidate, not assumed from local tests.

## Next musical candidate (local until preceding production matrix resolves)

The global pitch-collection fallback abstained on all three genre contrasts
at b4dfb8d. Preserve those conservative decisions but distinguish sparse
active backing, close-collection ambiguity and genuine independent
bass/melody disagreement in the actual route report. The recurring-chord
fallback can now evaluate the exact retained native backing repeat as
well as a single native pass. All native lanes must have identical source
identity and pass geometry, and each vocal pass must separately satisfy
the existing pitch/held-out named-core gates; the actual prepared vocal
pitch proof remains mandatory. Join windows are not evidence.
On a controlled complete 90-second source over a 60-second backing,
the repeat-aware placed score supported a one-semitone move across all
quarters and rejected a changed late delivery. This is diagnostic
evidence only, not a real-song quality verdict.

For physical pulse evidence, a separate alternating-accent report compares
even/odd peak activity in independent mix and drum bands, including
silent slots. It freezes first-half parity and checks two held-out
quarters; conflicting or nondistinct spectral bands abstain. A
corroborated 2-pulse accent family is not a semantic beat or bar origin
and is not yet used to modify the planner. The actual genre corpus must
verify whether it is useful on the measured post-punk physical pulse.

## Historical candidate: phase-continuous coherent backing clock

See [protected spectral clock](WAVEYARD-PROTECTED-SPECTRAL-CLOCK.md). The actual
native Bass/Other fallback can verify a new whole-stem preparation when legacy
WSOLA fails or independently measured whole-performance errors demonstrably
improve. Previously saved renders remain unchanged; listening parity is open.

## Historical shared Waveyard checkpoint: arrange the blend before playback

Use the `waveyard/shared-handoff` branch in either Codex or Replit. Start at
[the verified checkpoint](WAVEYARD-NEXT.md) and [the three-agent parity plan](WAVEYARD-PARITY-PLAN.md).
The former drum lookahead review is incorporated: the held-out pair now passes the measured
three-layer phrase in both directions. Crossing a saved vocal cue no longer restarts the
same in-flight source. The next priorities are held-out musical coverage, separation tone,
and the two-song lead A/B and editable render. Listening parity is still open.
Track the release gates in the [Waveyard parity checklist](WAVEYARD-PARITY-CHECKLIST.md).
See also the [sound-quality implementation map](WAVEYARD-SOUND-QUALITY-MAP.md).\nPaused lead A/B is now a verified phrase preview; alternate-lead saving and the exact Studio bridge are separate.
Use **Fit at this cue** to prepare a stem while paused. A fitted drum layer follows
the lead clock rather than setting the whole mix tempo. Fit bass, instruments, and
vocals against the other verified fitted layers; unverified manual routes still block
automatic pitched fits when audible. Muted layers do not count toward harmony.
A new fit never overwrites the already selected stems. Paused Bass Fit prepares the donor before saving;
in the matched all-Deep Chrome run the fitted drums and bass started together.
Fitted vocals, bass and drums have now played together with either song leading in the matched Deep excerpts; restoring bass does not move the vocal.
Reopening a saved blend uses its stored vocal handoff. Full-source analysis now drops a terminal beat found beyond the rounded stored length; the full-song pair now fits using a subdivision backed by two independent drum regions. Playback was verified both ways; the reverse quiet fill is now audible without filling the measured drum break, and full-source Bass Restore retained the drum and vocal selections. Bass Fit checks the beat
under the cue and distinguishes a measured dropout from a musical rest or
missing evidence. Pitched Fit prefers
a phrase that avoids a verified held clash in the following four bars.
A held-out Tame Impala excerpt recovered its source pulse from a weak accent alias. Its layered audition with Set Me Free now tests later vocal entries without treating the scheduled wait as a load timeout. Technical capture checks and perceptual listening remain separate. The Tame-led capture still fails the drum-presence requirement over the later vocal phrase.
Fitted donors receive a small measured level trim when supported by the saved
passage, separate from stem faders. Restore keeps the original at unity.
Experimental MDX bass recovery remains opt-in and checks other roles before
reassigning low tones. A separate opt-in cleanup targets strong midrange
spill in bass-light passages and turns down positively matched vocal bleed further;
a guarded upper-band fade can extend that cleanup without turning down sub.
The paired high-bass/keys control found a separate problem: the pinned model put
most of the higher bass in Other, not in the hidden residual. Windows Deep
preparation pins a WAV backend and its worker watches ownership without a
blocking stdin read. Deep is not an automatic fallback for high bass.
The library and session load one complete separation at a time, with
its own correction. Saved exact donors remain playable by asset ID.
Section analysis measures that same bank, not newer partial or layered jobs.
Measured alternate drum attacks can resolve a half-speed read without changing
the lead playback rate; a BPM multiple by itself is not evidence.
**Separate with Deep** is an explicit Library action on an already-separated
song. Current stems stay playable during processing and after a failed retry.
No automatic model switch or reimport is required.
No media, credentials or local authoring work are in this branch.

## Live duet on different backings — 2026-12-19

Base `b9d09a13` on `agent-a-waveyard-donor-stem-integrity`, isolated in `waveyard-b9`.
Applied Replit’s long-beat and vocal-entry patch once. Preserved decoded song
lengths so rounded library durations no longer discard valid sections. For
different dynamics, the native matcher can now verify attack timing globally
and in every two-beat cell plus the local accent contour at the same 0.92 gate.

Run `./scripts/waveyard-duet/run.ps1` (see [setup](../scripts/waveyard-duet/README.md)).
The Chrome/API/PostgreSQL baseline fell back. Two measured runs placed River
Glass at Paper Lanterns’ 19.2 s phrase within 6 ms for all eight beats, silenced
the original, kept the backing running and restored. See `generated-artifacts/waveyard-duet`
for songs A/B, baseline `1797661370998` and passing captures `1797661749307` and
`1797661930782`. Next check is replacing the authored clean stems with actual
local separation. Synthesized singing and recorded PCM checks only, no listening.

## Live vocal entry — 2026-12-19

Started at `09765f3956e3f8eb8a398e5867c8004bc63d12d0` on
`agent-a-waveyard-donor-stem-integrity`. The desktop worker **does** produce
vocal timing. The prior separation harness lacked that queue and its browser
fixture omitted recipient timing. With both grids and phrases loaded, the new
pair still fell back because broad section boundaries were uncertain. The
player now checks the upcoming rest, eight beats of backing rhythm and four
successive pitch profiles independently, then prepares the vocal before saving.
This path needs fresh analysis and an unmodified session mix at native speed.

Windows Chrome, disposable PostgreSQL, real local separation and analysis,
production route handlers dispatched by Playwright. In the dry listening pack,
play 03 Hicran from 15 s, choose 04 Kimseye under Vocals at 19.05 s and restore
at 23.9 s. Forced control first, then automatic. The final offsets were +35.615
and +35.619 s. Kimseye’s 56.272 s phrase mapped 30 ms after Hicran’s 20.623 s
entry. The recorded mix followed the donor, original vocal gain reached zero,
backing continued and restore cleared the swap. A late click at 21.1 s abstained.
Local captures are in `generated-artifacts/vocal-live/{force5,auto5,late5}.*`.

262 focused tests and focused TypeScript passed. Full app typechecking lacks
`browser-whisper`. Separation A missed the background timer limit (1,078 ms).
Next check independent backing tracks. These licensed performances share a
backing and the measurements do not establish perceived musical fit.

## Live-stem real-audio follow-up — 2026-12-19

Starting revision: `31c1d9cddfd863eb28e3ba41695f786c31610304` on
`agent-a-waveyard-donor-stem-integrity`. The actual Waveyard `SessionExperience`
browser was exercised in Chromium with cached, checksum-verified Citizen DJ
CC0 stems produced by the pinned local separation worker. The first forced
Aimer les fourmis drum stem (−62.6 dBFS) passed through native-tempo progressive
streaming, exposing a bypass of the buffer-only RMS guard. Live selections now
use the decoded-buffer path. On that final path, Aimer bass → Belano bass became
audible in 209 ms and Belano drums → Aimer drums in 365 ms. In both runs, the
other three channels advanced, the replaced source gate closed, and restore
returned the original while playback kept running. A repeat of the underfloor
drum case rejects the donor, removes the failed saved swap, and preserves all
four playing channels. The browser acceptance recognizes buffered and streamed
sources and records rejection reasons. Baseline/swap audio and manifests are
under `generated-artifacts/waveyard-quality-lab/runs/post-merge-20261219/real-pair/captures/`.
The Vite page and production audio graph ran with fixture-backed session API
routes; this was not a full database-backed API run or a user's library.

This is technical playback evidence, not a musical-quality pass. The measured
drum donors were extremely quiet (Belano −53.3 dBFS; Aimer −62.6 dBFS), and the
captured drum swap did not change the full-mix mean level (−17.6 dBFS before
and after). The tested Aimer vocal stem was −71.8 dBFS. Belano had a usable
vocal level (−21.8 dBFS over 24 seconds), but selecting it staged a manual entry
review with insufficient timing evidence in that harness.
The production model still fails exact-truth bass separation,
and the current pinned BriefRoute
corpus is unavailable offline. Stem.fm could not be reached with the available
browser/search access; no provider parity comparison or listening check was
performed. Review readiness remains blocked on audible role-quality selection,
automatic vocal-entry evidence, and fresh corpus-backed musical comparisons.

The remaining Belano drum donor (−53.3 dBFS) clears the current −55 dBFS floor
but is masked in the measured full mix (mean stayed −17.6 dBFS); per-role
energy floor alone is not sufficient. The real pair had no trusted beat grids,
so its reported tempo ratio was 1 and beat offset 0; this does not verify
musical alignment. The local capture set includes the rejected-donor control.
The focused live-stem unit suite passed 152/152; the workspace `pnpm` runner
could not start because lockfile verification attempted unavailable npm
registry downloads.

## Merged pre-review quality lab — 2026-12-17

The local production-path quality lab and the newer full-readiness runner now
coexist. The lab adds generated cross-song render gates, disposable import and
Studio flows, browser live swap/restore, and exact-truth evaluation of the four
production separation outputs. Its latest pre-merge ONNX run found a bass
regression: **−6.47 dB SI-SDR improvement** versus the original mix, while the
other three roles improved. The lab blocks readiness on that failure. The
earlier integrated evidence was generated before the remote refactor and is
stale for this merged revision; rerun both quality commands before using the
bundle as current evidence.

The refreshed full-readiness runner also remains blocked: its pinned generated
bed scored **0 macro-F1** in the offline harmonic candidate, and it does not
cover import/decode plus browser live swapping in one isolated run. Passing the
test harnesses validates gate sensitivity; it does not promote either failed
production candidate. See [`waveyard-pre-review-quality-gates.md`](./waveyard-pre-review-quality-gates.md)
for the exact-truth separation gate and commands.

## Integrated regression follow-up — 2026-12-19

- Replit's newer branch adds the revision-fingerprinted `waveyard-quality-full`
  runner, fail-closed review-readiness evaluator, and a pinned BriefRoute CC0
  catalog with source, license, catalog, and audio-hash verification. The local
  quality lab was merged with those updates; the older corpus that returned 404
  was not retained.
- The generated 8%-tempo song-pair gate exposed a real WSOLA defect: a 32.7 Hz
  bass tone rendered at 30.25 Hz. Increasing the bounded phase-search radius
  fixes it while retaining the nominal duration and drum-onset checks. A new
  sub-bass regression covers both 0.9259× and 1.08× stretch ratios.
- After that fix, the elastic suite passes **17/17**, the generated quality and
  readiness suite passes **51/51**, the live-stem suite passes **248/248**,
  and `scripts/tsconfig.json` typechecks.
  These checks validate musical-oracle sensitivity and the low-bass stretch
  fix; they do not refresh the production-model separation measurement or the
  offline harmonic-candidate evaluation.
- Review readiness remains blocked until a clean committed revision has fresh
  evidence. Previously captured exact-truth separation showed a bass SI-SDR
  regression, and the offline harmonic candidate abstained on its generated
  bed. Rerun both candidate workflows against the final commit before treating
  any review bundle as current.

## Stem.fm parity evidence correction — 2026-12-16

- The six supplied Stem.fm files are full-mix M4A recordings. The role-labeled
  WAV files attached to the project are Waveyard outputs, not verified Stem.fm
  references.
- The existing `waveyard-stemfm-challenge` report mapped those Waveyard WAVs as
  Stem.fm stems. Its provider-to-provider stem metrics and A/B listening files
  are invalid and must not be used to claim parity. Its Waveyard-only separation,
  correction, recursive, and offline swap measurements remain separate evidence.
- The challenge runner now requires an explicit manifest with four Stem.fm WAV
  stems per track, the uploaded source hashes, and user-confirmed source
  identity/time offsets. This confirms local file integrity and records the
  user's assertion; it does not independently authenticate Stem.fm provenance.
- No Stem.fm role-level parity is proven until those isolated stems are supplied
  and the matched comparisons pass alignment checks and human listening.

## Quality gates and pinned real-audio evidence — 2026-12-16

The exact-truth fixture work builds on the existing Waveyard harmonic candidate,
ground-truth scorer, and mashup vocal-to-chord scorer. It does not copy the
historical PR branch or treat the experimental candidate as production quality.

- `scripts/waveyard-musical-fixtures.ts` creates deterministic eight-bar,
  four-stem audio with a known key, chord sequence, beat grid, vocal phrases,
  sections, and role labels. Seeds vary backbeat/half-time/syncopated grooves,
  section lengths, and melody-bed timbre. It includes deliberate fixed beat
  lateness, gradual phase drift, harmony, role, masking, and section defects.
- `scripts/waveyard-musical-fixture-evaluation.ts` sends the generated bed
  through the existing offline harmonic candidate and scores its full-song
  chord timeline with `scripts/waveyard-harmonic-ground-truth-evaluation.mjs`.
  It also evaluates generated vocals with the existing mashup harmony scorer.
- The mashup scorer distinguished the constructed in-chord vocal passage
  (**0.988 similarity**) from an injected tritone clash (**0.000**) in the
  focused test. Each generated defect failed its intended separate
  construction check.
- The offline harmonic candidate named no chords on the seed-659 generated
  bed: macro-F1 was **0** and abstention on labeled chord bins was **100%**.
  The report records that failure and keeps review readiness blocked. This is
  evidence about the experimental candidate on one synthetic timbre, not a
  real-song accuracy claim or a reason to tune only for this fixture.
- `scripts/waveyard-review-readiness.ts` now requires current evidence for 13
  musical dimensions, all seven production paths, all three scenario classes,
  and a disposable environment. Its tests reject missing, stale, low-confidence,
  mismatched-revision, dirty-candidate, and unlicensed evidence. The current
  candidate remains blocked; these tests validate the gate, not the product.
- The prior 13-track CC0 source now returns 404. It was replaced with three
  full mixes from the pinned BriefRoute CC0 catalog
  (`787da12886e9d48362247a6b84413afcfbcb8f98`). The downloader verifies the
  catalog and license hashes, each archived Free Music Archive license page,
  and each audio checksum before use. The verified tracks yielded **6/6**
  planner pairings; only **1/3** tracks had trusted tempo and key estimates.
  These are full-mix robustness inputs, not labeled stems or musical ground
  truth.
- `pnpm --filter @workspace/scripts run waveyard-quality-fast` passes **20/20**
  offline checks. The isolated restore integration passes **2/2** tests through
  the real restore route. The real-audio planner run found **6/6** pairings,
  but every stretch ratio was **1.0** because only one track had trusted tempo
  and key evidence; this is not a tempo-match validation.
- The fast tier includes the existing hidden-correction reconstruction tests:
  encoded stems plus the correction recover the synthetic source within PCM
  rounding. That proves the reconstruction mechanism, not that real separated
  stems are clean or free of leakage.
- The production mashup route acceptance passed on generated-tone fixtures:
  render, save, reopen, edit, and persisted WAV export all ran through the real
  API handlers and isolated PostgreSQL. It is route evidence, not musical
  quality evidence. This test exposed a stale drum-engine version allowlist;
  the planner now accepts the current local drum-analysis engine version rather
  than silently falling back to request-time detection.
- The four installed MDX model checksums matched their registry. The production
  local worker completed all four model passes on CPU in **48.5 s** using its
  isolated synthetic fixture; it persisted four selectable stems plus the
  hidden `mix-correction` asset. Library/session probes remained responsive
  (maximum **6/5 ms**), with an **82 ms** largest playback-timer gap. The test
  does not establish separation quality. This run also exposed an optional
  ONNX provider-library warning and unavailable Python vocal/harmony-analysis
  executors in the test harness; the worker completed separation despite those
  missing analysis services.
- A repeatable production-worker run used the verified CC0 `Dangerous Voyage` mix:
  a 20-second excerpt from the 179.78-second source passed the four-model retry
  path on Linux x64 CPU. One run took **101.5 s** for
  separation and **108.8 s** from input decode to stems (**5.08× slower than
  real time**); its playback timer's largest gap was **153 ms**. All four outputs were readable stereo
  44.1 kHz WAVs with finite in-range samples. The vocal estimate was **−74.2
  dBFS**, below Waveyard's **−55 dBFS** live-donor energy floor. Because this
  full mix has no labeled vocal stem, that low level is a warning to investigate,
  not a measured separation error. The report explicitly says sound quality was
  not evaluated.
- Reproducible tiers are available as `waveyard-quality-fast`,
  `waveyard-quality-real-audio`, and `waveyard-quality-real-separation`.
  `waveyard-quality-full` runs all tiers and writes test logs plus one review
  bundle. It fingerprints the source tree, checks report revisions and run
  windows, and hashes evidence files before building the gate result. Reports
  and WAVs stay under ignored `generated-artifacts/`.
- The latest synthetic evaluation still has **99 readiness blockers** and the
  harmonic candidate's macro-F1 remains **0**. The gate correctly stays closed.

This remains a blocked pre-review milestone. The current checks cover synthetic
construction, direct production analysis/planning, local separation execution,
restore, and the production Studio render/export routes on synthetic audio.
They do not cover the complete disposable import/decode → live swap → Studio
render/export journey on real audio. The real-separation run uses inserted
test-library data rather than the production import route. Real CC0 mixes have
no verified stem labels, so they do not prove isolation quality or clean role
separation. Keep the user's reported Stem.fm quality advantage unresolved; do
not report review-ready or Stem.fm parity from these results.

The earlier cold-swap latency and memory measurements, offline pitch-shift
throughput, Firefox/WebKit timing, native iOS/Android behavior, Windows x64
packaging/DirectML performance, and human A/B listening have not been retested
by this quality run. They remain open evidence gaps.

## Real-audio acceptance no longer invents song sections — 2026-12-15

The CC0 full-track acceptance runner used to divide every recording into
arbitrary intro/verse/chorus/outro fractions. Those labels were not measured
and could make a planning run look more musically informed than it was.

- The runner now passes no semantic sections to the planner, while preserving
  measured BPM, key, beat-grid, and downbeat evidence.
- Each analysis row reports that verified semantic sections were not produced.
- A focused test proves both vocal and bed profiles leave sections empty.

This fixes one false-evidence path; it does not prove any real-song match.
The source is now pinned and rights/hash-verified, but its acceptance run only
measures direct analysis and planner behavior. It does not add stem-quality
ground truth or replace production route coverage.

## Uploaded Waveyard and Stem.fm audio audit — 2026-12-15

Analyzed the supplied original tracks, four Waveyard stems per song, and six
Stem.fm M4A recordings. This is signal analysis only; it is not an independent
listening verdict.

- The Tame Impala Soulwax source and Waveyard stems align within 1.5 ms. Their
  uncorrected four-stem sum has **0.939 stereo correlation** after alignment and
  is about **5.5 dB quieter** than the source. Its full-song 20–250 Hz energy
  relative to 250–6,000 Hz is **+1.00 dB**, versus **+0.88 dB** for the source.
  The two Stem.fm M4A recordings measure **−0.59 dB** and **−0.86 dB** on that
  ratio, so the Waveyard sum is more low-heavy than those particular full-mix
  recordings. The 5.5 dB level gap makes a separate full-mix correction check
  important; the four attached stems do not include that correction asset.
- The Tame bass stem's average 60–250 Hz levels are about equal to the drum
  stem, while its 20–60 Hz level is **6.9 dB lower**. These band averages do
  not establish perceived bass prominence or whether the bass line is musically
  clear. The supplied Stem.fm files are full-mix recordings, not isolated bass
  stems, so there is no role-to-role bleed comparison.
- The Radiohead Waveyard stem set matches the earlier uploaded M4A source
  (roughly **0.95 per-channel correlation**), but not the later WAV supplied as
  the original (less than **0.03** in the tested alignment window). Do not use
  that later WAV for a Waveyard-versus-Stem.fm quality verdict; the files are
  not the same waveform/master.
- For both pairs, whole-mix low-to-mid/high band ratios are close to their
  Waveyard source references. This does not disprove the user's report of
  extra frequencies in isolated or swapped stems. The hidden correction is
  intentionally disabled during isolation and changed stem mixes, so it cannot
  solve separation leakage in those paths.

The next quality proof should target the exact audible swap or isolation that
the user reported, with both services using the same source version and
time-aligned role outputs. Do not infer per-stem quality from full-mix M4As or
make a bass-gain adjustment based only on these whole-song averages.

## Native-tempo live donor media path — 2026-12-15

Live sessions now opt into an HTML media-element donor path only when the
computed tempo ratio is within 0.001 of native, pitch preservation is off, and
no key shift is requested. It validates the donor with a bounded 44-byte
PCM16-WAV range request, then connects the media element to the existing
WebAudio gain graph. Native-tempo hover/save warming skips the previous
whole-file fetch. Unsupported range/media delivery falls back to the existing
AudioBuffer path; tempo-matched swaps still use full download, decode, and
WSOLA.

- The live-layer and range-reader suites passed **158/158**, library TypeScript
  compilation passed, and the ArenaForge artifact typecheck passed.
- Three fresh real Chromium runs used a full-length **39.28 MB / 222.67-second**
  Queen drum stem in two session identities. Live-layer selection-to-audible
  timing was **625–721 ms** (median **650 ms**); candidate-click-to-audible was
  **1.39–1.48 s** (median **1.46 s**), including the session save. Playback
  continued through a seek to 60 seconds and restoring the original in all runs.
- Chromium created a media source and did not call `decodeAudioData` for the
  streamed donor. The fixture server received no donor bytes before selection
  or after the save response. With 64 KiB chunks delayed by 40 ms, **459–590
  KiB** of the WAV had been delivered when it became audible (about 1.2–1.5%
  of the file); the browser had requested a range covering the full asset, but
  playback began while that response was still arriving. This controlled
  localhost throttle does **not** prove reduced total browser RAM,
  sub-second click-to-audible latency, mobile/browser compatibility, or
  musical improvement. The same recording supplied both tracks, so this was
  transport evidence, not a quality audition.
- A separate matched-tempo control with ratio **0.873** continued through the
  full-buffer path: candidate-click-to-audible was **5.57 s**, with 629 ms
  download, 1,216 ms decode, and 2,085 ms tempo matching. This was one run and
  is not directly comparable with the earlier four-run 6.60-second median.

The path is a limited native-tempo latency improvement, not the general
chunk-first WSOLA solution. Repeat on a real network and representative devices
before widening eligibility. Continue to treat the 6.60-second tempo-matched
cold-swap result and the user's mix-quality concerns separately.

## Full-length hidden-correction memory comparison — 2026-12-15

A paired Chromium 155 measurement loaded the four full-length, 222.67-second
Queen Waveyard stems, then repeated with those same stems plus a hidden
source-minus-stems correction WAV. Each arm ran in two fresh browser processes
in alternating order; all four/five assets were served completely, reported
the expected duration, and played for ten seconds. The correction audio was
hidden from accessibility and playback controls as intended.

- Median peak Chromium-process-tree PSS was **534.96 MiB** with four stems and
  **547.71 MiB** with the correction layer: an exploratory **+12.75 MiB**.
- Median peak Chromium-process-tree RSS changed by **+15.11 MiB**; median
  JavaScript heap changed by **+1.49 MiB**. These are separate measurements:
  JS heap is not total browser memory, RSS counts shared pages, and neither
  value is total system/physical RAM.
- Report and fixture provenance are under ignored
  `generated-artifacts/waveyard-stress/browser-stress-report.json`; the
  correction fixture is for memory measurement, not new mix-quality evidence.
  Two runs per arm are exploratory, not a stable device-wide estimate.

The cold-swap path remains whole-file download, decode, then WSOLA before the
new layer can start. Picker hover warms preparation early, and a direct
selection already starts warming before the save request; simply moving work
earlier in that same request would not solve the cold-click delay. A sub-second
cold start needs incremental delivery/preparation and a measured seamless
handoff; it is not implemented or claimed here.

## Planar WSOLA worker and refreshed cold-swap measurements — 2026-12-15

The live tempo worker now passes planar channel arrays through WSOLA instead
of allocating full-length interleaved input and output arrays and splitting
the stretched result back into planes. This uses the same segment-selection
and accumulation logic; it does not implement streaming or change the offline
Studio `timeStretch` interface.

- Exact sample comparisons for stereo and duplicated mono passed at unity and
  tempo ratios. The focused elastic suite passed **16/16** tests and the live
  layer suite passed **142/142**; focused TypeScript compilation passed.
- Four fresh Chromium runs with a full-length real donor measured **6.51–6.71 s**
  from selecting the stem to audible playback; the median was **6.60 s**.
  Stage times varied between runs. Compared with earlier uncontrolled runs,
  this does not prove an end-to-end latency improvement or a memory reduction.
- The selected audio remained playing during preparation and a 120-second seek;
  restore completed with no active donor buffer left.
- The hidden-correction comparison remains separate: its two-run exploratory
  median peak process-tree PSS delta was **+12.75 MiB**. Do not merge that with
  JS-heap figures or claim total physical RAM.

The next material latency milestone is still a chunk-first, beat-safe donor
handoff while full-file preparation continues. It needs continuity, cancellation,
seek/speed rescheduling, memory-bound, and real Chromium tests before it can
replace the current whole-file path.

## Live stem swap snap, DJ rhythm clock, mid-fade sync, and pre-decode budget guard — 2026-12-13

Live stem swaps and DJ controls in `SessionExperience`, `useStemTransport`, and
`LiveStemLayers` now stay aligned on the live audio clock across the whole live
mixing path:

- **Post-preparation beat/bar snap (donor swaps AND return to Original)**:
  `LiveStemLayers` resolves the next beat/bar boundary *after* download,
  decode, WSOLA tempo matching, and key-shift worklet setup finish, and now
  also honors Beat/Bar Snap when restoring a swapped stem back to Original
  (`installRestore`).
- **Active drum rhythm clock across Snap, Beat Loops, Bar Loops, and Cue**:
  `Deck` computes `activeBeatGridMs` / `activeDownbeatGridMs` (and confidences)
  from the active donor drum tempo master when present, and uses them—plus the
  live `transport.currentPosition()` clock—for live swap snap, Beat Loops, Bar
  Loops, Snap selector availability, and Set Cue.
- **Pending swap rescheduling & mid-fade/drift sync**: Seeking (`sync()`),
  changing playback speed (`setPlaybackRate()`), or pausing (`pause()`)
  cancels stale future starts/ramps and reschedules pending snapped swaps and
  restores on the live clock (including in-place `schedule` updates in the
  pitch-preserving `AudioWorkletNode`). Seeking mid-crossfade immediately stops
  retiring donor layers on the sought channel so old-position audio cannot
  bleed, and `useStemTransport` drift correction (>75 ms) now resyncs live
  donor layers on corrected channels.
- **Beat-mapped local WSOLA in Live Sessions**: `live-stem-tempo.worker.ts`,
  `LiveStemLayers` (`buildLiveStemBeatTimeMap`), and `SessionExperience` now
  pass monotonic, outlier-guarded beat-to-beat `TimeStretchMapPoint[]` maps
  into live tempo-matched swaps whenever both tracks have reliable beat grids,
  bringing Studio's 0 ms beat-locked groove to live swaps between human-played
  songs (with automatic fallback to constant global ratio when grids are sparse).
- **Pre-decode oversized donor guard**: `LiveStemLayers.prepareBuffer` rejects
  donors over `LIVE_STEM_MAX_DOWNLOAD_BYTES` (128 MiB) and checks RIFF/WAVE
  header-estimated decoded float32 PCM bytes (`estimateDecodedWavPcmBytes`)
  against the 512 MiB pitch-lock budget *before* calling `decodeAudioData`.

Verification:
- **Real-music quality swap proof** (`scripts/waveyard-quality-swap-proof.ts`, scorecard at `generated-artifacts/waveyard-quality-proof/quality-swap-scorecard.json`):
  - Rendered three 26.7 s real-stem swaps from ONNX-separated Queen (*Another One Bites the Dust*, 109.96 BPM) onto Earth, Wind & Fire (*September*, 126.05 BPM — a +14.6% tempo gap between two live human drummers), swapping in at bar 4 and returning to Original at bar 12 through `timeStretch(..., beatMap)` and `OutputPeakLimiter`:
    - **Drum swap**: 197 ms stretch, 56 beats mapped, **0 ms** post-alignment onset error (vs 80 ms lag with constant global BPM), onset correlation 0.1406 → 0.2682, peak -3.96 dBFS, 0 clipped samples.
    - **Bass swap**: 257 ms stretch, **0.9828 (98.3%)** 12-bin chroma preservation (MIDI 28–84), donor -1.28 dB vs original bass, peak -4.68 dBFS, 0 clipped samples.
    - **Vocal swap**: 156 ms stretch, **0.9480 (94.8%)** 12-bin chroma preservation, donor +0.60 dB vs original vocals (+2.30 dB above backing bed, zero vocal doubling), peak -5.55 dBFS, 0 clipped samples.
- **DSP & memory stress suite** (`scripts/waveyard-dsp-stress.ts`, Node `--expose-gc`, saved to `generated-artifacts/waveyard-stress/dsp-stress-report.json`):
  - **4× true-peak limiter (`OutputPeakLimiter`)**: 3.38% of one real-time core at 44.1 kHz (p50 0.091 ms, p99 0.153 ms vs 2.902 ms quantum budget, 0 blocks over budget, 0.02 MiB heap delta) and 3.83% at 48.0 kHz (p50 0.096 ms, p99 0.169 ms vs 2.667 ms budget, 0 blocks over budget, 0.03 MiB heap delta).
  - **WSOLA `timeStretch` optimization (`lib/arena/src/lib/waveyard/elastic.ts`)**: removed two `buffer.filter(...)` passes, four redundant `Float64Array` full-song copies, and redundant WSOLA searches on transient-locked windows. On the real 215.14 s (37 MB) separated drum stem, 1.08× stretch dropped from **5,839 ms / 1,057 MiB peak RSS** to **1,517 ms / 312 MiB peak RSS** (3.85× faster, 70% less RAM); 0.92× stretch dropped from **5,994 ms / 1,032 MiB** to **789 ms / 295 MiB** (7.6× faster, 71% less RAM). All 14 `elastic.test.ts` checks pass with unchanged transient accuracy.
- **Real Chromium 155 Web Audio stress suite** (`CHROMIUM_PATH=/repl/tools/bin/chromium node scripts/waveyard-live-stress.mjs`, saved to `generated-artifacts/waveyard-stress/browser-stress-report.json`):
  - **Scenario 1 (Rapid Swap Storm)**: 15 back-to-back swaps/restores across drums/bass/other with Beat Snap ON and 180 ms simulated network delay — 0 page/console errors, 0 leaked `AudioBufferSourceNode`s (`activeBuffers: 0 → 3 → 0`), continuous 40.3 s playback, JS heap 26.7 → 66.0 MiB.
  - **Scenario 2 (Multi-Stem + Pitch-Lock + Speed Sweeps + Rapid Seeks)**: 3 simultaneous stems migrated to `AudioWorkletNode`s, swept 0.85×–1.15× (45 rate updates) and sought 6 times (21 worklet seeks) — 0 errors, 0 leaked worklets/buffers after restore, JS heap 24.7 → 30.8 → 40.3 MiB.
  - **Scenario 3 (Real 3.5-Min / 37–38 MB Separated Song Stem Swap)**: live 126→110 BPM WSOLA swap of real separated stems, 120 s seek, and beat-snapped return to Original — 0 errors, 0 leaked buffers, continuous playback; cold selection-to-audible latency measured at **5,979 ms** (download + decode + full-song WSOLA + beat wait), JS heap 21.7 → 235.6 MiB.
- **Real Chromium 155 beat-snap proof** (`CHROMIUM_PATH=/repl/tools/bin/chromium node scripts/waveyard-live-stems.mjs --beat-snap-only`): proved future beat-boundary scheduling, 2-beat DJ loop, snapped return to Original, and bar-snapped seek rescheduling.
- **Automated unit & real-PCM suites**: 277/277 tests pass plus full `pnpm run typecheck`.

### Full-length pitch-shift and compressed-playback investigation — 2026-12-14

The 215.14-second real separated drum stem was also measured through the
whole-buffer offline `pitchShift` function at +2 semitones: **16,680 ms
(12.9× realtime)**, with **1,035 MiB peak RSS** and **925 MiB RSS after GC**.
This is the offline Studio/preview path, not live Session key matching.
Live Sessions use the streaming `LiveKeyShift` AudioWorklet instead. Its unit
tests verify pitch and timeline duration, and the live-layer suite verifies
worklet setup, channel changes, and cleanup (144 focused tests passed).

A supplementary Node.js benchmark on the shared Linux Xeon processed three
30-second synthetic stereo runs at 48 kHz in 0.79–0.90% of realtime CPU;
measured p99 block time was 0.042–0.085 ms against a 2.667 ms audio-quantum
budget. This is an algorithm-level indication only—not real browser
AudioWorklet scheduling, audible quality, Windows, or mobile evidence.
A Chromium key-matching acceptance attempt reached the live worklet and
playback assertions but timed out waiting for the expected session-state PUT,
so saved-mode reload behavior remains unverified by that run.

For the same 215-second stem, FFmpeg produced **17.88 MB FLAC** (52.9% smaller)
and **3.27 MB Opus** (91.4% smaller) from the 37.95 MB WAV. One local
Chromium/loopback decode run measured WAV fetch/decode at 1,339/1,073 ms,
FLAC at 586/618 ms, and Opus at 232/1,859 ms. These are single, uncontrolled
local measurements, not network or device guarantees. All formats decoded to
the same 72.4 MiB stereo Float32 PCM buffer, so compression reduces transfer
size, not full-buffer decoded memory.

The isolated real-song Chromium run using
`scripts/waveyard-live-stress.mjs --real-full-song-only` measured **6,498 ms
from the swap control to audible donor audio** for a 39.28 MB WAV, with no
injected network delay.
The live timing callback measured 725 ms download, 1,115 ms decode, and
2,195 ms tempo matching; it reported 4,745 ms from selection to layer
installation. The callback is earlier than the independent audible-gain
observation, so the latter remains the user-facing latency measure. Peak
observed JavaScript heap was 304 MiB during the swap and 296 MiB after
restore—not total browser RSS or physical RAM. A prior run measured 5,979 ms
and 236 MiB heap, showing meaningful run-to-run variation. The isolated
real-song scenario passed; the full stress script's preceding synthetic
multi-stem pitch-lock scenario timed out waiting for three worklets on this
run, so this is not a fresh pass of the entire stress suite.

The current runner has Chromium 155 but no installed Playwright Firefox or
WebKit browser binaries. Native iOS Safari, physical Android touch/audio
interruptions, and mobile memory therefore still require actual devices.
The Windows x64 installer and DirectML/ONNX throughput still require a
Windows x64 host and compatible GPU. Automated musical checks also do not
replace human listening for lyrical, phrase, or overall mix quality; the
owner found the three current real-stem demos coherent and demo 3 especially
promising, but that is not yet a repeatable listening acceptance protocol.

### Live swap search tuning — 2026-12-14

The live tempo worker now uses a coarser WSOLA candidate scan and still refines
the winning neighbourhood at full sample resolution. This mode is isolated to
live swaps; Studio/offline renders keep the original denser search.

Evidence and limits:
- The 215.14-second Node DSP stress measured 774.5 ms at 1.08× and 689.8 ms at
  0.92×, compared with the previously recorded 1,341.9/1,109.6 ms. These are
  unpaired, Node-only runs and do not prove faster browser swaps.
- The refreshed real-stem scorecard passed: 0 ms drum onset error, 0.2694
  beat-map onset correlation, 0.9835 bass chroma preservation, 0.9472 vocal
  chroma preservation, and no clipped samples. The three listening files are
  regenerated; objective metrics are not a substitute for listening.
- Three isolated real Chromium cold selections took 6,513, 8,047 and 6,996 ms
  to become audible (median 6,996 ms). Measured download/decode/tempo-match
  stages varied widely; the median tempo-match stage was 2,304 ms. Compared
  with the earlier single 6,498 ms run, this does not establish an
  end-to-end latency improvement. JS heap also varied substantially and is not
  total browser RAM.
- All 157 focused elastic/live-layer tests passed, and the ArenaForge TypeScript
  check passed. Chromium confirmed continued playback, a mid-song seek, and
  clean restore. The app-level cold-start and memory goals remain open.
- The full browser suite passed Scenario 1 (15 swaps, no active buffer sources
  left after restore) but again timed out in Scenario 2 waiting for three
  pitch-lock worklets; it did not reach Scenario 3. The isolated real-song
  Scenario 3 passed three times after this change.

The measured full-file pipeline still downloads, decodes, and prepares the
entire WAV before the donor can play. A credible sub-second cold start requires
chunked/range-based audio delivery and incremental tempo processing, with the
existing layer remaining audible until the first donor chunk is ready. Do not
claim the search tuning alone makes Waveyard a proven stem.fm replacement.

## Volume-aware vocal placement across clean backing splits — 2026-12-06

Manual placement now respects saved track-volume automation, using the same
clamped linear lane semantics as playback/export. A zero static fader can be
overridden by automation; an automated zero can silence a nonzero static fader.
Host activity, including uncertain detections, is clipped to positive-gain
windows before paired collision scoring. No arbitrary quietness threshold is
introduced: positive fades remain potentially audible. Invalid lane evidence
stays unknown rather than becoming a measured-clear vocal slot.

Wholly fader-silent backing candidates are omitted, while partial dropouts
remain available for intentional arrangements. This models arrangement
controls, NOT waveform-derived dropouts, insert gating, calibrated loudness,
separation leakage or semantic musical sections.

A human-selected complete vocal can now span backing clips that are clean
splits of the same source/stem in the same lane, with matching gain, tempo/key
intent and a continuous source clock (within 1 ms rounding tolerance). Timeline
gaps/overlaps, reordered source material, rate/key/gain changes, join fades and
active local timing maps do not qualify as clean joins. Backing clips are never
merged or edited; the accepted vocal remains one ordinary editable clip with
its exact selected source range. Cards expose the backing clip identities/count.
The engine version is incremented because this changes the candidate set.

Acceptance also avoids reusing a lane that would fader-silence any part of the
new vocal: it creates an audible lane without rewriting earlier automation.
The database-backed scenario verifies acceptance plus normal save/reopen,
including preservation of the selected 250 ms source offset, the whole 16 s
phrase, both original 8 s backing clips, and prior fader automation.

Verification: all 26 focused shared/route checks passed, and the workspace
typecheck passed. Two real-PCM controls also passed using existing All Star
stems, without separation/model downloads: rendered vocal silence at ratios
1 and 0.8 agreed with the saved volume lane (nonzero reference/restored audio,
zero RMS inside its zero plateau), and a native-rate, unchanged-tempo drum split
rendered sample-identically to its unsplit source. Reports are under ignored
`generated-artifacts/waveyard-vocal-placement/`. FFmpeg applies volume per audio
frame; tests do not claim sample-exact envelope boundaries. These controls
are not browser-audio or full export-job verification, independently stretched
seam proof, verse/chorus accuracy, or a new cross-song quality demonstration.

## Paired vocal activity and audible placement — 2026-12-06

Manual vocal-window recommendations now compare the incoming performance's
activity with the host's projected activity. The collision ratio divides
simultaneous activity by incoming active-vocal time, not by the entire
selection. Incoming rests no longer count as collisions. Equal paired scores
prefer the earlier slot instead of penalizing host activity during those rests.
This is an acoustic overlap cue, not recognized lyrics, semantic phrase
boundaries, a chorus classifier, or a musical compatibility verdict.

Both performances use source offsets and tempo projection. Current, identity-
validated saved local timing maps also govern host projection when tempo sync
is enabled; stale/ambiguous maps produce unavailable evidence rather than a
competing constant clock. Unknown host analysis is localized to its clip,
and weak host activity matters only where incoming activity overlaps it.
Weak/missing incoming evidence cannot earn a false zero-collision score.
When paired evidence is unavailable, the existing host-occupancy fallback
remains explicitly labeled rather than presented as a measured paired fit.

Placement targets and host layers respect mute, solo exclusion and zero clip
gain. Accepting a phrase while the backing is soloed creates an included vocal
lane rather than a silent solo-excluded one, without changing earlier muted/
solo-excluded lanes. Track-volume automation, insert gating, separation leakage,
melody/key interactions and actual lyrical meaning are not modeled by this
activity comparison.

Verification: focused shared tests and the development-database route test
passed, including changing only the incoming activity to change the chosen
slot, a persisted host map shifting a boundary by 80 ms, stale-map abstention,
tempo-sync-disabled behavior, mute/solo/zero-gain controls, and saved clip edits.
Existing isolated All Star PCM was decoded without reseparation: six paired
activity controls at two explicit test ratios agreed with an independent
millisecond source-clock reference. The existing full-window PCM render checks
also passed. These are timing/route controls, not a new cross-song listening
demo, live-browser audio verification, or evidence that semantic form detection
and overall mashup quality are solved.

## Complete manual vocal passages inside longer backing clips — 2026-12-06

Manual vocal placement no longer compares a selected phrase exclusively with
the entire containing backing clip. It now searches phrase-sized windows
inside non-vocal clips on the existing remix's assumed 4/4 bar grid, retaining
an existing beat-aligned clip start as another candidate. The output duration
is derived from the selected source span and the existing target/source tempo
ratio, not from the backing clip's duration. Arbitrary-length phrases remain
usable; an integer number of bars is not required.

Each window gets independently projected host-vocal occupancy evidence using
the existing confidence and checksum checks. Results are ranked through the
existing meeting-point code. Vocal lanes are not treated as backing targets.
At most 256 bar positions per clip are sampled across its full length, plus
its beat-aligned start; the route returns the highest-ranked 64 options.
This is a bounded grid search, not detected musical-section knowledge or proof
of donor/host lyrical compatibility. UI cards show the actual placement range
and show seconds for phrases that do not contain whole bars.

Acceptance still creates ordinary editable Studio clips with the exact
human-marked source offset and source beat snapping disabled. Recommendation
IDs now bind source range, target window start and duration, preventing
different windows in one backing clip from sharing an acceptance identity.

**Verification:** 12 meeting-point unit tests and the database-backed private
manual-range integration test pass. The route fixture expands a backing clip
to 32 seconds: its selected 16-second vocal range gets nine positions, ranks
24 seconds (the first measured clear slot) ahead of its occupied 16-second
opening, and persists exactly 16 seconds with the original 250 ms pickup.
The existing normal-save/reopen and stale-checksum regressions also pass.

The real-PCM test `scripts/waveyard-vocal-placement-audio.test.ts` passed with
the existing isolated All Star vocal fixture: a source range at
20.250–36.250 seconds rendered at explicit 120 and 96 BPM test clocks.
Both cases consume the same complete 16-second source span, contain nonzero
audio, have the expected timeline delay, and match their undelayed reference
PCM exactly after that delay. It uses the local export worker's shared tempo,
duration and timeline-padding helpers and filter order, not the complete
database export-job handler. This does not prove inferred tempo, semantic
sections, browser playback, stem quality or a listenable cross-song mashup.

## Current mashup fallback and listening feedback — 2026-11-20

The owner has ruled out the previously used song pair as a mashup demo because
Stem.fm will not load it. Do not use it for new audio demonstrations or quality
claims. Older references below remain historical audit notes, not acceptance
criteria.

The last 45-second preview of that pair was rendered from a stale planner-v11
artifact, not from the current production route. Its report showed a single
full-vocal overlay starting at zero and no ranked donor/bed passage pair. The
owner heard the drums layering and the vocals out of time; that preview is not
evidence of a successful current-engine mashup.

The current route has checksum-validated isolated-drum timing and paired-grid
alignment, but timing evidence alone does not prove section or phrase fit. A
real reverse-direction route attempt also confirmed that the analysis returned
generic structural intervals rather than reliable verse/chorus labels. That
acceptance did not complete; do not claim that the rejected pair produces a
listenable result.

## Vocal entry evidence gate — 2026-11-21

Automatic live vocal entry now requires paired vocal phrase/onset timing or
voiced-run/activity-shape evidence in addition to the existing music-window,
tempo, duration and harmonic checks. If that vocal-specific evidence is absent,
a candidate remains available for audition but is not selected automatically.
If the measured vocal evidence reports no aligned phrase event and no voiced-run
overlap, the candidate also remains audition-only.
Confident matching section labels alone are also audition-only for vocal swaps;
they are hypotheses, not proof that the lead phrase will land naturally.
Manual donor-start selection remains available.

This is a conservative control on automatic placement, not a claim that the
detector understands lyrics or musical form. The regression suite verifies both
the fingerprint path without vocal timing and the section-label-only fallback
stay out of automatic selection. It does not establish that the resulting
real-song mix is listenable; the owner must still audition a viable pair.

### Manual vocal pickup preservation

Manual vocal-section recommendations now keep the exact source time the user
marked. The target arrangement must still pass the existing beat-alignment
check, but the accepted clip does not enable source-side beat snapping: a later
ordinary Studio save therefore cannot quantize an intentional vocal pickup to
the nearest source beat. A persisted-route regression marks a 250 ms pickup,
accepts its placement, hydrates the arrangement, saves it through the normal
Remix endpoint, and checks the offset remains 250 ms.

This protects a user-selected vocal entrance; it does not prove that the
recommended underlying music is a good fit or that automatic verse/chorus
recognition works.

### Host-vocal occupancy in manual placement recommendations

When recommending where a manually marked vocal passage can be added, the route
now reads the remix's persisted vocal-role clips and their checksum-current
activity analyses. It projects those source-relative intervals through each
saved clip's source window and tempo-sync transform, then reports the fraction
of each candidate timeline window that already contains detected vocal
activity. Only activity above the shared 0.5 confidence floor can count as
measured occupancy. A weak activity interval overlapping the candidate window
makes occupancy unavailable rather than making the slot look clear; an empty
activity result still means measured zero. Lower measured overlap is ranked
first; unavailable or stale analysis is kept distinct from a measured zero and
receives no preference. If there is no existing vocal-role clip, that is
reported separately.

This is a coarse occupancy cue only. It does not identify lyrics, distinguish
lead from backing vocals, detect separation leakage, or establish that two
performances can coexist musically. Recommendations remain editable and must
be auditioned; no candidate is rejected based on this signal.

**Verification:** The persisted-route regression seeds a real database-backed
host-vocal analysis and verifies its 50% activity overlap appears in the
recommendation, then lowers confidence below the shared floor and confirms the
route reports unavailable rather than a silent slot. Unit tests also verify
weak detections overlapping a candidate window do not yield a false clear
space, while weak detections outside it do not contaminate its measurement.
Source-window/tempo projection, overlap union, malformed-evidence handling,
ordering and unavailable-vs-zero behavior are covered. This does not prove
higher-quality audio or live-mix performance.

**Verification:** The persisted-route regression and meeting-point unit tests
pass 7/7. Workspace library and artifact typechecks pass, and `git diff
--check` is clean.

When the current planner has no rankable vocal-to-bed passage, Mashup Studio
now says the available full-body render is an unverified timing fallback and
offers a direct action to select that song's separated vocal in Analyze. The
existing private manual-section editor and placement recommendations can then
create ordinary editable Studio clips. This makes the previously hidden manual
fallback reachable; it does not yet feed manual labels into the automatic
full-length planner, and it does not fix residual percussion leakage in the
separated `other` stem.

## Vocal placement scoring correction — 2026-11-20

The full-length placement scorer no longer gives drum/bass attack coincidences
weight when deciding where to move the complete vocal body. Where a valid
evidence-backed comparison exists, those coincidences remain visible as
diagnostics, but a vocal onset landing near a kick or bass transient is not
enough to establish phrase timing. Attack-only evidence no longer triggers an
entry search. This removes the prior 35% transient-overlap scoring channel and
bumps the planner identity to v14 so cached v13 plans are not mistaken for
current results.
The paired beat grids used by this path are source-analysis grids, not isolated
drum-to-drum grids; do not describe them as direct evidence about a separated
drum performance.

**Verification:** A regression supplies attacks concentrated at a competing
entry and confirms they cannot trigger an entry search; the continuous
whole-body fallback remains unchanged. A separate paired-grid case verifies
attack overlap remains visible but diagnostic-only. This is planner-safety
evidence, not proof of a listenable real-song mix. No fresh audio was generated
in this increment.

**Verification:** ArenaForge typecheck and production build pass (the build
prints existing sourcemap and large-chunk warnings). The web workflow restarted
successfully. A screenshot showed the Studio landing page with no saved
arrangement, so the conditional no-match control was not visually exercised.
The exact reverse-direction persisted-route attempt failed before export, and a
later full rerun timed out; there is no current-route audio-quality pass.

## Real vocal phrase snap and saved-cue acceptance — 2026-11-19

Waveyard now has a verified real-stem vocal-entry result, followed by a separate
database-backed persistence/export check. Both used the existing checksum-pinned
September and Another One Bites the Dust separations; neither reran separation.

In the Chromium `SessionExperience` run, Waveyard's production pitch-continuity
detector reprocessed the two exact vocal WAVs (65 September and 88 Queen
voiced-run candidates; these are not words or semantic phrases). The session
preloaded Queen drums as a separate donor role, and the app's voiced-phrase snap
path set the vocal cue to Queen's measured 25,263 ms voiced-run start (detector
confidence 0.879312).
The actual tempo-stretched donor vocal source began at 22.139 s in the prepared
buffer, versus 22.038 s expected from the selected source cue and 0.872342 tempo
ratio: **101 ms error**. The original September vocal gate reached zero, Queen
vocals became audible, and September's bass and other stem kept playing at the
same 0.872342 rate. Its drums were separately muted by the Queen drum swap; that
donor remained active. Restoring vocals stopped the selected voice donor while
the separate Queen drum donor remained active. The browser trace records about
1.42 s from applying the warmed vocal choice to audible playback; the
tempo-matched preparation itself took 11.73 s and was completed before apply.
This verifies the configured shared playback rate and donor source offset; it
does **not** prove that Queen's drum evidence independently selected the master
tempo.

The existing browser assertion had treated every newly created donor source as
though it belonged to the vocal swap. That was false when a separate drum role
was preloaded; the check now tags and verifies the selected vocal source
separately and confirms the drum donor survives vocal restore.

The separate real PostgreSQL acceptance then decoded the pinned September vocal
stem through the same production detector, selected a sustained measured
19,336–20,623 ms voiced run, saved that cue in a live session, handed the session
to Studio, reopened it through the remix route, and confirmed the exact
19,336 ms source offset remained on the vocal clip. The production export worker
completed a full 222.673 s, 44.1 kHz stereo WAV (SHA-256
`bfd22adda11be1d519db66451df932b8c717ad106fd834cfb2e80fd059cc3f8f`). The
Queen bed's BPM and key remain below the trusted transformation threshold, so
the persistence/export run correctly applied no tempo or key change.

The playable browser capture and its measured JSON report are in
`generated-artifacts/waveyard-real-world-acceptance/full-vocal-phrase-snap-live-restored/`;
the real PostgreSQL export remains in ignored test storage. The live browser
session uses fixture-backed API state, while the separate export test uses the
real database and production session, Studio, and export services.

**Limit:** This proves one acoustic voiced-run snap, one cross-tempo vocal swap
with a concurrent drum donor, role-specific restore, and a
detector-derived cue surviving a real database/Studio/export path. It does not
prove lyric/word alignment, verse/chorus recognition, human-rated sound quality,
arbitrary-pair mashup quality, or that the drum donor independently chose the
tempo. The measured voiced-run start is coarse audio evidence, not a certified
lyric boundary.

## Current full-length real-stem replay — 2026-11-19

Reran the existing September-host / Another One Bites the Dust drum-swap
acceptance against the exact four-stem WAVs in
`generated-artifacts/waveyard-real-world-acceptance/`, using the current
`agent-a-waveyard-donor-stem-integrity` checkout at `13838b89`. This exercises
the production `SessionExperience` browser audio graph in Chromium 155; its
session API is fixture-backed, so it is playback/live-control evidence, not a
database or saved-project acceptance run.

**Passed on the real audio:** the donor drums were transformed to the measured
0.872342 tempo ratio while the host vocals, bass, and other stem continued at
the same rate. The host's checksum-pinned 19.2–20.05 second drum break remained
audible as a break: donor RMS was at most 0.00000651 during the sampled quiet
interval, then recovered to 0.00679 after the host drum activity returned.
The warmed replacement became audible 649 ms after selection; the tempo-matched
buffer had already taken 4.68 seconds to prepare and was reused. Restoring the
host returned all four channels to 1× playback and aligned their media clocks
within 25 microseconds in this run.

The exact browser capture and its measured report are preserved in
`generated-artifacts/waveyard-real-world-acceptance/waveyard-current-13838b89-live-replay/`.
The swap capture is stereo Opus/WebM and can be auditioned directly.

**Limits:** this is one real pair, one drum role, one Linux Chromium run, and an
objective playback-control check. It does not establish human-rated quality,
vocal placement, semantic section recognition, database save/reopen/export, or
reliability across arbitrary song pairs. The test script exited 0 with
`PASS: real separated audio played and live-swapped through Waveyard SessionExperience`;
no audio was regenerated or re-separated.

## Latest increment: low-confidence section timing can use verified drums

Waveyard's persisted section worker now keeps a trusted full-mix beat grid, but
when that grid is missing or below 0.5 confidence it can fall back to the
isolated drum grid from the exact latest completed separation. The fallback
requires the current drum-analysis engine/version and matching source and drum
stem checksums, plus validated BPM, confidence, grid intervals, and duration.
The selected grid is used consistently for stem activity profiles, structural
boundaries, breakdown/form evidence, and passage fingerprints. The section
engine version is now 1.17.0 so old results are not mistaken for this behavior.

Persisted PGlite worker tests prove the worker stores source-time boundaries on
the selected drum grid when the source grid is weak, retains a trusted source
grid, and ignores a drum analysis tied to a stale source checksum. The code
does not substitute drum timing merely because it is available.

I also reran the current low-level whole-track form function against the exact
existing September/Queen sources and their checksum-matched vocal stems, using
the owner's provisional section notes only as a single-listener reference:

* On **September**, raw verse/chorus predictions from the full-mix grid scored
  84.0% exact-time accuracy over manually labelled verse/chorus time, with
  58.6% coverage; verse/chorus F1 was 0.840/0.789. Using the archived isolated
  drum grid scored 82.8% accuracy and 56.0% coverage; F1 was 0.846/0.802.
  The small differences do not establish that either grid is generally better.
* On **Another One Bites the Dust**, the current full-mix grid had 0 confidence;
  the exact separated drum grid measured 109.957 BPM, 0.737 tempo confidence,
  and 0.740 beat confidence. The form function still produced zero
  verse/chorus labels with either grid. The missing evidence is semantic
  recurrence/phrase structure, not just a better beat clock.

Those percentages are a raw form-function experiment, not an end-to-end
persisted-route result or independent annotation study. They differ from the
older 1.16 persisted-capture metrics below and must not be presented as
acceptance accuracy. No music files were regenerated or re-separated.

**Verification:** 13 focused section-grid and persisted-worker tests pass;
workspace typechecks pass. This increment improves the timing evidence
available to section analysis; it does not prove verse/chorus recognition,
live-swap adaptation, or listenable mashup quality.

## Latest increment: uncertain vocal fits stay audition-only

The live picker now keeps a useful manual path when rolling vocal timing evidence
exists but the music-fit gates fail. It can show a few checksum-bound local
timing leads only when rhythm evidence is measurable, rhythm similarity is at
least 0.30, and current-tempo window duration similarity is at least 0.80.
Each lead states which verified-match checks failed. These entries are never
eligible for automatic entry selection or persisted automatic alignment, and the
picker explicitly says no automatic pitch correction is applied. Strict
rhythm/harmony/duration matches remain the only automatic candidates.

Replayed the exact pinned full-length September/Queen sources and their existing
separated vocal WAVs with current rolling-window fingerprints. The tracks yielded
34/25 detected sections, 33/25 rolling-evidence sections, and 36/40 vocal
activity intervals. At a manually matched tempo ratio of about 0.872, tested
playheads produced no verified automatic match; some produced audition-only
leads, with measured duration alignment but weak rhythm and harmony fit. Other
playheads had no candidate because section evidence was insufficient. This is
not proof of a good mashup, semantic verse/chorus recognition, or better audio.

The private named-section editor remains in Studio; its user labels are not yet
used to rank live-swap candidates. That is still an integration gap. Continue to
keep human-marked labels separate from algorithm confidence.

**Verification:** 74 focused session-logic tests pass, including a low-harmony
vocal pairing that remains manually auditionable but is rejected by automatic
selection and persisted alignment. The pinned real-audio replay produced only
honestly labeled fallback leads and no automatic match. Workspace typechecks
pass. No audio was regenerated or re-separated.

## Previous increment: vocal swaps compare phrase duration and rests

Session analysis now preserves the complete checksum-verified vocal activity
and pitch-continuity intervals, including their end times; previously the live
payload retained only each interval's start. Vocal donor candidates compare
confidence-weighted voiced-run coverage after tempo mapping. Entry/onset timing
still ranks first, and interval duration/rest overlap is a secondary vocal
signal (or a fallback when paired onset evidence is unavailable). Other stem
roles keep their existing ranking.

For a later live swap, the recipient-side vocal evidence is taken from the
currently audible donor and mapped from its saved entry point, swap position,
and current tempo transform onto the session clock. Before that saved swap
position, the original vocal remains the evidence; after it, the replaced
original vocal is excluded. If the donor timing map is missing, the planner
falls back to music-window evidence instead of pretending the old vocal is
still audible.

This measures vocal occupancy and rests, not transcript words, semantic
phrasing, or whether a mashup sounds good. The comparison uses source-bounded
persisted interval data and returns no preference when those intervals are
missing or below the confidence threshold.

**Verification:** 73 focused session-logic tests pass, including switching
recipient evidence at a saved vocal swap position, donor-entry projection onto
the session clock, and a case where
two candidates have identical vocal phrase starts but only one preserves the
recipient's voiced durations and rests. The database-backed session service
test verifies interval ends survive the persisted route and out-of-range rows
are rejected (54 passed, 6 environment-gated tests skipped). Workspace
typechecks pass. This does not establish improved real-song or listener-rated
mashup quality.

## Previous increment: private, editable vocal-section fallback

Studio now lets the user listen to a separated vocal stem and mark named source
ranges (intro, verse, pre-chorus, chorus, bridge, breakdown, outro, or custom),
even when automated section analysis is absent. Markers are saved inside the
selected private remix session, not mixed into detected section records or
browser-only transcript storage. Each set is bound to the source and stem
checksums and has an optimistic revision, so stale audio and conflicting edits
from another device cannot be silently accepted. Audio bytes and transcript
text are not copied into the marker record.

The existing “Find where this fits” planner now accepts a current user-marked
vocal range without requiring detector-generated sections. It still evaluates
the available beat grid, tempo, key, phrase evidence, target arrangement window,
and range duration; a human “chorus” label is not represented as detector
confidence or a compatibility guarantee. Accepting a recommendation creates an
ordinary arrangement clip, which can be moved or edited. Reopening the same
private session reloads the markers; returning to the app refreshes them, and a
stale revision requires an explicit reload before overwriting another device's
changes.

The manual path is deliberately retained after automatic section recognition
improves. It is a practical authoring fallback, not proof that automatic
verse/chorus recognition or arbitrary-song mix quality is solved.

**Verification:** the development database accepted the additive marker-set
table. The database-backed API acceptance test saved and reopened a vocal
range, found a placement despite there being no detected source sections,
created a normal editable clip, rejected an outdated checksum without
confirmation, and accepted an explicitly rechecked range. Focused placement and
marker-validation tests pass; API and web-app typechecks pass.

## Previous increment: full live-donor preparation, entry, and rest-response verification

The existing full-length September/Queen browser fixture now proves several
connected live-swap behaviors on Linux Chromium 155, using the checksum-verified
separated WAVs already in the acceptance artifacts:

* Queen's measured isolated-drum tempo (109.957 BPM) drives the actual shared
  playback rate at `0.872342` across the remaining September stems and donor.
* Hover warming and live replacement now use the same canonical donor asset URL
  and tempo key. The regression test checks the timing event for the selected
  donor asset and confirms its tempo-matched buffer was reused, instead of
  accidentally reading a concurrent drum timing event.
* Once preparation has finished, the donor drum and vocal layers become
  audible in about 0.7–1.3 seconds after application in this run. The
  pitch-preserving tempo match itself still costs roughly 9.5–11 seconds, so
  this is evidence that warming hides that work when completed—not a claim
  that an unwarmed swap is instant.
* The real low-drum passage at 19.2–20.05 seconds was evaluated from audio
  entering and leaving the donor's activity gate. Post-gate donor RMS fell
  below 8% of pre-gate RMS across multiple samples in the break, then recovered
  when source activity resumed.
  This fixes an AudioParam-state bug: `.value` can remain at its intrinsic
  value while automation is running, so the gate now tracks its commanded
  target rather than using `.value` as the state.
* The staged vocal path snapped to an actual measured donor vocal phrase,
  persisted its precise timestamp, and the browser's transformed donor buffer
  began within 81 ms of that timestamp after applying the tempo ratio.

**Verification:** web-app typecheck passes; 201 focused session-logic and
live-stem tests pass. The real browser runner passes both the isolated-drum
tempo/rest/restore case and the manual voiced-phrase case. This confirms
playback plumbing and timing for this particular real pair; it is not a
subjective listening-quality or stem-separation result.

**Still unproven:** automatic verse/chorus/bridge recognition, reliable
automatic entry selection, clean separation, harmonic/key adaptation, and
listenable quality across arbitrary song pairs. The vocal test uses a human-
reviewable manual phrase snap when no confident automatic match is available.
Do not call Waveyard's mashup quality or musical understanding complete.

## Current whole-track form result: the real evidence still does not separate roles

The current `1.16.0` section/form calculations were replayed against the exact
checksum-pinned September and Queen recordings and all eight existing separated
stems. This was a local full-track signal replay, not a database-publication
test. The provisional one-listener labels in
`scripts/fixtures/waveyard-ground-truth/owner-form-notes-v1.json` were used only
as an approximate comparison:

* **September:** exact-overlap verse/chorus accuracy was **36.4%** over the
  listener-labelled verse/chorus time, with **28.4% claimed coverage**.
  Verse precision/recall were 0.614/0.346; chorus precision/recall were
  0.846/0.383. No timestamp tolerance is applied, so these numbers are not
  calibrated accuracy.
* **Another One Bites the Dust:** **zero** verse/chorus predictions, against
  88 seconds of owner-labelled verse/chorus. This is a real miss, not a pass.
* Queen's mixed-source beat grid has confidence **0.000**, while the exact
  checksum-current drum stem yields **109.957 BPM / 0.744 beat confidence**;
  the BPM estimates agree. A local experiment using the drum grid in the
  current form pass still returned no Queen form hypothesis. Better beat-grid
  selection alone therefore does not solve this classification failure.
* In the Queen windows nearest the listener's annotations, the repeated chorus
  pair scored **0.644** and a repeated verse pair scored **0.627**. Their
  backing-chroma similarities were both about **0.99**, while vocal-chroma
  similarity was only 0.425 versus 0.372 and beat-relative vocal timing was
  0.751 versus 0.831. The current recurrence threshold is 0.78 with a 0.05
  competitor margin, so abstention is correct: available signals do not
  reliably distinguish the chorus from the verse.

The local on-device transcript already finds repeated lyric phrases as
time-stamped hook evidence, but that transcript remains in browser storage and
annotated timing notes; the backend section worker does not consume it. This is
the clearest missing evidence connection to investigate. Keep lyric repeats
source/stem-checksum-bound and explicitly provisional; recurrence alone must
not assert “chorus,” especially when a hook also returns in a bridge or outro.
Do not relax the similarity threshold to force a label. The next useful
increment is to connect local repeated-phrase evidence to an inspectable,
privacy-preserving passage/entry recommendation, then validate on the same
full-track references and actual downstream mix—not to declare section
accuracy from a synthetic test.

## Reference-prompt review and manual vocal-section fallback

The ten supplied engineering prompts are guidance, not a drop-in design. Their
most important correction is the **host-relative contract**:

* An **in-place stem swap** keeps the host playing. Only the selected stem is
  replaced; its source entry, beat phase, phrase shape, harmony, and audibility
  must fit the host's retained stems. A two-song transition or crossfade is a
  different operation and must not be used as evidence that in-place swapping
  works.
* A **full-length mashup/arrangement** may recompose multiple layers over the
  whole timeline. It shares source analyses and render-verification evidence
  with live swapping, but it is not constrained to keep three host stems
  untouched. Both are required product paths.
* BPM equality is not enough: the source must be mapped onto the host's actual
  beat/downbeat phase, and drums must be judged by groove/rest-pattern
  compatibility, not tempo alone. For vocals, retain pickup timing and
  phrase-boundary evidence; blindly snapping the first audible syllable to a
  downbeat can damage the performance.
* Assess the incoming layer against the **host's retained arrangement**:
  local harmonic movement, expected vocal gaps/activity, masking by the
  un-replaced stems, and splice quality can all make a numerically aligned swap
  sound wrong. Use transformed audio—not just a planned semitone value—to
  verify harmonic adaptation.
* Keep the pipeline split: perform separation and expensive evidence analysis
  ahead of playback; the live audio path schedules prepared material and
  applies bounded gain/transport changes. Verify rendered output with
  deterministic defect checks, musical-fit evidence, and listening—not just
  successful API calls.
* Keep manual controls in the product. The user can identify a source phrase,
  reject a proposed cue, and later move or edit an accepted result.

The attached prompts also prescribe particular libraries, exact BPM/key
thresholds, fixed 20/20 calibration counts, CLAP/Audiobox gates, and blanket
pair rejection. None of those numbers or model scores is validated for this
repo's audio and acceptance set, and blanket rejection conflicts with the
goal of transforming difficult pairs into usable arrangements. Do not adopt
them unchanged. Calibrate any future threshold on labeled real renders and
retain human listening; general audio-language similarity cannot certify that
a specific vocal fits a specific groove or chord progression.

Do **not** copy the prompts' assumed Demucs/librosa stack, exact-key hard gate,
absolute vocal-energy threshold, fixed BPM/stretch limits, “next downbeat”
trigger rule, raw-audio cross-correlation recipe, or hand-picked perceptual
scores. Those defaults are not validated for Waveyard's current analysis,
transforms, live timing, or arbitrary-pair adaptation. In particular, exact
key matching as a rejection gate conflicts with Waveyard's goal of trying
bounded transformations; a quality model must not replace listening.

The manual vocal-section fallback is now implemented as described above. It
provides source-relative human boundaries and sends a selected range through
the existing meeting-point planner; accepted recommendations use the normal
editable-clip path. It is **not yet proof** that the planner checks the host's
per-bar vocal-slot shape, protects every pickup, compares local chord
trajectories, measures masking against every retained stem, or verifies a
rendered swap. Keep human markers separate from generated structure: a manual
label provides a trusted source range and role note, not proof of target
compatibility.

The selected storage model is private-session sync; only marker IDs, labels,
source times, revision, and checksum provenance are stored, never audio bytes
or transcript text. This is existing session-backend persistence, not a new
direct-device QR or end-to-end-encrypted transport.

### Requirements carried forward from the attached prompts

The next implementation should connect the existing evidence to the music
operation, rather than add disconnected labels or a generic transition scorer:

1. In a real host session, compare a user-marked (or later automatically found)
   vocal range with host beats/downbeats, phrase gaps, retained vocal-slot
   activity, local harmonic evidence, and audibility. Preserve the source
   pickup; propose cue alternatives and state which evidence supports each.
2. For drum changes, compare beat-relative kick/snare/onset patterns and
   deliberate rests, not just BPM/phase. A compatible phase can still place
   continuous donor drums over a host breakdown.
3. For bass and melodic layers, compare their timing and pitch/chord evidence
   to the other active host stems. If an adaptation is applied, reanalyze the
   transformed result; do not report the requested transform as proof it
   worked.
4. Render the actual swap or arrangement, check splice/clipping/silence and
   the musical evidence that motivated it, then audition the result. Any
   perceptual model or numeric gate must be calibrated against human-labeled
   Waveyard results and reported as a measurement, not truth.
5. Carry the exact selected range and transformations through preview,
   acceptance, later edits, save/reopen, and export. If evidence is incomplete,
   keep the manual/editable route available and explain the limitation rather
   than silently claiming a validated match.

## Previous increment: faster full-length matching and exact drum-analysis lineage

The offline WSOLA search now checks a decimated coarse grid, then refines the
winning overlap to sample-level resolution. On the existing 222.67-second
Another One Bites the Dust vocal WAV at 48 kHz and the measured 0.872342 tempo
ratio, three alternating warmed runs had medians of 6,878 ms before and 6,319
ms after (8.1% faster); an initial single run showed a larger, non-repeatable
gain. Output frame counts matched and sampled checks found no non-finite
audio. Treat this as a modest CPU improvement, not a stable latency guarantee
or listening-quality claim. The existing pitch, transient, timing-map and
determinism tests still pass.

Isolated-drum tempo evidence is now used only when its `stemAssetId` matches
the exact currently selected drum asset. Replacing a drum file can no longer
leave its predecessor's timing in control of the session. The live timing
event also reports the actual applied beat offset, and the browser runner can
seed an already-swapped drum layer before checking a later donor.

Local rhythm/chroma windows are still gated by adequate confidence in both the
active recipient section and each donor section. A weak boundary must not be
overridden by a strong-looking local fingerprint; the next acceptance run
needs correctly persisted current-version sections and vocal timing evidence,
not a relaxed confidence threshold.

**Earlier browser result and remaining blocker:** that earlier full-length
September/Queen fixture applied the Queen drum master at rate `0.872342` and
reported a `0s` donor beat offset. In that same run, the follow-up Queen vocal
choice was staged, not applied: the fixture has no source-verified vocal-entry
match at the playhead, so the UI correctly kept the current vocal rather than
guessing. Its simplified manifest also omits full section and vocal-onset
evidence. This does not prove the songs cannot be matched; it means this
fixture cannot yet prove an automatic vocal entry. Do not report a successful
drum-then-vocal mashup or verse/chorus recognition from this run.

**Verification:** 66 session-logic tests, 133 live-stem tests, 14 elastic-audio
tests, and full workspace typecheck pass. The real browser check validates the
active drum clock, but vocal-entry selection remains an explicit acceptance
gap; real-world timing does not establish a listenable or semantically aligned
mix.

## New live adaptation model: active rhythm clock and donor lineage

Live swaps now distinguish the **restore source** from the **currently audible
same-role comparison source**. Migration `0031_live_swap_groove_anchor.sql`
persists the exact previous donor track and stem as the next groove anchor,
while `fromTrackId` / `fromStemAssetId` remain pinned to the original session
stem for restore and Studio handoff. A guarded rollback carries the prior
anchor forward; a missing or mismatched anchor is not silently substituted.
Legacy rows without an anchor continue to use their original source.

When a verified, separated drum donor becomes the tempo master, its measured
beat grid is projected into the shared pre-master clock using the same
stretch ratio applied to the donor audio. Live entry and section matching for
other donors now use that active clock, rather than stale beat zero from the
untouched receiving track. If the drum tempo comes from an isolated grid with
no matching structural evidence, the clock is used for beat placement only;
Waveyard does not combine it with section fingerprints from a different grid.
Same-role groove corrections remain bounded and separate from this shared
clock, so bass/vocal phrasing is not quantized to unlike drum attacks.

**Verification:** `session-logic.test.ts` passes 66 tests, including projection
of active drum beats/sections and refusal of invalid grids. The persisted
session-swap integration path passes its four relevant database tests,
including migration 0031, repeated same-role replacement, original-source
preservation and guarded rollback. `pnpm run typecheck` passes for libraries,
API, web app and scripts.

**Limit at that earlier checkpoint:** the result was timing-decision and
persistence evidence, not proof of subjective mix quality. A later browser
run now also exercises a manually phrase-snapped vocal donor after the drum
master change; it still does not prove automatic section or entry recognition
or a listenable mashup.

## Earlier real-browser check: tempo and recipient drum breaks adapt together

The full-length separated September and Another One Bites the Dust stems now
complete a real browser live-drum swap and restore in Waveyard's `SessionExperience`
on Linux Chromium 155. The acceptance runner now measures the outgoing media
input gate—the gain that the swap actually ramps down—instead of mistakenly
reading the downstream channel fader.

Waveyard's production DSP analyzer measured the exact separated drum WAVs:
September 126.048 BPM (confidence 0.891; beat confidence 0.929) and Queen
109.957 BPM (0.737; 0.740). Their source assets and drum files are paired by
the checksums in the local run manifest. In the browser, selecting Queen drums
applied the measured 0.872342 tempo ratio to all four original September stems
and the donor layer. The original drum input gate reached 0, the donor reached
gain 1, and the other three original input gates stayed at 1. The test then
restored the September drum layer, returned all four original playback rates
to 1, and kept the clocks aligned.

This is stronger than checking the UI setting: a 20-second segment of the
recorded, swapped browser output was re-analyzed by the same DSP and measured
at 109.957 BPM (confidence 0.552; beat confidence 0.754; about 20 seconds).
The source mix is 126.048 BPM, so the rendered segment follows the donor tempo.

The same real September drum WAV has an internal 0.85-second low-energy break
at 19.20–20.05s. A live recipient-activity gate now follows that break when
replacement drums are installed: it waits 450ms to avoid muting short gaps,
then ducks the donor. The browser acceptance test measured donor gain 0.004
inside the break and 1.0 after the September drums resumed. A full-song scan at
an absolute -42 dBFS threshold found two shorter 0.40s quiet gaps that remain
below the 450ms hold and therefore do not trigger the gate.

**Swap preparation:** In the latest r5 browser trace, the 39,279,560-byte donor
took about 933 ms to download, 1,720 ms to decode, and 10,324 ms to tempo-match;
selection-to-audible measured about 1,056 ms. An earlier run measured 347 ms,
so these captures do not establish a stable warm or cold latency. Treat the
quick-switch result as variable until repeated controlled measurements explain
the difference.

**Evidence:** `scripts/waveyard-live-stems.mjs --mashup-evaluation-only` with
the local ignored manifest
`generated-artifacts/waveyard-real-world-acceptance/full-song-live-manifest-tempo-r5.json`.
The latest 38.60-second browser render and its 20-second measured slice are in
`generated-artifacts/waveyard-real-world-acceptance/full-song-live-captures-rerun-f6c20be-tempo-r5/`.
Generated audio and analysis are local-only and not committed.

**Limit:** The session API is fixture-backed. This proves one cross-tempo live
drum swap, one sustained-break response and restored transport using these
real stems. The 450ms gate is not yet validated across genres or different drum
separation levels; it reacts during a detected break rather than predicting
one. This does not prove subjective mix quality, vocal/section selection,
saved-session reopening, Studio export equivalence, Windows or mobile playback,
or reliable mashups for arbitrary songs.

## Latest structural evidence: sustained stem texture changes

The local section engine now measures each current-checksum-matched stem on the
persisted beat grid using three distinct signals: per-bar RMS, normalized energy
shares across four broad frequency bands, and sampled positive spectral flux.
A boundary event is retained only when the new texture persists across two bars
and differs from the two-bar context before it. Flux is a sampled change
measure, not a beat count. The four band shares are not instrument recognition
or note transcription.

These role-neutral events can add a structural boundary and are persisted in
each passage fingerprint with separated-stem provenance. The compatibility
report displays their measured type and magnitude as context only: they do not
gate eligibility or claim that two stems fit. Fingerprints now use engine
version `2.3.0`, and the local section engine is `1.16.0`; earlier persisted
section analyses must be rerun to populate the new evidence.
Nearby events remain in their passage evidence, but a two-bar spacing guard
prevents a cluster of changes from splitting one musical passage into
one-bar fragments.

Requested donor drums also keep a structured outcome when no full hybrid can be
built: the highest-ranked evaluated section pair carries its `retain`, `reject`
or `unavailable` result and its section IDs into the remix report. If no pair
was evaluated, the result remains unavailable. This prevents a failed pairing
from hiding an actual drum comparison or inventing a song-wide decision from
one measurement.

The earlier conservative `breakdown-candidate` remains separate. It requires
an eight-bar context, sustained vocal activity, audible drums, and an at-least
8 dB reduction in bass or other accompaniment relative to both neighboring
contexts. It is presented as a *possible* vocal/percussion-led breakdown, not
a semantic verdict. A texture event cannot promote it to a confirmed
breakdown, verse or chorus.

**Existing real-stem probe:** the generated Queen separation plus the saved
production beat grid produced one `breakdown-candidate` at 139.2–158.8 seconds,
supported by a 22.1 dB drop in the `other` stem while vocal activity and drums
remained. The owner's approximate breakdown annotation is 144–162 seconds, so
the candidate begins about 4.8 seconds early and ends about 3.2 seconds early.
This is an arrangement-drop signal, not demonstrated section-boundary accuracy.

September's existing real stems and saved production beat grid now produce
sustained role-neutral changes near the owner's annotated 140–172 second
breakdown: a bass spectral-shape event at 139.10s (distance 0.184), then vocal
events at 146.72s (0.294) and 150.52s (0.371), an `other` event at 156.24s
(0.203), another bass event at 161.95s (0.229), and a drum event at 165.76s
(0.182). An earlier `other` texture change at 133.39s and level rise at 135.29s
also precede it. This is the signal the previous whole-stem RMS detector could
not expose. It supports that the annotated interval contains multi-stem
arrangement changes, but **does not identify the interval as a breakdown, prove
the exact 140s boundary, or establish verse/chorus accuracy**. There are 27
role-neutral events across this 215-second track, so reviewers still need to
judge whether their density and timing are musically useful; these thresholds
are not corpus-calibrated.

The probe used the exact existing WAVs and saved beat grid in
`generated-artifacts/waveyard-real-world-acceptance/`; no audio was regenerated
or modified. For comparison, mean role levels across 132–140s → 140–172s →
172–180s are vocals −21.3 → −23.2 → −22.4 dBFS, drums −26.3 → −26.2 → −26.7
dBFS, bass −47.7 → −45.0 → −45.3 dBFS, and other −30.1 → −28.9 → −31.0 dBFS.
The annotated span still has no large whole-stem accompaniment dropout; the
additional detected changes are spectral shape, not proof of a semantic role.

Synthetic tests cover unchanged-loudness spectral shifts, persistent sampled
flux changes, rejection of one-bar fills, parser bounds, and a PGlite worker run
that stores all four source-matched profiles. Existing breakdown tests still
guard against semantic overclaiming. These checks and the one real-track probe
do not establish general section accuracy or listener quality. The local
generated WAVs remain ignored and are neither regenerated nor committed.

## Branch reconciliation snapshot — 2026-11-18

The active product branch remains `agent-a-waveyard-donor-stem-integrity`;
neither `main` nor another agent's branch was checked out or reset. Check the
current Git status before pushing or continuing, since Replit may add local
configuration commits independently of code changes.

* `origin/v0/stem-mixer-channel-strips`: its focused channel-strip UI commit was
  integrated as `509cd57a`. The branch's later session-analysis/null-confidence
  changes were not copied because the current code already resolves current
  session analysis and null-safely gates confidence. Targeted browser and
  session-logic checks passed after the UI integration.
* `origin/jules-2321982355158174303-7f554415`: its older donor-role interface is
  superseded by the current Mashup Studio's per-stem retain/replace/layer
  decisions, donor-asset resolution and persistence. Current mashup route tests
  cover saved compositions and reopening/export paths; the old UI patch was not
  cherry-picked.
* `origin/product/converter-waveyard-flow`: its old `src/` implementation is
  not a safe code transplant, but its real conversion→ZIP→player→session
  reopen→Studio export acceptance scenario remains a useful standard. The
  current architecture has conversion UI/routes and engine tests, but no
  equivalent single current-route acceptance run was found during the first
  review. The current service integration now chains FLAC conversion, library
  visibility, exact ZIP bytes/checksum, persisted session reopen, Studio
  handoff, export-worker render and downloadable WAV. Its one-second generated
  WAV uses the explicit `passthrough-unseparated` full-source bridge after a
  fixture failed-separation row; it proves workflow continuity and provenance,
  not exact waveform parity, real separation or musical quality. The separate
  real September/Queen acceptance remains the evidence for separated-stem
  Studio export.
* `origin/arena/ed2f88f7-arena-os-canonical`: not integrated. Its experimental
  changes lower section-confidence gates and broaden tempo/section heuristics
  without stronger evidence. They would weaken current fail-closed behavior.
* `origin/v0/full-length-mashup-fallback`, `origin/v0/independent-waveyard-eval`,
  `origin/arena/840f2d22-arena-os-canonical`, `origin/arena/669984d8-arena-os-canonical`,
  and `agent-b-waveyard-donor-stem-tests` are already reachable in the current
  branch; their full-length fallback, evaluation, Studio, and donor-integrity
  work is not missing from this line.
* The October memory-ownership experiment remains on its benchmark branch.
  Its own design says no performance win is established without a complete
  controlled 45-cell comparison. The current app instead has bounded streaming
  preview and memory-budget tests; do not transplant the experiment wholesale.
* Several older local-only `subrepl-*` refs and `replit-agent` are still present
  in this workspace; their tip commits are not reachable from any fetched
  GitHub ref. The Waveyard
  recovery, retry, worker isolation, upload-idempotency and session-handoff
  commits inspected there are represented by newer current implementations
  and regression coverage (including `worker-local/separation.test.ts`,
  `library/service.test.ts`, `scripts/waveyard-live-stems.mjs`, and
  `scripts/waveyard-automation-persistence.test.ts`). The refs were not deleted
  or merged as stale snapshots. Their original commit identities are not
  individually pushed; the corresponding current product behavior is.

This is a prioritised reconciliation, not a claim that every historical commit
across all 89 local/remote refs has been reviewed line by line. Large legacy
`src/`-layout branches still require a path-by-path comparison before any
remaining code is considered for import. The only workspace edit outside the
committed branch is an uncommitted `.replit` Python-module addition; it was not
made as part of this work and remains untouched for its owner to review.

## Latest increment: live vocal candidates include paired phrase-timing evidence

Live vocal-entry candidates now compare checksum-current vocal phrase starts
from the recipient and donor inside each candidate's measured rolling window.
Donor phrase starts are mapped into recipient time using the selected stretch
ratio and matched one-to-one within one quarter of the shorter local beat. The
matcher uses ordered one-to-one matching so nearby events cannot consume the
same recipient phrase or hide a valid second match. If paired phrase evidence
is unavailable, paired vocal-activity starts can supply the same timing check;
if neither track has enough evidence, the timing score stays unavailable.

This evidence refines candidate ordering alongside—not instead of—the existing
rhythm, harmony and duration checks. The current 20% score contribution is an
initial ranking heuristic, not a demonstrated mix-quality improvement. The
picker exposes the evidence basis, agreement and matched/event counts so the
ranking can be inspected rather than presented as semantic understanding.

**Verification:** All 64 session-logic tests passed, including a cross-tempo
case that requires two distinct close-onset matches, paired activity fallback,
and honest unavailability when vocal evidence is absent. ArenaForge and
shared-library typechecks passed. These are synthetic logic checks; they do not
establish whole-song section accuracy, real-song candidate quality, or audible
improvement. No real-song swap was auditioned.

**Still open:** Evaluate whether this ranking improves actual live vocal swaps
on the existing real-song set. Keep phrase alignment separate from verse/chorus
recognition and do not claim a listenable mashup from candidate scores alone.

## Previous increment: library vocal donors load full comparison evidence on demand

The vocal entry comparison no longer stops at the lightweight library summary.
When a user compares a library donor, the existing owner-checked track detail
route can return its current `sessionTrackAnalysis`: checksum-current full-track
sections and rolling fingerprints plus isolated-vocal activity and
pitch-continuity phrase starts. The default detail response stays small, and
evidence is fetched only for the donor being compared. Selecting a donor without
a qualifying automatic window still leaves the current swap untouched and
offers manual timing plus snaps to that donor's measured activity, voiced-phrase
candidate, or section-boundary evidence.

Automatic comparison windows and manual/snap entry controls are bounded by the
actual separated vocal stem duration, not just the source track duration. If
that duration cannot be verified, automatic entries are withheld; the preview's
decoded duration can further tighten the manual range.

One-tap vocal donor selection now applies the highest-ranked still-valid
measured entry candidate and persists its projected donor offset. It no longer
merely checks that a match exists and then starts the donor at zero. If the
candidate becomes stale while analysis is loading, it is rejected and the
compare/manual path remains available.

Load failures are distinguished from a genuine no-match result. These comparisons
remain signal-evidence matches, not lyric transcription or proof of verse/chorus
meaning; phrase starts may omit unvoiced consonants and section labels can be
provisional.

When automatic matching has no result, a manually selected or snapped donor
start can now be auditioned for a bounded interval at the chosen tempo ratio.
The preview requires the mix to be paused and is explicitly donor-only; it is
not presented as a finished mashup. Refreshing or pausing for comparison keeps
the user's manually selected donor time instead of resetting it.

**Verification:** The PostgreSQL-backed library-route test passed and confirmed
that ordinary track detail remains small while explicit evidence requests return
the persisted analysis envelope. The full persisted Waveyard service suite passed
54 tests (6 real-worker/real-audio cases skipped); its session-swap test confirms
the selected donor offset survives the session response and Studio handoff.
Library, API-server, and Arena UI typechecks passed, and all 63 session-logic
tests passed, including direct selection of the highest-ranked valid measured
window and rejection after a tempo change. No real-song candidate was auditioned.

**Still open:** Whole-track evidence does not guarantee a useful vocal phrase,
semantic section correctness, or listenable mix. Real-song vocal entry,
re-opened-state, and audible output still require evaluation.

## Previous increment: live swaps use exact same-role stem timing evidence

Listening-session swap payloads now expose a bounded groove-phase correction for
drum/percussion and bass replacements only when both exact stem assets have
completed, checksum-current, version-matched onset analyses. The comparison is
same-role only; unrelated attacks cannot authorize a move. The correction is
limited to 8–35 ms and requires confident evidence across at least eight beats
with transformed pulse agreement. It is used only as a fallback after an
explicit donor start and trusted section/phrase alignment; manual tempo overrides
also disable it. The live status shows the actual signed correction when used.
Missing, stale, weak, unsupported, or mismatched evidence leaves the existing
beat fallback unchanged.

**Verification:** Session logic passed 63 tests. The real PostgreSQL Waveyard
service suite passed 54 tests with 6 environment-gated tests skipped, including
a persisted session swap that applied a measured −20 ms same-role drum correction
and rejected it after donor-stem checksum staleness. Arena UI and API-server
typechecks passed. This acceptance fixture is synthetic and proves route,
provenance, and offset behavior—not real-song timing or listening quality. No
browser session or real-song live swap was auditioned.

**Still open:** Persisted transient evidence currently covers drum/percussion and
bass; vocals continue to use their separate phrase/activity evidence, and melodic
layers do not yet get this live transient correction. Real-song correctness and
whether the bounded phase nudge audibly improves a mashup remain unverified.

## Latest increment: rejected an unproven form-analysis weighting

The isolated-accompaniment recurrence experiment was compared on full-length
September and Another One Bites the Dust using their existing separated stems,
vocal activity/phrase evidence, and source beat grids. It did not support keeping
the proposed 12% confidence contribution:

| Track | Without experimental weighting | With experimental weighting |
|---|---|---|
| September | verse 17.845–50.805s; chorus 50.805–79.343s; verse 79.343–126.990s; chorus 126.990–142.176s | verse 15.975–50.805s; chorus 50.805–77.439s; verse 77.439–126.990s; chorus 126.990–142.176s |
| Another One Bites the Dust | no inferred form | no inferred form |

The September change moved the first predicted entry farther from the owner's
approximate first-verse start (~20s); it did not recover the later chorus,
breakdown or outro. The Queen track still abstained. These single-listener
comparisons are diagnostic, not an accuracy benchmark, but they show no consistent
real-song improvement. The weighting has therefore been removed rather than
preserved on the strength of a synthetic test. Section engine `1.14.0` marks
results produced by the rejected `1.13.0` experiment stale so they cannot be
mistaken for current decisions.

**Verification:** 18 focused Node tests passed, including persisted section
analysis and stale-provenance checks. `pnpm run typecheck:libs` and the API
server typecheck passed. No audio was regenerated or re-separated.

There is also a provenance caveat in older generated `form-provisional-v112`
evidence: its vocal profile is from Another One Bites the Dust while the bed
profile is from September. It is a cross-song comparison, not two independent
same-track form evaluations, and must not be cited as proving either track's
verse/chorus accuracy.

**Research implication:** Librosa's recurrence matrix uses temporally separated
nearest-neighbor feature similarity, and its recurrence-to-lag view highlights
repeated patterns. That is a useful basis for investigating full-track
self-similarity, but not evidence that activity recurrence means “chorus.” See
[`librosa.segment`](https://github.com/librosa/librosa/blob/main/librosa/segment.py).
WhisperX distinguishes rough ASR segment timing from forced word alignment.
Waveyard's transcript utilities consume already-timed text; they do not produce
transcripts, word timestamps, or lyric evidence for mix selection. See
[`WhisperX`](https://github.com/m-bain/whisperX).

**Still open:** Full-track form detection is partial for September and unavailable
for Another One Bites the Dust. Later verse/chorus boundaries, the user's
breakdown/outro distinction, actual lyric/word timing, and independently
annotated accuracy remain unproven. The next production improvement needs a
signal that resolves this observed failure (for example, trustworthy lyric
phrase recurrence or a validated full-track self-similarity representation),
not another hand-picked confidence weight.

## Previous increment: hybrid matching uses evidence from the stems it keeps

Hybrid passage matching previously used the donor's full-mix chroma as a hard
gate, even though the hybrid discards those donor instruments. Vocal passages
now use checksum-current isolated vocal notes against the retained bed's chord
timeline when available. This replaces, rather than supplements, the discarded
source-mix chroma decision. A measured sustained clash refuses that passage;
a measured fit only makes it an audition candidate, not a quality claim.

For drums, source-mix chroma is context only: the donor harmony is not retained.
The planner still requires trusted tempo and complete-bar section alignment, but
drum section pairing now uses checksum-current isolated attacks evaluated on
the two saved beat grids; whole-mix rhythm and phase are report context only.
The resulting drum decision must support replace or layer before a donor drum
track is selected. Drum/percussion clips are not pitch-shifted to match key.

When isolated vocal activity is measured, a candidate section with no activity
inside the exact BPM-mapped donor audio window is rejected. Otherwise the report
shows the coarse activity-entry offset after the actual transform. Those windows
are not word or lyric timestamps. When stem-level vocal evidence is unavailable,
the source-mix fallback is retained and the missing evidence is disclosed.

Source-mix chord progression remains visible in the compatibility report but is
not used to select passages whose donor backing is discarded.
Planner provenance version 7 records this role-specific drum pairing behavior.

**Verification:** The automatic-remix suite passed 27 tests, including a
source-mix chroma mismatch with a retained-vocal harmonic fit, measured vocal
conflict overriding source-mix agreement, a silent donor section being skipped
in favor of an active section with its transformed entry offset, and a drum swap
being accepted despite irrelevant donor chroma mismatch while still requiring
measured isolated attacks. It also preserves pitch-note evidence when the coarse
activity detector reports no interval. The workspace library and API-server
typechecks and `git diff --check` passed. The automatic-remix and donor-drum
PostgreSQL route acceptance tests passed with generated fixtures. No real-song
render or listening evaluation was performed.

The previous increment aligned the retained-vocal harmonic evaluator and
advisory chord progression with the exact source span and WSOLA ratio from the
persisted tempo map. Its synthetic database-route result establishes timing
consistency only, not real-song mix quality.

**Still open:** Vocal pairing still uses whole-mix onset rhythm and beat phase
for structural alignment; those are not isolated vocal phrase-onset comparisons.
Coarse activity is not transcription or phrase-boundary evidence. No real-song
render or listening test shows that the selected entries sound musical, and the
chord analysis has not been evaluated against human references.

## Previous increment: harmony evaluation now follows the rendered tempo map

## Latest increment: automatic hybrid applies bounded, section-contained tempo adaptation

Automatic passage compatibility no longer treats every BPM difference over
8% as an unconditional conflict. With current trusted tempo and beat evidence,
tempo is reported as either an unmodified match, a bounded adaptation, or a
conflict outside the shared 0.5×–2× automatic WSOLA range. The existing plan
already writes tempo-sync clips and the route persists the corresponding
source-to-output map; both the planner and map builder now use the same bound.

Before accepting a matched passage, the planner also checks that the donor
section contains the complete source span required by the selected anchor
duration and BPM ratio. If stretching would read into the next section, the
compatibility report explains the required and available durations and the
candidate is withheld. Rhythm, key-corrected chroma, beat-phase and complete
bar evidence remain independent requirements; this change does not weaken
those gates or infer verse/chorus labels.

**Verification:** The automatic-remix, passage-compatibility, and persisted
tempo-map suites passed 41 tests, including a 120→100 BPM adapted plan, an
insufficient donor-section rejection, and the shared 2× renderer limit. The
workspace composite-library TypeScript build, API-server typecheck, and
`git diff --check` passed. No database route test, real audio render, or
listening evaluation was performed.

A read-only check of the frozen
`full-track-ground-truth-predictions-capture.json` against the user's rough
section-change times found 2/6 September boundaries and 4/12 Queen boundaries
within ±2 seconds using one-to-one matching. The captured detector produced 34
and 25 segments respectively, while those rough maps describe 7 and 13 broad
sections. These are preliminary boundary diagnostics, not a validated accuracy
score: the supplied timestamps are approximate, this is not a blind review,
and the existing owner-review record remains blocked pending independent
adjudication. It does show why rhythmic/energy segments must not be presented
as verse/chorus understanding.

The previous six-track phrase report still showed no fully eligible pairs:
its strongest candidates also failed rhythm and harmonic checks. This
increment removes a tempo-only blocker when the independent checks already
support a passage; it does not establish listenable arbitrary-song mashups or
improve the current real-track candidate set by itself.

## Latest increment: donor timing and harmony use the same authorized transforms

The automatic hybrid planner can now recover a donor tempo from the current
desktop analyzer's persisted beat grid when the raw BPM confidence is weak, but
only when the grid spans at least 15 seconds, has a stable inter-beat period,
and the v1.4 combined-confidence record supports a beat-grid fit of at least
0.8. This uses the existing confidence formula and exact source checksum; it
does not treat an unversioned or stale grid as evidence. The route passes the
same verified grid and provenance to both planning and persisted WSOLA-map
creation, so a chosen donor tempo cannot silently diverge between the plan and
the saved clip transform.

Passage chroma is now compared after the trusted key shift the renderer will
actually apply, across its supported −5 to +6 semitone range. The previous
±2-semitone search could reject a valid larger key move or score a nearby
transposition that the renderer would not perform.

**Verification:** `pnpm run typecheck` passed. The focused tempo-confidence,
persisted-tempo-map, passage-compatibility and automatic-remix suites passed
44 tests, including current-version/stale-version, unstable-grid, low-BPM
confidence, saved-map and +5-semitone cases. The automatic-remixes PostgreSQL
route acceptance passed against its synthetic audio fixture (one test); it
does not specifically exercise the low-BPM grid-recovery case. The API health
endpoint returned 200 after restart. No real-song listening test was performed.
As a read-only replay of the existing six-track full-track report, the helper
retained Another One Bites the Dust's 109.96 BPM candidate at 109.89 BPM from
its 408-beat grid despite raw BPM confidence 0.426; it withheld I Feel It
Coming (recovered grid-fit 0.714) and I Want to Break Free (0.773) below the
0.8 threshold. This demonstrates the conservative real-data path, not a better
cross-song match: the report still has 0 eligible pairs out of 24,941, and its
top candidate fails tempo, rhythm and harmony checks. The next work must make
the authorized transforms participate in candidate ranking and then verify
actual rendered results; this increment alone does not make arbitrary pairs
work.
These changes improve evidence reuse and transform consistency, not a claim that
arbitrary song pairs now produce pleasant mashups. The main Mashup Studio still
has full-length fallback behavior; the separate Automatic Hybrid path can still
abstain when its passage-compatibility evidence does not support a transformation.

## Latest increment: key sync now changes Studio preview audio

Studio preview now derives a per-clip semitone shift from the clip's trusted
current source-key analysis and the remix target key. The instruction exists
only in the preview state; it is not persisted into the arrangement or used as a
substitute for export analysis. Key-shifted preview runs on bounded stereo
PCM16-WAV segments and preserves each segment's duration. If a requested shift
has no trusted source/target key or the asset is not supported stereo PCM WAV,
preview fails visibly instead of playing unshifted audio. The segmented preview
budget includes a conservative DSP-scratch reservation. A saved tempo map that
cannot be rendered from its exact PCM range also fails visibly; preview no longer
falls back to an unwarped segment.

The browser preview and export use different pitch-processing implementations,
but resolve the same semitone shift. They are not sample-identical. This change
does not establish perceptual quality on real songs; the next acceptance should
compare key-synced preview and export using a real separated track.

**Verification:** full `pnpm run typecheck` passed. The key-shift, trusted-key
mapping, preview-memory, track-selection, local-WSOLA and elastic-audio suites
passed 35 tests. No real-song listening result has been collected.

## Latest increment: automatic tempo decisions are saved as audible clip maps

Automatic remix clips selected for tempo sync now receive the same bounded,
checksum-bound local WSOLA timing map consumed by Studio preview, reopen and WAV
export. The route derives each donor's source span from its current source BPM
and the chosen master BPM, then rejects the saved arrangement if source/stem
identity, source checksums, current analysis provenance, stereo-WAV format or
available audio duration cannot support that exact transform. Required donor
stem IDs and per-clip maps are stored in the version snapshot so export will not
silently fall back to a different BPM-only transform.

This map is a constant source-to-output tempo ratio; it does not claim paired
beat-grid fitting, phrase alignment, semantic verse/chorus understanding or a
good-sounding mix. Automatic hybrid creation still rejects pairs whose passage
evidence fails its current compatibility checks, so "any two songs" remix
coverage remains unfinished.

The automatic-remix loader also now accepts the local drum worker's own engine
version instead of comparing it with the generic stem-analysis version. Before
this correction, the worker had persisted valid checksum-bound drum events but
the route discarded them, so the planner could not compare the donor against
the bed. The database acceptance now verifies current engine/version and both
checksums, measures complementary drum events, saves the hybrid, and checks that
every tempo-synced donor stem is marked required and bound to its own map.

**Verification:** full `pnpm run typecheck` passed. The automatic map's three
focused tests, local WSOLA map tests and automatic-remix planner tests passed
(24 total); both automatic-remix PostgreSQL route tests passed. The API server
and web workflows restarted, and `/api/healthz` returned 200. These route fixtures
use generated synthetic audio; no real-song listen or audio-quality improvement
has been established by this increment.

## Latest increment: measured drum evidence now drives live tempo adaptation

Waveyard now persists BPM and beat-grid evidence from the exact isolated drum
stem, bound to both the source and drum-file checksums. The worker queues that
analysis after separation. Session and library donor responses expose only
completed, current, locally produced evidence; stale or malformed measurements
cannot influence the picker. The OpenAPI client contract carries the optional
evidence to library candidates as well as session tracks.

The live planner applies one selection rule to the recipient, donor preview,
preparation and committed swap: use the isolated drum estimate only when its
confidence and beat grid are credible and it agrees with the full-mix BPM
within 4%. If the two estimates materially disagree, keep the full-mix tempo.
When a verified separated drum donor becomes master, the receiving deck's
original stems follow its playback clock and the donor is stretched to that
same tempo. Hovering or focusing a donor warms the correctly stretched audio;
the picker visibly reports “Preparing tempo match…” while that work is active.

**Real-audio evidence:** The existing full-length September and Queen separated
WAVs were reused without re-separation. Their isolated drum estimates are
126.048 BPM (confidence 0.891) and 109.957 BPM (0.737), respectively. On the
real browser audio graph, selecting Queen drums over September requested and
applied a 0.872342 ratio; the vocals, bass and other-layer media clocks all
continued at that same rate. The donor was audible at gain 1, the restore
request succeeded, the original clocks continued, and the temporary donor
source stopped.

There is a significant usability cost if the user selects immediately:
selection-to-audible took 12.815 seconds (1.266 s download, 1.237 s decode,
10.919 s tempo matching on a 39.3 MB stem). When the visible warm-up completed
before selection, selection-to-audible fell to 0.497 seconds; tempo processing
still took 11.171 seconds in the background. This makes early hover/focus
preparation functional, not a reduction in the CPU cost. The browser run used
fixture-backed session state with the exact real WAVs; the separate PostgreSQL
test verifies checksum-bound persisted evidence through session and library
responses. This does not yet prove a deployed HTTP-session workflow, Windows
performance, physical-device behavior or pleasant listening quality.

**Verification:** full `pnpm run typecheck` passed. The persisted library/session
suite passed 54 tests (6 opt-in tests skipped); the isolated-drum, live-tempo,
session-logic and local stem-analysis suites passed 68 tests. The live browser
acceptance passed for both immediate and prewarmed selection. Captures:
`generated-artifacts/waveyard-real-world-acceptance/live-isolated-drum-tempo/immediate-click/september-drums-adapted-to-queen-swap.webm`
and
`generated-artifacts/waveyard-real-world-acceptance/live-isolated-drum-tempo/september-drums-adapted-to-queen-swap.webm`
(prewarmed). Review the delay and the audio itself before treating this as a
quality-mix result.

PR #32 was reviewed for reusable work. Its verified beat-grid and donor-refresh
changes informed this path; unrelated channel-strip UI changes were not copied.
The next engineering gap is reducing measured stretch cost and exercising the
same donor through the real saved-session HTTP route. Independent listening is
still needed before claiming the pairing sounds good.

## Latest increment: replacement planning stays source-correct through export

The mashup route now plans against retained bed stems on the bed's own source
clock; donor PCM is kept separate until the planner places it. Bed and donor
separation records are bound to the current source checksum, stem reads verify
their own checksums and stereo PCM format, and save reuses the exact donor
assets that were resolved before planning rather than re-querying a potentially
different row. Saved vocal clips carry their exact local timing maps, so export
cannot silently revert those clips to a BPM-only transform.

Key sync is enabled only when both source and target keys are trusted and the
planner actually chose a non-zero pitch move. This prevents Studio export from
recomputing a different key decision (notably an unwanted shift for same/relative
keys). Plans also disclose when a vocal clip start is not on a measured
retained-bed structural boundary; beat/phrase timing is not presented as
verse/chorus understanding.

**Evidence:** API typecheck and the complete synthetic mashup-route acceptance
passed, including source-checksum rejection, replaced-drum attribution,
retained bass/pads, save, reopen, and WAV export. This synthetic pass is not
evidence of real-song section accuracy or pleasant audio. A run against the
existing pinned September-vocal / Queen-instrumental WAVs still stops before
render: the Queen source's persisted section worker produces no `verse` and
`chorus` pair, even after its current isolated-vocal timing analysis completes.
This confirms a real form-recognition gap rather than simply missing vocal
timing evidence; it is not a reason to loosen the acceptance or infer those
roles from generic boundaries. The real-fixture report now keys section and
vocal evidence to each input filename, so reversing donor/bed direction cannot
silently swap the song identities. No stems were regenerated.

## Latest increment: post-swap stem changes enter section analysis

When the mashup API replaces a bed role, planning tempo, beat and section
evidence is recomputed from the retained bed stems alone. Donor stems are kept
on their own source clock, evaluated separately, and placed only after the
planner chooses the entry and time-warp. The earlier request-time sum that added
donor sample zero to bed sample zero was not the final rendered mix; using it
for bed timing could manufacture false alignment. Per-stem activity boundaries
from retained bed components remain structural-change candidates, not
verse/chorus labels. The renderer’s component-stretch contract is unchanged. A
combined instrumental file has no trustworthy per-stem roles, so it uses only
evidence measured from its mix.

The session-to-Studio live-swap path now loads the donor’s full
checksum-current `SessionTrackAnalysis`, rather than assigning the narrower
BPM/key summary returned by the track-detail API. This restores the enriched
analysis object for donor tempo/key decisions and resolves a type error in the
API server. The current Studio persistence contract still stores audio clips
and transform flags, not a complete donor-analysis record; donor beat grids,
sections and phrase evidence are not yet persisted as a separate remix object.

**Evidence:** a 64-second regression fixture with a sustained added-layer
entrance detects a `stem-change` boundary at the expected 32-second point;
existing per-stem tests still reject a one-bar fill as a section transition.
The focused section suite passed 21 tests, with the existing real-CC0-corpus
acceptance test skipped: this checkout has FFmpeg on `PATH`, but
`ARENA_FFMPEG_PATH` is unset and the suite’s `generated-artifacts/waveyard-real-audio`
fixtures are absent. `typecheck:libs`, ArenaForge typecheck, and API-server
typecheck pass. This proves the signal handoff and boundary mechanism, not
verse/chorus accuracy, cross-song musical fit, or audible mix quality. The
existing generated real-world stems are still available elsewhere under
`generated-artifacts/waveyard-real-world-acceptance`; they have not been
re-separated or altered by this increment.

As a read-only check on those existing WAVs, the full-track section pass
produced four additional `stem-change` candidates for September (at 7.8, 11.8,
31.2 and 168.6 seconds) and seven for Another One Bites the Dust (37.0, 124.0,
130.5, 145.8, 154.4, 180.7 and 198.3 seconds). These are measured activity
changes, not verified verse/chorus boundaries; they have not been compared to
independent annotations. Candidate counts show that component evidence changes
the section map, not that the labels are musically correct.

The separately gated persisted September-vocal/Queen-bed acceptance also ran
against those pinned existing WAVs with FFmpeg explicitly configured. It passed
the real library → session swap → Studio → PostgreSQL → WAV export route,
producing a 222.673-second, 44.1 kHz stereo file. The verified Queen BPM
confidence (0.426) and key confidence (0.168) were below transform thresholds,
so Waveyard correctly left tempo and pitch native instead of claiming an
unsupported correction. This proves persistence and safe abstention on this
pair, not that the export sounds good. The route report itself explicitly
states that it does not assess listening quality or prove an ideal vocal entry.

## Latest increment: transcripts now carry source-structure timing notes

Studio's source map now offers on-device transcription from the separated vocal
stem only. The user explicitly starts it; model weights are downloaded on
demand, and the browser stores the transcript against both source and stem
SHA-256 values. SRT/VTT export and transcript/model-cache deletion are
available. No transcript is sent to the project API or an external speech
service. The ASR JavaScript is dynamically imported only when requested; model
weights are not bundled into the Windows installer. The production build adds
a 1.32 MB ASR code chunk (313 KB gzipped) and the Q8 model is about 42 MiB
(44 MB); both are loaded only when requested. The development dependency also
adds about 140 MiB of `onnxruntime-web` files to `node_modules`; the Windows
installer footprint has not been verified.

The transcript review and downloadable annotated text now interleave timestamped
words (or clearly marked coarse segments), source-section boundaries, pitch-based
voiced-phrase starts/ends, and repeated-lyric candidates. Transcript starts can
show the nearest estimated beat only when source analysis is complete and beat
confidence is at least 0.5; bar numbers state the 4/4 assumption. This adds
timing context for review, not semantic labels: verse/chorus remain unverified
form candidates, vocal phrase estimates are not word boundaries, and repeated
lyrics alone do not prove a chorus. Plain SRT/VTT exports remain caption-only.

The model's quality was checked before allowing it to influence musical
decisions. Full existing vocal-stem WAVs were run locally through pinned
Transformers.js Q8 Whisper-tiny-timestamped
(`517244293732ee2d58139af5814231b7e6830a0d`) and Whisper-base-timestamped
(`608c49e61301901684bc36cac8f74b95ff6b5a8e`) weights. Neither model recovered
the known chorus phrase in either September or Another One Bites the Dust.
Tiny produced 7,753 and 3,298 transcript characters; base produced 4,356 and
1,864. The tiny pipeline also returned non-positive timestamps for 1,435/1,589
and 600/764 output chunks respectively. These are failed lyric-recognition
results, not evidence of section understanding. The Studio adapter currently
uses BrowserWhisper's model name, which does not expose a revision pin; the
tested pinned weights are therefore not guaranteed to match the browser
download. The UI keeps ASR outside the form classifier, and the model adapter
needs pinned, repeatable weights before its output can support acceptance
claims.

The app's browser transcription runtime was also tried with a real 20-second
September vocal excerpt. This sandbox exposes no WebGPU; the WASM fallback
loaded the model but remained at 0% transcription for over 200 seconds. Studio
now detects missing WebGPU and blocks this impractical full-song CPU fallback,
explaining why it did not start. This does not establish performance on the
owner's Windows device. A browser run with working WebGPU and real-song
acceptance is still required before treating this path as usable.

The exact-repeat lyric utility has three unit tests; the annotated timeline has
four tests for interleaving, word/segment timing, weak beat-grid abstention, and
export formatting. These are algorithm tests, not ASR accuracy evidence.

The form baseline is unchanged: the production `measureFormWindows` and
`inferFormFromWindows` functions still overlap **102,500 of 120,000 ms (85.4%)**
of the owner's provisional September verse/chorus notes, while Queen abstains
on **88,000 ms** of provisional verse/chorus reference time. This exact-time
overlap excludes false labels outside those reference spans and is not
independently reviewed ground truth. September still leaks its second verse
into chorus two; Queen's near-continuous vocal activity, sparse pitch and
repetitive backing remain ambiguous. No ASR output changed those results.

**Verification:** Waveyard planner and transcription utility tests passed
**64/64**; `pnpm run typecheck:libs` and the full ArenaForge TypeScript check
passed; the Vite production build passed with existing source-map and
large-chunk warnings. Missing beat-grid phase confidence now fails closed,
with a regression test. No generated song stems or persisted sections were
changed. The local ASR draft must not be described as reliable until real
WebGPU performance and manually checked lyric accuracy pass.

## Latest increment: Beat-grid evidence now separates pulse confidence from BPM confidence

The persisted desktop analysis score combines BPM autocorrelation confidence
with beat-grid phase-fit confidence. The mashup source resolver now recovers the
phase-fit component only for checksum-current `arena-js-dsp` 1.4.0 records, the
exact version that wrote that formula. A stable grid must span at least 15
seconds, contain at least 16 beats, have at least 0.80 phase-fit confidence,
and pass interval-regularity and duration bounds before it can supplement a
weak BPM score. This allows a measured pulse to authorize pitch-preserving
tempo adaptation without pretending that the detector proved meter, downbeats,
verse/chorus form, or listening quality. Missing, stale, inconsistent, or
irregular evidence still falls back to natural speed.

The planner now uses that grid-derived pulse for its tempo choice and paired
beat-grid work. Half/double-time choices whose stretch costs are equivalent
within 0.001 are treated as ties before tie-breaking, preventing rounded BPM
candidates from moving a 126 BPM bed's master clock to 63 BPM. The planner
engine identifier is now `waveyard-mashup-planner-v13`. Structural labels such
as `section`, `rhythm-repeat-*`, and `energy-rise` no longer count as named
verse/chorus entry points; without a recognized song-form label, the planner
uses its one-bar entry fallback rather than claiming a detected section is the
song's body.

On the supplied Stronger / All Star full-track analysis, both beat grids have a
median 580 ms period. Their BPM-autocorrelation confidence is weak (0.239 and
0.467), but the current-version phase-fit components recover to 0.999 and 1.0.
For the 45-second excerpt plan, Waveyard retains natural speed (1.000×) and
makes no pitch move, matching the user's report that this particular pairing
maintained tempo. The full source durations are about 266 seconds for Stronger
and 200 seconds for All Star; the current full-track planner cannot produce a
complete vocal-over-bed result when the bed is shorter, and the 45-second demo
must not be presented as full-song proof. This change does not improve
separated-stem sound quality or prove that arbitrary pairs will sound good.

On the existing full-track September / Another One Bites the Dust analysis,
Queen's 0.426 BPM confidence and 0.642 combined beat confidence recover to a
0.906 phase-fit score; its grid median is 546 ms (about 109.89 BPM). September's
grid median is 476 ms (about 126.05 BPM). The current planner now has enough
phase evidence to propose a tempo transform where the old BPM-only gate
withheld it. A database-backed acceptance test verifies that this evidence
survives the persisted source-profile loader and yields the expected bounded
tempo plan. It uses report-derived values with controlled grid fixtures; it is
not a full real-stem render or a subjective acceptance test.

**Verification:** `pnpm run typecheck:libs` passed; planner and confidence
tests passed 62/62; the PGlite persisted-profile acceptance passed 1/1. No new
real separated audio was rendered or independently listened to. Mashup
intelligibility, stem quality, and verse/chorus recognition remain unproven.

## Latest increment: Live stem swap transforms persist through Studio export

Waveyard now treats an active drum donor as a possible mix-tempo master only
when both tracks have reliable BPM and beat-grid evidence, the BPMs are not a
half/double-time reading, the stretch is within the existing safe range, and
the resulting playback rate is supported. The chosen rate is applied to every
audio layer on that receiving deck; donor stems are prepared against the
original receiving tempo so the global rate moves the complete arrangement to
the donor drum tempo. The UI reports the effective rate, tempo authority and
why the master was accepted or refused.

A key reference changes only when persisted `drums`, `bass` and `other` swaps
are all present, come from the same track, and resolve to their exact saved
separated-stem assets. That complete bed becomes the key reference; original or
replacement vocals are pitch-shifted only when both key estimates meet the
confidence gate. Bed instruments themselves are not transposed to satisfy a
vocal. A missing, stale or passthrough asset cannot silently complete the bed.
If instrumental stems come from multiple sources without one complete bed,
Waveyard now withholds a single key authority rather than treating the
receiving song's old key as if it still described the changed arrangement.

Sending a session to Studio now carries those same decisions into the existing
remix model: an accepted drum master sets the remix tempo; only clips with
reliable source BPM receive `tempoSyncEnabled`; a confident complete bed sets
the target key; and only a confident vocal in matching mode receives
`keySyncEnabled`. The handoff reports the reference, adapted-clip counts and
fallback reason in the UI. Tempo-adjusted clip durations are scaled against
their source BPM so the exporter consumes the full selected source interval;
saved donor-vocal entry offsets remain source offsets. Instrumental clips are
never pitch-shifted as part of vocal matching. Studio calls the BPM a timeline
grid and explicitly says no audio is tempo-synced when the neutral 120 BPM
default has not transformed a source clip.

Real PostgreSQL integration tests now follow the persisted rows through remix
reload, immutable export snapshot and the actual local export worker. With
controlled sine-wave stem fixtures and deliberately confident analysis rows,
the worker renders a 110-to-120 BPM clip and a +3-semitone vocal correction,
checks the exported WAV duration/checksum, and measures the shifted tone. A
separate route test confirms a donor-drum tempo decision survives Studio reload
and a later edit. These tests prove wiring and persistence, not that arbitrary
music will sound good.

Vocal swaps with no source-verified rhythm/harmony entry candidate no longer
apply at an implicit playhead position. Clicking the donor stages the review
panel while the current vocal remains active; the user must choose a measured
window or set and save an explicit manual cue. Existing measured candidates can
still be auditioned and applied, and stale candidate windows remain rejected.

The exact September-vocals / Queen-bed real evidence explains the refusal path:
the stored full-track analysis reports September at **126.048 BPM** (BPM
confidence **0.697**, beat confidence **0.830**, key confidence **0.406**) and
Queen at **109.957 BPM** (BPM confidence **0.426**, beat confidence **0.642**,
key confidence **0.168**). Thus Queen's drum estimate cannot authorize an
automatic tempo master and neither key can authorize pitch correction. The
existing persisted passage report evaluated **26** donor passages and ranked
**zero**; it also explicitly says it lacks manual verse/chorus ground truth.
This is evidence to keep the fallback honest, not evidence of a successful
automatic mashup.

**Real-pair persisted acceptance:** an opt-in PostgreSQL test now reuses the
existing checksum-verified September vocal and Queen (Another One Bites the
Dust) stems, creates the Queen session, applies the explicit 19,044ms vocal
cue, saves/reopens through the real Remix API, and exports through the local
worker. It produced a 222.673-second stereo 44.1kHz WAV with checksum
`d0e4738ad35cf490037e8d430dc652e0301a424c3194804c1ae7370aa38da324`. The
measurements were September **126.048 BPM** (BPM confidence **0.697**, beat
confidence **0.833**) and Queen **109.957 BPM** (BPM confidence **0.426**, beat
confidence **0.642**, C minor confidence **0.168**). Queen's low confidence
correctly withheld tempo and key transforms: zero clips were stretched or
pitch-shifted; the source cue persisted. Studio's neutral 120 BPM grid default
was not applied to audio. The prior planner baseline still had only 2/400 beat
matches and 1,176.8ms mean error; this run does not claim an improvement in
musical fit or sound quality. It does not regenerate or re-separate the audio.
Run it with
`WAVEYARD_REAL_SESSION_STEM_ACCEPTANCE=1 pnpm --filter @workspace/scripts exec tsx --test --test-name-pattern='real September vocals over the Queen bed' --test-isolation=none "$(pwd)/lib/arena/src/lib/waveyard/library/service.test.ts"`.

**Verification:** shared session logic and key matching tests passed **64/64**;
ArenaForge and shared-library typechecks passed; the Chromium entry-audition
fixture passed, including evidence-free direct vocal selection refusing to
replace the active vocal, manual cue persistence, strong-evidence whole-deck
tempo change and the September/Queen low-confidence fallback; the targeted
real-PostgreSQL service/export subset passed **7/7**. It includes the real
export worker rendering persisted tempo and key transforms, with PCM tone,
duration and checksum checks; the exact-real-stem session handoff and export
acceptance passed **1/1** with transforms correctly withheld for low
confidence. Browser-fixture persistence is mocked and its
PCM is synthetic; the database/export fixture also uses synthetic stems and
analysis values. For the actual September/Queen measurements above, current
confidence still refuses automatic tempo/key adaptation and the prior
passage-evaluation report had zero rankable candidates. The opt-in real-pair
test completed the full persisted export route, but no independent listening
was performed, so musical quality and an automatically successful mashup
remain unproven.

## Latest increment: Studio compares both vocal directions without inventing a winner

The main Mashup Studio now has an explicit **Compare both song directions**
action for the selected pair. It requests vocal A over bed B and vocal B over
bed A, then shows each direction's available alignment modes and its measured
drum/bass recommendation. The same user-selected stem decisions are used for
both comparisons. If one direction fails, the other result remains visible with
the failure shown on the affected card.

Waveyard does not rank a “best” direction or claim sound quality from these
measurements. The user selects a direction; Studio then loads that direction's
already-computed alignment options and preserves the role choices used to make
them. This removes the need to compare directions by changing source selectors
and re-running the planner manually, but it still evaluates only the currently
selected pair. Initial source defaults remain upload-order based, and the planner
does not yet search every project pair or every possible role combination.

**Verification:** ArenaForge TypeScript check passed and the web workflow
restarted cleanly. The preview loaded the Studio arrangements list, but had no
saved arrangement, so the new populated-editor controls were not visually or
interactively verified. No new route, real-audio listening, or musical-quality
acceptance was run in this UI-only increment.

**Next gap:** evaluate all eligible source directions using evidence gates and
measured criteria, then compare the resulting full-length real separated-stem
renders against a simpler baseline and independent listening.

## Latest increment: measured stem choices now feed one saved composition

Mashup Studio now has a single action for applying supported drum and bass
recommendations together. It applies only roles with an actual recommendation;
an unavailable role keeps the user's current choice, and a rejected donor maps
to retaining the bed. The panel previews exactly which choices will change.
Applying them invalidates the old plan and render, immediately recomputes
alignment options with the new role map, and leaves rendering as a deliberate
separate step.

The shared decision helper has regression tests for replace/layer/retain,
rejection, unavailable evidence, and already-selected choices. The database-
backed route acceptance now takes the persisted bass-versus-chord recommendation,
feeds it through that same decision helper, saves the resulting composition,
and reopens it. It proves the recommended donor bass is an actual saved clip,
the contradictory bed bass is absent, and the recommendation remains in the
snapshot. The existing acceptance also separately verifies mixed-role render,
save, reopen and WAV export parity.

**Verification:** workspace typecheck passed; `mashup-bed.test.ts` passed **16/16**;
the PostgreSQL + FFmpeg mashup route acceptance passed **1/1** in about 123 seconds.
That route run did not preserve audio for listening, and neither these checks nor
the harmonic benchmark prove the final mix sounds good. Verse/chorus accuracy,
independent chord accuracy and real-listener mashup quality remain unverified.

## Latest increment: pinned real-stem harmonic benchmark completed

The eight existing September and Queen stem WAVs were present and matched all
eight manifest SHA-256 hashes. The six pinned original recordings also verified.
The existing offline runner measured all **16 domains**: six original mixes,
eight isolated stems and two recombined instrumental beds. It did not regenerate
or modify any audio.

The candidate and production detector disagree substantially on several stems.
On Queen's recombined instrumental bed, for example, the candidate named chords
over **16.6%** of the timeline versus **6.3%** for production. On the September
bed they were nearly equal (**16.8%** versus **16.7%**). Those are duration-
weighted named-output coverage figures, not accuracy. The candidate also named
chords over **24.2%** of Queen's vocal stem and **25.9%** of its `other` stem;
without blind chord annotations, these may be useful observations or false
positives.

Candidate analysis took **1.9–3.5 seconds** per 215–406 second input; the largest
sampled additional worker RSS was **33.4 MiB** and total process peak RSS was
**278,687,744 bytes**. This was a local sequential run, not a deployed worker-
responsiveness benchmark. Raw output is at the ignored
`generated-artifacts/waveyard-real-world-acceptance/harmonic-candidate-pinned-domain-rerun.json`.

**Decision:** keep candidate 0.2.0 offline. Both analyzers' accuracy remains
unknown because there are no independent chord labels. The report and analysis
are documented in [`waveyard-harmonic-candidate-findings.md`](./waveyard-harmonic-candidate-findings.md)
and [`waveyard-harmonic-acceptance-readiness.md`](./waveyard-harmonic-acceptance-readiness.md).
The next gate is two blind chord timelines, followed by adjudication and a
held-out comparison—not threshold tuning or promotion based on output coverage.
This is separate from the still-unvalidated verse/chorus predictions and the
unjudged musical quality of rendered mashups.

## Latest increment: Mashup Studio recommends donor bass from persisted harmony evidence

**What changed.** Mashup Studio now loads checksum-current bass pitch evidence
from each source's completed separation and compares donor bass against the
current bed chord timeline using the shared `assessBassLine` /
`bassContradictsHarmony` logic. It offers a donor replacement only when the
donor resolves a majority contradiction that the retained bed bass has; it
recommends keeping the bed when the reverse is true. If both fit, both conflict,
or evidence is incomplete, the result is retained/unavailable rather than
inventing a preferred layer. Harmony from the bed's replaceable `other` stem is
not used when that stem is replaced or layered.

The route includes current separation identity, stem/source checksums, engine
versions, confidence filtering, and the pitch evidence in its cache key. The
compare result carries the same recommendation to the Studio panel and the
render/save snapshot. The action remains an explicit user choice. This evidence
does not measure masking, groove fit, bass arrangement quality, or whether a
mix sounds good.

**Persisted timeline safeguard.** The route-level export test found a plan whose
vocal entry landed beyond the rendered bed after timing transforms, producing
an impossible negative-duration saved clip. The planner now drops out-of-range
placements, safely crops unmapped segments at the bed end, or—when no placement
survives—moves the first vocal window to bed start with a warning and clears
stale section-specific evidence. If even that window cannot fit, planning fails
instead of persisting invalid clips.

**Verification.**
- `donor-bass-bed-decision.test.ts`: **4/4 passed** for replace, retain,
  ambiguous/conflicting and insufficient-evidence outcomes.
- `mashup/route.test.ts`: **1/1 passed** with temporary PostgreSQL and FFmpeg.
  The synthetic fixture exercises persisted donor/bed bass and chord evidence,
  compare-to-render recommendation parity, saved provenance, reopen, and WAV
  export. It also asserts positive, in-bounds saved clip durations. This is not a
  listening or real-song quality test.
- `pnpm run typecheck` passed for libraries, API server, ArenaForge and scripts.
- `git diff --check` passed.

**Still open.** The recommendation compares harmonic contradiction on the
renderer’s shared source clock; it does not prove a donor will sound better, and
it does not assess rhythm, masking, or arrangement aesthetics. No real-song
listening evidence was collected in this increment. Do not claim reliable
intelligent bass swaps or mashup quality from these synthetic-route checks.

## Latest increment: hybrid harmony is judged on the stems a hybrid keeps

Continues from `3f7b7f0` on the existing PR #31 branch. No new branch, no
force-push; all previously published commits are preserved.

**The limitation.** The automatic hybrid planner compared the donor's complete
source mix against the anchor's complete source mix. A hybrid plays neither: it
keeps the anchor's instrumental and the donor's vocal, discarding the donor's
instrumental. The planner was judging harmony belonging to material it throws
away, and never judging the material it keeps. Two songs whose mixes both sit in
C could look perfectly compatible while the surviving melody fought the bed.

**What was added.**
- `types/stem-harmonic-fit.ts` — classifies every placed melodic note against the
  chord sounding under it, splitting notes at chord boundaries. Non-chord tones
  are classified by continuation: **chord tone**, **suspension** (resolves
  downward by step within the chord), **passing** (resolves by step onward into a
  chord tone), or **clash** (unresolved or resolved by leap). Reports
  `bedChordChanges` so progression movement is visible rather than collapsed into
  a global key.
- `types/stem-harmonic-adapter.ts` — converts persisted stem chord events and
  isolated vocal frames, applying the arrangement's real stretch ratio and pitch
  shift. Unnamed chords are never converted into named ones.
- `assessRetainedHybridHarmony` in `types/automatic-remix.ts` — places a donor
  section's notes under its matched anchor section; refuses to answer without a
  checksum-bound bed analysis, a trusted key, or enough judged time.
- The API route now loads engine- and checksum-verified `stem_harmony_events`
  for each source's non-vocal stem plus `vocal_pitch_frames`.

**Uncertainty is explicit.** Shares divide by *judged* time, so an unnamed bed
region is excluded from the ratio and reported separately as `unjudgedShare`; it
never counts as agreement. Below `MIN_JUDGED_MS` (1200 ms) the assessment is
unavailable rather than a number derived from two notes.

**The required safeguard is the point of the change: hybrid selection actually
changes, and that is demonstrated.** Donor vocals are now ordered by conformance
over the retained bed *before* the previous count-of-matched-passages ordering.
In the controlled regression two donors have structurally compatible passages
and a C-major anchor bed; the old ordering selects the vocal a semitone above
it, the new ordering selects the one that fits. Reverting the sort fails with
`expected "clashes-vocals" to contain "fits"`. A second regression confirms that
with no bed evidence the previous ordering stands unchanged — unknown never
becomes a preference.

**Verification.** Focused set **98/98, 0 skipped, 0 failed** (14 new;
`stem-harmonic-fit.test.ts` 12 cases plus 2 selection regressions).
`route.test.ts` with real PostgreSQL and real ffmpeg **1/1, 0 skipped, 0
failed**. `tsc --noEmit` clean for `lib/arena`, `artifacts/api-server` and
`artifacts/arenaforge`. Render, export and the acceptance evidence are
unchanged (5,644,844 B / 5,633,090 B, key contract −3 st, 1261/1262 Hz measured).

**Known limitations, stated plainly.**
- **This still requires real-song validation and human listening.** No pinned
  source is present in this checkout, so this increment has **no real-audio
  evidence and listener count remains 0**. Fixtures are synthetic tones with
  controlled chord vocabularies. Do not read this as evidence that mashups sound
  better.
- Bed evidence is the anchor's **non-vocal stem chords only**. Bass-guitar
  movement and drum evidence are still not loaded by the automatic route, so
  "bass movement and chord-tone relationships" is only partly addressed: the bed
  chords come from a stem that usually contains the bass, but no separate bass
  line is analysed.
- Suspension-versus-passing is decided by **resolution direction**, because the
  pipeline has no metrical accent position. That is a documented proxy, not a
  reimplementation of voice-leading rules.
- Chord labels still have no independent accuracy reference, so this measures
  agreement with the *analyser's* chord reading, not with ground truth.
- The assessment judges the first matched section pair only; it does not scan
  every section of a long arrangement.
- No new weighted score was introduced: `harmonicConformance` is a resolved-share
  figure used for ordering, and the plan discloses when the check was
  unavailable. Details in
  [`waveyard-harmonic-acceptance-readiness.md`](waveyard-harmonic-acceptance-readiness.md).

## Latest increment: unmeasured vocal harmony no longer scores as agreement

Work is on the existing PR #31 branch, `arena/669984d8-arena-os-canonical`,
continuing from published head `5d9bc7b`. No new branch, no force-push, and the
eight Codex commits (`aab151e`..`5d9bc7b`) are preserved unchanged.

**The limitation.** `rankPassagePair` scores a passage pair as a weighted mean
over the features that are present. The placed donor vocal's chord-tone fit
against the bed (weight 0.12) was simply omitted when
`scoreVocalChordToneFit` could not measure it — which shrinks the denominator
and *raises* the mean. A placement whose harmony nobody could check therefore
outranked one measured to clash. Through the real planner on a controlled
fixture: unmeasurable placement **1.000, selected first**; measured C# against a
C-major vocal **0.8937, second**. The planner preferred the arrangement it could
not evaluate.

**The fix.** `rankPassagePair` now separates "the cue does not apply" (no pitch
frames, or no bed chords: the cue stays absent) from "the cue applies but could
not be measured" (contributes zero agreement at full weight). Unknown therefore
scores exactly like a measured maximum clash — never better, and never punished
below one for being unknown. No threshold was introduced; the defect was a
shrinking denominator. `vocalHarmonyAssessmentApplicable` makes the
applicability decision explicit and is exported. The state is disclosed:
candidates carry `vocalChordFitUnmeasured`, and a selected placement that is
harmonically unverifiable says so in the plan's own warning.

This is a **decision and disclosure** change only. `renderMashup`,
`renderMashupWithBus`, `renderSongExtension` and export are untouched; the route
acceptance fixture renders/exports at identical byte sizes with an unchanged key
contract (−3 st, 1500 Hz donor, 1261/1262 Hz measured).

**Verification.** `mashup.test.ts` **53/53** (3 new regressions),
`note-harmony.test.ts` 5/5, `automatic-remix.test.ts` +
`passage-compatibility.test.ts` 31/31, `harmonic-candidate.test.ts` 4/4 —
focused set **93/93, 0 skipped, 0 failed**. `route.test.ts` with real
PostgreSQL and real ffmpeg **1/1, 0 skipped, 0 failed**. `tsc --noEmit` clean
for `lib/arena` and `artifacts/arenaforge`; `git diff --check` clean. Both
ranking regressions are mutation-checked: reverting to the old behaviour fails
both, restoring the fix passes both.

**Not established.** No real-audio evaluation: all six pinned sources and eight
pinned stems are absent and `waveyard-note-harmony-evaluation.ts` fails closed
with `ENOENT`. No listening evidence — listener count is 0. The fit remains a
relative, uncalibrated cue (chord-tone membership over stable notes; passing
tones and suspensions are not classified) and can still be outvoted by rhythm,
chroma and beat phase. The automatic hybrid planner's advisory
`chordProgression` comparison still contrasts anchor and donor **source mixes**
while a hybrid keeps only selected stems; that is the next honest gap and was
not addressed here. Details:
[`waveyard-harmonic-acceptance-readiness.md`](waveyard-harmonic-acceptance-readiness.md).

## Latest increment: use chord progression context in passage ranking

The automatic-remix API now loads only complete source-mix harmony analyses
that match the current engine version and source checksum. The planner compares
named chord roots and qualities across 48 normalized bins in paired sections,
accounting for the already-authorized transposition. Agreement is exposed in
the compatibility report and breaks ties between otherwise-equivalent passage
matches. It never decides eligibility: the production chord labels have no
independent accuracy reference, so this remains advisory. No schema or
production detector threshold changed; automatic-remix provenance is version
5. The donor vocal melody is still not evaluated against the target bed.

Focused automatic-remix and passage-compatibility tests pass **26/26**;
workspace typecheck, workspace build, and `git diff --check` pass. The build
emitted the existing sourcemap and large-chunk warnings. The broad test sweep
remains incomplete; the previous final-SHA browser CI run had an unrelated
WebKit session-control failure while recovered-stack, installed-package,
mashup-acceptance and worker-local-db passed. Candidate v0.2.0 stays offline
pending pinned stems and reviewed labels.

## Latest increment: evidence-gated automatic hybrid planning

Work is on the existing PR #31 branch, `arena/669984d8-arena-os-canonical`,
as a descendant of its published head. No new branch was created and no
production chord detector threshold or selection path changed. The automatic
hybrid planner no longer substitutes alternating full-song clips when it
cannot establish a cross-song passage match. It reports
`hybrid_evidence_unavailable` or `no_compatible_hybrid_source` with the
compatibility evidence available. Global key/tempo and semantic labels alone
do not establish a pairing; measured passage rhythm, chroma, beat phase and
trusted tempo must support it. The planner provenance version is now 4.

The end-to-end analysis-to-audio dependency map and evidence limitations are
documented in [`waveyard-harmonic-acceptance-readiness.md`](waveyard-harmonic-acceptance-readiness.md).
Focused automatic-remix and passage-compatibility tests pass **25/25**;
workspace typecheck, workspace build and `git diff --check` pass. The build
emitted existing source-map resolution and large-chunk warnings. Keep v0.2.0
offline: exact pinned stems and independently reviewed chord timelines remain
unavailable, so no real-song chord-accuracy decision can be made.

## Latest increment: v0.2.0 evidence pipeline and acceptance blockers

The candidate remains offline and production remains unchanged. The runner now
records the unchanged production event timeline alongside candidate events,
adds ffprobe container/sample-rate/channel metadata, and recombines the
instrumental bed from bass + drums + other while verifying all four pinned
stems. It refuses to overwrite a richer saved run report with a run missing
original sources. The prior verified six-source report remains the evidence;
this checkout could not regenerate it because the private original files are
not present locally.

The evaluator scores candidate and production against the same adjudicated
source labels and computes paired song-level macro-F1 differences. It does not
score stem or instrumental-bed output against original-mix labels. Blind packets
bind to their assigned reviewer slot; merge validates submissions, hashes the
exact submitted JSON files and emits a human disagreement queue. Reviewer
identity and independent completion remain owner-verified. The evaluation gate
and all eight pinned missing stem paths/hashes are summarized in
[`waveyard-harmonic-acceptance-readiness.md`](waveyard-harmonic-acceptance-readiness.md).

Verification this increment: packet/evaluator tests **12/12 passed**;
candidate/analysis tests **38/38 passed**; `pnpm run typecheck` passed; and
`PORT=3000 BASE_PATH=/ pnpm run build` passed (with existing sourcemap/chunk
warnings). A fresh mashup test attempt stalled without output for about 50
seconds and was stopped; the prior 50/50 planner suite result remains recorded
below, but was not reproduced in this increment. The candidate run was not
regenerated: the six source files are absent from this checkout. Its overwrite
guard was exercised and preserved the prior complete report. Exact stems and
independent annotations remain unavailable. The broader 226-file sweep remains
incomplete with the previously listed environment and harness failure classes; do not claim a repository-wide pass.
The detailed disposition and remaining gates are in the readiness document.

## Latest increment: verified-source harmonic candidate study

The offline candidate is now version 0.2.0. It retains no full-track spectra,
uses temporal change points with one-second bounds, and abstains when a
sequential arpeggio does not supply simultaneous chord evidence. It remains
outside every production analysis, persistence and selection path. The
combined candidate, analysis-engine and mashup suites passed 88/88, including
nine candidate regressions and the planner-ranking regression. Six
ground-truth evaluator tests pass.

All six source recordings were recovered locally and verified against the
manifest SHA-256s. The unchanged production detector reproduced all six prior
named-window counts. The candidate ran on each exact full source in 2.17–3.86s;
its highest sampled additional RSS was 31.1 MiB, below the 128 MiB target.
These are original-mix diagnostics with different window sizes, not accuracy or
instrumental-bed evidence. See `waveyard-harmonic-candidate-findings.md` and the
detailed `waveyard-harmonic-candidate-run-report.json`.

The eight exact pinned stems remain unavailable across the checked local
artifact stores and Dropbox. The manifest points to the canonical Replit
workspace's `generated-artifacts/waveyard-real-world-acceptance/` directories;
the connected Replit tool has no file-level download action. The ground-truth
template and evaluator are ready, but independent chord reviews are absent, so
F1, precision/recall, unsupported-prediction rate and musical quality remain
unknown. `waveyard-harmonic-annotation-packets.mjs` creates prediction-free
blind packets and merges two locked, hash-verified reviews while leaving
adjudication to a human. Do not promote the candidate. See the annotation
protocol for the human review and stem-access requirements.

Engineering validation: the full workspace dependency tree was restored from
the frozen lockfile with lifecycle scripts disabled. `pnpm run typecheck`
passes; `pnpm run build` passes with local `PORT=3000` and `BASE_PATH=/`.
The three reported `mashup.test.ts` type errors were fixed with explicit
discriminant and optional-value guards; its strict typecheck and all 50 tests
pass. Candidate and analysis-engine tests pass 38/38; together with mashup,
the focused harmonic/planner set passes 88/88. Packet/evaluator tests pass
10/10. The repository defines no lint script.

The broader 226-file Arena test sweep is incomplete: several batches require a
PostgreSQL `DATABASE_URL` or server, some tests expect external network access,
and Windows sandbox permissions reject test-created symlinks/atomic renames.
The sweep also encountered route/test-harness assertions and a worker import
failure that remain untriaged. Batch 15 did not finish within the bounded run
and was stopped. Do not describe the repository-wide test suite as passing.

## Current: harmonic-perception audit rejected the proposed replacement

See [the bounded harmonic-perception investigation](waveyard-harmonic-perception-audit.md).
Production stays at `2b0781e2`'s harmonic implementation. The next candidate
passed six controlled tests but supported only 3/108 September and 6/112 Queen
complete-bed windows versus the baseline's 18/108 and 7/112. It was **not enabled**;
its code/tests and exact workspace results were preserved outside runtime source.
No confidence threshold, harmony version, database, renderer or provider changed.

All six full original recordings were scanned with the production detector;
five fixed candidate probes per recording were diagnostic only. Source and
recombined-stem controls differed, but neither separation blame nor chord
accuracy is established. A larger front-end benchmark and input-quality
investigation require a scope decision before more implementation. Do not resume
parameter tuning, call this upgrade finished, or restore the rejected candidate
without a real-recording validation gate.

## Current: note-duration ranking, chord-template correction and real-song evidence

### Reused, not rebuilt

The canonical pipeline already has isolated-vocal monophonic pitch frames,
MIDI note conversion, source/stem chord templates, section/passage fingerprints
and vocal-to-chord arrangement ranking. The gap addressed here is narrower:
the harmonic ranker previously counted sampled frame membership, not stable
note durations split across actual chord changes.

`studio/note-harmony.ts` reuses the MIDI converter to segment confidence-qualified
stable pitches, without merging adjacent semitones or bridging missing-frame
gaps over 100ms. The weak cache is tied to the immutable frame-array identity.
The scorer measures note/chord overlap duration after candidate stretch and
transposition, including a held note crossing multiple chord windows. It does
not infer that non-chord tones are mistakes or change individual pitches.

The existing `scoreVocalChordToneFit` now uses this duration basis when stable
notes cover sufficient voiced evidence; sparse/noisy notes retain the existing
frame-based fallback. Passage and whole-performance arrangement ranking already
call that scorer, so the new evidence affects existing candidate decisions.
Saved rationale identifies the basis. No extra compatibility subsystem or
database schema was introduced. Earlier groove/timing-map work stays intact.

This ranking cue uses the candidate's constant tempo ratio. It is **not** a
final post-local-warp/export harmonic validation; the old comment implying local
mapping was corrected. Independent polyphonic melodic notes, reliable motif/
semantic phrase recognition, calibrated chord accuracy and listener quality
remain unverified or missing.

### Concrete chord-template defect corrected

The real-recording probe exposed sparse harmonic availability. Inspection found
an independent scoring defect: additive pitch-class support rewards seventh
chord supersets even when their added tone is absent, so clean triads can tie
them and become unknown. Template/observation length normalisation now compares
cosine similarity. The 0.04 template-margin requirement and 0.28 score floor
remain in place; unknown-window confidence now reports the actual margin,
not the old winning-template score.

Reference tests cover all seven template families across twelve roots,
preserve unknown for symmetric augmented-root ambiguity/uniform chroma, and
check amplitude invariance. Local source and stem harmony are versioned
**1.1.0** separately from drum/bass, vocal, BPM/key and structure engines.
Older local harmony must be recomputed through existing readiness/recovery
paths. Python-worker provenance is unchanged. No source analysis was deleted.

One legacy PCM regression accepted *any* named chord for known C-major/F-major
triads; it could pass on a wrong D-minor7 label. It now requires C major for
the first window and an honest abstention for the second: the current chroma
extractor leaks D energy into the F triad and its competing-template margin
is below policy. That is a known feature-extraction limitation, not F-chord
recognition achieved. Do not lower the threshold to disguise it.

### Real-recording evaluation preparation

`scripts/fixtures/waveyard-musical-evaluation.json` pins all **six** owner uploads,
not just September and Queen. It also pins the existing full-length four-stem
WAVs for those two songs; the other four tracks await pinned stems. Audio remains
private and is not added to Git. Container durations are labelled as such.
Existing single-listener form notes are reused, not promoted to adjudicated
pitch/chord ground truth.

`scripts/waveyard-note-harmony-evaluation.ts` verifies all pinned bytes, rejects
short/misaligned stems, and runs the production vocal detector, chord detector,
MIDI segmentation and actual harmonic scorer across both full stem recordings.
It retains isolated-`other` controls, measures the bass/drums/other bed sum, and
evaluates provisional owner sections separately. Those supplied boundaries
are not detector predictions or training labels.
It never launches another separation. Historical stem/source association is
explicitly not revalidated through completed-run API publication; this is
component evidence, not persisted-route or listening acceptance. Report:
`generated-artifacts/waveyard-note-harmony/report.json` (ignored).

Run from the scripts workspace using the absolute path:
`pnpm --filter @workspace/scripts exec tsx /home/runner/workspace/scripts/waveyard-note-harmony-evaluation.ts`
with `ARENA_FFMPEG_PATH` set to the available FFmpeg executable if not on PATH.
Full-recording results: **248** stable vocal-note estimates over **215.137 s**
of September, **54** over **222.673 s** of Queen. These are estimates without
reference-label accuracy. Complete-bed named-chord availability remains
**18/108** and **7/112** windows, respectively, after the correction.
Neither whole-recording fit qualifies. Among provisional owner sections only
Queen's opening unknown-labelled region has a frame-based fit; no annotated
section activates the stable-note harmonic basis. Real-song harmonic
understanding has **not** been established.

Earlier isolated-`other` controls named 36/108 and 15/112 windows; the corrected
matcher names 31/108 and 10/112. More labels are not the acceptance objective.
The before-fix report remains at
`generated-artifacts/waveyard-note-harmony/report-before-template-fix.json`.
Sparse pitch/harmonic evidence is a genuine remaining limitation. Investigate
and reference-label better harmonic features/progression tracking before
claiming reliable musical compatibility; do not add speculative form labels.

Verification: 148 checks passed in the expanded 149-check run; the weak legacy
assertion above was corrected, and its focused rerun plus the chord-template
regression passed (2/2). Unchanged passing checks were not repeated. PostgreSQL
mashup/save/reopen/export acceptance passed (1/1, zero skipped), and persisted
source/stem harmony worker, recovery and versioned-output checks passed (2/2).
Full typecheck and diff check passed. This is engineering/component evidence,
not listening-quality or persisted real-song publication acceptance.

## Current: preserve vocal delivery while admitting melodic-layer attacks

The previous drum/bass increment is retained. The existing broadband attack
extractor is now shared explicitly as `detectSpectralAttacks`; the drum adapter
keeps its existing output. Checksum-verified separated `other` layers can now
contribute independent attack profiles to the same retained/donor comparison.
This observes spectral changes, **not confirmed notes**, pitch or articulation.
Legato or ambiguous layers can have no usable attacks. No new classifier,
transcription model, source-analysis migration or external provider was added.

The request cache includes the melodic stem identity/checksum, and its version
was advanced. Request-derived melodic provenance and the existing drum/bass
provenance now survive in saved groove summaries. Removed roles are still
excluded. Melodic activity is not passed off as drum events or persisted in a
drum-analysis table.

Before accepting a common donor-group entry correction, the planner now checks
confidence-qualified vocal-activity starts against their **own original beat
phases** on the actual transformed timeline. An offbeat start remains an
offbeat reference; a nearest-beat coincidence is not rewarded. If a proposal
materially worsens that phase relationship over at least three independent
beats, it is vetoed for the entire donor group. It never moves individual
syllables or short activity fragments. Every placed segment is checked.
`crossStemGroove.performanceProtection` records the before/after observations
and decision in the normal saved plan; existing clip maps remain authoritative.

Missing grids/activity, weak confidence or too few starts explicitly return
unavailable; that does not block mashup creation or invent human timing.
Coarse activity starts are **not** syllable, lyric or precise phrase boundaries.
The guard can retain a less-good arrangement; it does not establish listener
preference, true rhythmic incompatibility or intentional syncopation. Explicit
swing transformation, independent melodic pitch/note tracking, lyric timing
and real-song musical-quality acceptance remain outstanding.

Verification: **103/103** groove, passage, planner/render, mix-bus, donor-integrity
and local-map regressions passed. The **PostgreSQL production-route suite passed,
zero skipped**, now covering seven drum/bass/melodic replacement/layer cases,
stem/checksum-bound melodic provenance, saved protection metadata, reopened
exports, map refusals and preservation of original source-analysis rows.
Targeted synthetic tests verify source offbeats remain the reference, a harmful
group proposal is vetoed by the production planner, tempo transformations retain
phase meaning, weak/missing observations remain unavailable, and sharing the
spectral extractor does not change drum results. Full typecheck and diff check
passed. The API rebuilt/restarted cleanly and the Studio landing page loaded.
No new real-song listening acceptance or browser playback timing is claimed.

## Current: bounded cross-stem groove evidence and entry correction

### Audit and reused paths

The completion ledger and ground-truth evaluation still leave real musical
quality unverified. Existing isolated drum/bass onset detectors, checksum-current
persisted event loading/runtime caches, source beat grids, four-subdivision
passage signatures, paired-grid local WSOLA, and clip-bound timing maps are
reused. No new detector, UI, database schema or audio-warp engine was added.
Previously there was no independent eighth-note swing estimate and no explicit
retained-role versus donor-role groove decision after composition resolution.

### Bounded increment

`types/stem-groove.ts` measures onset density, offbeat activity, subdivision
accent distribution and stable paired eighth-note timing separately for each
available drum/bass stem against its **own** source grid. Swing ratio is a
measurement of paired attack timing, not a kick/snare classifier, semantic label
or proof of quality. Sixteenth-note activity and unstable/missing/weak timing
do not manufacture eighth-swing evidence. Offbeat activity is not a theoretical
syncopation score. Route measurements reuse the persisted-first onset loader.

After replacement/layer resolution, removed bed roles are excluded and every
available retained/donor drum/bass pair is reconsidered on the transformed
composition timeline. Contrasting swing is contextual evidence, not automatic
incompatibility. At least eight independent beats, high confidence, 80% attack
coverage and a stable error reduction must support a common 8–35 ms entry
translation. All informative pairs must support it. The whole donor group,
including vocals, moves together; no individual syllables/transients are
quantised. Accepted local warps, ranked passage entries and phrase-end limits
take precedence. Original source profiles/analysis rows remain unchanged.

The existing plan/render/save paths consume the adjusted entry, so saved
independent maps retain it. `mashupPlan.crossStemGroove` records request-derived
source-bound summaries, pair decisions, rejected proposals and applied shift,
without persisting large onset arrays or creating reusable analysis records.
Studio continues using the same existing maps; export refusal is unchanged.

### Evidence and limits

Verification: **100/100** across groove, passage compatibility, planner/render,
mix-bus, donor-integrity and local-map suites; **1/1 PostgreSQL production-route
suite, zero skipped**; workspace typecheck and diff check passed. The synthetic
entry example reduces measured attack error from 20 ms to zero across 48 attacks,
and the render regression confirms the actual audio moves. This is not an
independently reviewed real-music timing score. The API restarted cleanly.
Synthetic A/B files
and decision JSON are preserved (ignored by Git/deployment) under
`generated-artifacts/waveyard-groove/`; they are engineering clicks, not music.
There is no new real-separated-song listening acceptance. The production
onset-extraction test uses the analyzer's actual 22.05 kHz mono contract,
separately from 44.1 kHz stereo rendering.

This does **not** implement arbitrary swing conversion, phrase repositioning,
section-specific groove maps, kick/snare classification, or independent
vocal/melodic rhythmic profiles. A common small offset cannot fix all groove
differences. Do not describe this bounded increment as universal adaptation,
calibrated musical compatibility, or STEM.FM parity.

## Current: donor replacement/layer timing maps

The donor composition route now permits the existing conservative joint-tempo
policy, instead of blanket-disabling it. It still requires strong, close tempo
evidence from the **recomputed composition**; this does not authorize a shared
tempo when re-analysis is weak. Both replacement and explicit layer changes
invalidate/recompute composite evidence; unchanged source analysis remains
stored. Layers over combined/original-file beds retain their supported path.

Every donor instrumental clip gets its own source/checksum/clip-bound timing
map, including an explicit identity map for unmeasured/native-rate fallback.
This is a transform record, not newly measured BPM evidence. A vocal phrase's
local warp is followed only over its measured span; remaining donor material
continues at the planned constant ratio, bounded by that stem's source length
and the available arrangement. Previously the renderer squeezed all remaining
donor audio into the first vocal phrase's map, while save/export used different
durations and generic BPM sync. Render and saved maps now share one constructor.
Donor instruments retain their own pitch. Required donor maps fail closed during
export rather than silently substituting a different timing transform.

Verification: the full planner/render suite passed **49/49**, followed by the
new shared-tempo donor PCM parity test (**1/1**). The PostgreSQL production-route
suite passed **1/1, zero skipped**, including both mapped donor export modes
and both missing-map refusals. Full workspace typecheck and diff check passed.
The PCM checks use synthetic audio, not real-song listening acceptance. The
shared-tempo donor PCM regression compares the render against the same map
renderer used by Studio preview, **after** the vocal phrase has ended.
The PostgreSQL regression covers replacement and layer save/reopen/export,
independently bounded donor maps, and export refusal when a required map is
removed. This is not browser playback verification, an arbitrary-source
joint optimizer, or evidence of improved groove/phrase compatibility.

## Current: bounded joint-tempo playback and saved-bed parity

On `arena/669984d8-arena-os-canonical`, extend the existing planner, mix bus
and immutable Studio snapshot rather than building a new engine. When **both**
source tempi are verified (confidence at least 0.8), within 8% and outside
the existing 1% pulse-lock range, the planner chooses their midpoint. The
whole plan timeline is rescaled; the bed and vocal are both pitch-preserving
time-stretched. Wider or uncertain differences retain the previous bed
timeline. Original source evidence is not invalidated by this decision.

The route renders each retained bed stem separately before summing when the
joint tempo is active. It saves individually bound, checksum-checked bed clip
tempo maps for Studio preview/export; the export worker refuses to replace a
missing/invalid saved bed map with its independent BPM transform. Older
snapshots are unaffected. The paired synthetic PostgreSQL route regression
plans, renders, saves, reopens and exports a 104/100 BPM pair; it verifies the
bed maps, transformed length and actual bed-only audio correlation, not only a
tempo label. These synthetic tones do **not** prove musical quality. The test
also established that comparing audio during the vocal overlay conflates bed
timing with different vocal gains; the parity window is after the vocal ends.
Final check: 47/47 planner/render unit tests, 1/1 PostgreSQL production-route
test (zero skipped), full workspace typecheck, and `git diff --check` passed.
The unit test also covers the opposite 100/104 direction and absent/weak
tempo evidence. No listening assets were preserved for this run.

**Limitations:** This is deliberately a bounded two-source change. Donor
instrumental layers/replacements currently use their existing vocal-relative
timing, so the route disables joint-tempo changes for those compositions.
Wider tempo differences, independent multi-role transforms, meaningful
duration expansion, and full-length real-audio listening acceptance remain
open. Do not call this universal adaptation or STEM.FM parity.

## Current: universal cross-stem adaptation — first correctness increment

Started from clean branch `arena/669984d8-arena-os-canonical`, revision
`0f754bcd`; fetched origin and confirmed its tracked head matched. The older
PR-30 checkout described in chat is not the current workspace. No branch was
reset, switched, or merged; prior work was preserved.

### Audit and implementation plan

The current production flow already is:
`resolveStemComposition` / `planStemComposition` → retained/replacement PCM →
`bedProfileFromComposition` → `planMashup` / candidate comparison →
`renderMashupWithBus` → saved remix tracks, clips and versioned timing maps →
Studio reopen and the export worker. Extend these paths, not a new engine.
`deriveSectionsForComposition`, passage fingerprints, trusted analysis gates,
local WSOLA maps and the existing mix bus remain the shared primitives.

1. **Implemented in this increment:** invalidate both flat profile fields and
   the canonical evidence packet when replacement changes the composition.
   Previously, absent fresh measurements restored the removed material's
   confident tempo/grid/sections, while its harmony, drum/bass events and vocal
   evidence survived outright. A warning did not prevent the planner from
   consuming them. Old downbeats, octave candidates, passage fingerprints and
   all other mix-derived features are now cleared before remeasurement.
   Missing measurements retain the existing unverified creation fallback, not
   old musical evidence. Failed composition PCM loading now returns 422 before
   saving/rendering rather than planning against the previous mix.
2. **Next:** coordinate timeline/tempo candidates across all participating
   stems. The existing planner still privileges the bed; donor instrumental
   roles follow the vocal segment's placement/warp rather than having their
   own jointly solved transformations. Layer-only edits also need the same
   composition-wide recomputation path.
3. **Then:** add phrase-preserving duration alternatives and role-specific
   harmonic/groove assessment using the existing compatibility and timing
   systems. Pre-plan replacement analysis currently sums native donor audio at
   source time zero; this is not identical to its later warped/offset render.
   Evaluate candidate renders on the actual coordinated timeline rather than
   treating that preliminary sum as final-composition evidence.
4. **Acceptance:** exercise all replacement directions, multi-role and rapid
   changes, then save/reopen/export with real separated audio and preserved
   listening candidates. Current tests do not establish universal adaptation,
   semantic form accuracy, STEM.FM parity, or musical quality.

Verification: **81/81** across composition-evidence, mashup, mix-bus and donor
integrity tests; **1/1**, zero skipped, for the PostgreSQL production route
acceptance including save/reopen and the FFmpeg export worker. The route now
asserts that original-mix harmony/rhythm/vocal features are unavailable in a
replacement plan. Full `pnpm run typecheck` passed. These runs used synthetic
fixtures, no real separated recordings were available, and no audio was heard
or preserved for listening in this increment. Ground-truth documentation
contains historical real-audio findings; it does not prove those assets exist
in this checkout.

## Completion ledger — engine vs intelligence vs proof

`docs/waveyard-completion-ledger.md` now maps the whole directive against the
evidence, area by area, and separates what is *implemented* from what is
*proven*. Two findings from that pass are worth surfacing here because they
were bugs, not gaps:

1. **Donor layers did not follow the local tempo map.** `renderMashupWithBus`
   warped the vocal through `segment.localTempoMap` but stretched donor stems by
   the constant `vocalsStretchRatio`. A layer therefore started with the vocal
   and then slid against it inside the phrase — a flam that grows, invisible to
   any check taken at the entry. Donor stems now receive the same map (without
   the vocal's pitch shift, which would be wrong for drums). The regression test
   measures click placement at four points across the phrase against the map and
   asserts that the constant-ratio placement would be >400 ms away, so it cannot
   pass by measuring the old behaviour. Mutation-checked.
2. **Donor clips were saved as not tempo-synced**, whatever the renderer did.
   With a 140 BPM donor over a 100 BPM bed the render warped the donor 1.4x and
   the export played it at its native rate — render and export disagreed, which
   is the exact failure the previous pass claimed to have closed. Donor clips
   are now tempo-synced when the donor's own tempo is verified; when it is not,
   the save response reports that export will differ instead of silently
   persisting a different arrangement. Mutation-checked, and the stretched
   session is exported through the real export worker rather than only having
   its flag inspected.

Current evidence: **90/90** across the six mashup/limiter suites and **1/1** for
the PostgreSQL route acceptance (0 skipped). Typechecks report nothing in the
changed files.

Unchanged and still the binding constraint: **N=0 listeners, no real stems in
this checkout**. P2 stem-compatibility intelligence remains unimplemented, and
P3 arrangement stays deferred.

## Stem replacement now fails closed, and survives save/reopen/export

Two correctness gaps in the previous commit were real and are now closed. Both
were found by inspecting the route rather than the renderer, which is where the
lie lived.

### 1. Replacement could report success without replacing anything

`replacedBedStemTypes` was computed from the *request* before the bed was
loaded, so a render could answer `x-waveyard-replaced-bed-stems: drums` while
the original drums were still audible — the bed was a premixed original file or
a single combined `instrumental` stem and had nothing to remove. With a missing
donor drum stem the route could also strip the bed's drums and end up with no
drum part at all.

The decision is now one function, `planStemComposition` in
`lib/arena/src/lib/waveyard/studio/mashup-bed.ts`, called by
`resolveStemComposition` in the route. A replacement is legal only when the
donor stem was loaded from the donor's authoritative completed separation run
and the bed genuinely has a separate stem of that role. Otherwise the request
fails with 422 and `code: "stem-composition-unavailable"`, naming the missing
half. Nothing is omitted on a failed request, and no replacement header is
emitted (`x-waveyard-replaced-bed-stems` is absent, not empty-with-a-claim).
Defaults are unchanged: no `layerStemTypes` still means the donor supplies the
vocal only.

Response headers now describe the composition that was *rendered* — layered
stems, replaced bed stems, the bed stems actually summed — plus
`x-waveyard-bed-separable`. `MashupStudio` gained explicit "Donor drums/bass"
checkboxes with a replace/double selector, sends that choice to render, preview
and save alike, and clears the previous mix report when the choice changes so a
stale measurement cannot describe audio that no longer matches.

### 2. Saved sessions dropped the replacement

`action: "save"` inserted every non-vocal bed stem and no donor stem, so a
render with replaced drums could be saved as a session that still contained the
bed's drums and none of the donor's. Rendering one arrangement and saving
another is exactly what the directive forbids.

The save path now resolves the same composition the render would, then:

- excludes the replaced bed stems from the session and from its clips;
- adds the donor's replacing stems as real Studio tracks with real clips whose
  `timelineStartMs` and `sourceOffsetMs` match what the renderer used (the
  phrase's entry and its own source offset); tempo/key sync stay off so the
  export cannot silently apply a transform the render did not;
- records `mashupPlan.stemComposition` in the version snapshot;
- refuses with 422 when the requested composition cannot be honoured, and
  refuses with 409 if a donor stem disappears between render and save, rather
  than persisting a session that would not reproduce the render.

### Evidence: the PostgreSQL route test finally executes

The earlier handoff said this test could not run here. That was an environment
gap, not a fact about the code, and it is now closed. A PostgreSQL 16.2 binary
was obtained inside the sandbox (`pgserver` wheel on PyPI extracts a
self-contained manylinux build), and ffmpeg/ffprobe were obtained from PyPI and
npm. With those on `PATH` / `ARENA_FFMPEG_PATH` / `ARENA_FFPROBE_PATH`:

```
artifacts/api-server/src/imported/waveyard/projects/[id]/mashup/route.test.ts
# tests 1  # pass 1  # fail 0
```

That single test is a long end-to-end scenario. It now covers, through the
production routes and the real export worker (`docs/waveyard-route-acceptance-environment.md`
records how to obtain those binaries in a sandbox without root):

1. a replacement against a single combined instrumental stem → 422, no header;
2. a replacement against a premixed original-file bed → 422; the matching
   layering request → 200 with `x-waveyard-bed-separable: false`;
3. a replacement whose donor has no drum stem → 422 naming the donor;
4. a replacement of a role the bed does not have separately → 422 naming it;
5. a verified replacement → 200, bed summed without drums, and the returned WAV
   measured for the bed drum tone;
6. explicit layering → 200, both drum sources present;
7. render → save → inspect persisted tracks and clips → reopen → export, with
   the bed's drum stem absent from every stage and the donor's present at every
   stage, plus the exported WAV measured at the drum and bass frequencies;
8. a save whose composition cannot be honoured → 422 with no session written.

Two earlier assertions in that file had encoded the old bug (`donor has no
drums … expect 200`); they now assert the fail-closed contract instead. The
"refused save leaves no partial session" check counts sessions before and after
rather than requiring the table to be globally empty, which is no longer true
now that the lifecycle blocks create real sessions.

**Mutation-checked.** Reintroducing either defect makes the suite fail:
reverting the save-path filter fails at the persisted-stem assertion, and
restoring the optimistic request-derived replacement fails at the 422
assertions. Neither test passes by construction.

### Test totals in this checkout

- Mashup/limiter suites: `mashup.test.ts` 41, `mashup-mix-bus.test.ts` 12,
  `donor-stem-integrity.test.ts` 18 (6 new fail-closed cases),
  `mashup-full-length.test.ts` 4, `mashup-regression.test.ts` 6,
  `output-peak-limiter.test.ts` 8 — **89/89 pass**.
- PostgreSQL route acceptance: **1/1 pass**, not skipped.
- `tsc` for the API server and ArenaForge report no errors in the changed
  files. Both packages still report pre-existing `TS7006`/`TS2339` errors in
  unrelated files (721 and 17 respectively), unchanged by this work.
- A wider sweep of `lib/arena/src/lib/waveyard/**` gives 1,375 tests with 11
  failures, all pre-existing and environmental: `DATABASE_URL` is unset for
  several DB-backed suites, one suite needs a Vite `?worker&url` transform, and
  the worker-local suites need the ONNX runtime. None touch mashup code.

### Still not established

- **N=0.** No one has listened to any of this. Everything above is measurement.
- The synth fixtures use distinguishable pure tones; the real Queen/September
  separated stems are still absent, so no real-song replacement has been
  rendered or saved here.
- Layering against a premixed bed is allowed and reported honestly, but no
  compatibility measurement backs the choice — it remains a deliberate user
  decision.
- Phrase-aware arrangement (P2) is still untouched.

## Previous: measured mashup mix bus and deliberate stem composition (P0/P1)

The production mashup render no longer sums a second rhythm section on top of
the bed and no longer hard-clips. Two concrete defects were fixed at the layer
they occur, both in `lib/arena/src/lib/waveyard/studio/mashup.ts`:

1. **Donor stems were additive and unaligned.** `renderMashup` summed every
   non-vocal donor stem from the donor's separation run at a fixed 0.6 gain,
   indexed from timeline frame 0. A vocal that entered at 20 s therefore
   arrived with a second drum kit and bass that started at 0 s and ignored the
   alignment strategy entirely. Donor stems are now summed **only** for stem
   types the caller names in `layerStemTypes`, and each is offset to the
   planned vocal entry. The default composition is the one the product wants:
   donor vocal over the bed's own drums, bass and other.
2. **The mix had no reference and clipped.** Vocal and bed were summed at
   unity and the total clamped with `Math.max(-1, Math.min(1, …))`, even though
   `OutputPeakLimiter` already existed (only the live output worklet used it).
   `renderMashupWithBus` (new) now measures both sides with BS.1770 gated
   loudness, applies a bounded (±6 LU, reported when clamped) vocal-to-bed
   correction, attenuates only when the sum genuinely overshoots, and passes the
   result through the existing stereo-linked 4× true-peak limiter. A mix that
   already fitted keeps unity gain, so this is not blanket attenuation. The
   window is ±6 rather than ±9 because a clamped correction must mean the
   *pairing* is the open question, not that the gain was allowed to do
   something a mix balance should never do.

3. **A "layer" was doubling, not replacing.** A layered donor stem was summed
   on top of the bed's own copy of the same role, so a donor drum part played
   against a second, unaligned drum part. `sumInstrumentalStems` now accepts
   `omitStemTypes`: the route defaults to `stemLayerMode: "replace"` (donor
   drums/bass *remove* the bed's drums/bass) and keeps `"layer"` as an explicit
   opt-in for deliberate doubling. `InstrumentalBedError("all-stems-replaced")`
   refuses a request that would leave no bed at all, rather than rendering a
   vocal over silence. Both modes are reported: `x-waveyard-stem-layer-mode`
   and `x-waveyard-bed-replaced-stems`, and the Studio states which happened.

4. **Donor layers lost the phrase's own source offset.** Offsetting a layer to
   the vocal *entry* was not enough: a phrase cropped from 1.75 s into the donor
   still dragged that 1.75 s of donor instrumental in ahead of the singer, so
   the layer led the vocal. `renderMashupWithBus` now trims the donor's own
   source lead-in (`segment.vocalsFromMs`) before tempo-mapping it, so the layer
   starts *with* the phrase. The regression test fails if that trim is removed.

The API route honours an explicit `layerStemTypes` array (400 for unknown or
`vocals`), reports `x-waveyard-layer-stems`, `x-waveyard-mix-balance-db`,
`x-waveyard-mix-balance-clamped`, `x-waveyard-mix-static-gain-db`,
`x-waveyard-mix-limiter` and `x-waveyard-mix-true-peak-db`, and adds the
measured post-limit level as a warning entry. `MashupStudio` displays the
composition and those measurements; it still shows no composite quality score.

**The whistle is investigated, not explained away.** A stage-isolating
diagnostic now exists (`scripts/waveyard-mashup-mix-diagnostic.ts`): it renders
the same fixture through untouched stems → WSOLA stretch → stretch + pitch →
summed pre-limit → final mix → exported WAV, and reports narrow components that
gain ≥6 dB over the comparison stage plus 8 k/12 k band fractions. On that
synthetic fixture no stage adds a strong stationary component. The measured
high-band movement is entirely from the deliberate pitch move (12 k+ fraction
−49.2 dB → −30.4 dB), which is relocated tonal content, not a whistle. **The
reported whistle is therefore still unexplained and needs real separated stems
to reproduce**; the previous handoff's habit of attributing it to WSOLA was not
evidence and is not repeated here.

Verification in this checkout: `tsx --test` on the mashup suites passed
**83/83** (`mashup.test.ts` 41, `mashup-mix-bus.test.ts` 12,
`donor-stem-integrity.test.ts` 12, `mashup-full-length` 4, `mashup-regression`
6, `output-peak-limiter` 8); API-server and ArenaForge typechecks pass.
The route acceptance test (`route.test.ts`) was extended to assert the default
composition, the honoured explicit layer, the rejected `vocals` layer and the
reported mix headers, but **it was not executed here** because this sandbox has
no PostgreSQL server or bundled binaries. It must be run before merge.

**Not established:** no listening test was performed, responses remain
**N=0**, and this checkout has no real source audio, no `generated-artifacts/`,
and no separated Queen/September stems. The four-way A/B/C/D render that the
product decision depends on is therefore **not** produced by this change. What
changed is that variants B and D are now possible to render at all: previously
"corrected composition" and "corrected mix" could not be expressed. Arrangement
intelligence (P2) is untouched: the planner still places one continuous vocal
body, and phrase/section placement remains future work.

## Replacement and phrase anchoring — measured on rendered audio

Everything below was produced by rendering WAVs and measuring the PCM. **No one
has listened to any of it: N=0.**

### A real replacement, not a label

Fixture: an 8 s, 120 BPM bed with distinguishable parts (bed drums = 90 Hz kick
plus 7 kHz hat, bass = 55 Hz, other = 330 Hz pad), a donor drum part at 3 kHz, a
sung-ish 440 Hz vocal, and bed supplied as **separated stems** so there is
something to omit. Rendered via the A/B/C/D harness with `layerStemTypes:
["drums"]`, once with `stemLayerMode: "replace"` and once with `"layer"`:

| variant | bed 7 kHz hat | donor 3 kHz | bed bass 55 Hz |
|---|---|---|---|
| replace, A-baseline | 0.00001 | 0.01346 | 0.08290 |
| replace, D-both | 0.00001 | 0.01048 | 0.06453 |
| layer, A-baseline | 0.00191 | 0.01333 | 0.08212 |
| layer, D-both | 0.00150 | 0.01048 | 0.06454 |

The bed's hat energy is ~150× lower under `replace` than under `layer`, the
donor part is present in both, and the bass is unchanged to five decimal places
in the same render — i.e. exactly one role changed. `abcd-report.json` records
`bedComposition: { mode: "separated-stem-sum", includedStemTypes: ["bass","other"],
replacedStemTypes: ["drums"] }`.

The harness warns rather than pretending when `stemLayerMode: "replace"` is
requested but only a premixed bed file was supplied, because there is nothing to
remove in that case and the render would double the part.

### A layer now starts with the phrase

With a vocal phrase planned from 1.75 s into the donor source, a click placed
0.5 s after that crop lands at **entry + 500 ms**; nothing is audible in the
first 100 ms. Removing the new trim makes the same assertion fail, so the test
measures the fix rather than the fixture.

Honest limit on this evidence: the 5 kHz-onset probe on the *audio files* for
this case still reports 0 ms, because the plan used there cropped from 0 ms, so
the trim had nothing to remove. The placement contract is proven by the unit
test on the real renderer, not by that WAV probe. A donor WAV whose phrase begins
later in its own file is what the Queen/September render needs to demonstrate it
end to end, and that pair is still unavailable here.

### A defect in the A/B/C/D harness itself, found and fixed

C ("mix only") was byte-identical to A on every fixture: the quarantined legacy
renderer ignored the loudness-match gain, so it reported `vocalGainDb: 6` while
applying 0 dB, and the only difference was the limiter. The match gain is now
applied inside both composition renderers, so C differs from A by the loudness
balance *and* the limiter, and D differs from B the same way. This is recorded
because it is exactly the class of error the directive warns about: a report that
describes a correction the audio never received.

After the fix, on the late-entry fixture: A/B −17.01 LUFS, C/D −15.13 LUFS, both
under a 2.18 dB listening-match gain so the comparison is level-fair.

### Reproduce

```
./scripts/node_modules/.bin/tsx scripts/waveyard-mashup-abcd.ts \
  --manifest /path/to/manifest.json --out /path/to/out
```

Manifest keys used above: `vocals`, `bed` (with `bpm`, `key`, confidences,
`sections`), `bedStems` (per-type WAVs, enables real replacement),
`donorStems`, `layerStemTypes`, `stemLayerMode`, `strategy`. Every WAV is a
44.1 kHz PCM16 stereo file; the harness refuses anything else instead of
resampling silently.

### Still unproven

- **No listening test. N=0.** Nothing above is a judgement of musical quality.
- **Route test still not executed** (no PostgreSQL in this sandbox); the new
  replacement assertions in `route.test.ts` are written but unrun.
- Local tempo *map* preservation under layering is tested with a constant
  stretch ratio; a segment with a piecewise `localTempoMap` and a donor layer has
  not been measured.
- Phrase-aware arrangement (P2) remains untouched and deferred.

## Acceptance evidence for the mix bus, and the A/B/C/D harness

Measurements taken on this checkout, all reproducible from the commands below.

**Full-length cost.** A 215 s render (the real Queen-over-September bed length)
completed in 157 s. Measurements are not free: whole-programme loudness and
4× true-peak reconstruction cost roughly 3 s each on 215 s of stereo. The bus
therefore takes true peak **before** limiting (that is where the decision is
made), and re-measures true peak **after** limiting only for renders up to
`FULL_TRUE_PEAK_MAX_SECONDS` (60 s). Longer renders report the post-limit
sample peak, clipped-region count and `postTruePeakMeasured: false` rather than
implying a measurement that was not taken.

**Loudness matching on awkward stems.** Fixtures in `mashup-mix-bus.test.ts`:
a 1.5 s phrase inside 30 s of near-silence, a −50 dBFS separation-bleed floor,
a one-hit bed, and vocals both much quieter and much louder than the bed. A
hand-rolled presence gate was implemented and then **removed**: BS.1770's own
absolute and relative gates already give the phrase its own level (measured
difference < 0.5 LU), so the extra statistic changed nothing. The correction
window was tightened from ±9 dB to **±6 dB**, and a clamped correction is
reported with the measured difference and an explicit instruction that the
pairing or phrase selection, not the gain, is the open question. Sparse-stem
active-block fractions are reported alongside, so a mostly-empty vocal stem is
visible.

**Limiter.** `OutputPeakLimiter` reports sample peak, true peak, loudness,
stereo correlation and clipped-region count at both stages. A genuinely
clipping fixture shows the difference: the legacy render leaves 65,873 samples
pinned at full scale with a +0.30 dBFS reconstructed peak; the corrected bus
reports 0 clipped regions at −0.81 dBFS sample peak.

**Donor layers follow the tempo map, not just the entry.** A 140→100 BPM pair
(stretch 1.4) with a click at 0.5 s of donor source time lands at the
tempo-mapped position and 200 ms away from the un-stretched one, pinned by
test.

**Four-way A/B/C/D harness — `scripts/waveyard-mashup-abcd.ts`.** Renders
baseline, composition-only, mix-only and both, from a JSON manifest of real
WAV paths, and loudness-matches every variant for playback (matched gain is
reported, and a trim prevents the matched file clipping). It was exercised on a
synthetic overload fixture: A and B pinned at 0.00 dBFS (the legacy clamp,
65k+ clipped samples), C and D at −0.81 dBFS with zero clipped regions, static
gain −3.6/−3.25 dB, limiter active and a +3.34 dB vocal-to-bed correction.
That is a check that each variant isolates one change — **not** a listening
result.

**Still blocked, and honestly so.**

- `route.test.ts` now actually loads when invoked by absolute path; it was
  previously matching zero tests under a bracketed glob. It **skips** in this
  sandbox (`PostgreSQL binaries are unavailable`) and there is no network to
  fetch them. Merging still requires that run.
- `mashup-db-acceptance.test.ts` does run here (PGlite) and passes 2/2 once
  `DATABASE_URL` is set; without it, the harness fails at import.
- No real Queen/September stems exist in this checkout, so the A/B/C/D harness
  has not been run on the pair the decision depends on. Listener count is **0**.

Reproduce:

```sh
DATABASE_URL=postgres://localhost:5432/arena_test \
  ./scripts/node_modules/.bin/tsx --test lib/arena/src/lib/waveyard/studio/mashup-db-acceptance.test.ts
./scripts/node_modules/.bin/tsx --test lib/arena/src/lib/waveyard/studio/mashup-mix-bus.test.ts
./scripts/node_modules/.bin/tsx scripts/waveyard-mashup-mix-diagnostic.ts
./scripts/node_modules/.bin/tsx scripts/waveyard-mashup-abcd.ts --manifest <manifest.json> --out <dir>
```

## Previous: auditionable mashup alignment candidates (planner v12)


Waveyard now compares four distinct real planner paths for the same vocal/bed
pair: a continuous baseline, paired beat-grid alignment, measured-downbeat
entry, and evidence-ranked phrase-aware entry. Each candidate has its own plan
and renders through the production route on demand; the selected strategy is
saved into the versioned remix snapshot. The new Studio panel shows entry,
tempo/pitch transforms, available beat-phase evidence, selected passage bounds,
warnings and limitations, with WAV playback/download. It does not display a
composite quality score. At most two rendered previews are retained at a time
to bound browser memory.

Downbeat entry uses only a checksum-current persisted full-source downbeat grid
with confidence ≥0.65. It never derives bar phase from ordinary beat positions;
without evidence the candidate is disabled with a reason. Paired-grid and
phrase-aware candidates likewise remain unavailable when their required
measurements are missing. The continuous fallback remains usable.

Verification in this checkout: `pnpm run typecheck` passed; the focused
`mashup.test.ts` and PGlite `mashup-db-acceptance.test.ts` passed 43/43; the
production route acceptance passed with synthetic audio, including candidate
comparison, actual continuous-candidate WAV rendering, and persistence of the
selected strategy. The page-level preview loads, but no saved Studio
arrangement was present to visually exercise the candidate panel. This turn
did not render or audition candidates from the real Queen-vocals/September-bed
pair, so it does **not** establish that the candidates sound good or that the
musical matching is accurate.

## Previous: paired-grid local WSOLA correction (planner v11)

Waveyard now checks ordered donor/bed drum-beat correspondence across a whole
vocal body and can apply a gentle, pitch-preserving local WSOLA rate map when
the measured grids show recoverable drift. It does not independently move or
cut vocal phrases. The local rate deviation is capped at 1.5%; missing,
irregular, or incomplete grids retain the continuous fallback. Plan clip
boundaries are rounded to integer milliseconds before persistence.

Real full-track fixture: Queen's *Another One Bites the Dust* vocals over
Earth, Wind & Fire's *September* separated bed. The complete route test passed:
plan → render → save → reopen → versioned edit → restore → Studio WAV export.
The route rendered a 215-second, 44.1 kHz stereo PCM16 WAV with no clipped
frames. The returned plan retains the local time map in its version snapshot.

On this pair, ordered corresponding-beat scoring found only 7/335 beats within
90 ms (1,193 ms mean error) before local correction, then 174/335 (152 ms mean
error) after it. This is a substantial measured reduction in drift, but 161/335
beats remain outside the 90 ms window; it is not a reliable-alignment claim.
The earlier v10 nearest-beat count is not directly comparable: it did not
preserve beat order and could report a good fit after cycle slips.

**Studio integration is now implemented:** the map is stored in the versioned
`mashupPlan.clipTimingMaps` snapshot and bound to the exact clip, track, stem,
source, source/stem SHA-256 checksums, source offset, timeline start, duration,
session tempo and base stretch ratio. Studio rehydrates it only while all those
identities still match. The PUT route preserves clip IDs across unrelated edits;
timing edits are invalidated in the UI and rejected as stale on reopen. Version
restore reinstates the original clip IDs so its map can be revalidated.

Editable playback now uses bounded PCM16 WAV range reads for each local-map
window and the same pitch-preserving WSOLA renderer used by export. Mapped clips
use segmented preview even when the full file would otherwise fit in memory.
The export worker verifies checksums and decoded stereo PCM16 bounds, renders
the mapped clip once to a float WAV input, and skips the clip's global tempo
filter to avoid double-stretching. Invalid, absent, or stale maps return to the
existing continuous global-tempo behavior.

Verification in this checkout: 2/2 focused local-map tests passed; the measured
pulse fixture reported 0 ms maximum full-render timing error and 0 ms maximum
chunk-versus-full difference across four transients at a preview-window
boundary. The
production-route regression passed with deterministic PCM audio: it exercised
map hydration, unrelated save, immutable versioning, one-millisecond stale-map
rejection, restore, and a downloaded Studio WAV export whose mid-clip waveform
had 1.0000 correlation with the same WSOLA-rendered preview reference. This is
a test-fixture proof, not a listening-quality or real-song result.

`pnpm run typecheck:libs`, API-server and ArenaForge typechecks, and
`git diff --check` pass. The real Queen-vocals/September-bed fixture is not
configured in this checkout, so local-map playback/export parity on that
full-length separated pair has **not** been rerun or verified here. The earlier
215-second direct mashup-route evidence above remains historical route evidence;
it is not proof of this new Studio path.

**Still unproven:** listening quality, lyric timing, verse/chorus accuracy,
semantic structure, or consistent performance on other song pairs. The pair
retains the honest continuous-placement fallback because no voice-bearing
passage pair met all the measured rhythm, harmony and beat-phase requirements.

## Previous: paired-drum-grid whole-body alignment (planner v10)

The planner now compares timing from both songs instead of snapping vocal
activity to the bed alone. When both checksum-current, completed drum stems
produce trusted beat grids, it maps donor drum beats into the bed using the
tempo stretch, tests whole-body offsets, and reports how many donor beats land
within 90 ms of a bed beat. It prefers candidates that do not worsen the
original paired-grid fit by more than one percentage point; a phase gain over
one point can justify a small contextual-score trade-off. The vocal remains one
continuous clip; internal pauses and phrase timing are not independently moved,
cut, reordered, or dropped. Without two trusted grids, the existing safe
fallback remains and the plan says the paired check was unavailable.

The route keeps BPM and beat-grid evidence together from the same isolated drum
stem when both values pass trust checks. Otherwise it falls back to the
existing per-feature confidence selection. Evidence remains request-time and
checksum-bound; it does not overwrite full-mix `source_analyses`.

Real full-track check: Queen's *Another One Bites the Dust* vocals over Earth,
Wind & Fire's *September* separated bed. The isolated drum stems measured
109.957 BPM (confidence 0.737) and 126.048 BPM (confidence 0.891); WSOLA retains
the planned 0.87234× pitch-preserving tempo ratio. The paired-grid offset moved
the full vocal body to 20.573 s as one clip, retaining all 44 coarse
voice-activity windows. On this pair, 200/335 donor beats (59.7%) land within
90 ms of a bed beat, versus 163/335 (48.7%) at the previous continuous entry;
mean nearest-beat error fell from 96.2 ms to 87.0 ms. This is a measured
improvement, not perfect synchronization. The contextual score was 19.85 versus
20.27 at the old entry (about 2.1% lower), within the planner's explicit
trade-off bound. These scores are uncalibrated and do not measure sound quality.

The full production route completed plan → save → reopen → versioned edit →
restore → WAV export using the real separated files. The restored Studio
session contained 4 tracks and 4 clips (one vocal clip plus three bed stems).
The route render was 215.000 s, 44.1 kHz stereo PCM16, 37,926,044 bytes,
checksum `7297f3d226152d07135389942f5b9075ab0865ff3c88a6ce6daf7403160c0bd9`.
The saved Studio export was 214.858 s, 44.1 kHz stereo PCM16, 37,901,026
bytes, checksum `52c58a9dae1a93296cd27018fab0e50d4b24fce705dc49ae511aac30cf61b003`.
Both WAVs match the report checksums. The request-time report is
`generated-artifacts/waveyard-real-world-acceptance/full-song-route-planner-v10-paired-beats-with-audio.json`;
the WAVs and analysis remain ignored local artifacts.

Verification: **38/38** mashup planner tests, including a synthetic regression
that verifies preserving a vocal's offbeat phase while aligning the two drum
grids; **1/1** real full-song production-route test including save/reopen/edit/
restore/export; `pnpm run typecheck:libs`,
`pnpm --filter @workspace/api-server run typecheck`, and
`pnpm --filter @workspace/arenaforge run typecheck` pass. Tests used a
disposable local database; no user or production database was modified.

**Still unproven:** the owner has not judged this output, and the measured pair
still has 135/335 donor beats outside the 90 ms window. This does not establish
a good-sounding mashup, verse/chorus accuracy, lyric timing, or semantic song
structure. The live preview screenshot reached Waveyard's empty library page,
so the arrangement detail panel has not been visually checked in a signed-in
Studio.

## Timestamped transcript opportunity

Creative already has a BYOK transcription primitive in
`lib/arena/src/lib/creative/captions.ts`: Groq Whisper or OpenAI Whisper can
return timestamped caption segments. This is an external upload, requires a
user-provided key, and currently returns coarse segments rather than
word-level forced alignment. Waveyard does not yet consume or persist this
transcript evidence. A future integration should be explicit opt-in, operate
on the isolated vocal stem where possible, bind timing to the source checksum
and transcription engine, and let users correct the timestamps. Do not upload
audio implicitly or treat ASR text as ground truth or as a verse/chorus label.
Its real value is supplying phrase/word timing that can be compared with
measured vocal activity and used to suggest beat/section snaps; the existing
audio-only fallback must keep mashup planning available.

## Previous: mashup planning consumes persisted vocal activity

Mashup planner v6 now loads the checksum-current `vocal_activity_intervals`
from the same completed vocal analysis as pitch frames and pitch-continuity
runs. These coarse energy intervals are included in the shared musical-evidence
packet and `MashupSourceProfile`; mashup body cropping, voice-bearing passage
eligibility, and transient timing use them alongside pitch-continuity runs:
pitch runs supply more precise onsets where available, and coarse intervals
remain for activity with no pitch match. Activity bounds also trim the donor
body even when pitch evidence is absent. This lets unpitched or weakly pitched
vocal activity participate in planning without pretending to provide
word, syllable, or verse/chorus timing. A stale source or stem checksum removes
both activity and pitch evidence.

Verification for this change: 38 mashup planner/full-length/database tests
passed, including a persisted profile round-trip and stale-checksum rejection;
API and ArenaForge typechecks passed. The real separated-stem route also
completed save/reopen/edit/restore/export for Another One Bites the Dust vocals
over the September instrumental bed, producing a 215-second WAV. Its existing
local vocal-activity detector produced 40 checksum-bound coarse intervals,
which the planner loaded alongside 88 pitch-continuity runs. The combined
94 timing starts overlapped drum transients at 59/94 and bass attacks at
87/94. Those counts are timing evidence, not a quality score. The planner still
correctly kept its measured-beat
fallback because no candidate had sufficient comparable whole-bar passage
evidence. This verifies persisted data flow and export, not that the mix sounds
good or that Waveyard recognizes lyrics or semantic song form.

## Previous: recurring-chorus anchors with distinct-verse support

The latest sweep includes all six owner uploads: September, Another One Bites
the Dust, I Feel It Coming (80s remix), Stayin' Alive (Reflex revision),
I Want to Break Free (Reflex revision), and Blinding Lights (80s remix).
Do not describe the corpus as only two songs. All six complete source recordings
passed the existing cross-track acceptance runner. That runner is **source-only**:
it does not supply separated vocal or accompaniment evidence and therefore
cannot certify semantic form recognition or successful intelligent alignment.
The persisted separated-stem acceptance set still contains September and Queen;
the other four need real full-track separation before the same form path can
evaluate them. The existing Queen full four-model CPU run took about 18 minutes;
no additional long separation runs or model downloads were performed here.

Section engine 1.12 changes the form-recognition output, not the upstream pitch
detector. Repeated eight-bar vocal/harmonic windows still have to establish a
recurrent chorus and a measured energy lift. Verses no longer have to repeat
the same melody or words: one-off verse windows are accepted only when they
carry beat-relative vocal timing, are distinct from the recurrent chorus, sit
at the expected positions before/between chorus anchors, share measured source
harmonic structure, and remain lower-energy than the chorus. Without those
signals the detector abstains. Each interval ends at the next opposite-role
anchor; a same-role hook reprise cannot extend a chorus through an unverified
breakdown or outro. Without later opposite-role evidence, the final anchor is
bounded to its directly observed eight bars. Other sections remain
structural/unknown. Source-section IDs and timing are not rewritten.

The real persisted save/reopen/edit/restore/export route was rerun on the actual
separated September and Queen files. Against the owner's approximate September
section notes, the same full-song route changed from engine 1.10 to 1.11:

* September's owner-note verse/chorus role-time score increased from **34.33%**
  to **78.30%**; claimed coverage increased from **21.37%** to **51.57%**.
* Precision among claims changed from **89.60%** to **84.69%**. This small
  precision loss is a real tradeoff for roughly 2.3× more correctly covered
  verse/chorus time; it should not be hidden.
* Verse F1 changed **0.596→0.880** and chorus F1 **0.384→0.725**.
* Queen still abstains with zero verse/chorus labels. The new distinct-verse
  path does not help when a track has no qualifying recurrent eight-bar chorus;
  the route produced the same labels and metrics as engine 1.11 on both
  separated-stem fixtures. This is a targeted logic correction, not a measured
  accuracy gain on the current two-track corpus.

An exploratory full-track short-hook comparison is not production code. A
shift-tolerant four-bar vocal/chroma/timing score found one Queen pair inside
the annotated first and second choruses, but the same exploratory gates yielded
176 September pairs, 137 crossing annotated section roles. Band-limited vocal
onset flux did not remove the cross-role matches, and the existing stricter
source phrase matcher found no repeats in either full track. Do not lower the
repeat threshold or label a short motif as a whole chorus; the current signals
do not separate repeated hooks from reused material in breakdowns/outros.
Word/lyric transcription is not implemented in the local vocal-analysis path.

These are **provisional**, owner-authored approximate boundaries from one
annotated track, not two independent reviewers or a broad accuracy benchmark.
They are useful comparative evidence for this iteration, not proof of Stem.fm
parity, generalization, lyric recognition, or listening quality. The route
test proves the new labels are produced from real persisted stems and survive
the normal workflow. The final local reports are
`generated-artifacts/waveyard-real-world-acceptance/form-route-acceptance-v112.json`
and `form-provisional-v112.json` (ignored, local audio evidence).

The earlier vocal correction remains in the section history: 1.2.0 pitch
analysis stores pitch-continuity runs, including corrected CMND valley
selection and fractional-period interpolation; coarse vocal activity keeps
unpitched vocal coverage. These are audio observations, not words or lyrics.
Invalid optional timing does not suppress valid PCM recurrence. Section 1.12
consumes those existing persisted checksummed analyses and requires reanalysis;
old results are not relabeled as new.

Historical verification for section engine 1.12: 10 musical-form tests, 7
persisted stem/section tests, API typecheck, and the actual separated-stem
save/reopen/edit/restore/export route passed. That section change did not add a
new model or schema.

## Previous: inferred verse/chorus roles and measured limitations

The earlier 1.9 local source-section worker used **checksum-verified isolated
vocal PCM** and the original full-track PCM. It compared eight-bar
vocal/harmonic contours across distant passages and required two distinct
recurring vocal arrangements, an alternating verse/chorus context and a
measured dynamic lift before assigning either role. The 1.9 engine also compared confidence-qualified, beat-relative
monophonic vocal-pitch-continuity timing when current stored voicing runs exist.
Those runs are supporting audio evidence, **not** words or lyric boundaries.
Repetition or energy alone does not count. Source-only/corrupt/missing stems
and ambiguous songs retain their structural labels; no trained semantic model,
third-party download or confidence-as-probability claim is involved.
Section IDs and coordinates are not changed by this labeling pass. New roles
are persisted through the existing section worker (engine 1.9), consumed by
the existing label display/source-profile and selected-section paths, and
displayed as **inferred, unverified hypotheses**, not certain form labels.

**Real route verification:** completed separation assets for September and
Another One Bites the Dust, a fresh isolated database, the production section
worker, source/profile loader, plan/render and saved/reopened/edited/exported
Studio arrangement all passed. The real fixture previously omitted the
separation jobs' source checksum metadata, so its section worker had been
silently exercising source-only analysis. The fixture now supplies the real
checksum provenance, enabling the actual verified vocal stems. The stored
September sections included **4 inferred verse + 3 inferred chorus windows**;
the Queen sections abstained. No structurally inferred label was renamed
simply because it was repeated. The 215-second render still had zero clipped
frames; no improved audible mashup quality was demonstrated.

**Second full-track result:** the 1.9 route repeated the complete persisted
analysis-to-export run with pitch-continuity timing attached. It produced the
same seven September labels, zero Queen labels, and exactly the same provisional
role-time metrics below. The added timing feature did **not** fix Queen's
abstention or improve measured coverage on this pair.

The failure was measured rather than patched by lowering the threshold.
Queen had 95 full-track eight-bar windows, 78 with sufficient vocal coverage,
and **no** repeated-vocal groups met the existing 0.78 similarity requirement.
The strongest distant pair (around 55 and 190 seconds) scored 0.604 overall:
vocal chroma 0.461, stored pitch-run timing 0.365, backing 0.984, and only
0.96 dB of lift. In other words, the backing riff repeats strongly while the
isolated vocal evidence does not; lowering the combined threshold risks
mistaking the repetitive bass for a repeated chorus.
The monophonic pitch detector voiced only **1,107 of 7,438 frames (14.9%)** on
that separated vocal stem. An offline four-bar contour probe found its best
match (0.754) between roughly 26 and 52 seconds—across the owner's annotated
verse-to-chorus change. That is not enough evidence to shorten windows or
lower gates safely.

**Before/after versus the owner's approximate notes:** v2 production capture
from the prior section engine assigned zero roles to both songs. The newer
engine's provisional role comparison finds:

| Source | Correct verse ms / reference | Correct chorus ms / reference | Extra claimed ms | Role-time overlap |
| --- | ---: | ---: | ---: | ---: |
| September | 26,185 / 61,000 | 15,008 / 59,000 | 4,783 | 34.33% |
| Queen | 0 / 26,000 | 0 / 62,000 | 0 | 0% |
| Combined | 26,185 / 87,000 | 15,008 / 121,000 | 4,783 | **19.80%** |

Precision among claimed, owner-reviewed time is **89.60%**, but it is only a
selective hypothesis score: most reviewed verse/chorus time was **missed**.
Queen produced no role predictions; precision there is undefined, not 100%.
The metric counts abstentions as misses, and penalizes chorus predictions
extending into the owner's breakdown and verse predictions outside a verse.
The source-pinned single-listener notes are approximate, not independently
adjudicated, and the analysis scale was developed while inspecting these
recordings: **these numbers are in-sample diagnostics, not a validated or
generalizable accuracy claim**. No boundary-tolerance credit is applied.
Results can be reproduced using:

```
node scripts/waveyard-ground-truth-evaluation.mjs --provisional-form \
  scripts/fixtures/waveyard-ground-truth/owner-form-notes-v1.json \
  generated-artifacts/waveyard-real-world-acceptance/form-route-acceptance.json \
  generated-artifacts/waveyard-real-world-acceptance/form-provisional-after.json
```

The full-audio manifest and production route capture in `generated-artifacts/`
are intentionally ignored; they must be generated locally from the owner's
authorized recordings before that command can run. Only the short timestamp
reference and evaluator are committed, not the songs or rendered output.

The normal evaluation still requires two blind independently reviewed,
adjudicated, source-licensed references before formal precision/recall can
be claimed. When genuine verse/chorus predictions and those references
are supplied, its semantic scorer now measures exact-time per-class
precision/recall/F1 independently of structural-boundary accuracy.
The high-value gap is now Queen's complete abstention and the low recall on
September. Do **not** tune thresholds against the same two recordings and
advertise the increased in-sample score as musical understanding; obtain an
independent held-out reference set first.

## Previous verse/chorus baseline — no semantic predictions

At `75cdc0a1`, inspection of the production section worker and the real
persisted profiles from the latest Queen/September route acceptance found:

| Recording | Persisted windows | Labels | Verse/chorus predictions |
| --- | ---: | --- | ---: |
| Another One Bites the Dust | 30 | 28 section, 1 energy-rise, 1 energy-drop | 0 |
| September | 30 | 27 section, 2 energy-rise, 1 energy-drop | 0 |

These are structural/energy observations, not semantic classifications.
Semantic prediction coverage is **0 of 60 windows** on this pair. Verse/chorus
accuracy, precision, recall and F1 are **unavailable**, not established at 0%
or any other percentage. No verse/chorus classifier is wired into this producer.
Finding a nearby structural boundary does not count as correctly naming a verse.

The existing evaluation command was rerun against the existing v2 capture and
reference template. Prediction-format validation passed, but scoring remained
blocked: both recordings lack documented reference rights, completed independent
reviews and adjudication. That capture is historical, not a new current-revision
prediction run. Current-output counts above come from the latest persisted route
profiles, not the historical capture. Owner notes remain exploratory references,
not adjudicated accuracy ground truth.

To establish an accuracy claim requires **both** an actual semantic prediction
path (with explicit unknown/abstention) **and** independently reviewed, source-pinned
reference sections. Report per-class verse/chorus precision/recall/F1, confusion,
time-weighted coverage and timing tolerance separately from structural-boundary
metrics. Until those inputs exist, do not describe this as merely missing test
coverage or publish a fabricated accuracy score.

## Current musical-intelligence change — score the vocal material actually placed

Starting checkout was clean at `868ebec6` on
`jules-2321982355158174303-7f554415`, matching its remote. No branch switch,
history rewrite, PR merge, new model dependency or UI redesign was performed.

**Production path inspected:** decoded source PCM → existing source/section
analysis and rolling fingerprints → persisted current source/stem analysis →
`studio/mashup-sources.ts` (checksum/separation-bound vocal pitch observations,
voiced runs and backing chord events) → `studio/mashup.ts` ranking/plan →
existing mashup route render and persisted Studio arrangement/export.
Structural windows remain distinct from semantic form and lyric phrases.

**Implemented:**
* Planner v5 scores vocal-to-chord agreement over the entire audible vocal body
  that each candidate offset would place, not only the short window that
  discovered the offset. This changes both rolling-window and section discovery.
  Original ranking weights, confidence gates, tempo/key protections and
  missing-evidence fallback are unchanged. Repeated offsets share a bounded
  cache; unrankable feature pairs do not trigger whole-body scans.
* A real separated-song run exposed a separate evidence-loss bug: the harmony
  workers rejected a complete timeline when decoded duration exceeded rounded
  source metadata by a fraction of a second. Both harmonic workers now validate
  against decoded audio first, conservatively crop only that sub-second tail
  to the existing source timeline, and still reject corrupt observations or
  discrepancies of a second or more. Original audio is never changed.
* The existing real-route fixture now persists actual vocal pitch observations
  and runs the existing isolated-backing harmony worker. Previously it saved
  voiced runs alone and did not exercise this harmonic decision path. An optional
  `WAVEYARD_MASHUP_PROFILE_REPORT_PATH` exports the actual persisted profiles for
  comparison, without introducing another analyzer/evaluation system.

**Evidence, kept separate:**
* Controlled known-note regression: both discovery paths previously chose the
  locally fitting opening at 0ms despite later harmonic disagreement. Both now
  choose the sustained-support placement at 8000ms, retain both vocal runs and
  render at that placement. The exact new regressions fail against the starting
  planner and pass against v5. Missing observations retain the original choice.
* Real September separated backing: decoded **215137ms**, metadata **215000ms**.
  The old validator rejected all **108** windows; the corrected worker retains
  108 bounded windows, **36** with accepted chord estimates. The real persisted
  Queen vocal profile carries **7438** pitch frames. These are analyzer
  observations, not independently verified notes/chords.
* On that real pair, v4 and v5 both retain the **279ms** fallback entry and
  **zero rankable passages**. Queen's confidence-limited passage features still
  prevent an evidence-backed match. There is **no demonstrated audible
  improvement on this pair**. No gate was lowered to fabricate one.
* The full real PostgreSQL route acceptance passes: plan/render → save/reopen →
  edit/restore/export, using existing separated recordings. Output was **215s,
  stereo 44.1kHz**, peak **0.432434**, RMS **0.037937**, **0 clipped frames**.
  This is signal/persistence evidence, not a listening-quality result. Its old
  unconditional “at least one ranked passage” assertion was replaced with
  accounting plus explicit no-selection/fallback checks when evidence yields none.
* Other checks: planner **32/32**; full-length/regression/bed **19/19**;
  harmony and persisted stem-worker **7/7**; API TypeScript check passed.
  The first real runs exposed the harmony failure and the invalid assumption
  that a real recording must yield a candidate; only the final run passed.
  Reports remain local/ignored under
  `generated-artifacts/waveyard-real-world-acceptance/full-placement-*.json`.

**Next highest-value work:** investigate why the real Queen route produces
zero-confidence passage features, measuring local beat/feature reliability
without authorizing untrusted stretching. After that, complete independently
reviewed phrase/form validation and rendered masking/phrase-continuity checks.
Semantic verse/chorus accuracy, general musical quality, and Stem.fm parity
remain unproven; this is a focused upgrade, not completion of the entire brief.

## Current verification — alternative live vocal entries

* The vocal source picker keeps its existing one-tap swap and now offers
  **Compare entry windows** as a separate, non-saving action. Up to five
  distinct alternatives expose donor times, rhythm/harmony similarity,
  duration fit, measurement confidence, boundary confidence and beat evidence.
  Scores are not advertised as musical-quality ratings or lyric recognition.
* Donor-only auditions use the actual selected vocal asset, are capped to the
  reviewed window, and stop on close/source changes. The listener may explicitly
  pause the mix for comparison. This browser-media preview is outside the mix
  recording and does not reproduce final WSOLA/key correction/output processing.
* Applying a reviewed match reprojects its offset against the live transport.
  An expired window, seek outside it, or changed tempo ratio requires refreshing;
  it cannot silently apply a stale start. Explicit manual starts and the existing
  automatic alignment fallback remain available and use the existing saved-swap API.
* Detailed alternatives require full session/donor analysis. Library-only
  summaries omit rolling windows; the picker explains adding the donor to the
  session rather than inventing evidence. Missing evidence never blocks a manual
  or ordinary swap. No similarity/confidence threshold was relaxed.
* Verified: frontend TypeScript check; session logic **57/57**; Chromium 155
  `node scripts/waveyard-live-stems.mjs --entry-audition-only`.
  The focused browser fixture checks evidence display, audition without a swap
  write, stop/close cleanup, applying/reopening an exact offset, an existing manual
  override, stale-window refusal, missing-evidence fallback and a 390px layout.
  It uses generated PCM and **mocked session persistence**, not PostgreSQL or
  human-reviewed music. Workflow startup and a mobile Waveyard landing screenshot
  were also checked; neither proves physical-device behavior.
* This delivers selection controls, **not better real-song detection**. The
  six-track result below is unchanged. Real persisted September/Queen offsets
  and independent musical validation remain outstanding.

## Current real-song result — full-track live alignment probe

* The current live section-alignment helper was exercised against all six complete uploaded
  recordings, using their pinned source hashes: 215.14–405.93 seconds each,
  255 detected sections total. The offline evaluator compared 26,825 section
  pairs and tested 3,180 rolling-window positions across all 30 ordered
  track-pair directions.
* **Measured result:** no rolling feature window produced an accepted section
  alignment. These eight-beat fingerprints are not vocal/lyric phrase
  boundaries. Confidence gates allowed a beat-offset fallback for 197 positions
  across two directions (September ↔ Stayin' Alive); the other 2,983 positions
  had no automatic offset. On the primary September ↔ Another One Bites the
  Dust pair, both directions had zero accepted section-window alignments and
  zero beat-fallback positions across 155 rolling windows. The offline Queen source
  analysis reported BPM confidence 0.426 and beat confidence 0.234, below the
  current alignment gates.
* **Interpretation limit:** this is a source-PCM/offline analysis run, not a
  database-backed separation-to-mixer run or a lyric-phrase detector. Its zero
  candidate count is not evidence of zero false matches or musical
  incompatibility. The report keeps correct matches, misses, false matches,
  and offset error null because no independent adjudicated phrase-pair labels
  exist. The coarse owner section notes in chat do not supply phrase-pair
  ground truth.
* **Verification:** the six-full-track acceptance test passes, as do
  `session-logic.test.ts` 56/56 and the ground-truth evaluator 12/12. The
  ignored local report is
  `generated-artifacts/waveyard-real-world-acceptance/alignment-probe-six-tracks-20261113.json`.
  It contains the per-track-pair alignment/fallback counts and explicitly blocked
  ground-truth metrics. No threshold was tuned to this dataset.

## Current verification — pitch lock with multiple live donors

* The browser acceptance fixture now loads two different swapped stems on each
  deck, then toggles pitch lock during a 1.10× crossfade. It measures each
  donor's actual worklet output separately, verifies the old buffer sources
  stopped, checks alignment to each deck clock, disables pitch lock to confirm
  all donors follow varispeed, then re-locks and completes the handoff.
* **Chromium 155 evidence:** donor sources at 230, 410, 370 and 130 Hz measured
  233.33, 408.33, 370.59 and 130.09 Hz with pitch lock; at 1.10× pitch-follow
  they measured 253.45, 450, 408.33 and 143.18 Hz. Re-lock returned them to
  229.69, 408.33, 370.59 and 130.09 Hz. Both incoming-deck donors remained
  audible and pitch-locked after handoff.
* **Verification:** `node scripts/waveyard-live-stems.mjs --pitch-transition-only`
  passes and emits `MULTI_DONOR_PITCH_LOCK_EVIDENCE`; the live stem layer suite
  passes 132/132. These are synthetic sine fixtures measured in Chromium, not
  separated music, cross-browser coverage, or physical-device evidence.

## Current implementation — bar actions require stable downbeat evidence

* Source analysis now compares onset-envelope accents across the four phases of
  a measured beat grid in overlapping four-bar windows. It emits a downbeat grid
  only when every window supports the same phase and the measured beat evidence
  is reliable; a pickup may begin on a non-zero phase. This identifies a
  repeating four-beat accent pattern, not time signature or semantic song form.
  Uniform pulses, weak evidence, short inputs and inconsistent openings produce
  no usable grid. Confidence is an evidence score, not a probability of musical
  correctness.
* Accepted positions are persisted in `source_analyses.downbeat_grid` with
  `downbeat_confidence`. The worker bounds them to the decoded source and checks
  that they follow the measured beat grid at four-beat intervals. Session APIs
  expose them only for current analysis provenance, a reliable beat grid and
  downbeat confidence at or above 0.65.
* Bar snap and one-/two-bar loops are disabled with an explanation when those
  conditions are absent. Saved bar actions do not silently fall back to beat
  snap; they apply immediately with an explicit unavailable message. Beat loops
  and beat snap remain independently available from the measured pulse.
* Migrations `lib/arena/drizzle/0029_source_analysis_downbeats.sql` and
  `lib/arena/desktop-migrations/0031_source_analysis_downbeats.sql` add nullable
  evidence columns. Existing analyses remain null; no broad reanalysis is
  triggered. The additive columns were applied to the development database and
  the API was restarted; production is not migrated.
* **Real-file check:** full decodes of the supplied 215-second September and
  223-second Another One Bites the Dust recordings both produced no usable
  downbeat grid. September had BPM 126.048 and persisted beat confidence 0.805,
  but downbeat confidence was 0; Another One measured BPM 109.957 and beat
  confidence 0.234, below the downbeat estimator's input gate. This shows the
  current gate refuses these two recordings; it does not measure accuracy
  against manually verified bar boundaries.
* **Verification:** downbeat/DJ/session tests pass 84/84. The persisted session
  service, retry and recovery suites pass 58 tests; 5 optional heavy-separation
  cases are skipped. ArenaForge and API-server typechecks pass after rebuilding
  the database project declarations. The signed-in bar controls and browser
  smoke are not verified here. No manually verified real-song downbeat
  evaluation has been run; synthetic signal tests establish gating behavior,
  not musical accuracy.

## Current implementation — live stem swaps honor beat snap

* When Snap is enabled on a playing active deck with a reliable measured beat
  grid, a saved donor replacement is scheduled on the next verified receiving
  track boundary. The donor buffer, the pitch-preserving AudioWorklet path and
  the base/donor gain crossfade all use the AudioContext clock; the UI timer is
  not responsible for the audible start.
* Preparation that reaches the boundary late falls back to an immediate ready
  swap and reports that the beat was missed. Missing/weak beat evidence reports
  that snap was unavailable. If playback pauses during preparation, the donor
  is prepared for resume without claiming a snapped activation. Cancellation
  before the boundary stops the future source and retains the currently audible
  layer.
* A configured bar snap uses the supported measured downbeat positions. If the
  grid is absent, weak or cannot be mapped to the audio clock, no bar claim is
  made and the swap follows the explicit unavailable/immediate path. Snap-off
  replacements remain immediate.
* **Verification:** focused live-stem and session-logic tests pass 187/187;
  ArenaForge typecheck and `git diff --check` pass. The Waveyard mobile smoke
  passes, including its existing browser audio and layout acceptance cases.
  Those browser audio fixtures use deterministic PCM and do not prove that a
  real-song swap sounds musically correct or sample-locked on a physical device.

## Current implementation — live phrase alignment tolerates weak unrelated sections

* Live phrase matching no longer fails for an entire track because some
  unrelated section boundaries have low structural confidence. The active
  recipient section and each donor candidate are still individually gated at
  0.6; weak active passages keep the beat-phase/manual fallback.
* Checksum-current rolling rhythm/chroma windows may be compared at native pace
  when both beat grids have confidence of at least 0.6, even if whole-track BPM
  confidence is lower. This does not authorize tempo stretching: uncertain BPM
  keeps the donor at 1×, and candidate windows must still meet the existing
  duration and rhythm/harmony similarity thresholds.
* **Real-track evidence:** the current full-track analyses of the supplied
  September and Another One Bites the Dust recordings contain 34 and 25
  sections; 11 and 14 sections, respectively, have structural confidence below
  0.6. The previous whole-list confidence check therefore rejected both tracks
  before it could consider a strong local passage. Their beat-grid confidences
  are 0.833 and 0.642, while the latter's whole-track BPM confidence is 0.426.
  The existing real mashup-route capture found no strong cross-song candidate:
  its selected relative score was 0.567, with 0.497 onset-rhythm similarity and
  0.246 harmony similarity. The new behavior permits evidence checks where
  locally justified, but these recordings do not demonstrate a successful
  automatic live match or a listenable mashup.
* **Verification:** `session-logic.test.ts` passes 53/53, including regressions
  for weak sections elsewhere in either track and for native-pace matching with
  uncertain global BPM. ArenaForge typecheck and
  `node scripts/arena-smoke.mjs --waveyard-mobile-only` pass. Listening quality
  and a real cross-song window match remain unverified. The full configured test
  workflow separately timed out waiting for a live-stem browser response; it
  did not report a failure in section-matching logic.

## Current implementation — editable vocal entry points and repeated vocal-activity evidence

* **Live vocal swaps:** the session picker now keeps open after choosing a vocal
  donor and exposes a donor-time slider. Users can select an exact source start
  or snap to checksum-current isolated vocal activity, pitch-continuity phrase
  candidates, or detected section boundaries. Applying a start persists it
  separately from the recipient's swap time in
  `wy_listen_session_swaps.donor_entry_offset_ms`; playback maps the selected
  donor time through any supported tempo stretch. “Automatic alignment” clears
  the manual choice and restores the existing section/beat fallback.
  The development schema was pushed and the nullable integer column was
  verified in PostgreSQL; production was not changed.
* **Evidence boundaries:** only completed vocal analysis tied to the current
  source/stem IDs, checksums, engine, and version is offered. Starts beyond the
  decoded source or vocal stem are excluded. The interface distinguishes coarse
  voice activity from pitch-continuity phrase candidates and explicitly says
  neither is word-level transcription; generic section labels are not promised
  to be verses or choruses. Desktop migration
  `0030_live_swap_vocal_entry_offset.sql` adds the nullable donor-time field.
* **Structure evidence:** when repeated audio sections already agree in
  beat-subdivision rhythm and four-bin chroma, matching isolated-vocal activity
  contours can strengthen their label to “repeated audio pattern … vocal-activity
  agreement.” The activity mask requires at least four active bins and at least
  90% contour agreement across occurrences. It does not identify repeated
  lyrics, infer chorus/verse meaning, or establish that a vocal donor will sound
  good over a different track.
* **Verification:** the real PostgreSQL service test checks persisted donor
  entry round-tripping and current-checksum activity/phrase evidence in a donor
  session response. Pure tests cover nearest-point snapping, native/stretch
  donor-clock offsets, matching and mismatching repeated vocal contours, and
  honest labels. These checks do not demonstrate lyric recognition or prove
  that a rendered mashup sounds musically right. Focused typechecks passed;
  relevant pure tests passed 73/73; the PostgreSQL service suite passed 53 with
  5 optional heavy-separation tests skipped. The focused live-donor recovery
  browser check passed. The broader `arena-smoke.mjs --waveyard-mobile-only`
  run did not finish cleanly: one attempt timed out waiting for the pending
  vocal-swap DELETE response; a retry stopped before completing the remaining
  stages. The empty-library preview loaded, but no signed-in live-session UI
  was available for visual verification. Treat the pending-cancel UI and
  real-device behavior as unverified.

## Current implementation — uncertain BPM correction before live stem swaps

* The session live-swap picker labels low-confidence BPM as approximate and
  uncertain instead of presenting it as an exact tempo. The same uncertainty
  is visible in the session deck and library player.
* Users can set or clear a 40–300 BPM correction for the current track or a
  donor before swapping. Corrections are saved only in browser local storage,
  scoped to that session and device; they do not change the shared analysis row.
  A correction can authorize the modest tempo stretch, but it does not increase
  beat-grid confidence or enable beat alignment. The picker says this directly,
  and swap status identifies when a manual BPM was used.
* A full-file local analysis of the supplied 215.1-second September recording
  measured 126.048 BPM at 0.697 confidence. The supplied 222.7-second Another
  One Bites the Dust recording measured 109.957 BPM at 0.426 confidence; given
  the currently used 0.5 tempo-evidence threshold, the latter stays visibly
  uncertain and will not authorize automatic tempo stretching without a
  correction. This comparison is evidence about these two recordings, not a
  general accuracy benchmark or proof of reliable beat-grid alignment.
* Focused verification: `session-logic.test.ts` passes 46/46 tests, including
  correction range checks, a low-confidence half-time-like estimate that stays
  at native pace, a user-confirmed correction that enables a modest tempo ratio,
  and a check that the correction does not promote weak beat-grid evidence.
  `node scripts/arena-smoke.mjs --waveyard-mobile-only` passes, including the
  portrait keyboard-safe live-swap picker and compact landscape layout.
  ArenaForge typecheck passes. No separated-stem listening comparison was
  performed in this pass.

## Current implementation — separated-bed chord evidence for mashup ranking

* **Production path:** a completed separation now provisions checksum-bound
  chord analysis for one non-vocal stem, preferring `instrumental`, then
  `other`, `piano`, and `guitar`. The local worker verifies the stem file hash,
  decodes its actual PCM, persists the chord events, and recovers interrupted
  jobs at API startup. Source-level harmony remains independently stored.
* **Mashup path:** the plan/render/save route resolves the exact completed bed
  separation first. It loads harmony only from the matching stem asset when its
  source checksum, stem checksum, engine, and version are current. If no valid
  stem result is available, planning falls back to current full-source harmony
  and surfaces that weaker evidence source as a warning. A stale stem analysis
  cannot silently contribute.
* **Persistence:** desktop migration `0029_stem_harmony_analysis.sql` and
  Drizzle migration `0028_stem_harmony_analysis.sql` add stem-scoped analysis
  and event tables. Re-separation deletes its old stem-linked evidence through
  the existing stem foreign-key cascade. The schema is applied to the Replit
  development database with `pnpm --filter @workspace/db run push`; production
  remains untouched and receives schema changes through the normal publish flow.
* **Planning behavior:** for a candidate passage, measured vocal pitch classes
  are mapped through the planned stretch and pitch shift onto the bed's measured
  chord timeline. Their chord-tone share is a soft ranking feature (12% before
  evidence weighting), not a gate. It needs at least six voiced frames and
  coverage of at least half of those frames; absent, stale, sparse, or unknown
  evidence leaves the previous ranking/fallback intact. This is not lyric
  transcription, a dissonance classifier, or proof of a good-sounding mix.
* **Planning behavior:** for a candidate passage, measured vocal pitch classes
  are mapped through the planned stretch and pitch shift onto the bed's measured
  chord timeline. Their chord-tone share is a soft ranking feature (12% before
  evidence weighting), not a gate. It needs at least six voiced frames and
  coverage of at least half of those frames; absent, stale, sparse, or unknown
  evidence leaves the previous ranking/fallback intact. This is not lyric
  transcription, a dissonance classifier, or proof of a good-sounding mix.
* **Harmony/MIDI correction:** the local chord detector stores a top-two
  template-score margin, not a calibrated probability. The shared minimum
  accepted margin is 0.04. Harmony MIDI export previously compared this value
  against 0.6 and then converted it into near-silent note velocity; its default
  now matches the detector's gate and uses a neutral velocity of 80. Callers
  can still set a stricter explicit threshold.
* **Verification:** the current focused batch passed 34 tests across persisted
  mashup/database acceptance, stem analysis, and mashup planning. The targeted
  queue-registration and four-stem separation-to-queue tests passed separately
  (2/2). `pnpm exec tsc --build --pretty false`,
  `pnpm --filter @workspace/api-server run typecheck`, and the API-server build
  passed. The persisted worker test
  decoded a real WAV stem and saved chord events with both checksums; the
  database acceptance test selected those events for the exact bed separation
  and confirmed stale stem evidence falls back to source-mix evidence.
  The separation test confirmed that publishing an `other` stem provisions
  its durable analysis and queue payload.
  The current local detector was also run on the full 222.67-second _Another
  One Bites the Dust_ vocal stem and 215.14-second _September_ non-vocal stem:
  7,438 pitch frames (1,107 voiced), 108 two-second chord windows (36 named),
  and 59 candidates with chord-fit measurements among the planner's returned
  top-eight rankings. The strongest displayed chord-tone share was 0.689.
* **Not proven:** the new worker and persistence tests use generated chord WAVs,
  and the separation integration uses identity inference; no full-length
  commercial track has yet completed this new separated-stem persistence
  path. The harmonic source is one selected stem (often the `other` residual),
  not a sum of all non-vocal layers. The planner selected the same bed window
  with and without the optional chord feature in the earlier real-track probe;
  that selected window had no sufficiently covered chord evidence. No
  listener-rated compatibility, lyric timing, semantic form,
  rendered-mashup quality, or Stem.fm parity is established. The full
  separation test file was terminated by the runner before a suite summary;
  its targeted four-stem queue-provision regression passed.

## Current implementation — tempo-locked vocal-chop patterns

* **Musical position:** generated pad hits now retain their sixteenth-step
  identity and original extracted sample length. Studio BPM changes retime the
  ordinary arrangement clips and cap each hit to the new step while keeping
  its original sample boundary. Preview, persistence, and export continue to
  consume the same clip timeline.
* **Persistence and editing:** migration `0028_remix_chop_grid.sql` adds the
  optional clip fields and backfills existing on-grid sequencer clips with
  their safest known duration. Whole-session saves, versions/restores, track
  edits, and clip moves preserve or deliberately detach the pad identity.
  Ordinary clips are unchanged.
* **Verification:** 18 focused vocal-chop tests passed. The API acceptance
  route test also passed using its synthetic audio fixture and embedded
  PostgreSQL: it created a blank sequencer track from a same-project stem,
  saved and reopened two assigned steps, rejected a stale save, kept the
  existing source clip exactly once, and exported a WAV through the persisted
  version and production media route. PCM checks found audio on both assigned
  steps, silence on the empty step, and no chops in an older version's export.
  `git diff --check` and the API-server package typecheck passed. The automatic
  remix route now builds the full fingerprint evidence from separately
  persisted vocal activity intervals and pitch-continuity phrases instead of
  omitting the newer evidence fields.
* **Not proven:** this sequencer acceptance used generated tones, not a
  real-world separated vocal stem. Export after changing the saved pattern's
  tempo remains unverified. These checks prove persistence and rendering, not
  that a real-world chop pattern sounds musically good.

## Current verification — active separation memory

* **Measurement:** each production inference worker samples
  `process.memoryUsage()` every 500 ms from model-session creation through the
  end of its model pass and after each completed model chunk. The parent
  independently samples process RSS every 100 ms, so ONNX calls that block the
  worker event loop cannot hide short RSS peaks. Both samplers retain only
  maxima and counts; they keep no sample history. RSS is process-wide; heap,
  external memory, and array-buffer counters are for the active worker isolate.
* **Reporting:** schema-v2 real-ORT memory reports record active peaks per model
  pass separately from `postReleaseMemory`, sampled after each complete
  four-model job and the existing worker-teardown settle. These are different
  measurement windows and must not be compared as though they were simultaneous.
  They are sampled maxima, not allocation tracing: a brief worker-isolate
  heap/external peak inside a single native call can still fall between chunk
  callbacks and timer samples.
* **Verification:** sampler unit coverage checks independent counter maxima,
  bounded report shape, and both intervals (4/4). The real-length worker and
  library-responsiveness check passed (1/1). The pinned four-model CPU memory
  acceptance passed six repeated four-second synthetic-input jobs. Active
  process-RSS maxima across those passes were 2,494.5 MiB for `kim_vocal_2`,
  1,488.3 MiB for `kuielab_b_drums`, 1,785.5 MiB for `kuielab_b_bass`, and
  1,823.4 MiB for `kuielab_b_other`; per-worker heap/external/array-buffer
  counters are also in each report. Post-release RSS ranged 766.2–1,330.1 MiB.
  The existing continued-growth check passed at 116.1 MiB against its 128 MiB
  limit, so this is not evidence that peak memory is safe on low-memory machines.
  The responsiveness test is not a paired throughput benchmark, so it does not
  prove that sampling has zero performance cost.
  A six-job rerun after adding per-chunk worker snapshots was terminated by the
  runner before it wrote a report; the exact six-job figures above are from the
  preceding version with the same independent 100 ms RSS sampler. The
  real-length worker test passed again on the final per-chunk-sampling version.
  Tests use the rebuilt worker (`pnpm --filter @workspace/api-server run build`)
  before running the real-ORT acceptance; a stale `dist` worker can report an
  obsolete sampling interval.

## Current verification — full-track vocal activity

* **Implementation:** isolated vocal analysis now persists coarse acoustic activity intervals separately from pitch-continuity runs. Source-linked section fingerprints preserve both signals; sustained two-bar activity entry/dropout can add a `vocal-change` structural event. Repeated-window matching may not erase a measured vocal or stem boundary. This does not detect lyrics or semantic musical form.
* **Persistence and refresh:** migration `0027_vocal_activity_intervals.sql` stores the new evidence in both desktop and Drizzle migration trees. Older local vocal-analysis rows refresh in place when a matching separated stem is provisioned again. Queue identity includes analysis engine/version, and an old queued payload cannot fail a refreshed current-version row.
* **Real-track check:** the full 215.14-second _September_ vocal stem yielded 36 activity intervals and a first sustained-entry boundary at 19.145 s, versus the owner’s approximate ~20 s marker. The full 222.67-second _Another One Bites the Dust_ vocal stem yielded 40 intervals and an entry boundary at 26.389 s, versus ~27 s. These two timing comparisons are within 0.86 s and 0.61 s, respectively, but they are only approximate single-listener checks—not independent accuracy metrics. Interval confidence/strength values are heuristic signal scores, not calibrated probabilities; event strength is a coverage difference.
* **Verification:** 89 focused Waveyard tests passed across vocal activity, section detection, version refresh, stale-job protection, fingerprint persistence/parser, mashup planner, and persisted remix acceptance. `pnpm run typecheck:libs` and `git diff --check` passed.
* **Not proven:** the commercial full-track stem check was offline; the complete current separation-to-database route was not rerun on those tracks. Musical form, phrase/word timing, chorus recurrence accuracy, rendered mashup quality, and independent-review accuracy remain unverified. See [`waveyard-ground-truth-evaluation.md`](./waveyard-ground-truth-evaluation.md) for the evidence boundary and review protocol.

## Current implementation — rolling mashup windows and pitch-aware chops

* **Passage evidence:** current source analysis persists checksum-bound local
  eight-beat rhythm, chroma, and beat-phase windows every four beats across
  longer passages (up to 256 windows per passage). Legacy fingerprints without
  this optional field remain readable. A desktop database round-trip test now
  verifies that these windows survive persistence and reload.
* **Mashup selection:** when both sources have valid local windows and measured
  beat grids, the planner compares voiced-activity windows against candidate
  backing windows throughout the full section instead of only comparing one
  whole-section summary. It samples bounded candidate sets, still uses the
  existing measured rhythm/harmony/phase/tempo evidence, and keeps the safe
  fallback when local evidence is missing. The selected local match changes
  alignment, not the full vocal recording; this is not word-level lyric timing
  or a semantic verse/chorus classifier.
* **Beat tracking:** the local beat-grid estimator now phase-locks against the
  opening attacks, corrects gradual drift from measured local attacks, and
  bounds each correction. Synthetic gradual-drift coverage passes. This is not
  yet a real-song beat-accuracy benchmark.
* **Stem-boundary precedence:** repeat-pattern labels can no longer swallow a
  checksum-verified sustained stem-activity boundary. The persisted worker test
  confirms the boundary and its source-linked evidence survive the database
  route.
* **Sampler controls:** the vocal-chop panel now offers pitch-class and
  estimated-key filters, prefers a diverse set of detected notes, and exposes
  Chopped, Chipmunk (+octave), and Screwed (−octave) sequencing styles instead
  of always sending the same default style.
* **Verification:** 99 focused tests passed across beat analysis (18), section
  structure (12), mashup planning/rendering (26), fingerprint parsing (11),
  persisted fingerprint round-trip (1), persisted stem-activity workflow (5),
  vocal chops (16), and the soul-chef sequencer (10). Workspace typecheck and
  `git diff --check` passed.
* **Not proven:** no independent word/phrase transcription, human annotation
  accuracy, real rendered two-song listening evaluation, or listener-rated
  mashup quality was performed in this change. The new ranking is measured
  relative evidence, not proof that the generated mashup sounds good. Continue
  with local vocal phrase timing and a real full-length rendered-mix acceptance
  before claiming intelligent mashups.

## Current verification — AAC/M4A library import

* **Acceptance command:** `WAVEYARD_RUN_REAL_LIBRARY_M4A=1 pnpm --filter @workspace/scripts exec node --import tsx --test --test-isolation=none "$(pwd)/lib/arena/src/lib/waveyard/library/service.test.ts"`.
* **Codec/import evidence:** FFmpeg generated a disposable one-second, stereo,
  44.1 kHz AAC stream in an M4A/MP4 container. `ffprobe` identified `aac`,
  `mov,mp4,m4a,3gp,3g2,mj2`, 44.1 kHz, and two channels. Library intake used no
  model override and persisted `audio/mp4`, the codec, sample rate, channels,
  and `.m4a` filename; the source checksum remained unchanged.
* **Separation/mixer evidence:** the default four-model CPU recipe completed
  (`kim_vocal_2`, `kuielab_b_drums`, `kuielab_b_bass`, `kuielab_b_other`). Four
  private WAV outputs were decoded, loaded by the live mixer through the private
  asset route, and played. Each isolation control left its matching stem
  audible and muted the other three. The full service suite reported 54 passed,
  4 skipped; the opt-in AAC/M4A acceptance itself passed.
* **Quality/performance boundary:** the fixture is synthetic, so this proves
  codec intake, processing, persistence, and mixer routing—not musical
  separation quality. The whole acceptance took about 45 seconds on Linux CPU;
  it is not Windows throughput evidence. The optional vocal-timing queue logged
  that no local executor was registered, but separation completed successfully.
* **Transition regression:** the existing two-track MP3 acceptance now uses
  four-second synthetic controls so playback does not reach end-of-file during
  the live transition/isolation checks. The filtered regression passed (1/1),
  completing both tracks through the pinned CPU models.

## Current implementation — checksum-bound stem activity and vocal timing

* **Behavior:** after a completed separation publishes its stems, Waveyard records
  the source checksum on that separation job, dispatches a fresh structural
  analysis for those exact source bytes, and automatically queues local
  pitch-continuity analysis for the top-level vocals stem. When vocal analysis
  completes, it dispatches a second structural refresh so persisted passage
  fingerprints can include the newly saved vocal timing. Each refresh has a
  distinct dispatch identity. A separation remains complete if optional vocal
  analysis cannot be queued.
* **Measurement:** the section worker verifies source and stem storage objects
  against their persisted hashes, accepts only top-level stems from a completed
  separation whose recorded source checksum matches, then measures per-bar RMS
  from decoded stem PCM. A candidate `stem-change` boundary requires at least a
  sustained 6 dB shift across two stable bars on each side. A single-bar fill
  is rejected. Vocal timing runs come from the existing local pitch detector,
  bounded to the decoded vocal PCM duration. They describe sustained voiced
  pitch continuity only: not words, lyrics, or semantic vocal phrases.
  Neither signal identifies verse, chorus, breakdown, or musical compatibility.
  Legacy completed separation rows without a recorded source checksum are
  intentionally ignored; re-run separation before their stem activity can be
  trusted.
* **Persistence/UI:** schema-v2 passage fingerprints now carry per-passage
  pitch-continuity run intervals with the exact vocal-analysis and stem identity
  and are versioned as `2.1.0`. The Studio labels these as pitch-continuity runs,
  not phrases or lyrics. Automatic-remix evidence shows their count and voiced
  coverage and the first three measured intervals as context only; none can gate
  compatibility. Old fingerprints
  are invalidated by the engine version bump and can be regenerated by
  analysis/separation.
* **Verification:** persisted PGlite worker acceptance proves checksum-matched
  stem PCM creates source-linked boundary evidence, a separation with a stale
  source checksum is ignored, corrupt optional stems fall back to source-only
  analysis, vocal runs are persisted into only the source passages they overlap,
  stale vocal-stem checksums remove that evidence on refresh, and completion of
  local vocal analysis dispatches a distinct section refresh. Four-stem
  separation also queues the vocal analyzer. Focused tests passed (27/27),
  including the persisted worker and vocal-analysis lifecycle; the four-stem
  separation integration test passed (1/1). Full workspace typecheck and
  `git diff --check` passed.

## Current increment — same-role activity shapes inform live entry ranking

* **Behavior:** current isolated stem PCM is now measured per beat as well as
  per bar. Each rolling passage window stores an eight-beat, locally
  peak-normalized RMS shape for every audible role, with the exact stem asset,
  separation job, and stem checksum. The live picker passes the requested role
  into candidate matching. When the existing rhythm/harmony and vocal-timing
  ranks tie, same-role activity shape resolves the order; the picker displays
  the measurement as structural activity evidence, not as a sound-quality score.
* **Fallback and limits:** missing, stale, incomplete, or effectively silent
  stem evidence is unavailable and does not remove existing candidates. This
  improves where an in-place replacement can enter (for example, matching a
  measured drum dropout); it does not yet dynamically rewrite a donor after
  insertion or prove that the rendered pairing sounds good.
* **Verification:** targeted tests confirm per-beat PCM captures a sustained
  stem dropout, the fingerprint parser keeps its provenance and rejects invalid
  values, the persisted section worker retains the stem identity in its rolling
  windows, and equal musical windows rank the same-role activity match first
  without discarding the alternative. The four focused suites passed (113/113),
  the full workspace typecheck passed, and the Arena preview restarted cleanly.
  A real-song browser audition was not performed in this increment.
* **Real audio measurements:** *September* (215.14 s) produced 11 sustained
  per-stem changes, 9 retained as generic section boundaries after the
  nearby-boundary guard; *Another One Bites the Dust* (222.67 s) produced 7
  changes, 4 retained as boundaries. Examples include a Queen vocal-level rise
  of 43.6 dB at 24.21 s, a bass drop of 9.0 dB at 43.85 s, and an `other`-stem
  drop of 32.2 dB at 89.69 s. This proves the measurements can flow through the
  real PCM decoder and persisted worker path. It is not semantic accuracy or
  listener-rated quality. The recorded audio and stem artifacts are local,
  ignored files; no production database was changed.

  A separate full-length DSP pass over the existing separated vocal WAVs
  measured 7,186 pitch frames / 75 continuity runs for *September* and 7,438
  frames / 89 runs for *Another One Bites the Dust*. The first detected run
  begins at 19.336 s and 25.233 s respectively. The first is near the owner's
  approximate September intro boundary (19–20 s); the Queen run begins about
  1.8 s before the owner's approximate first-verse boundary (27 s). These are
  useful real-track observations, not an accuracy score: pitch voicing can miss
  breathy consonants and can include stem leakage. This standalone DSP pass did
  not write a new database-backed full-track result.
* **Next:** compare vocal runs and generic boundaries against independently
  locked human annotations, then run separated full tracks through persisted
  analysis → automatic arrangement → export → save/reopen and listen. Do not
  tune thresholds or call this lyric, verse/chorus, or mashup-quality
  recognition until those evaluations exist.

## Current vocal increment — prioritize the lead after musical eligibility

For a vocal replacement, confidently matched voiced-run timing now ranks ahead
of small differences in the already-qualified rhythm/harmony score. Candidate
windows still have to pass the existing measured music, duration, beat and
harmonic checks first; vocal timing cannot make an otherwise unsuitable window
eligible. Other stem roles keep their music-first ranking, with vocal timing
only as supporting context.

The one-to-one event match now weights each matched start by the lower of the
two detector confidences, so one weak event has less influence than a strong
one. If paired vocal timing is unavailable, the prior music-based ordering is
preserved. The visible evidence calls this timing, not lyric transcription:
these signal-derived voiced runs do not establish words or verse/chorus labels.

**Verification:** tests confirm the vocal entry match wins over a slightly
stronger rhythm/harmony candidate only after both candidates pass the musical
eligibility checks; an unmatched lower-confidence onset has proportional
influence; and absent vocal evidence preserves the previous ranking. The full
session-logic suite passes (70/70), workspace typecheck passes, and the Arena
preview restarts. This is candidate-selection evidence, not proof of a
better-sounding real-song mix.

## Current implementation — relative-duration vocal-layer candidates

* **Behavior:** the mashup planner now compares whole-bar passages with
  different durations by resampling their per-beat onset shapes to a common
  normalized timeline. It reports duration similarity separately and includes
  it in the uncalibrated relative ranking; exact core-compatibility still
  requires equal phrase lengths and the existing tempo, rhythm, chroma, and
  beat-phase evidence. A mismatch is a ranked context candidate, not an
  equivalence or quality claim. Planner provenance is now version 3 so saved
  arrangements distinguish the revised ranking behavior.
* **User-facing result:** Mashup Studio exposes each donor passage's ranked bed
  alternatives with their proposed entry and separate duration, rhythm,
  harmony, and beat-phase comparisons. The UI continues to call these
  analyzer-defined windows, not verified verse or chorus labels.
* **Verification:** fixtures prove a 16-beat passage can be compared with
  20-beat and 12-beat whole-bar windows, that duration remains visible, and
  that exact-core eligibility is not fabricated. The mashup and compatibility
  suites passed (35/35) before the database fixture was brought in line; the
  final mashup, database round-trip, compatibility, and stem-evidence run passed
  (55/55), and full typecheck passed.
* **Archived-track probe:** re-scoring the existing full-track *Another One
  Bites the Dust* → *September* fingerprints found 533 non-identical whole-bar
  pairs with measured rhythm, chroma, and beat-phase inputs among 850 pairs.
  The best minimum across those three similarities was still low (rhythm 0.346,
  chroma 0.402, phase 0.795; 8 vs 16 beats). This was an exploratory in-memory
  comparison on an older report with absent stem-activity evidence treated as
  unavailable; it is not a new persisted run or a mashup-quality result.
* **Limit:** normalization compares each section's overall shape. It does not
  find a shorter repeated subsection inside a longer section, transcribe lyrics,
  or guarantee syllable-to-beat alignment. Run it against the real September /
  Queen pair and listen to full renders before treating the candidates as
  musically useful.

## Independent full-track ground-truth baseline — 2026-11-12

* **Implementation:** commit `a347f8615d65b8ae4b9d8f912ef79d7ba8c8e522` on `v0/independent-waveyard-eval`, based on `9ac6c612bd8809afb80353c126b494e2ad2b244d`. Adds a versioned two-reviewer annotation template, a provenance-gated evaluator, a blocked report, and protocol documentation; no audio was added to Git.
* **Non-interference:** the production passage-search result now serializes the full feasible bed-candidate list for each donor window, with source checksum, time bounds, existing relative score, detector confidence, transient tie-break score, and the currently selected candidate. The selected candidate remains rank 1. Candidate scoring, filters, thresholds, and selection behavior are unchanged. The new field is optional for compatibility with older saved plans.
* **Evaluation contract:** schema v2 separates semantic section labels from
  structural transition timestamps. Boundary detection uses one-to-one matching
  within a declared 2-second tolerance; candidate-window judgments use IoU 0.5.
  Semantic section accuracy and lyric-phrase timing remain unavailable until
  production predictors emit those respective outputs. Pitch-continuity runs
  are retained as evidence but never scored as lyrics. Full-track metrics require
  two independent blind reviews, adjudication, exact source identity, documented
  rights, producer revision and capture time, and at least 95% section coverage.
* **Current evidence:** `scripts/fixtures/waveyard-ground-truth/pending-report-v2.json`
  is `blocked`; metrics are null. The exact audio files are present only as
  ignored user-uploaded attachments in this Replit workspace, not in Git. Their
  SHA-256s match the prior production manifest and are recorded in the
  annotation and prediction templates. A fresh database-backed production
  acceptance run now exports a complete prediction snapshot to the ignored
  `generated-artifacts/waveyard-real-world-acceptance/predictions-v2-captured.json`:
  25 and 34 source-bound structural sections, 24 and 33 internal boundary
  timestamps, 89 pitch-continuity runs for the donor, and all 17 donor windows
  with feasible ranked bed candidates. Prediction provenance validates for
  producer revision `5699f22100c3128cfdb30019b0aa69751c4edf72`. Section analysis
  now clamps its final persisted windows to decoded PCM length instead of the
  source table's rounded whole-second duration: the two latest captures end at
  222,673 ms versus 222,670 ms metadata and 215,137 ms versus 215,140 ms.
  This fixes trailing-window overrun only; it does not improve the 6/18
  exploratory internal-boundary comparison. The 89 runs are
  not words, syllables, or lyric meanings; the bed track has no pitch-continuity
  analysis in this route direction. The captured report
  `generated-artifacts/waveyard-real-world-acceptance/owner-review-pending-report-v2.json`
  has complete prediction provenance but remains blocked because rights
  evidence, two independent reviews, adjudicated status, and review timestamps
  are absent. An exploratory check against 18 approximate owner-marked starts
  found nearest structural boundaries within 2 seconds for 6/18 and within 1
  second for 1/18. This is not a formal accuracy score or evidence of semantic
  section recognition.
  Production-code inspection confirms these are not semantic section
  predictions: candidate boundaries are local onset-envelope peaks at
  four-beat bar positions, and repeated 2/4/8-bar patterns split the windows.
  The 6/18 comparison therefore cannot distinguish missed song-form changes
  from different structural events. No thresholds were changed to fit these
  notes; independent section annotations are still required before tuning.
* **Additional regression coverage:** the production route test now requires
  full feasible candidate rankings to survive API serialization, in consecutive
  rank order, with the selected candidate first and source-bound passage IDs. A
  fresh real-track acceptance run passed (1/1) and wrote an ignored full-song
  report at
  `generated-artifacts/waveyard-real-world-acceptance/full-track-ground-truth-predictions-capture.json`.
  It covers the 17 real vocal-donor windows and their feasible rankings; the
  run also completed the persisted Studio round-trip and full WAV export. This
  checks evidence transport only; it does not change candidate scoring or
  selection. Do not provide the repository, handoff, or report to blind
  annotators until their independent labels are locked.
* **Verification:** ground-truth evaluator tests 11/11, source-section tests 9/9, local section-rhythm tests 10/10, real production route acceptance 1/1, API TypeScript typecheck, `git diff --check`, and Prettier checks on the evaluation files passed.
* **Next:** establish review authorization, obtain and lock two independent blind section reviews, and adjudicate disagreements. The owner has supplied first-pass listening notes in chat; they are not a second review or a committed annotation file. The vocal detector produces pitch-continuity intervals, not lyric phrases, so do not claim lyric-timing accuracy from the 89 predictions.

## Current verification update — 2026-11-12, whole-track passage search

* **Whole-track search:** the planner now evaluates every confidence-qualified,
  voice-bearing donor section against every checksum-current bed passage,
  including bed passages before the safe fallback entry. It records each
  section's measured time window, voiced-run count, candidate bed window,
  proposed entry, relative score, feature-detector confidence, and reason.
  A candidate is used only when phrase lengths match and rhythm, chroma, and
  beat-phase evidence are present. Transients only break near-ties. The chosen
  passage shifts the complete vocal body; it does not crop away earlier
  material. Incomplete evidence or loss of vocal coverage retains the fallback.
* **User-visible and persisted result:** Mashup Studio lists every evaluated
  donor passage and clearly says that the time windows are not verified
  verse/chorus labels, relative score is not a probability of musical fit, and
  feature confidence is detector confidence rather than predicted sound
  quality. The initial saved remix version records the plan and passage
  evaluations; subsequent named versions carry that provenance. Saved clip
  placement and donor source offsets are covered by the database round-trip
  acceptance test.
* **Real full-track result:** the production route evaluated all 17
  voice-bearing sections from *Another One Bites the Dust* (222.67 s) against
  *September* (215.14 s). Ten donor windows had at least one rankable bed
  candidate; seven had none. The top relative score was 0.567 (not a calibrated
  match probability), selecting donor window 67.860–72.226 s against bed
  window 43.897–47.705 s and proposing a 1.020 s bed entry. The full detected
  vocal body from 24.983–206.960 s remained in the plan. Its minimum reported
  feature confidence was 0.907, which is not confidence that the mashup sounds
  good. The complete 215 s session saved, reopened, edited, restored, and
  exported as stereo 44.1 kHz WAV; the acceptance run passed.
* **Ground-truth boundary:** the owner supplied coarse approximate section
  notes in chat, but they are not committed/adjudicated phrase-pair labels and
  do not cover the full candidate-usefulness review. Therefore this run cannot
  report phrase-match accuracy, missed/false matches, or offset error against
  independent references. Analyzer windows do not prove verse/chorus
  understanding, and no listener-rated mashup quality was measured.
* **Next missing capability:** the fingerprint worker currently gives chroma
  the beat-grid confidence; it does not independently quantify whether a
  passage's harmonic evidence is ambiguous or distinctive. The analysis also
  has no lyric/word timestamps or human-validated form labels. Do not tune
  ranking thresholds or call the selection musically intelligent until those
  missing measurements and listening evidence are evaluated.
* **Verification:** mashup planner tests 24/24, mashup database acceptance
  2/2, synthetic production-route acceptance 1/1, and real full-track
  save/reopen/edit/restore/export route acceptance 1/1 passed. Library,
  API-server, and frontend typechecks and `git diff --check` passed.

## Historical Stage 2 verification — 2026-11-12, durable bass-attack evidence

* **Status:** durable bass analysis and persistence remain current; only the
  transient-driven entry movement documented here is superseded by Stage 3.
* **Durable measurement:** Waveyard now has separate `bass_analyses` and
  `bass_events` records for low-band attacks measured from an isolated bass
  stem. Results are versioned (`arena-js-dsp-bass-lowband` 1.0.0) and bound to
  the source and stem IDs and SHA-256 values. The worker verifies the stored
  stem bytes, then rechecks both asset checksums transactionally before
  persisting events and beat-grid projections. Stale inputs are rejected, and
  interrupted jobs are recovered at API startup.
* **Planner workflow:** a mashup request reuses only complete, current
  persisted bass results. If none exists, the local worker is asked to produce
  one while the current request uses explicitly identified, checksum-verified
  request-time detection. The stem endpoint exposes analysis status and current
  events. A remote bass worker is not configured; hosted runtimes do not claim
  that queued local analysis will run.
* **Schema deployment:** additive migration `0026_bass_stem_analysis.sql` is
  applied to the development database. Production schema application was not
  performed; it remains a separate publish-time step.
* **Historical algorithm result (superseded above):** the production mashup route test processed the
  full 215-second separated bass stem from *September* and persisted 1,833
  low-band attack events. The route then loaded those database events while
  planning the full-length *Another One Bites the Dust* vocal over the
  instrumental bed. Eight of eight early voiced-run starts fell within 90 ms
  of a measured bass attack; the earlier transient-only planner moved the
  entry 952 ms from the initial grid candidate. Stage 3 above removes that
  transient-only objective and is the current behavior.
  The 215-second mashup was saved, reopened, edited, restored and exported by
  the same production acceptance test. Report:
  `generated-artifacts/waveyard-real-world-acceptance/stage2-durable-bass-acceptance.json`.
* **Historical verification:** the local stem-analysis database test passed 1/1, including
  durable event writes, startup recovery, changed-checksum rejection and
  corrupted stored-byte rejection. The synthetic route acceptance passed 1/1,
  proving seeded persisted drum and bass events affect planning. The real-track
  production route acceptance passed 1/1, including the worker-produced bass
  evidence and save/reopen/export workflow. `pnpm --filter
  @workspace/api-server typecheck`, `pnpm run typecheck:libs`, and
  `git diff --check` passed.
* **Limits:** 1,833 events are low-band attack measurements, not bass-note or
  pitch recognition. The eight timing matches demonstrate that persisted
  measurements reached the planner; they do not establish musical
  compatibility, lyric understanding, an intelligent full-song arrangement,
  or listenability. There was no human listening evaluation, and this is one
  song pair, not arbitrary-song proof.

## Historical Stage 1 verification — 2026-11-12, provenance-backed mashup evidence

* **Shared evidence packet:** Waveyard mashup planning now carries one
  versioned, per-source evidence packet for tempo, key, beat grid, sections,
  vocal activity, harmony, drum events, and bass attacks. Each available
  measurement records its source checksum, analysis engine/version, and whether
  it came from saved analysis or the current request. The planner consumes
  checksum-current values while retaining a fallback for older test fixtures.
* **Stale section protection:** mashup source loading now requires the section
  analysis to match the current source analysis and checksum. Individual rows
  must also match the same source/section analysis IDs, checksum, engine/version,
  valid time bounds, and confidence ranges. A stale section row is excluded.
* **Persisted drum reuse:** when a completed drum analysis matches the current
  source and exact saved stem checksums and a supported engine/version, mashup
  planning uses its persisted event timestamps. Otherwise the route explicitly
  warns and uses checksum-verified request-time detection. At this earlier
  checkpoint bass attacks were request-time only; the later Stage 2 update above
  adds checksum-bound persisted bass analysis.
* **User-visible evidence:** Mashup Studio now shows each source's measured or
  unavailable inputs, including the engine/version and saved-versus-current-run
  provenance. This reports measurements; it does not label a track's verse,
  chorus, lyrics, or musical quality.
* **Historical evidence limits (superseded by Stage 3 above):** the route test seeds three deterministic drum events and
  three vocal-activity intervals; the resulting plan moves entry by 500 ms and
  reports 3/3 timestamp matches. This verifies that persisted events drive the
  earlier planner, not that a generated or real mashup is listenable. Stage 3
  now uses checksum-current harmony and passage fingerprints for relative
  cross-song ranking, but did not find an eligible passage for the tested first
  vocal section. Lyric timing, bass-note identity, structural form understanding,
  and human listening quality remain unverified.
* **Verification:** `mashup-db-acceptance.test.ts` 2/2; production route and
  Arena handoff acceptance 1/1; musical evidence provenance tests 2/2; API
  server and ArenaForge typechecks passed; library typecheck and `git diff
  --check` passed. No migration or dependency change was made. Windows and
  human listening were not tested in this pass.
## Historical Stage 2 verification — 2026-11-12, transient-alignment entry comparison

* **Status:** this earlier planner behavior is superseded by the cross-song
  passage decision documented above.
* **Historical behavior:** mashup planning measured transient events from the
  exact latest completed separated bed stems. It verifies each stem file's
  checksum against its saved asset record and accepts only 44.1 kHz stereo
  WAV. The drum detector reports unlabeled full-band transients; the bass
  detector measures spectral changes from 35–250 Hz and rejects frames where
  that band contributes less than 4% of spectral energy. The planner compares
  the first 16 seconds of confidence-qualified voiced-run starts against those
  events, scores the first beat plus the next four trusted beats, and moves the
  entry only when the measured overlap score improves. A bounded 10-minute,
  eight-entry process cache stores event timings only, never audio bytes.
* **Full real-song proof:** the production route acceptance used the real
  separated Queen vocal, September drum stem and September bass stem, persisted
  vocal timing, and an ephemeral PostgreSQL database. It measured eight early
  voiced-run starts: 6/8 fell within 90 ms of a drum transient and 8/8 within
  90 ms of a low-band bass attack. The selected entry moved 952 ms from the
  first grid candidate at 2.009s to 2.961s; the detector's timing-overlap score
  improved by 0.106. A separate route call with a deliberately stale bass-stem
  checksum excluded bass events; the checksum was restored before rendering.
  The full bed remains 215s. Report:
  `generated-artifacts/waveyard-real-world-acceptance/full-vocal-flow-acceptance-final.json`.
* **Important boundary:** this is measurable timing proximity, not proof of a
  listenable or intelligent mashup. The vocal intervals are pitch-tracker
  continuity, not words or syllables. Drum transients are not identified as
  kick/snare/hat, and bass attacks are not bass-note or pitch labels. This does
  not infer lyrics, meter, or musical quality; no human listening evaluation
  was performed. Drum/bass events are computed on demand and held only in a
  bounded process cache; they are not durable analysis records. Automatic vocal
  tempo/key changes remain withheld below their confidence thresholds.
* **Verification:** real-song production route plus persisted save/reopen/export
  acceptance 1/1; mashup planner tests 18/18; local analysis-engine tests 17/17;
  API-server typecheck passed. This closes a measurable timing gap, not the
  larger requirement for full-length arbitrary-song mashups that adapt lyrics,
  bass notes, and distinct drum parts.

## Current verification update — 2026-11-12, full real-stem workflow

* **Real source processing:** two owner-provided full-length recordings
  (September, 215.14s; Another One Bites the Dust, 222.67s) were separated
  with the pinned four-model ONNX CPU recipe. All eight output stems were
  readable stereo 44.1 kHz PCM, full-length, finite, in PCM range, non-silent,
  and above the configured live-swap energy floor. The second separation run
  exceeded the separate playback scheduling limit by 18ms (1,018ms observed
  against a 1,000ms limit); its audio outputs are valid, but that responsiveness
  check is a failure and must not be reported as a full pass.
* **Production mashup and Studio persistence:** the acceptance test ran the
  production analysis/render/save routes against real separated PCM and an
  ephemeral PostgreSQL database. It saved and reopened a four-track session
  (donor vocal plus three instrumental stems), made a version-checked Studio
  edit, restored a saved version, ran the export worker, and downloaded the
  export from the production media endpoint with a matching SHA-256. The
  exported WAV is 215 seconds, stereo 44.1 kHz PCM; peak 0.438 and zero clipped
  frames. Retained report:
  `generated-artifacts/waveyard-real-world-acceptance/full-song-mashup-acceptance.json`.
* **Honest musical boundary:** analysis measured the September bed at 126.048
  BPM with 0.711 confidence and key A major at 0.406; the vocal source was
  measured at 109.957 BPM with 0.435 confidence. Because the vocal tempo and
  key evidence are below trust thresholds, the plan withheld automatic
  stretching and pitch shifting. It lays the full vocal over the separated
  September bed, starting after one bar, and fades at the bed end. This proves
  a complete technical mashup workflow—not structural understanding,
  intelligent compatibility, or that the result sounds good.
* **Real browser live swaps:** Linux Chromium 155 played actual full-length
  separated stems in `SessionExperience`. Vocal and drum donor swaps were
  audible in the captured browser output; unaffected lead stems kept advancing,
  and restoring the original layers succeeded. The session API in this test is
  fixture-backed, so this is playback/control evidence, not project
  persistence. Cold click-to-audible measured 2.118s for vocals and 1.357s for
  drums while fetching/decoding 39.3 MB WAV stems. This is still too slow to
  call an instant swap; warm-selection latency was not separately measured.
  Retained browser report and captures are under
  `generated-artifacts/waveyard-real-world-acceptance/full-song-live-captures/`.
* **Persistence validation fix found by this run:** source and stem duration
  metadata is stored as nearest whole seconds, while real arrangement clips use
  frame-accurate millisecond lengths. A valid 215,137ms clip was rejected
  against 215,000ms metadata during Studio edit/export. The save, clip-edit,
  batch-edit, restore, and export validators now allow only the 500ms maximum
  error introduced by nearest-second rounding; a regression test rejects
  overruns beyond that boundary.
* **Verification:** real-song production route acceptance 1/1; synthetic route
  fallback 1/1; clip editing and render-helper tests 16/16; API-server
  typecheck, browser script syntax check, and `git diff --check` passed. The
  real browser live-stem script passed for both stem types. The full separation
  evidence is objective PCM validation; listening quality remains unevaluated.
* **Artifacts:** route render and Studio WAV export are available locally at
  `generated-artifacts/waveyard-real-world-acceptance/full-song-route-render.wav`
  and `generated-artifacts/waveyard-real-world-acceptance/full-song-studio-export.wav`.
  Generated audio and reports are ignored build artifacts; do not add them to
  Git. Windows, iOS/physical-device performance, and human listening are not
  verified.

## Previous verification update — 2026-11-11, real-audio acceptance boundary

* **Starting revision and scope:** this acceptance pass fast-forwarded the
  shared PR #30 branch to `47acd882` before editing. The changes below are
  limited to test discovery, test-fixture correctness, truthful test labels,
  and retained acceptance evidence; no production audio behavior was changed.
* **Full-track source analysis:** the six checksum-pinned, owner-provided
  recordings were analyzed from beginning to end (215.14–405.93 seconds each;
  1,703.95 seconds total). The run produced 246 section records and evaluated
  24,941 cross-source passage pairs. **Zero** pairs met all compatibility
  gates. Missing measurements include donor vocal activity, anchor
  non-vocal-stem activity, and downbeat confidence. Only one recording had
  both tempo and key confidence at the engine's 0.5 threshold. The result is
  an honest analysis rejection, not a generated mashup.
* **Retained report:** the test now supports `WAVEYARD_ACCEPTANCE_REPORT` and
  refuses to overwrite an existing file or write outside `generated-artifacts`.
  The current full analysis report is
  `generated-artifacts/waveyard-real-world-acceptance/full-track-analysis-47acd882.json`.
  Re-run with six original files using:

  ```sh
  WAVEYARD_ACCEPTANCE_TRACKS="<six full paths separated by the OS path delimiter>" \
  WAVEYARD_ACCEPTANCE_REPORT="generated-artifacts/waveyard-real-world-acceptance/<new-report>.json" \
  node --test scripts/waveyard-cross-track-acceptance.test.mjs
  ```

  This checks the pinned input checksums, full-track durations, section
  fingerprints, and absence of false-positive matches. It does not synthesize
  audio or establish subjective quality.
* **Route acceptance discovery and repair:** running the route test directly
  through `tsx --test` returned TAP `0 tests`; Node interpreted its literal
  `[id]` directory as a glob. Restored the normal-name entry point
  `scripts/waveyard-mashup-route-acceptance.test.ts`, which imports and runs the
  actual route test. Its generated-tone fixture now marks the bed separation
  unavailable for the fallback render, asserts that editable save returns 422
  without creating a partial session, restores the completed run, and then
  verifies successful persistence. The test uses an ephemeral PostgreSQL
  database and the production route, but its PCM is synthetic—not real songs.
* **Synthetic-test wording:** `mashup-full-length.test.ts` uses generated tones
  and click patterns, including a 120-second WAV encode/decode check and plan
  JSON round-trip. Its test names now say “synthetic”; none of those cases is a
  real-song or save/reopen listening acceptance.
* **Existing audition files measured:** seven WAV files under
  `generated-artifacts/waveyard-real-mashup` are 16.470–16.515 seconds,
  44.1 kHz, stereo, 16-bit PCM. They have no clipped samples; each contains a
  0.507–0.513-second interval below −60 dB. There is no source/arrangement
  manifest to establish whether those intervals are intended A/B separators,
  or to verify that the audio matches the planned arrangement. They are not
  full-length mashups.
* **Verification on this pass:** full-track acceptance 1/1; production route
  acceptance 1/1; donor-integrity, mashup, and synthetic full-duration suites
  29/29; database round-trip suites 2/2; workspace typecheck passed. These
  results validate source analysis and individual route/database components,
  not one complete real-song production workflow.
* **What remained unproven at that point:** a single current-HEAD run through
  production separation, mashup generation, real-player swaps, Studio
  edit/export, and save/reopen. The 2026-11-12 update above now covers that
  technical workflow, but still does not establish subjective musical quality
  or physical-device performance.

## Current verification update — 2026-11-10, end-to-end mashup route integration, multi-stem arrangements, and database round-trip acceptance

* **Highest-priority capability completed:** Connected `analyseStereoPcm` directly to the `POST /api/waveyard/projects/[id]/mashup` route workflow. When either selected track lacks formal BPM or musical key analysis, raw decoded audio PCM is analysed on the fly using native autocorrelation and spectral/chroma DSP to populate the source profile before planning, rendering, or persisting. The resulting analysis is persisted to the `sourceAnalyses` table using canonical desktop provenance (`arena-js-dsp` v1.4.0) to prevent redundant re-analysis.
* **Stem run reconciliation & save safety:** Updated `action === "save"` to use `findBedSource(projectId, bedId)`, guaranteeing that only stems from the latest completed separation run (or single instrumental stem) are saved into `remixTracks`, matching the render path. Added validation ensuring vocal separation jobs are complete (`status === 'complete'`) and requiring both vocal and bed stems before saving to avoid single-stem incomplete remix sessions.
* **Vocal tempo adoption:** When bed BPM is unanalyzed but vocal BPM is verified, `planMashup` now adopts the vocal BPM as the master tempo rather than falling back to an unverified duration guess.
* **Checksum & provenance validation:** Updated `loadSourceProfile` in `lib/arena/src/lib/waveyard/studio/mashup-sources.ts` to verify source checksum matches `sourceChecksumSha256` and `status === 'complete'`, preventing consumption of stale or unverified analyses.
* **Intelligent multi-stem arrangement:** Enhanced `renderMashup` and route rendering so discrete stems receive structured timeline placements with role-aware dynamic gains without duplicating bed audio.
* **Genuine database round-trip acceptance:** Created and passed `lib/arena/src/lib/waveyard/studio/mashup-db-acceptance.test.ts` running against PGlite with canonical desktop migrations. Verified the full lifecycle: creating project, source assets, and stem assets; executing the mashup save transaction into `remixSessions`, `remixTracks`, and `remixClips`; querying and verifying tracks and clips from the database; and updating track volume, clip gain, and master volume with proper session version incrementation.
* **Synthetic-signal & 4-plan coverage:** `mashup-full-length.test.ts` uses generated tones and click patterns to test tempo divergence (85 vs 135 BPM), on-the-fly analysis, harmonic adaptation, and a 120-second multi-stem WAV encode/decode plus plan-serialization round-trip. It does not use real recordings or persist and reopen a Studio session. Passed all 15 unit tests in `mashup.test.ts`.
* **Automatic musical analysis reliability:** Enforced `trustedAnalysisKey` and `trustedAnalysisBpm` in mashup planning; low-confidence keys withhold automatic pitch shifting (0 semitones); removed fabricated confidence in section-derived fallback estimates; integrated beat grid end-to-end; failed closed in `latestStem` when separation job rows are missing; and strengthened multi-window tempo testing.
* **Files changed:** `artifacts/api-server/src/imported/waveyard/projects/[id]/mashup/route.ts`, `lib/arena/src/lib/waveyard/studio/mashup-sources.ts`, `lib/arena/src/lib/waveyard/studio/mashup.ts`, `lib/arena/src/lib/waveyard/studio/analysis-reliability.test.ts`, `lib/arena/src/lib/waveyard/studio/mashup-db-acceptance.test.ts`, and this handoff.
* **Verification:** Passed all 158 test cases cleanly across Waveyard studio test suites (`donor-stem-integrity.test.ts`, `analysis-reliability.test.ts`, `mashup-db-acceptance.test.ts`, `mashup-full-length.test.ts`, `mashup.test.ts`, `mashup-regression.test.ts`, `mashup-bed.test.ts`), plus 15/15 passing tests in `seed-http.test.ts`; full workspace `pnpm run typecheck` passed cleanly across libraries, API server, ArenaForge, mockup sandbox, and scripts with zero errors; `git diff --check` cleanly passed.
* **Exact Git revision:** `2435a269fe80c4c469d410eed7481a935829fbcc`.
* **Agent B Coverage Matrix (Donor-Stem Integrity):**
  - Completed-run provenance: `donor-stem-integrity.test.ts` (Test 1) — PASS
  - Retry isolation: `donor-stem-integrity.test.ts` (Test 2) — PASS
  - Failed/cancelled exclusion: `donor-stem-integrity.test.ts` (Test 3) — PASS
  - No mixed-run stems: `donor-stem-integrity.test.ts` (Test 4) — PASS
  - PCM validation: `donor-stem-integrity.test.ts` (Test 5) — PASS
  - Vocal isolation: `donor-stem-integrity.test.ts` (Test 6) — PASS
  - Instrumental transformation safety: `donor-stem-integrity.test.ts` (Test 7) — PASS
  - Missing optional stems: `donor-stem-integrity.test.ts` (Test 8) — PASS
  - Donor pitch preservation via autocorrelation: `donor-stem-integrity.test.ts` (Test 9) — PASS
  - Duplicate stem type rejection: `donor-stem-integrity.test.ts` (Test 10) — PASS
* **Remaining limitation:** Subjective musical quality of arbitrary song mashups depends on source stem separation quality and listening evaluation; fallback decisions preserve provenance and explain all assumptions.

## Current verification update — 2026-11-10, fallback renderability checks

* **Highest-priority follow-up:** corrected the automatic-remix fallback assertions to follow the actual persisted track ordering and to verify instrumental fallback removes vocals. The fallback remains conservative: both complete sources are represented, source windows alternate across the full timeline, and no untrusted tempo/key/beat transforms are enabled.
* **Files changed:** `lib/arena/src/lib/waveyard/types/__tests__/automatic-remix.test.ts` and this handoff.
* **Verification:** the focused `tsx --test` run passed 23/23 across automatic-remix and render-helper tests; `pnpm run typecheck:libs` passed; `git diff --check` passed.
* **Remaining limitation:** real-song analysis → render → WAV export → save/reopen evidence is still pending; this validates plan/render-helper compatibility, not subjective audio quality.
* **Exact Git revision:** `6cadad5d76e7c12408bccd7975fcfccb6cdb8209`.

Living document for every human or AI agent working on Arena. **Update it in
the same PR as any change that alters status, priorities or the ledger.**
Last updated: 2026-11-12.

## Current verification update — 2026-11-10, fallback reachability fix

* **Highest-priority fix:** removed the stale `hybrid_evidence_unavailable` early return that made the conservative full-song fallback unreachable whenever the anchor lacked trusted structure. Instrumental mode now removes vocals correctly from source-qualified fallback track IDs.
* **Files changed:** `lib/arena/src/lib/waveyard/types/automatic-remix.ts` and this handoff.
* **Verification:** repository `pnpm run typecheck` passes across libraries, API server, ArenaForge, mockup sandbox, and scripts. `git diff --check` is required before commit. The focused automatic-remix test remains blocked because this checkout does not provide `tsx`.
* **Remaining limitation:** real-song render/export/save-reopen evidence is still pending; this fix makes the existing fallback reachable but does not add a second renderer or claim musical quality.
* **Exact Git revision:** `4a6ad6697e3de6e6761a1da653a470b9a2c47d31`.

## Current verification update — 2026-11-10, full-song fallback vertical slice

* **Implementation completed:** `buildAutomaticRemixPlan` no longer rejects a requested hybrid solely because passage evidence is missing or no pair clears the existing confidence gates. It preserves those gates and falls back to the existing persisted `AutomaticRemixPlan`/`RemixClip` shape: every usable stem from both complete sources is arranged as alternating first-half/second-half passages across a continuous timeline. The fallback makes no unverified BPM, key, or beat-snap claim, uses conservative gain and short fades, and records notices/decisions explaining the evidence boundary.
* **Files changed:** `lib/arena/src/lib/waveyard/types/automatic-remix.ts` and `lib/arena/src/lib/waveyard/types/__tests__/automatic-remix.test.ts`. This is intentionally inside the existing arranger; no second renderer, persistence model, or UI engine was introduced.
* **Test evidence:** Added coverage proving a difficult pair with generic/unavailable section evidence produces eight stem tracks, two clips per source track, alternating timeline ownership, and conservative beat/key flags. Existing compatible, low-confidence, provenance, semantic-label, and empty-source cases remain covered. The focused test could not execute in this checkout because `tsx` is not installed; `pnpm run typecheck` passes for libraries, API server, ArenaForge, mockup sandbox, and scripts; `git diff --check` passes.
* **Real-song evidence:** No real-song render was run in this task because the checked-out acceptance recordings are not present in the repository and the focused test runner dependency is unavailable. The new fallback is designed to accept those difficult pairs, but continuous audio quality, WAV export, and save/reopen still require the existing real-stem acceptance harness to be run with the supplied recordings.
* **Remaining limitations:** This slice is an arrangement decision, not a new DSP renderer. It does not yet time-stretch, pitch-shift, isolate stems, or synthesize beat/bar transitions for the fallback; it deliberately preserves source timing and provenance. The existing rendering/export path must consume the generated clips, and real separated-stem acceptance remains required before claiming listening quality.
* **Exact Git revision:** `00214f08712e1a912f6cb988626e86fc6df27ce0`.

## Current verification update — 2026-11-10, Waveyard cross-song passage compatibility

* **Preserved checkout:** still on `arena/convergence-2026-11-07` at
  `52a0ba903854234a135e583814cb7ba1be73d3e7`, five commits ahead of
  `origin/arena/convergence-2026-11-07`. This work is local and uncommitted;
  no commits, pushes, merges, branch switches or history edits were made. The
  user-provided audio remains untracked and is not part of the change.
* **Persisted evidence:** source-section engine provenance is now 1.5.0.
  Each source section can retain a checksum- and beat-range-bound passage
  fingerprint: a four-subdivision-per-beat onset pattern (length varies with
  the phrase), four-window/12-pitch-class chroma
  sequence, four-subdivision beat-phase profile and source RMS energy. The
  record also has explicit `measured` / `unavailable` slots for downbeat
  confidence, vocal activity and non-vocal instrument density. The section
  worker currently measures the first four from source PCM; current isolated
  vocal phrase coverage is attached by the automatic-remix route when matching
  stem/source provenance exists. No downbeat or non-vocal activity detector is
  claimed. Fingerprints are persisted in nullable `source_sections` JSONB;
  additive desktop migration `0025_source_section_passage_fingerprints.sql`
  and a PGlite persist/reload test cover the schema. The development schema
  push completed; production was not changed.
* **Compatibility and product path:** automatic hybrid planning now evaluates
  tempo and confidence, exact measured phrase length, onset rhythm, chroma,
  beat phase and allowed transposition independently. It no longer hides
  rejected donors behind an early tempo-ratio filter. Rhythm cannot substitute
  for harmony; a shifted chroma match is permitted only when both trusted key
  analyses authorize that shift. Passage matches do not need verse/chorus
  labels. Reports retain source names, passage IDs, per-dimension explanations
  and missing evidence. The existing route still creates ordinary persisted
  RemixTrack/RemixClip sessions only for eligible candidates. The Studio shows
  compatibility evidence expanded by default, including on a no-match error;
  it explicitly calls a match an audition candidate rather than a quality
  claim.
* **Real-audio acceptance:** the six user-provided recordings were each analyzed
  in full (215–406 seconds), producing 246 section fingerprints and 24,941
  cross-track passage comparisons. **Zero** pairs passed every core gate, so no
  hybrid arrangement or render was generated and none was listened to. Examples
  of correctly rejected pairs: a Queen / “Blinding Lights” two-bar pair had
  tempo ratio 0.638, rhythm similarity 0.818, chroma 0.811 and beat-phase
  similarity 0.992; “I Feel It Coming” / “Blinding Lights” had ratio 0.909,
  rhythm 0.794, chroma 0.803 and phase 0.987. Another Queen / “Blinding
  Lights” window had chroma 0.939 only after a one-semitone shift, but the
  key estimates did not authorize it, and tempo/rhythm also conflicted. A
  matching beat-phase profile by itself did not produce a match. The scan found
  missing isolated-vocal activity, non-vocal stem activity and downbeat
  confidence across these source-only files.
* **Repeatable real-audio check:** run
  `WAVEYARD_ACCEPTANCE_TRACKS="<six full paths separated by the OS path delimiter>" node --test scripts/waveyard-cross-track-acceptance.test.mjs`.
  It calls the existing full-track analyzer, requires six tracks with
  fingerprints and at least 180 seconds each, and asserts no false compatible
  pair for this six-track acceptance set. This run passed 1/1 in 82.1 seconds.
  It is an opt-in local acceptance, not a CI fixture: the supplied tracks are
  not copied into or committed to the repository. Synthetic positive/negative
  unit fixtures separately cover compatibility logic. The pinned input
  checksums were verified, and the acceptance run passed 1/1 in about 79
  seconds.
* **Verification:** focused Waveyard tests passed 40/40, including provenance,
  rejection cases, tempo conflict visibility and PGlite persistence. Library,
  API-server, ArenaForge and scripts TypeScript checks passed; `git diff
  --check` passed. The configured broad `test` workflow is **not green**: its
  Arena smoke step failed on browser error `Cannot close a closed AudioContext`
  after the preceding Waveyard browser-audio checks passed. This work did not
  change the playback context lifecycle. A Waveyard landing-page screenshot
  loaded without browser errors, but it had no song/remix open, so it does not
  verify the interactive evidence panel.
* **Remaining gap / next evidence needed:** the current engine can compare
  measured source passages but this dataset supplies no compatible pair. To
  produce reliable vocal-over-instrumental candidates, add and validate a
  downbeat detector plus per-passage isolated-vocal and non-vocal-stem
  activity; retain source/stem checksum provenance. Then run a real separated
  stem project through analysis → automatic remix → persisted clips → export →
  save/reopen, and listen to any candidate before making quality claims.
  This implementation does not establish musical form, reliable smart-mashup
  quality, a successful real-stem hybrid, or listening quality.

## Current verification update — 2026-11-10, Waveyard full-track analysis and PR #29

* **Branch and preserved history:** work remains on
  `arena/convergence-2026-11-07`. The preserved local commits
  `0b11894`, `a25af3a`, and `be50cc1` remain ahead of PR #29's remote head
  `8083fd88`; the Waveyard implementation is committed locally as `be262941`.
  The PR is still open against `main`; none of these newer local commits has
  been pushed or merged. GitHub check results documented below apply to the
  remote PR head, not the local Waveyard work.
* **Remote CI boundary:** the four successful Windows package, recovered-stack,
  browser-timing and Linux worker-local DB runs listed below are evidence for
  their exact recorded SHAs only. The recovered-stack inference probe uses a
  controlled Demucs stand-in, not a trained model. No new CI run is claimed for
  `be262941`.
* **Real mixer acceptance already completed:** two user-provided MP3s (Earth,
  Wind & Fire “September” and Queen “Another One Bites the Dust”) were imported
  as 48 kHz stereo and completed all four pinned CPU separation passes. The
  corrected Linux acceptance persisted four stems per 30.024-second excerpt,
  verified unchanged source checksums, loaded real stems through private
  routes, crossfaded between tracks, isolated incoming drums while playback
  continued, then restored all four gains. It passed 1/1 in about 273 seconds.
  This proves the persisted playback and control path for short excerpts, not
  subjective stem quality or a good mashup.
* **Implemented musical-analysis slice:** the local section engine now searches
  beat-grid-aligned 2-, 4- and 8-bar windows independently of variable
  novelty-boundary lengths. It uses half-window hops, prefers longer
  non-overlapping matches, keeps the existing 0.92 similarity threshold, and
  requires both rhythm and four-bin chroma similarity for a “pattern” label.
  Otherwise it reports a rhythm-only recurrence. The engine provenance is
  `arena-js-structure` 1.4.0. Repeated labels are exposed as measured
  similarity in the Studio label text, not presented as calibrated
  probabilities. One-past-last beat boundaries now normalize using the median
  beat interval and clamp to known source duration, so final sections can be
  validated and persisted without extending beyond the file.
* **Full-track evidence:** the reproducible `scripts/waveyard-mashup-analysis.ts
  -- <output.json> 0 full <audio paths...>` run analyzed six user-provided
  tracks, each for its complete 215–406 seconds. The evaluator passed the same
  section normalization/provenance validator used by the worker for all six.
  It found 41 rhythm-only windows and 10 combined rhythm+chroma windows; those
  combined windows occurred in two tracks. Four windows were four bars long;
  none reached eight bars. The previous zero-result scan compared
  novelty-segment candidates with varying lengths; fixed phrase windows
  exposed recurrences hidden inside those segments without lowering thresholds.
* **What this does not prove:** “pattern” means a repeated beat-grid onset and
  coarse chroma fingerprint, not a verified chord progression, downbeat,
  verse, chorus, or cross-song match. The analyzer still has no vocal-activity
  feature or manually annotated reference sections. On this full-track
  six-source set, only one track passed the existing 0.5 BPM/key/beat
  confidence gates, so there is no eligible donor pair to demonstrate a real
  hybrid. No mashup render was listened to or rated. The automatic hybrid
  arranger still requires explicit high-confidence semantic roles; its passing
  synthetic-role tests do not establish that real analysis can produce them.
* **Verification:** focused Waveyard section, source-section, provenance and
  automatic-remix tests passed 33/33; `pnpm run typecheck` and `git diff
  --check` passed. The six-track full-audio scan also completed with all section
  records passing persistence-shape validation. That scan is analysis evidence,
  not a database persist/reopen or musical listening acceptance.
* **Next concrete work:** add explainable, persisted passage features for
  cross-source compatibility—harmonic movement, vocal/instrument activity and
  beat/downbeat phase—then use them in the existing RemixTrack/RemixClip
  arranger. Validate against manually annotated sections and listen to actual
  candidate renders. Keep confidence gates unchanged until the measurements
  justify any adjustment.

## Current verification update — 2026-11-10, Windows readiness at `dd2d2862`

This section supersedes older Windows/AI acceptance claims below. Green CI is
not equivalent to owner-side release acceptance.

* **Branch preservation:** the starting workspace was clean on
  `arena/convergence-2026-11-07` at `7c2df817`. Its remote branch and PR #29
  had advanced linearly to `ef042aea`; the supplied branch
  `arena/caafeea9-arena-os-canonical` was a further linear descendant at
  `dd2d2862`, with no PR of its own. The three commits `3f064578`,
  `d1948f0f`, and `dd2d2862` were fast-forwarded onto the existing convergence
  branch. No branch was deleted, no history rewritten, and PR #29 was not
  merged. The handoff-only change in this PR does not alter the tested code.
* **What happened at `ef042aea`:** that commit changed only `docs/HANDOFF.md`
  and `docs/LINUX-TEST-COVERAGE-2026-11-09.md`. Nevertheless, the recovered-stack
  workflow did execute (run
  [42673833952](https://github.com/imlochie/arena-os-canonical/actions/runs/42673833952))
  and failed: `python-guardian.test.ts`'s first test exceeded its unchanged
  10-second budget, and the inference-probe test skipped because Windows had no
  FFmpeg/FFprobe. This was an executed failing run, not a rerun refusal.
* **FFmpeg and test reporting fix:** `3f064578` stages the exact SHA-256-pinned
  FFmpeg bundle used by the installer, executes both `ffmpeg.exe` and
  `ffprobe.exe`, and sets `ARENA_FFMPEG_PATH` / `ARENA_FFPROBE_PATH`. A skipped
  or missing probe is now an error. Failed-file TAP output is included in
  bounded check annotations. The same commit improves browser timing failure
  annotations; it does not alter the app's audio engine.
* **Python guardian regression:** `d1948f0f` discovers the test interpreter once
  before the individual test clocks begin. The two tests retain their 10-second
  timeouts and the 1.5-second owned-process termination bound; the assertions
  were not relaxed. Windows run
  [42681735032](https://github.com/imlochie/arena-os-canonical/actions/runs/42681735032)
  passed. Its runner was Python 3.15.2: spawn-to-close was 273 ms; the
  termination test reported 73 ms to start, 3 ms for executor close, and 3 ms
  until the owned Python process was gone. These are one CI-runner's timings,
  not laptop performance guarantees.
* **Windows package evidence:** run
  [42681734757](https://github.com/imlochie/arena-os-canonical/actions/runs/42681734757)
  passed on `dd2d2862`. It built the x64 NSIS installer, installed
  `ArenaForge.exe`, passed the installed-package smoke, then passed the
  previous-to-current package update smoke. The `arenaforge-windows-x64`
  artifact was uploaded (390,749,118 bytes; 14-day retention at run time).
  This proves hosted Windows CI packaging/install/update behavior, not
  installation on the owner's laptop.
* **Local regression checks after integration:** the focused
  `python-guardian.test.ts` run passed 2/2 with no skips, and `pnpm run
  typecheck` passed.
* **Inference-probe limit:** the passing CI probe used the real staged FFmpeg
  binaries to process six controlled WAV inputs, but its Demucs runner is a
  controlled stand-in and no trained checkpoint was present. The log explicitly
  says real Demucs inference is **not** proven. No real provider/model inference
  was performed; do not mark the AI-runtime gate PASS.
* **Owner-side Windows acceptance checklist (not yet performed):**
  1. Open the Windows package run above and download its
     `arenaforge-windows-x64` artifact. Extract the ZIP and run the non-
     uninstaller `.exe`; use the install directory selected in the installer.
     Launch `ArenaForge.exe` from that directory.
  2. Open **Model Hub** in the installed app and confirm its host notice says
     Arena is running on **this device**. Do not use the Replit preview for a
     laptop-local model: that preview checks Replit's server.
  3. To avoid cloud fees and quotas, install and open Ollama on this same PC.
     In Model Hub, select **Refresh runtime status**, **Connect runtime** for
     the discovered Ollama service, then **+ Add [model] to Arena** for an
     installed model. Choose a catalog model only after checking its displayed
     download size and approximate RAM class against the laptop.
  4. In **Spaces**, select that registered model and run a new disposable task:
     use `write_file` to create `acceptance-check.txt` with a unique
     owner-chosen token, then use `read_file` to return its exact contents.
     Reopen the Space and verify the file is still present.
  5. Count this as genuine inference/tool acceptance only if the journal shows
     the real runtime level, provider and actual model ID, **no `FALLBACK`**,
     a successful tool action and the expected file contents. A model being
     listed or a health check passing is insufficient. Return a screenshot of
     that result and the package-smoke report; do not include API keys or other
     secrets.
* **Waveyard real-audio status:** the full-track scan of six user-provided
  tracks found zero qualifying repeated rhythm/harmony patterns and no manual
  verse/chorus reference labels; it does not establish musical-form understanding.
  A real 20-second September excerpt did pass the pinned four-model separation
  and persisted four stems on Linux, but audio quality was not evaluated. The
  later report of a second-track stem-ID mismatch was a test false positive:
  standby sources are `blob:` URLs, not asset IDs. The latest two-track browser
  trials persisted the expected stems but did not reach a passing crossfade
  and incoming-isolation acceptance. See the current verification update
  above. MIDI/export/save/reopen as one real-audio workflow and owner-device
  listening remain unverified.

## Current verification update — 2026-11-09, cold-start acceptance at `32cf4a54`

This section supersedes older status claims below where they conflict.

* **Deep checkpoint identity, applied consistently (2026-11-09):** the deep
  separation path verifies the pinned Demucs checkpoint's full SHA-256 before
  any inference (`verifyDeepCheckpoint`, injectable through `deps`). Two handler
  tests already used the explicit stand-in checkpoint; the deep-cancellation
  process-group test still called the real verifier with the fixture's
  presence-only dummy checkpoint, so it failed *before* spawning the stub engine
  and reported "the Demucs process started" instead of testing cancellation.
  It now uses the same stand-in override as its siblings; checkpoint identity
  remains covered by `separation/deep.test.ts`. Local evidence on this branch
  (Linux, real embedded PostgreSQL, real Python 3.11 stub engine, ffmpeg from
  the installer packages): `worker-local/separation.test.ts` 54/54 pass,
  including process-group cancellation and clean retry; the library service
  suite 53 pass with its 4 opt-in real-worker/browser tests skipped by default;
  the other branch-changed Waveyard suites 194/194 pass; `pnpm run typecheck`
  passes. This is **not** evidence of real Demucs inference or weights, the
  browser retry/donor acceptance runs (no Chromium or pinned model files in
  this environment), or packaged Windows. The CI gap this exposed (no workflow
  ran this suite; `windows-recovered-stack.yml` omits it and its cancellation
  case skips on win32) is closed by the Linux job in the next bullet.
* **Linux CI for the DB-backed Waveyard worker-local suites (2026-11-09):**
  `.github/workflows/waveyard-worker-local-db.yml`, job `worker-local-db` on
  `ubuntu-22.04` (push, pull_request, workflow_dispatch; 30-minute cap). It
  installs `@workspace/scripts... @workspace/arena... @workspace/desktop...`
  (desktop is required: `separation.test.ts` migrates its disposable cluster
  through the production migrator `desktop/database.mjs`, which imports `pg`
  from `desktop/node_modules`), puts the runner image's PostgreSQL server
  binaries on PATH, boots a throwaway cluster the way the suite does (initdb
  as the runner user, TCP on 127.0.0.1, no Unix socket) and fails loudly if
  that, ffmpeg/ffprobe or Python 3 is missing, then runs
  `worker-local/separation.test.ts`, `stem-analysis.test.ts` and
  `analysis-recovery.test.ts` one file at a time with per-file TAP evidence
  (artifact `worker-local-linux-<run>-<attempt>`, 14 days). The
  deep-cancellation process-group test is a hard gate: the job greps for its
  passing TAP line and a skip or missing line fails the job; other skips are
  surfaced as warnings, never counted as passes. Failing TAP results are
  annotated with their diagnostic block because job logs and artifacts were
  not readable from the authoring sandbox. **Evidence:** first green run
  <https://github.com/imlochie/arena-os-canonical/actions/runs/42650096758>
  (push of `8d8e319` on `arena/convergence-2026-11-07`, 3m14s): all three
  files PASS, zero skips, no error annotations; environment notice reports
  PostgreSQL 14.24 (`14.24-1.pgdg22.04+2`), ffmpeg 4.4.2, Python 3.10.12.
  The three earlier runs on this branch (`f5cf74d`, `7d73635`, `9d16d12`)
  failed only separation tests 5/15/16, the ones that start a real cluster,
  with "Cannot find package 'pg' imported from desktop/database.mjs"; adding
  the desktop filter fixed it, and the fix was first reproduced locally after
  deleting every `node_modules` directory (an earlier clean-room check had
  missed `desktop/node_modules`). Local clean-room run of the workflow's test
  step with embedded PostgreSQL 14.24: 54/54, 1/1, 2/2, zero skips.
  **Limitations:** the job uses the runner's PGDG PostgreSQL 14, not the
  embedded 16.14 build the desktop ships (the 25 desktop migrations use no
  15+-only syntax, and the suite passes on both); the deep pass is the stub
  engine driven by real Python, with no pinned Demucs/ONNX weights, no GPU and
  no real inference; `separation-real-ort.test.ts` is deliberately excluded
  (it skips without pinned weights); the job cannot run on the Windows runner
  (no PostgreSQL server binaries there, and the cancellation case skips on
  win32), so Windows coverage of this suite is still not claimed. The only
  remaining annotation on the green run is GitHub's generic "Node.js 20 is
  deprecated" notice about the `@v4` actions, shared by every workflow here.
* **Linux test coverage map (2026-11-09, measured; supersedes the "76
  environment-dependent failures" figure):** every one of the 285 test files
  was run on provisioned Linux (PostgreSQL server binaries, ffmpeg, Python 3,
  `DATABASE_URL` unit convention, package cwd): **2,152 tests, 2,078 pass, 51
  fail, 23 skip, 22 failing files**; with a live PostgreSQL on 5432 and the
  migrations applied, 2,102 pass / 34 fail / 16 skip / 16 failing files. CI
  today runs 53 of the 285 files automatically (24 Windows recovered-stack,
  26 desktop on Windows, 3 on Linux); **232 files run nowhere, 212 of them
  pass on Linux today** (1,658 passing tests). Every failing file is
  attributed by class (browser 5, live-postgres 6, network 2, built
  artifacts 2, stale/vite-only/browser-globals/fixture 6, cwd 1) in
  `docs/LINUX-TEST-COVERAGE-2026-11-09.md`, with the per-file appendix and the
  reproducible method. Four files only pass from their package directory
  (`authorization.integration`, `deviceChannel.integration`, `wave3`,
  `arenaRooms`), so a Linux job must not run everything from `scripts/`.
  **Chosen next step (one credit):** a Linux sweep job over `lib/`,
  `artifacts/`, `scripts/` test files minus the 3 the DB job runs and an
  explicit, reasoned exclusion list — measured today at 235 files / 1,838
  passing tests / 16 opt-in skips, ~9 minutes of summed per-file time. Not
  chosen yet, with numbers in the doc: a live PostgreSQL service (+24 tests),
  Playwright browsers (+21 tests, 5 files), and the small test fixes (stale
  `broker` queue list, two dead-path tests, four cwd-relative paths).
* **Arcade CSP policy map (2026-11-09, investigation only; nothing changed):**
  plan B.2 ("wire `sandboxGameDocument` into the player") predates the player
  having its own policy, and the two are not interchangeable. There are four
  hand-maintained policies, not two:
  1. **Player** — `artifacts/arenaforge/src/lib/arcadeGameSave.ts:74`
     (`createGameSandboxDocument`): `script-src`/`style-src 'unsafe-inline'
     data: blob:`, `font-src data: blob:`, `img/media-src data: blob:`,
     `connect-src/frame-src/object-src/form-action 'none'`, `base-uri 'none'`;
     no `worker-src`, so blob/data workers fall back to `script-src` and are
     allowed. It injects the policy *and the save runtime* into the game's
     existing `<head>`. Used by `ArcadeForge.tsx:2171`, the local-model check
     at `ArcadeForge.tsx:1857` and `ImportedGameWorkspace.tsx:1351`, all with
     `sandbox="allow-scripts"`; only the imported-game frame sets
     `referrerPolicy="no-referrer"`.
  2. **Arcade runtime gate** — `artifacts/api-server/src/imported/arcade/runtime-verification.ts:33`:
     the *same string as the player*, copied, plus a probe; the verification
     page itself is served with `frame-src 'self'` and every http(s)/ws request
     is aborted and counted (`blockedRequests`).
  3. **2048 source-rule gate** — `lib/arena/src/lib/games/sandbox.ts`
     (`GAME_CSP`: no data:/blob: scripts or styles, `font-src 'none'`,
     `worker-src 'none'`, referrer meta) used by `source-rule-validation.ts`
     and for the `preview` document that `ArcadeSourceWorkshop.tsx:83` renders
     verbatim, under `ARCADE_HOST_CSP` (`frame-src 'none'`). Its header says
     "same CSP as Arcade validation"; that is no longer true (see 2).
  4. **Foundry** — `lib/arena/src/lib/foundry.ts:44` (`injectCsp`): `font-src
     data:` only, no connect/frame/form-action directives, and it *skips
     injection when the code already carries a CSP meta*; rendered by
     `app/foundry/page.tsx:257` with `allow-scripts allow-forms allow-modals`.
     Outside the Arcade scope; noted because the opt-out is a real gap.
  **Why the player is looser than `GAME_CSP`, and why that is required:**
  `games/imported-html.ts:17-19` deliberately admits `data:`/`blob:` in
  `src`/`href`/`url()`, so base64 scripts, fonts, images and blob workers are
  part of the accepted single-file game contract; the runtime gate uses the
  same string so that what is verified is what runs. `GAME_CSP` is right for
  the 2048 gate, which verifies a pinned fragment it wraps itself. The
  player's extras are all non-network sources: with an opaque origin
  (`allow-scripts` only), `connect-src 'none'`, `frame-src 'none'`,
  `object-src 'none'` and `form-action 'none'`, and workers inheriting the
  owner document's policy, they add no exfiltration path. So unifying on
  `GAME_CSP` would break accepted games for no isolation gain, and unifying on
  the player policy is only a *copy* problem, not a policy problem.
  **Safe without a decision (not done yet):** export the player policy once
  (next to `GAME_CSP` in `games/sandbox.ts`; `@workspace/arenaforge` and
  `@workspace/api-server` both already depend on `@workspace/arena`), import
  it in `arcadeGameSave.ts` and `runtime-verification.ts`, add the test plan
  B.1 asked for (policy precedes untrusted markup; gate and player documents
  embed the identical policy), and fix the stale header comment in
  `source-rule-validation.ts`. Zero behaviour change.
  **Needs a design decision (stopped here):** both gates run the game under a
  *host* CSP that stops the sandboxed frame from navigating itself to a
  network URL, which is the one channel the inner policy cannot close; the
  production pages have no host CSP at all (none in `artifacts/`, `desktop/`
  or `lib/` outside the gates), so a game that passes verification can still
  navigate its frame later. A document-level CSP on the app affects every
  embed (e.g. `EmulatorJsPlayer.tsx:124` uses `allow-same-origin`) and the
  Vite, api-server static and Electron delivery paths, so it is a product
  decision, not a cleanup. Adding `referrerPolicy="no-referrer"` to the two
  Arcade frames that lack it belongs to the same decision.
* **Waveyard local analyses:** the desktop API selects the versioned local
  engine and starts the existing drum, harmony, and vocal queues. Their DSP
  handlers persist events/frames with checksums and engine provenance; API
  startup replays interrupted durable jobs. Generated WAV + PGlite +
  filesystem-backed tests: 25/25 pass, including failure, retry, stale
  provenance, and restart recovery. This is generated-audio evidence, not a
  real-song run.
* **Queued MIDI export:** the local exporter rechecks the immutable job's
  source/stem/analysis identity, validates a Standard MIDI round trip, and
  persists a checksummed MIDI export asset. It does not fabricate drum classes
  or weak harmony notes.
* **Waveyard reliability suites:** 169/169 tests pass across the original full
  live-stem-layer regression suite, session-save journal replay/acknowledgment,
  MIDI writer/reader, player state, normalization, and source-section data.
  Full workspace typecheck passes. Pre-existing normalization source/tests
  remain uncommitted user work.
* **Browser timing:** push run `42598958628` and PR run `42598965343` passed
  Chromium, Firefox, and WebKit in the Linux PulseAudio harness. The earlier
  WebKit timing failures were test fixture/session lifecycle races; the harness
  now isolates session state and loops the normal-sized timing fixture. This is
  timing acceptance, not hardware listening or the full browser app matrix.
* **Windows packaged acceptance:** push run `42598958551` and PR run
  `42598965368` both passed. Each built the current x64 installer, installed
  and launched it, exercised the packaged app/database/migrations, navigated to
  Waveyard and played generated test audio, checked encrypted backup/restore
  including tamper rejection, then installed the current package over the
  older package and verified a saved record survived restart.
* **Cold-start source fallback:** forced workflow-dispatch run `42600674680`
  passed end to end with `force_source_baseline=true`, which skips accepted
  installer lookup. It first built the current installer from scratch, then
  built the previous app from source using validated SDL/FFmpeg inputs from
  that build. The prior app's independent emulator downloads are not installer
  payload and are skipped in this update-only build. The temporary worktree now
  carries repository metadata for electron-builder and uses a short
  long-path-safe location. The installed-app and in-place update smoke passed.
  No pinned release CDN 504 occurred in this forced source run.
* **Recovered-stack Windows tests:** push run `42598958617` and PR run
  `42598965365` passed.
* **Real-song section evaluation:** the local DSP analyzed the first 65 seconds
  of six user-supplied MP3/M4A tracks. BPM / BPM-confidence and key /
  key-confidence were: Another One Bites the Dust 109.957 / 0.512, F minor /
  0.034; September 123.047 / 0.624, A major / 0.573; I Feel It Coming remix
  156.605 / 0.323, D# major / 0.086; Stayin' Alive remix 103.359 / 0.380,
  F minor / 0.472; I Want to Break Free remix 72.788 / 0.913, C# minor /
  0.584; Blinding Lights remix 172.266 / 0.878, C minor / 0.245. Only
  September and I Want to Break Free pass both current tempo and key gates.
* Section notation below is `bar-range start–end label (L/S)`: `L` is the
  stored label evidence value and `S` is the existing onset-boundary structural
  confidence. For energy labels only, `L = min(1, |RMS dB change| / 6)`; it is
  a normalized signal-change strength, **not** a calibrated probability.
  `section L0` means a detected boundary with no stronger label evidence.
  Energy deltas compare a section's RMS with the immediately preceding section.
  No manual verse/chorus ground truth was available; no semantic roles were
  assigned.
  * Another One Bites the Dust: `b1–4 0:00–0:08 section (0/.050)`; `b5–6
    0:08–0:13 energy-rise (.811/.521, +4.9 dB)`; `b7–13 0:13–0:28 section
    (0/.489)`; `b14–18 0:28–0:39 section (0/.514)`; `b19–22 0:39–0:48
    section (0/.455)`; `b23–24 0:48–0:52 section (0/.961)`; `b25–29
    0:52–1:03 section (0/.850)`.
  * September: `b1–4 0:00–0:07 section (0/.150)`; `b5–7 0:07–0:13
    energy-rise (1/.781, +9.4 dB)`; `b8–19 0:13–0:37 energy-rise (.763/.854,
    +4.6 dB)`; `b20–22 0:37–0:42 section (0/.635)`; `b23–32 0:42–1:02
    section (0/1.000)`; `b33–33 1:02–1:04 section (0/1.000)`.
  * I Feel It Coming remix: `b1–2 0:00–0:03 section (0/.846)`; `b3–6
    0:03–0:09 energy-rise (1/.960, +15.4 dB)`; `b7–8 0:09–0:12 section
    (0/.627)`; `b9–16 0:12–0:24 section (0/.444)`; `b17–19 0:24–0:29
    energy-rise (1/.407, +7.3 dB)`; `b20–21 0:29–0:32 section (0/.495)`;
    `b22–23 0:32–0:35 section (0/.452)`; `b24–27 0:35–0:41 section
    (0/.436)`; `b28–29 0:41–0:44 section (0/.484)`; `b30–32 0:44–0:49
    section (0/.416)`; `b33–38 0:49–0:58 section (0/.988)`; `b39–40
    0:58–1:01 section (0/.418)`; `b41–42 1:01–1:04 section (0/.474)`.
  * Stayin' Alive remix: `b1–3 0:00–0:07 section (0/.482)`; `b4–5
    0:07–0:12 section (0/.682)`; `b6–12 0:12–0:28 section (0/.574)`;
    `b13–22 0:28–0:51 energy-rise (1/.586, +9.1 dB)`; `b23–28 0:51–1:05
    section (0/.918)`.
  * I Want to Break Free remix: `b1–12 0:00–0:39 section (0/.269)`; `b13–17
    0:39–0:56 section (0/.973)`; `b18–19 0:56–1:02 section (0/.482)`.
  * Blinding Lights remix: `b1–8 0:00–0:11 section (0/.638)`; `b9–12
    0:11–0:16 energy-rise (1/.475, +8.0 dB)`; `b13–17 0:16–0:23 energy-rise
    (.574/1.000, +3.4 dB)`; `b18–19 0:23–0:26 section (0/.671)`; `b20–29
    0:26–0:40 section (0/.514)`; `b30–34 0:40–0:47 section (0/1.000)`;
    `b35–45 0:47–1:02 section (0/.506)`; `b46–46 1:02–1:04 section
    (0/.603)`.
* **What the detector now establishes:** sustained RMS changes marked eight
  dynamic rises on five tracks; the comparatively level Queen excerpt received
  none. The combined rhythm-plus-four-bin-harmony repeat test found no
  qualifying repeated patterns in these excerpts. That is an honest abstention,
  not proof that the full songs lack repeated structures. `energy-rise` is a
  dynamic cue only, never a chorus/verse label or cross-track matching signal.
  Automatic hybrid alignment still accepts only supported semantic roles.
* The section inspector now distinguishes detected boundaries, rhythm repeats,
  combined audio-pattern repeats, and measured energy changes. Compact player,
  visual, and mashup-source labels continue to show weak key/tempo values as
  uncertain; Studio alignment withholds low-confidence tempo/key/beat grids.
  Focused structure, confidence, source-label and remix tests: 29/29 pass; full
  workspace typecheck passes.
* This local analysis does not prove manually verified role recognition,
  persisted analysis of these six tracks, four-stem separation, an audible
  mashup, MIDI export/save/reopen as one user flow, provider inference, or
  hardware listening.
* **Branch preservation:** this branch is still `arena/convergence-2026-11-07`.
  Its previous confidence-UI changes now exist in local commit `22d7fd5`
  (parent `fe1af426`), one commit ahead of the remote; this task's section
  changes remain uncommitted. No push or PR merge occurred. The `replit-agent`
  ref remains at `a5bc2a96`; its recent rhythm-analysis and automatic-remix
  work has equivalents here (`4430b555`, `84bbc553`). Its tip tree equals
  merge-base `b54840f2`, so no net tree change from that ref needed wholesale
  porting.
## Status at `3a782f73` (2026-11-08) — supersedes any conflicting text below

Read this section first; older sections are kept for history and are marked
where they are stale.

### What was fixed in this pass
| Area | Finding | Fix (commit) |
|---|---|---|
| Windows package | `embedded-postgres` `package.json` export error is **resolved**; installer builds, installs, packaged smoke passes (11 checks incl. backup/restore, ffmpeg, capture host). | earlier `desktop/build.mjs` fix |
| Windows update | Previous (base) package could not start on the elevated runner: PostgreSQL refuses `postgres.exe` for admins (`older_package_starts`). | `database.mjs` added to the base-fix list (`1ce31981`) |
| Windows update | Intermittent `current_package_starts`: after an in-place update the window stayed on an empty page (url `""`, loading, renderer idle, `/spaces` already answered). Observed on both events, ~50% of runs. | Clear leftover service-worker/cache storage before loading (`96810e3a`). **Hypothesis-driven** — see evidence below |
| Windows update diagnostics | Failures printed nothing. | log dump, window/process state, Chromium log, bounded cleanup (`59a7c4ec`, `d8bc1430`, `320223b3`) |
| Arcade gate | **Already on `main`** (`imported/arcade/runtime-verification.ts`, used by all three publish paths); the "genuinely missing" claim was stale. Added a uniform-canvas check and 11 tests (all 9 built-in games, blank canvas, no animation loop, obfuscated egress, bad browser path, static-invalid code). | `6fb7a456` |
| Content objects | Storage primitives added: `StorageIntegrityError`, `contentObjectKey`, `putImmutableStream` (hash+count while writing, dedup, replace corrupt copy, temp cleanup), `verifyObject`; 10 tests, in the Windows stack workflow. | `bbeefba1` |
| Waveyard Firefox | Play reported "interrupted" on a working device: first `resume()` settled *running* after 1805 ms, past the 1500 ms bound. Bound raised to 6000 ms with a regression test; no test threshold changed. | `3a782f73` |
| Waveyard WebKit | One confirmed restore-control failure: the `d8bc1430` push run resolved the button, then WebKit reported it unstable and detached. Added probes have not captured a recurrence; root cause **open**. | `17420c42`, `0e9ef2b6`, `77aef143` |

### Waveyard convergence follow-up (2026-11-09)

* Local drum, harmony, and vocal analysis execution is now committed on the
  convergence branch (`47ec26ac`, race guard `9a3a3dcb`). The local desktop
  worker runs versioned DSP jobs against local audio, persists normalized
  results with source provenance, and recovers queued jobs after restart. See
  the dedicated test and limitations below.
* At `9a3a3dcb`, the latest Windows x64 installer workflow completed green on
  the PR run (run `42553704812`): previous package install/start, database and
  migration readiness, record preservation across in-place update, clean
  database shutdown, plus the packaged smoke job's backup/restore checks.
  A second push-triggered package job (`42553701167`) also completed green with
  those same assertions. This is repeatability evidence for the existing
  service-worker/cache-clear mitigation, not proof of its
  underlying renderer lifecycle cause. The installed-package smoke exercises
  startup and packaged services; it does not prove audible real-audio playback.
* The same PR head's cross-browser live-stem timing workflow is green in both
  push and PR runs (`42553701083`, `42553704712`), covering Chromium, WebKit,
  and Firefox on the Linux PulseAudio null-sink harness. Historical WebKit
  restore-control flakiness remains unexplained; current green runs do not
  establish the original race's root cause.
* At `32639378`, the packaged Windows smoke now passed in both push and PR
  package runs (`42556175197`, `42556181034`) with a generated real PCM tone:
  Waveyard project creation, normal `/api/uploads` intake, exact byte retrieval
  from the private `/api/assets` route, and renderer playback after a click
  with media time advancing. Existing install, database, backup/restore, and
  in-place update checks also passed. This proves packaged real-audio decode
  and playback plumbing with generated audio, not human listening, real-song
  quality, or local model inference.
* Local syntax, whitespace, and workspace typecheck passed for the smoke change.
  The full desktop unit suite reported 122 pass / 1 fail / 16 skip: the unrelated
  `arcade-classic.test.mjs` symlink fixture fails with Windows `EPERM` in this
  environment; no assertion was weakened. The Windows CI packaging unit step
  passed on both runs.

* Analysis retries now claim the failed durable row before queue hand-off;
  queue refusal restores the original failure only while the row remains
  queued. Both failed-job retry and stale-analysis refresh paths avoid
  overwriting a fast worker's completed result, and queue handles are closed.
  Commits: `77fa1a6e`, `9ee9e0af`.
* Local API restart now requeues pending source BPM/key/beat and structural
  analyses from their durable rows. Queue refusal is guarded so an analysis
  already advanced by a worker is not marked failed. PGlite restart/retry and
  local DSP tests: 18/18 pass; normalization tests: 6/6 pass. Full workspace
  typecheck passes. These do not constitute browser, external DB, or packaged-
  Windows acceptance.
* PR #29 CI for `9ee9e0af` is running; check the live PR before treating it as
  green. Existing local normalization files and `pnpm-workspace.yaml` remain
  uncommitted and untouched by these retry commits.
* Session mix and transition saves now use a local journal. An unacknowledged
  PATCH survives a tab reload and replays; the visible retry control clears a
  failed queue, and a track's pending save is forgotten only after deletion is
  acknowledged. The journal is per session and does not claim cross-tab locking.
* MIDI download uses the Buffer-returning encoder; its bytes remain covered by
  the format and round-trip unit tests.
* Drum, harmony, and vocal API routes now use their shared versioned
  idempotency-key helpers. The vocal key retains the existing `vocal:` prefix.
* Targeted Waveyard verification: 238/238 tests pass, including real-audio
  source analysis and the original comprehensive live-stem-layer suite; the
  workspace type check passes. These are not database, browser, or packaged
  Windows acceptance runs.
* **Superseded by the current local analysis implementation:** the local worker
  now registers drum, harmony, and vocal queues. Desktop API requests select
  the versioned `arena-js-stem-analysis` provenance and persist the same
  contracts as the remote NumPy jobs. Drums and vocals analyze isolated stems;
  harmony analyzes the source. PGlite plus filesystem-backed storage tests
  execute all three handlers through ffmpeg decode, verify result rows,
  provenance, attempts, failure/retry and restart requeue. DSP tests exercise
  transients, chord windows, pitch frames, silence, and honest unknown classes.
  The expanded Waveyard regression set (including the full live-stem-layer
  suite) passes 161/161; the separation suite passes 53 with one
  platform-specific skip. Workspace typecheck passes. This is synthetic/local
  integration evidence, not real-song listening, hosted-provider evidence, or
  packaged-Windows acceptance. Drum class labels remain unknown because the
  local detector measures transients but does not infer kick/snare/hat identity.
  Analysis cancellation is not currently exposed by these job routes.
* Waveyard → Core project attachment and artifact handoff now validate before
  writing, serialize concurrent first-time attachment with a PostgreSQL
  transaction lock, and persist each artifact plus its handoff record in one
  transaction. The real embedded-PostgreSQL API test proved blank-summary
  requests write no Core rows, two simultaneous attaches produce one project
  link, a forced handoff-row failure rolls back the artifact, and a valid
  handoff persists both rows and appears through both existing Core artifact
  readers. API-server typecheck passes. This verifies local database and API
  reader integration; it does not establish browser navigation or packaged
  Windows acceptance for the handoff flow.
* Desktop restart recovery now expires queued or taken agent-bridge tasks whose
  waiting API request was destroyed with the prior process. Rows and prompt
  provenance remain available for inspection, and late bridge completions are
  rejected instead of becoming stranded or detached answers. The bridge suite
  now runs against an isolated PGlite database with canonical desktop
  migrations (4/4 pass); shared-library and API-server typechecks pass. This
  proves local database lifecycle behavior, not real external-agent inference.
* Research mode previously kept web search local when Local Mode was enabled,
  but failed to pass `localOnly` into model generation; remote provider egress
  remained possible and the response was mislabeled as local. Research now
  propagates the no-egress flag and returns the generator's actual execution
  metadata. Two tests exercise the real model router with a fetch trap: zero
  web/model-provider requests in Local Mode and preserved on-device metadata.
  The shared-library and API-server typechecks pass. The local fallback is the
  deterministic engine, not a local language model.
* At `a66abe83`, the PR-triggered live-stem timing job reproduced WebKit's
  restore-button detachment after a tempo-matched vocals swap. The probe showed
  the button disappeared from the captured current deck; the recipient fixture
  was only 20 seconds long while the timing scenario played through several
  operations. The app correctly advances decks when audio ends. The harness
  change gives only the timing recipient a 90-second audio fixture, leaving the
  comprehensive live-stem regression fixtures unchanged.
  `node --check` passes. This Windows environment has no installed Playwright
  browser binaries, so the WebKit fix still needs CI confirmation before push.
* The same `a66abe83` PR and push package jobs failed while building the previous
  package, before reaching the update check: pinned SDL/SameBoy downloads failed
  (`HTTP 504` / `Could not acquire pinned SDL release`). This is evidence of an
  upstream artifact-fetch failure, not a failed installed-app update assertion.
  The installed-package update workflow therefore remains unverified at this
  head; rerun it when the pinned artifact service is available.
* A bounded retry now handles transient HTTP 408/425/429/5xx responses across
  pinned SDK ZIPs, classic package assets, and the SDL fixture download. Pins,
  exact sizes, digests, and permanent HTTP failure behavior remain enforced.
  Desktop build tests pass 7/7, including retry-on-504 and no-retry-on-404.
  The first post-change Windows run still failed on pinned GBDK/DOSBox 504s
  while compiling the *previous* package: the workflow builds from the base
  worktree and had not copied the new retry helper and recipes there. The
  workflow now explicitly applies those three pinned-download files to that
  baseline build while preserving its prior app source. The next Windows run
  must confirm it reaches installer, install, update, and restart checks.
* The original comprehensive Chromium live-stem run exposed a real status-order
  defect: a tempo-matched donor was reported only as low beat confidence,
  hiding that the tempo stretch had succeeded. The status now distinguishes a
  real stretch from 1.00× native tempo and reports unavailable beat alignment
  separately. Its existing browser
  assertions passed through the tempo, pitch-follow, playhead, and donor
  alignment checks. The Windows WebKit run cannot exercise audio because that
  browser build lacks `AudioContext`; the Chromium full run exits early after
  measuring zero output samples on mirror-tab return, while its context remains
  running. The harness records this as unsupported-environment evidence, so
  this is partial browser evidence, not a full-suite pass.

### Historical test evidence (earlier environment; no PostgreSQL/Redis)
Per-file `tsx --test` runs, branch `bbeefba1` vs pristine `main@33c876a`, same runner:

| | files | tests | pass | fail | skip |
|---|---|---|---|---|
| `main` | 243 | 1678 | 1536 | 108 | 33 |
| branch | 258 | 1813 | 1688 | 91 | 33 |

* +135 tests, +152 passing, **0 regressions**; 15 new files (all green), 2 files
  fixed (`claim`, `retry`).
* All 37 failing files on the branch also fail on `main` (need PostgreSQL, Redis,
  `initdb` or a live service). **Environment-blocked, not fixed, not caused here.**
* The 33 skips are identical on both trees.
* `pnpm run typecheck` passes. Later commits changed only `desktop/`, `scripts/`,
  the resume bound and its test (5/5 pass).

### CI evidence (historical; latest evidence is above)
* Windows recovered-stack acceptance: green on every commit.
* Windows x64 package (build → install → smoke → update): historically flaky.
  `1ce31981` push ✅ / PR ❌; `d8bc1430` PR ✅ / push ❌; `320223b3` both ✅;
  `0e9ef2b6` both ❌ (`current_package_starts`, window url `""`, loading);
  `96810e3a` both ✅ (first runs with the service-worker clear). Two consecutive
  greens are **not** proof the fix works at a ~50% failure rate. Require several
  consecutive greens before calling it fixed.
* Waveyard browser timing: historical logs correct an earlier misattribution.
  On `bbeefba1` (`42429844918`), `17420c42` (`42429724101`), and `96810e3a`
  (`42436016713`), Chromium and WebKit passed; Firefox failed during playback
  setup/resume. The only confirmed WebKit restore-control failure is the
  `d8bc1430` push run `42432274551`: WebKit found the restore button, then
  reported it unstable and detached during a 30-second click. That run predates
  the DOM mutation/geometry probes, so there is no evidence explaining why it
  detached. On `0e9ef2b6`, `77aef143`, `9a3a3dcb`, `32639378`, and `df6f1127`,
  push and PR browser runs passed. Repeated green runs show the failure is not
  currently recurring; they do not prove its root cause or a fix.

### Convergence verification
* Ledger accounting: GitHub currently lists 50 branches = 48 audited + `main` +
  this branch; 28 PRs = 27 audited + #29. Every one of the 48 is named in the
  ledger (abbreviated to the hash prefix or brace group).
* No branch was deleted; history was not rewritten; nothing merged to `main`.

### Remaining and owner decisions
1. **Content-object schema/route/reclamation** (`artifacts.content_object`,
   `object_reclamations`, two-grace reclamation): nothing consumes content
   objects (artifacts are text-only), so wiring would be dead code. Decide whether
   binary artifacts are a product requirement.
2. **PR #19 stricter Arcade gate** (input exercise, visual-change): not ported;
   could reject legitimate games. Also: the gate launches Chromium with
   `--no-sandbox` on Linux unconditionally.
3. **Arrangement/export**: `arrangement-pcm`/`arrangement-preparation` are
   superseded by main's streaming preview (`arrangement-preview-*`); porting
   would create a parallel path. `project-audio` needs DB acceptance first.
4. **Cancellation** (`cancelling` status, PR #26 `recovery.ts`): conflicts with
   main's broker cancel; design decision.
5. Branch protection / required checks on `main`.
6. Untested: real Demucs inference, GPU provisioning, audible playback, code
   signing, auto-update, whole-app shared identity and restart recovery with a
   real database.


## Product goal

One unified Arena OS, built on current `main` (pnpm workspace). Rooms: Core
(AI runtime, agents, missions, memory, governance), Spaces, Arcade, Waveyard
(music), Studio (media generation), Desktop (Windows app), plus Archive,
Congress, Classroom, Orchestrator. **A feature existing somewhere in the repo
is not the same as it working in the unified app.** Every room must correspond
to a working, verified capability.

## Ground rules

1. `main` is the canonical line. Do not merge old integration branches wholesale;
   recover capabilities into the current workspace instead.
2. Never delete branches, rewrite history or force-push shared branches. Old
   branches hold work and evidence.
3. A PR description must match its diff. Production-code changes are never
   "test only".
4. Do not claim something is verified unless a test or CI run proves it.
   Record unverified behaviour explicitly (see "Not verified").
5. Fail closed: invalid input or state must error, not silently fall back.
6. Pinned downloads (FFmpeg, SDL, etc.) must use immutable URLs with SHA-256.
   Do not re-pin to a moving tag.
7. Original Arena code is proprietary (see `LICENSE`). Do not paste it into other
   projects or add code with an incompatible licence.
8. Keep `README.md` and this file accurate. One focused PR per concern.

## Two facts about this repository that invalidate naive git measurements

Read these before drawing any conclusion from `git log` or branch counts.

1. **`main` is a single squashed root commit** (`33c876a`). Commit ancestry
   carries no meaning: every branch shares it as merge-base, so
   `main..branch` reports 100–340 "missing" commits for every branch and
   `git cherry` finds zero patch equivalence. Across the repo that reads as
   6,242 orphaned commits. **It is an artefact. Use content diffs.**
2. **The large branches are the pre-migration layout, not new work.** Every
   branch that looks big is a whole-tree copy of the old Next.js/npm app
   (`src/**`, `next.config.ts`, `electron-builder.yml`). Against today's tree
   they *delete* ~201,600 lines because they do not contain the pnpm
   workspace. The real question is always: *which `src/lib/**` capability has
   no counterpart under `lib/arena/src/lib/**` on `main`?* The union across all
   48 branches is **89 library paths** — that is the true recovery surface.

Full per-ref dispositions: `docs/BRANCH-PR-RECONCILIATION-LEDGER.md`.

## Priorities (in order)

1. **Land PR #28** (mashup fail-closed + Windows CI repairs) once Windows
   packaging and Waveyard browser acceptance are green.
2. **Land the convergence branch** `arena/convergence-2026-11-07` (based on
   PR #28's head). It contains the ported PR #26 capability stack, PR #27's
   recovered test coverage, and two pre-existing `main` defects fixed. Its
   delta versus `main` is measured: +99 tests, +116 passing, 0 regressions.
   It has not run on Windows — see "Not verified".
3. **Close the remaining recovery rows** in the reconciliation ledger §2.4.
   The two biggest are:
   - *artifact content objects + reclamation*: needs an `artifacts.content_object`
     column, an `object_reclamations` table, and two storage primitives
     (`putImmutableStream` with byte+sha binding, `StorageIntegrityError`) that
     `main`'s `StorageProvider` does not have. Do it as one migration + storage
     + route change, with tests, or not at all.
   - *Arcade browser-runtime publication gate*: `games/sandbox.ts` +
     `runtime-validation.ts` + the `validateRuntime`/`onDraft` contract in
     `forgeGameWithAI`. **Stale:** a gate already exists on `main`; see the top
     status section.
4. **Protect `main`**: no branch protection or rulesets exist. Require CI and
   review before merge.
5. **Prove the whole app**: shared identity/projects/storage across rooms,
   persistence, restart recovery, real provider execution, Windows install.

## Current state

- `main` = `33c876a` (5 Nov 2026, single squashed commit).
- **PR #28** `fix/mashup-bed-fail-closed-windows-tests` @ `aec18974`, 34 files
  ahead of `main`, clean descendant (0 main-only commits). Adds fail-closed
  instrumental-bed synthesis (`studio/mashup-bed.ts`), Windows packaging and CI
  repairs, and a capture-device guard.

  **Its Windows CI is `failure`, not green.** Every run on `aec18974` fails, on
  both the `push` and `pull_request` events:
  `installed-package` fails at step 10, *Build previous Windows package for
  update test*; steps 11–12 (*Build Windows x64 installer*, *Install and check
  packaged app*) are then **skipped**, so no PR #28 commit and therefore **no
  convergence-branch commit has ever had its installer installed and smoke
  checked by CI**. Earlier handoff text claiming that run was green was wrong
  and has been removed. See "CI status" below for the diagnosis.
- **`arena/convergence-2026-11-07`** — the convergence candidate. Built on
  `aec18974`, so it inherits PR #28 in full. Contains:
  - the complete `port/26-*` stack, in dependency order
    (`44a9570 → a4f69af → 6afc57e`) plus `port/26-command-process` (`ab99bf0`):
    separation client/modes/selection + Python guardian, resumable locked model
    seeding, `fs-replace`, deep-model provisioning
    (`provision`/`provision-store`/`provision-runtime`), bounded `run_command`
    with Windows tree-kill;
  - PR #27's regression coverage, without its production edits (see below);
  - fixes for two pre-existing `main` defects (see "Known defects on main").
- **`port/26-*` branches**: now superseded by the convergence branch, which
  contains their content. Keep them; do not delete.

## Known defects on `main` (fixed on the convergence branch)

1. **`desktop/runtime/migrate` did not exist**, yet five call sites imported it
   at three different relative depths. `claim.test.ts` and `retry.test.ts`
   failed with `ERR_MODULE_NOT_FOUND`, so **17 tests had never run**.
   `main`'s own harness (`worker-local/separation-fixtures.ts`) states the rule
   they broke: *"Tests must not import the desktop runtime, which is not part of
   the web workspace."* Fixed with
   `worker-local/pglite-migrations.test-helper.ts`. `retry` 0/11 → 11/11,
   `claim` 0/7 → 6 pass + 1 honest skip.
2. **PR #27's test file did not compile** — line 95 closed an object literal
   with `)`. Nothing in that PR had ever run.

## PR #27 — resolved, do not merge as-is

PR #27 (`arena/ed2f88f7`) was labelled test-only but changes
`session-logic.ts` and `mashup.ts`. Findings:

- Its test file does not compile, so none of it ran.
- With **only** that syntax error fixed, all 9 original assertions pass against
  **untouched `main`**. The production edits were unnecessary.
- They were also unsafe: they delete `hasReliableLiveStemTempoEvidence` /
  `hasReliableLiveStemBeatEvidence`, which `LiveStemSwapPicker.tsx` and
  `SessionExperience.tsx` import at 10 sites, and which
  `liveStemTempoStretchRatio` calls itself — the module would throw at import
  time. They also relax evidence thresholds (0.75→0.5, 0.6→0.3) and widen
  auto-stretch (0.8–1.25 → 0.75–1.5) on unverified evidence.

The convergence branch keeps the coverage
(`waveyard/studio/mashup-regression.test.ts`,
`waveyard/library/session-logic-key.test.ts`) and drops the production diff.

## Test evidence standard

Run the suite twice — once on a pristine `origin/main` worktree — and compare
per-file failure counts. Never attribute a failure to your work, or claim one
is fixed, without that comparison.

Current measurement (real `ffmpeg`/`ffprobe` available; no PostgreSQL/Redis):

| | tests | pass | fail | skip |
|---|---|---|---|---|
| `main@33c876a` | 1347 | 1237 | 93 | 17 |
| convergence branch | 1446 | 1353 | 76 | 17 |

The 76 remaining failures are identical per file to the baseline and need
PostgreSQL, Redis, a live browser or `initdb`. `pnpm run typecheck` passes.

## CI status — historical diagnosis, 2026-11-07 (STALE: see "Status at `3a782f73`" above)

Neither required workflow is green. Both failures are **inherited from
`main`**, not introduced by the convergence branch, and both are diagnosed
below from workflow-run and job-step data (not from logs — see the note at the
end of this section).

### `windows-package.yml` / `installed-package`

| run | sha | event | result |
|---|---|---|---|
| 42376054058 | `5fb2f72` | push | **success** (1.4k lines of work recovered, 13:14–13:29) |
| 42362246027 | `720a584` | push | **success** |
| (same commit `720a584`) | | pull_request | **failure** |
| — | `aec18974` | push and pull_request | **failure** |
| — | `b28d938` (this branch) | pull_request | **failure** |

Only **`push`** events have ever passed. On a pull_request run the job dies at
step 10, *Build previous Windows package for update test*, after ~30 s, while
the same step takes **4 minutes** and succeeds on push. Steps 11–12 (build
installer, install and smoke check) are skipped, so pull_request runs have never
validated an installed app.

**Diagnosis.** That step packages the *baseline* revision, chosen as
`pull_request.base.sha` on PR events (`main` → `33c876a`) or `github.event.before`
on push. `main` cannot be packaged by this workflow — two independent proofs:

1. `main` still carries `"esbuild>@esbuild/win32-x64": "-"` and
   `"@tailwindcss/oxide>@tailwindcss/oxide-win32-x64-msvc": "-"` in
   `pnpm-workspace.yaml`. PR #28's commit `2ec27f4` exists specifically to
   un-prune exactly those, so a Windows install from `main` is broken by design.
2. `desktop/native/waveyard-capture-host.cpp` on `main` lacks the Windows SDK
   header fixes made in `36a082c` (`propkeydef.h`) and `b7cd935`
   (`winrt/Windows.Foundation.h`).

So the "previous" build is a build of `main`, which does not build on Windows.
The push-only successes are not evidence of Windows readiness: a push whose
`before` sha is unavailable falls back to `git rev-parse HEAD^`, which on a
single-commit squashed `main` resolves to something other than `main`.

**Status (historical, superseded): the base-packaging causes were later fixed via the workflow base-fix list; see the top status section.** The fix requires a baseline
revision that can actually be packaged, which cannot be expressed from inside
this branch without changing what the update test means. Do not "fix" it by
making the step tolerate failure.

### `windows-recovered-stack.yml` — new, and green

No workflow previously ran `lib/arena` tests at all: the packaging workflow runs
only `desktop/*.test.mjs`, and none of those reference `fs-replace`,
`command-process`, `separation/seed` or `separation/provision`. The recovered
PR #26 stack therefore had **no CI coverage on any platform**.

This branch adds `windows-recovered-stack.yml`, which runs those ten test files
on `windows-latest` and **passes** (run `42378233941`, job `128420170775`,
`f505bd4`, 12 s of test time). To stop a silently skipping suite reading as a
pass, the job fails if the tree-kill test is absent from the output or reports a
skip, and raises a warning if the inference probe skips.

**This is real Windows evidence for the recovered stack's process/filesystem/
seeding/validation behaviour** — the first it has ever had. It is *not* evidence
of real audio inference (no ffmpeg or GPU on the runner) and it is not evidence
that the Windows installer works, because that is the other job.

### `waveyard-browser-timing.yml` / `live-stem-timing`

**RESOLVED — the matrix now passes on all three engines** (run `42386675911`,
`6a0ba64`, job `live-stem-timing` = **success**, every step green including the
new audio-sink step). This section records what was wrong, because two of the
explanations offered earlier in this file were wrong and one of them was wrong in
a way that made the next diagnosis harder.

| run | sha | result |
|---|---|---|
| 42376858283 | `867c538` | fail, 100 s |
| 42377175538 | `b28d938` | fail, exactly 60 s (Vite readiness) |
| 42378234049 | `f505bd4` | fail, 72 s — readiness annotation did **not** fire |
| 42378819685 | `66dba41` | fail — *matrix failed* (so readiness + persistence passed) |
| — | `7af676b` | fail — `LIVE_STEM_TIMING_ENGINE firefox exited with status 1` |
| — | `c75d9df` | fail — `TimeoutError` at `waveyard-live-stems.mjs:2030` |
| — | `675ef64` | fail — `pressed:"false"`, elements `readyState 4`, no media error |
| — | `d204052` | fail — context `suspended`, `playStarts: []`, `playRejections: []` |
| 42381290508 | `b80b368` | fail — `visibleError`: *can't access property "find", next.devices is undefined* |
| 42381843655 | `da56f1e` | fail — probe annotation corrupted by raw audio bytes |
| 42382362100 | `49b0da0` | fail — `contextResumes: []`, still no error |
| 42382740991 | `4e22a86` | fail — `contextResumes: [{outcome:"still-pending", pendingForMs:2999}]` |
| 42385321180 | `3be2a1e` | fail — a **brand-new** context also stays pending; `userActivation.hasBeenActive: true` |
| 42385847628 | `d6132b3` | fail — honest error now shown; sink step silently did nothing |
| 42386286296 | `08f5631` | fail — **Firefox passes**, WebKit `TimeoutError` |
| 42386675911 | `6a0ba64` | **success — chromium, webkit and firefox all pass** |

**The actual cause, in two halves.**

*Environment.* The runner had no audio device. Firefox suspends a Web Audio
graph when there is nowhere to play it; Chromium and WebKit run theirs anyway,
which is precisely why only one engine failed. Proven, not inferred, from a
failure-time probe in the page (`3be2a1e`):

```
directResume   "suspended -> pending-after-1500ms (state now suspended)"
freshResume    "suspended -> pending-after-1500ms (state now suspended)"
userActivation {"isActive": true, "hasBeenActive": true}
workletLoads   [{"outcome":"resolved","settledAfterMs":35}]
```

A **brand-new** `AudioContext` could not resume either, while
`AudioWorklet.addModule` on the same context finished in 35 ms. So it was not an
autoplay refusal (the page had been activated and the Firefox prefs already set
`media.autoplay.default: 0`) and not the app's own context being wedged. The
workflow now installs `pulseaudio` (the *daemon* — installing only
`pulseaudio-utils`, the clients, was a first attempt that reported success and
created no sink), starts it with `-n` and an anonymous-auth unix socket, loads a
`module-null-sink`, and passes `PULSE_SERVER` to the matrix step. The step warns
via `::warning::` if any part of that fails, so it cannot silently no-op again.

*Application.* `await context.current.resume()` was unbounded. A resume promise
is allowed never to settle, and this one did not: Play stopped at the await with
no playback, no error, and a Playing control that never engaged — a dead button.
`resumeWithin()` (`lib/arena/src/lib/waveyard/audio-context-resume.ts`) bounds
the wait; the caller then inspects `state` and reports *"Audio playback was
interrupted. Activate Play stems to resume. If this persists, check that this
device has a working audio output."* That is what the Firefox leg showed at
`d6132b3`, before the sink existed: the failure became legible to a user instead
of a 30 s silence. Four regression tests, and they run in CI.

*Third defect, found on the way.* `AudioCaptureWorkbench` is mounted
unconditionally in `MusicHome`, so it calls `/api/library/audio-capture` on the
session page too. Nothing serves that route in this harness and the SPA fallback
answers with `index.html`, so the body was never capture options. The component
cast it to `CaptureOptions` and called `next.devices.find(...)`, which threw
`can't access property "find", next.devices is undefined` out of a refresh
effect. `parseCaptureOptions` now validates the shape and reports an error
instead. Six tests.

**Corrections to this file's own earlier claims.** It asserted "Chromium and
WebKit pass, Firefox fails" with no evidence, then asserted the throw at
`useStemTransport.ts` L846–849 was the cause (it required `resume()` to *settle*
and leave the state non-running — it never settled at all), then read
`contextResumes: []` as "resume() was never called" when the probe only recorded
settlements and could not distinguish "never called" from "called and never
returned". Each was written down as established fact. They were not. The probe
now records calls synchronously and marks a promise still-pending after 3 s,
which is why the last three rows above are decisive where the earlier ones were
not.

**No timeout, assertion or gate was relaxed.** The 30 s `waitForFunction` is
unchanged; the failure moved from "some engine times out" to "all three engines
pass".

**Latency regression gate.** Each browser now records five independent
native-tempo and five tempo-matched swaps. The gate uses the median of the
browser-observed selection-to-audible timings, so one or two scheduler spikes do
not fail CI; three slow samples do. The 450 ms delayed-download case remains a
separate functional check and is intentionally excluded from the latency budget.

The limits are deliberately above the observed normal range, with additional
room for runner noise:

| Browser engine | Native-tempo median | Tempo-matched median |
|---|---:|---:|
| Chromium | 900 ms | 1,200 ms |
| WebKit | 750 ms | 1,200 ms |
| Firefox | 600 ms | 900 ms |

These are Linux CI guardrails, not claims about hardware latency. In eight
successful recent runs before repeated sampling was added, the observed medians
were 190/479 ms for Chromium, 180/445 ms for WebKit, and 92/296 ms for Firefox
(native/tempo-matched). One Chromium native-tempo run had a 1,469 ms sample;
median-of-five is specifically intended to tolerate isolated runner stalls
while still failing when the majority of swaps slow down. Pure budget tests
cover both that noise case and an injected sustained slowdown.

The first repeated three-engine run (commit `c16b3d54`, run
`43201302988`) passed with five samples per mode. Its observed medians were
203.9/498.4 ms for Chromium, 164/495 ms for WebKit, and 121/384 ms for Firefox
(native/tempo-matched), all below the respective budgets.

### Why the cause is not being quoted from CI logs

Job logs are unreachable from the environment this work ran in:
`productionresultssa*.blob.core.windows.net` and
`results-receiver.actions.githubusercontent.com` are both outside the sandbox's
network allowlist, and check-run annotations contain only
"Process completed with exit code 1." The diagnoses above come from workflow
definitions, step timings, event/result correlation across runs, and local
reproduction of Vite. Re-read the logs when they are reachable; if they
contradict this, they win.

## Not verified (do not claim otherwise)

- **The ported PR #26 slices now run on Windows**, via
  `windows-recovered-stack.yml`, which passes. What that does *not* prove:
  real Demucs inference (no ffmpeg/GPU on the runner — the job emits an
  `::warning::` saying the inference probe was skipped and that real inference is
  therefore NOT proven), and the packaged installer, which is the other, still
  failing job.
- Real Demucs inference on Windows, GPU model provisioning, audible playback via
  hardware, GUI mixer interaction, human-driven Arcade/Spaces flows on Windows,
  code signing, auto-update.
- **The full browser matrix passes only on this harness**, on `ubuntu-22.04`
  with a PulseAudio null sink. That is genuine cross-engine evidence for
  Chromium, WebKit and Firefox playback/timing on Linux. It is not evidence of
  audible playback through real hardware, and not Windows or iOS evidence.
- The Waveyard browser matrix covers the live-stem timing scenarios only; the
  other `waveyard-*.mjs` scripts are not run by this workflow.
- Database/migration acceptance: no PostgreSQL or Redis here.
- PR #26's six green Windows jobs (1,649 tests) are evidence **for the old
  npm/Electron layout only**. Never cite them as proof that ported code works.
- Hosted-runner results are not a substitute for the owner's Windows 11 machine.

## Handoff checklist for each session

1. Read §"Two facts about this repository" before trusting any git metric.
2. Check which of PR #28 / the convergence branch has landed.
3. Pick the highest open priority that you can actually prove.
4. Add a test that fails without your change and passes with it.
5. Measure against a pristine `origin/main` worktree; record both numbers.
6. Update this file and the reconciliation ledger in the same PR.
7. Never delete a branch or force-push.

## 2026-11-14 — Whole-arrangement, bass-aware hybrid selection

Automatic hybrid selection previously judged **one matched section pair** — the
first — and had **no bass evidence at all**. `bass_events` records attacks only
and its schema says so; there was no bass pitch anywhere in the pipeline.

Now implemented:

* `assessWholeArrangementHarmony` judges **every** matched section the planner
  intends to place, at the arrangement's real stretch ratio and pitch shift, and
  keeps each section's result rather than averaging them away.
* `wholeArrangementConforming` is the decision: endorsed only if no section is in
  sustained conflict and at least half the proposed duration was judged. The
  weighted number exists for ordering and auditing but is **not** the decision —
  a fixture averaging 0.67 is still rejected because its later section fights.
* `detectVocalPitchFrames` gained optional `MonophonicPitchOptions`; defaults
  reproduce the previous vocal behaviour byte-for-byte. The same YIN/CMND loop
  is retargeted downward for bass instead of a second detector being written.
* `assessBassLine` classifies each bass note as root / chord tone / pedal /
  passing / approach / contradiction / unjudged. Inversions are support. A pedal
  is judged on the whole held note. Only sustained, unresolving non-chord tones
  count against a pairing.
* Bass **decides the anchor** when the caller names none: `bedConfirmedByBass`
  prefers a bed whose own bass corroborates its own chord analysis, because those
  labels are what every placed donor vocal is judged against. It does **not**
  rank donor vocals — a donor's bass is discarded by the hybrid, so ranking on it
  would repeat the §22 defect.

**Bass pitch is not persisted yet.** No `bass_pitches` table, worker job or route
loader; `bassLine` is absent in production and reports `unavailable`, which is
never treated as support. Adding a table nothing writes to would have been schema
churn, so none was added. Donor-drum retain/replace/layer/reject remains a
distinct future milestone and is not implemented.

Verification: focused **123/123** and automatic-remix/passage-planning **80/80**
(synthetic fixtures); `route.test.ts` **1/1** with real PostgreSQL and ffmpeg
covering render/save/reopen/export, artifacts byte-identical to the previous
increment; three packages typecheck clean; `git diff --check` clean. Both key
selection mechanisms are mutation-checked — reverting either reproduces the wrong
decision.

**Real audio: not evaluated.** All pinned stems under
`generated-artifacts/waveyard-real-world-acceptance/` are still missing and no
substitute was used. **Listener count 0** — nobody listened, and no listening
pack was regenerated. See ledger §23.

## 2026-11-14 — Production bass evidence: the ears are connected

§23 built the bass decision; **nothing produced its input**. `bass_events` holds
onsets with no pitch, `handleBassAnalysisJob` persisted only attacks, and nothing
ever populated `AutomaticRemixSource.bassLine`. The decision worked when handed
evidence and never ran on a real imported song.

Now:

* `0032_bass_pitch_segments.sql` + `bassPitchSegments` — held notes
  (`start_ms`, `end_ms`, `midi_note`, `frequency_hz`, `confidence`) on the
  **existing** `bass_analyses` row. Not a parallel table: one stem has one
  versioned analysis, so attacks and pitch inherit the same identity, checksums
  and engine version by construction.
* `LOCAL_BASS_ANALYSIS_ENGINE_VERSION` → **2.0.0**. 1.0.0 rows recorded no pitch
  and are genuinely stale, so `bassAnalysisProvenanceReason` rejects and
  reanalyses them instead of reading them as "the bass played nothing".
* `detectBassPitchSegments` — the §23 generalized YIN pass at 30–400 Hz, 2x
  decimation. A low-confidence frame ends the segment; an unpitched attack or
  slide stays a gap.
* `handleBassAnalysisJob` runs attacks and pitch on one decoded PCM in one claim
  and one transaction. Malformed tracker output fails the analysis rather than
  persisting an empty result.
* `ensureBassAnalysis` resets a stale **engine** and requeues it, deleting the
  superseded evidence — otherwise the version bump would strand every existing
  project. A changed **checksum** is refused, not refreshed: different bytes are
  different music.
* The automatic-remixes route loads `bassLine` behind full provenance checks.

**Two real bugs found by testing the production path, both fixed:**

1. `assessBassLine` compared chord rows by identity, so a bed holding C major
   across four analysis windows looked like four chord changes and a sustained
   foreign pitch was excused as a pedal. Now compared by pitch content. A
   sustained F# is `contradiction ≥ 0.9`, not a pedal.
2. The provenance text "preferred this anchor because its own bass line
   corroborates its chord analysis" was emitted whenever a bass line merely
   *existed*, unverified — and still appeared after the evidence went stale. It is
   now emitted only after the assessment is `measured` and does not contradict.

Verification: focused **132/132** (plus `stem-analysis.test.ts` **3/3** with real
ffmpeg); automatic-remix/passage-planning **80/80**;
`stem-analysis.test.ts` **3/3** on real PostgreSQL with a real decoded WAV;
`automatic-remixes/route.test.ts` **1/1** on real PostgreSQL + FFmpeg + real
worker; acceptance **1/1** with artifacts byte-identical to §23; four packages
typecheck clean. Worker persistence and route loading are both mutation-checked.

**Real audio still not evaluated** (pinned stems absent, no substitution).
**Listener count 0** — nobody listened. Synthetic fixtures do not show that a
separated real bass stem yields trustworthy pitch. See ledger §24.

# Donor drums: retain, replace, layer or reject

The question is one: when a donor vocal lands on an anchor bed, what happens to
the bed's drums?

**Inspection first.** Production has checksum-bound broadband transient onsets per
isolated drum stem, the source's beat grid, and the existing cross-stem groove
system. It has **no kick/snare/hat labels** (`detectDrumTransients` always returns
`rhythmicClass: null`) and **no spectral-overlap measurement**. So groove
compatibility, transient alignment, tempo adaptation and section continuity are
decidable; **rhythmic role and masking are not**, and are reported as unmeasured
dimensions rather than guessed at.

`types/drum-bed-decision.ts` returns `retain` / `replace` / `layer` / `reject` /
`unavailable` from measurements only — no weighted score, no synthetic confidence.
Every intermediate check can refuse, and refusals propagate honestly instead of
becoming a default preference.

The old behaviour this replaces: a requested donor drum stem was selected as a
replace with **no comparison at all**, and the planner never loaded drum evidence.
Now `automatic-remixes/route.ts` loads `drum_analyses`/`drum_events` and the
decision runs on them; `layer` writes two real `remix_tracks` rows that the export
path renders, so layering is persisted rather than plan-only.

**Two real bugs found by testing the production path, both fixed:**

1. The provenance check compared the evidence's stem checksum *to itself*, so it
   certified any stem. Stems now carry `checksumSha256` and are compared against it.
2. `drumAnalysisProvenanceReason` defaults to the desktop engine constant, so every
   row the **local worker** wrote was rejected as stale. The expected engine now
   comes from the row's own engine.

Verification: `drum-bed-decision.test.ts` **11/11** (all four outcomes plus
`unavailable`, each mutation-checked); `route.drum.test.ts` **1/1** on real
PostgreSQL + real worker + real persisted transients, loader mutation-checked;
focused `types` **159/159**; automatic-remix + passage **68/68**;
`stem-analysis.test.ts` **3/3**; pre-existing bass route test **1/1**; acceptance
**1/1** with render 5,644,844 B / export 5,633,090 B unchanged; four packages
typecheck clean.

**Real audio still not evaluated** (pinned stems absent, no substitution).
**Listener count 0** — nobody listened. "Complementary" means different beat
positions on a shared pulse, not "sounds good". See ledger §25.

### Quiet ending follow-up (full-song CC0 evidence, 2026-12-29)

The preceding complete production matrix passed all five lifecycle routes,
but both partial-vocal-repeat genre arrangements still cut audible material
at the final boundary. Their complete first vocal passes and native beds
remain intact. The 220ms quiet-boundary search did not admit a correction.
The next candidate retains the short search and also considers an earlier
rest within 800ms of the end of the partial repeat. A longer move demands
200ms of quiet in both exact source and actual prepared vocal, with stricter
attack and pitch exclusion. This cannot modify the full first pass or bed,
and the renderer independently rechecks the audio. It abstains on a brief
quiet valley, a continued active phrase or changed source. The supplied
controlled regression proves this behavior, not musical preference or a
successful correction on either real arrangement; rerun the full route.

### Clock-independent local vocal harmony (2026-12-29)

The last three genre comparisons explain why global pitch collection
abstains: two arrangements have near-tied bass/melodic collections, and
the post-punk bed has only 110 of 825 usable bass windows. No recurring
chord core was admitted. Do not force these songs into a guessed key.
The next candidate evaluates only direct local cores when recurrence is
unavailable. Two source subwindows must each independently name the
same core from a chroma measurement and a separate spectral bank, and
both native bass subwindows must support its tones. The edge of each
interval is excluded; gaps are not filled. All retained exact source
and pass checks remain. A candidate must pass the previous whole-
performance scorer and separate distinct-note partitions of every
quarter, then the existing actual prepared vocal pitch proof. If it
cannot, retain the original singer. No timing edit or backing mutation.
Stationary isolated calibration tones prove the grid-independent source
measurement, with silent/wrong bass rejected; distinct-event tests
reject repeated F0 or a later contradictory partition. Actual musical
benefit remains subject to the full-song production acceptance.

### Explicit instrumental outro alternative (2026-12-29)

The full-song genre tests demonstrate a separate creative choice: two
shorter complete vocals are automatically repeated and the final prefix
can cut active material. A quiet correction is valuable, but some
arrangements should not repeat a singer at all. The four-lane backing
lead now has an explicit Vocal ending choice: repeat to fill the bed
(default unchanged), or play the complete fitted vocal once and let
native drums, bass and instruments finish. This is a requested
arrangement, never an inferred silence or a hidden crop. The precise
first complete affine pass, role source identities and full native bed
geometry are checked by both the planner and renderer. Unsupported
groups or a longer singer requiring an extended bed are refused for
this option; the original full-length mode remains available. The
choice participates in exact preview/save identity and stale mismatch
rejection; Studio stores the original vocal clip and all three native
clips. The controlled renderer test confirms the first pass is
sample-identical and the outro contains no additional vocal; malformed
or clipped geometry rejects. The actual production lifecycle test
additionally requires a second plan, stale-save refusal, exact preview,
save, cold reopen and export for eligible real partial-repeat cases.
This is user-directed arrangement control, not a claim of listening
parity or a change to previous automatic repeat behavior.

### Local band phase evidence on accepted refined clocks (2026-12-29)

The 38afee8 complete-song corpus still returned zero independently
qualified paired vocal-pocket windows. Broadband onset phase was often
ambiguous because strong offbeat events share the same scalar stream.
Do not reduce the existing acceptance thresholds. The new measurement
retains low, middle and high transient bands from each exact original
and its own checksum-current separated drums. The accepted refined clock
supplies a candidate period, not phase. Learn band phases only in
quarters one and three of each local window; freeze the common cluster
and require the same independent bands to corroborate it in quarters
two and four. Distinct occupied pulse slots, not repeated detections,
must support it. Competing phases, drift, sparse events and inconsistent
mix/drum timing abstain. Only paired band-qualified windows can enter
the existing whole-performance articulation measurement. The accepted
refined plan remains unchanged, including native backing and tempo.
Controlled regressions exercise syncopated offbeats, conflicts,
drift, sparse/duplicated events and report-only route behavior. Actual
full-song results are required before any musical decision is activated.

### Explicit ending consistency and whole-pocket presentation (2026-12-29)

An explicit complete-vocal once arrangement must not subsequently acquire
a competing nonlinear vocal preparation, including the edge case where
the singer ends exactly with the bed. Geometry refuses both intensity
and local rotation on that marker; ordinary non-once eligibility is
unchanged. Do not warn about an unplayed repeated prefix. The audition
now surfaces the final whole-performance pocket warnings, including
coverage, withheld correction and scope, not just the affine map notice.
The actual full-song outro acceptance records audible tail A/B RMS
difference on the rendered previews before testing persistence and
export, instead of relying only on different plan metadata. It does not
claim musical quality from RMS. Browser timing had one WebKit session
control failure after the three latency suites passed; the existing
successful donor buffer assertion and timeout remain unchanged, with
new diagnostic state on failure to identify the active engine, gate,
stopped source or recipient clock. A same-revision retry is in progress.

### Measured backing-opening arrangement alternative (2026-12-29)

Complete-vocal once now has a separately requested groove-opening option.
A real recurring piece of Lochie's feedback was that bass and
instruments enter after the drums, so a singer can land in a groove
instead of merely starting at the beginning. Reuse the existing
backing-role energy detector on the exact selected native stems:
two sustained, independently active bass and Instruments rises after
already-active drums, a unique opening, then a 50ms refinement and
sustained vocal-stem activity in the actual prepared complete source.
Move the entire vocal only by whole accepted refined-clock periods
(within 16 seconds), keep the original native backing and whole singer
without a repeat or crop. The requested option refuses absent,
ambiguous, already-passed or incompatible openings and insufficient
room. The source/role and actual rendered onset checks bind the proof,
including after an independently selected pitch change. The save uses
the same plan fingerprint as the audition; ordinary repeat and once
remain unchanged. Controlled signal tests verify exact four-second
placement, retained backing samples, complete vocal samples, refusal,
wrong source, stale proof and actual render verification. The actual
full-song suite attempts this alternative and either records truthful
refusal or verifies render, keep, cold reopen and WAV equality. Do not
claim actual musical improvement or lyric meaning from the acoustic cue.

### Coherent session end verification

The previous WebKit rerun had passed all three live latency checks but
an intermittent session-control assertion observed recipient b after
pausing recipient a. The precise triggering state was not captured.
The media handler had accepted one full-length lane's EOF without
checking the rest of the active bank or a staged node. Require current
asset identity, an actual ended full-length lane, and every retained
lane ended or within the small synchronized-clock end bound. A native
shared-clock completion belongs to the same bank identity and measured
endpoint; a stale count on handoff cannot advance the new track. The
browser test now injects isolated EOF on one lane without seeking the
others and asserts the recipient stays current. Failure diagnostics
capture deck identities, clocks and state; no timeout or assertion
was relaxed. Controlled logic tests pass. Hosted browser acceptance
remains necessary, rather than asserting the change explains the prior
intermittent behavior.

### Same-position vocal-arrangement listening comparison

The complete-vocal choices now retain one previous verified WAV while
the user auditions another structural choice on the exact same songs,
separation banks, backing roles and mix-balance setting. This lets the
listener compare the opening, mid-song pocket or outro at the same
timeline position, rather than re-rendering the last candidate or trying
to remember how it sounded. Only one reference is retained: a different
source/role/bank/mix invalidates it, promoting the reference swaps the
verified URL and plan fingerprint, and no prior plan may be saved while
a different unrendered candidate is selected. A refused new opening
keeps the previous playable arrangement available. An out-of-range
timestamp is refused rather than silently playing a different passage.
The previous version can be made active and kept via the existing
server fingerprint revalidation, without generating it again.

Added focused scope/timestamp tests and an actual Studio browser
regression using two distinct canonical test-tone WAV responses:
retention, same-position playback with only one audio element playing,
exact promotion and save request, refusal recovery and invalidation
on mix change. This browser fixture deliberately tests interaction
and identity, not the sound of real music. The host is required to run
the complete browser regression; local frontend helpers and PCM
geometry tests pass. The browser now imports the groove-opening
geometry validator without the audio-preparation implementation.

### Real varied-role audition coverage

The three genre-contrast full-song pairs now also attempt distinct
native-vocal-led arrangements: hip-hop/electronic with drums swapped,
post-punk/electronic with Bass and Instruments swapped together, and
hip-hop/post-punk with drums and bass swapped together. These reuse
the exact already verified public CC0 banks, not generated isolated
notes or a repeated separation pass. Every accepted alternative must
keep the full native vocalist, original unswapped roles and exact
selected stem checksums, reproduce the intended complete preview on
save/cold reopen/export, and reject a stale fingerprint without
writing a remix. A 422 is recorded as an unavailable role fit, not a
successful musical result or permission to force a different option.
The corpus summary reports these separate role admissions alongside
the established five complete-song lifecycle gates. The additional
real runs remain unverified until the hosted evidence is available.

### Real spectral comparison follow-up

All seven workflows on the previous public candidate completed; all five
full-song lifecycle comparisons and two explicit instrumental outros
passed. The new actual outro previews differ in the formerly repeated
region by -21.38 dBFS (hip-hop/post-punk) and -25.33 dBFS (post-punk/beat),
not only in metadata. However, the new strict spectral pocket reports
still admitted zero complete paired windows. In the electronic backing,
several low-band phases agreed closely between original and isolated
drums; middle-band phases could disagree by roughly 100 ms. This is
evidence to investigate, not permission to lower the admission gate.

Source inspection identified a distinct measurement defect: the
spectral novelty detector groups nearby attacks over 20 ms and gives
all grouped bands the timestamp and strength of whichever band was
loudest. Separation legitimately changes those relative levels, so it
can change the apparent phase without moving an actual band attack.
Keep each detector's own band-specific peak time, strength and local
energy share inside its existing grouped event. The phase estimator
uses that band-specific observation (only one strongest observation
for the collapsed middle band). Invalid new band geometry cannot fall
back to the grouped timestamp; legacy diagnostic fixtures remain
readable. Existing phase thresholds, density, independent views, and
held-out quarters remain unchanged. Cache version bumped. Controlled
PCM verifies the individual attack peaks; a separate split-band test
demonstrates the previous timestamp error. The full-song CI repeat
must determine whether the corrected evidence materially improves
real musical coverage before any production placement change.

A second defect follows directly from the actual saved plan metadata:
the hip-hop/post-punk fit chose an accepted 0.800177 duration ratio
against source periods of 375.0149 ms and 600.1566 ms. Comparing those
semantic grids is mathematically impossible: the fitted donor pulse is
300.0783 ms, exactly half the lead period. This was silently defeating
the whole-vocal phase comparator even if a local detector had qualified
both clocks. The actual post-punk source-pulse report had independently
corroborated a roughly 300 ms physical pulse, not its bar origin.

For an already-refined accepted plan, derive a comparison period only
when its exact duration ratio supports the direct or half/double pulse
relation. The shorter pulse must be independently witnessed in the
actual mix AND isolated drums via the same existing strict band
estimator and withheld quarters; no interpolation or semantic beat
claim. A stale ratio, unsupported 3:2 hypothesis, or period outside
the verified range abstains. The report records compared pulse
geometry per window. The refined plan remains report-only: no entry
changes are authorized by this phase-family normalization. A regression
using the actual numeric rate/period metadata proves the previous
comparison is incompatible, and a separate controlled held-out pulse
fixture verifies that valid normalized evidence can assess vocal
articulations without altering the accepted render. Full-song hosted
confirmation remains necessary.

The same observed 375/600 ms accepted half-time ratio also caused the
explicit backing-opening planner to reject the pair before it even
measured the opening. Moving a complete vocalist by one 600 ms lead
pulse is exactly two mapped donor pulses; it preserves the accepted
phase relationship. The planner and pure render verifier now allow
only whole common direct/half/double cycles (two lead periods in the
reverse double case), with the existing 16-second limit, independently
measured opening, source identity, full vocal and exact prepared
onset requirements unchanged. A mutated one-lead-period displacement
fails verification in the double case. The same explicit alternative
now returns a specific refusal and available measured timing
coordinates: no unique bass-and-instruments expansion, no sustained
voice, already at/after opening, insufficient room, incompatible
pulse or off-common-pulse placement; it never substitutes another
mix. Four focused opening tests and all 29 frontend helpers pass.

The next full-song corpus retains the same three verified genre banks
and adds the reciprocal post-punk-vocal / hip-hop-backing orientation;
no additional song acquisition or separation is required. It also
attempts new Instruments-only replacement on the opposite native lead.
That gives six default full-song lifecycle directions and four varied
role auditions, explicitly exercising asymmetric direction/tempo
choices rather than assuming the reverse is equally feasible.
Hosted real evidence is still required for every new accepted route.

### Evidence-driven suggested endings (29 December)

The preceding complete-production comparison at 438cd had two real
cross-genre arrangements where the final partial repeat cut through
audible vocal stem material. Their separately auditioned full-vocal
outros were 51.575 and 46.890 seconds, both exact-length and successfully
kept/reopened/exported. A third genre case did not have this risk. The
new recommendation uses the existing measured two-sided cut detector
and validates the exact geometry for a complete first vocal pass and
intact original backing, with no timing or source substitution. On the
actual retained plan metadata it identifies those exact two tail lengths
and declines the third. The cut evidence comes from the original
production PCM checks, not a claim of audible listening.

Studio now offers "Audition suggested outro" directly on the affected
plan instead of making the listener manually find the alternative.
This does not remove or change the repeat: one click explicitly selects
the alternative and re-plans and renders it using the same bank and
mix configuration. When an existing repeat preview is available, it is
retained as the exact same-position A/B reference. Keep still needs a
successful render and the current plan fingerprint (or explicitly
promoted reference). Incompatible geometry, a quiet cut, a missing bank
or an already once-only arrangement do not trigger the suggestion.

The actual full-song acceptance now records the recommendation and
requires any measured audible-cut case with eligible geometry to produce
one; the existing full alternate path must still pass. The controlled
browser acceptance exercises the one-click plan/render, retained
reference, same-position playback and exact saved fingerprint. The 39
focused helper/ending tests passed locally; route and UI parse passed.
Hosted browser and actual source comparison remain pending.

### Physical subdivision restart: previously refused melodic role pair

The completed 7a33 full CC0 suite was green across all seven workflows.
The additional hip-hop/beat drums-only direction kept the native vocals,
bass and Instruments with ratio 1, pitch 0 and entry 0. The replacement
drums were fitted at 0.8111621422, and the complete 8,073,216-frame
arrangement saved/reopened/exported with mean delta 0.341316 PCM16
levels. The other two distinct role attempts abstained. In particular
the post-punk lead / beat Bass+Instruments selection refused the
complete native drum restart. These are actual production route
observations, NOT a comparison by ear.

The matching source-pulse report independently found 199.99264
physical pulses/minute in both the original post-punk mix and isolated
drums. Across its four quarters, original phase was approximately
6.63/7.97/12.90/22.66 degrees and drums 7.23/8.53/10.48/13.69 degrees.
The roughly 100 BPM semantic-rate recurrence was weak, not an
independently supported accent origin. The old extended melodic
restart requires BOTH the semantic-rate and doubled pulse to pass,
even if the original and drums strongly corroborate the latter.

A narrow alternative keeps the already accepted semantic cycle of two
physical pulses: original and isolated drum physical frequency and
phase must agree across all four quarters, both pass unchanged
coherence/strength thresholds, and half that frequency must agree
with the existing refined semantic rate. A conflicting stable
semantic phase may not be overridden. The restart still falls on a
whole accepted cycle, has the same bounded gap and verified quiet
drum edges, and must pass the existing physical timeline phase
checks PLUS an independent original-source virtual repeat timeline
with active head evidence (no quiet-head exception). The unchanged
downstream melodic-pair phase, pitch, paired attack and level gates
remain mandatory. This is not an inferred bar/downbeat; it cannot
force a previously refused role pair to work.

The diagnostic 190s non-musical pulse-bank test exercised the actual
planner and native drum render: the first pass was sample-identical,
the verified gap silent, and the returning prefix retained its source
samples; a deliberately nonquiet source head refused at the edge
gate. Negative metadata tests included conflicting phase, stale
semantic rate, forged proof and held-out drift. All 11 targeted
restart/melodic group tests passed. Actual song admission still
requires hosted production proof. Refusals now record their exact
stage and bounded numeric evidence, so a remaining unsafe restart
cannot be misidentified as merely a tempo failure. Accepted varied
role reports retain both complete restart and melodic-pair proof.

### Retained playback consensus, observed cross-browser failure

At exact 4b1445 the first WebKit session-control attempt failed after its
actual native timing suites had passed. The failing browser captured
all three retained media clocks at 3.529433107 seconds and the first
(vocal) clock stuck at 2.414875284 seconds. Repeated correction then
sought all three agreeing lanes backwards to the stale first clock;
they returned to their mutual position and correction repeated. This is
not merely a slow network response or a reason to relax the test.

HTML-media fallback now selects a settled strict majority of the
entire bank within the unchanged 75ms drift bound, preserving original
lane order when synchronized and refusing to manufacture an average
between conflicting clusters. A lone stale first lane can be corrected
to the three agreeing retained lanes, not vice versa. The actual
shared PCM clock path is unchanged. Position readback, context
scheduling and the frame correction use the same selector. Five
focused tests passed including the exact measured failure coordinates,
stable order, split clusters, ongoing seeks and ended lanes. The
browser script includes a deterministic Chromium mutation of ONLY
one reported clock while actual retained media continue playing; its
assertions verify no backward seek and continued advancement of all
three. Hosted browser confirmation remains mandatory; one failed-job
rerun of the published revision is in progress, but a retry passing
alone would not remove this demonstrated defect.

### Complete alternate separation: real source evidence and read-only audition choice

On the same checksum-verified CC0 master of Beauxregard's `The Spaniard`
(8,734,464 stereo frames at 44.1 kHz, source SHA256
`bad0c69dab0e7596655d36747f03344c996a91404c2ab4ede40012008f3afea0`),
the previous hosted Standard route at 7a33fa5 measured combined low-end
deficits of -2.769 / -2.871 dB and rhythm-only energy of -7.474 / -7.200 dB
relative to the original. A separate isolated Linux CPU run loaded the real
Deep six-stem production bridge using CPython 3.11.9, torch 2.0.1+cpu,
torchaudio 2.0.2+cpu, Demucs 4.0.1 and exact htdemucs_6s checkpoint
`34c22ccb381c6f9fdbf324f04e1e2fe21aaaf293f5ded163a162697ff9a02ddd`.
The worker's existing DC-centered input and canonical signed PCM output
helpers were applied; all six stems independently matched the complete
source clock (8,734,464 frames). No inference, source or model binary was
uploaded or added to Git.

The actual Deep bank reduced the full-bank deficit to -0.299 / -0.366 dB
(168 / 170 active windows, same source geometry, compared with 90.5% /
94.7% Standard loss windows: Deep 1.8% / 3.5%). Rhythm-only relative
energy was -5.440 / -5.159 dB. Guitar and Piano contributed 4.323 dB of
nonvocal low-frequency backing in the second half (65.9% support).
Do NOT interpret the remaining rhythm-only deficit as missing Bass:
legitimate non-rhythm layers carry energy. Both banks corroborated the
same 199.993 physical pulses/min; the semantic 100 BPM accent was still
unverified. No subjective listening, reference-stem SDR, Deep database
lifecycle, or successful new rhythm-swap claim follows from this comparison.

Expose a read-only backing separation comparison using two explicit
completed bank job IDs and their bound fingerprints, exact original and
every complete role's verified source geometry. Decode a single bank at
a time with a five-minute memory cap. Recommend an alternate only when
both halves recover at least 1.5 dB of absolute source-level error and
finish within 1.5 dB of the unchanged original. The comparator accepted
the real measured Standard / Deep result; it refuses excessive boost,
single-half or mismatched source observations. Display total and
rhythm-only evidence independently. Selecting the proposed alternate
only updates the explicit bank choice, invalidates obsolete preview,
and requires a new plan. No automatic fader or remap, no change to an
existing saved mix. The exact selected engine / stem fingerprint and
independent musical fit rules remain mandatory; do not silently drop
Deep Guitar or Piano for a four-role audition.

34 local comparator/client regressions passed; added real DB-route
generated diagnostic fixture for two matching-source complete banks,
stale fingerprint rejection and no storage/session mutation, plus
actual Studio browser control fixture (read-only compare leaves preview,
explicit selection invalidates it). Hosted DB/browser confirmation pending.

Follow-up verification: the preceding public candidate 4b1445a passed all
seven hosted workflows, with the previously failed WebKit session rerun
passing (the independent stale-lane correction remains valuable regression
coverage). Verified both full-song artifact digests:
genre e4f02de8e661d40b274d84adf96e8aaa9e1189f5969664d5b46b87590eb35da7
and baseline 14543699fcd18756e4806b03395572becf60248c59299b3a50e56c4a7b761c76.
Six full-song routes passed, one explicitly acoustic fallback. Two of four
independent role variations accepted: drums-only and the new reverse
Instruments-only fit (0.800177 duration ratio; unchanged vocals, bass,
drums clock; 8,734,464 preview/export frames, 5 editable clips, mean
0.339 sample-level difference; harmonic fit unverified). Two role swaps
and two groove-opening alternatives refused. Both real partial-repeat
outro recommendations had accepted complete-vocal alternate renders.
No verified independent whole-vocal local pocket windows yet.
The complete-bank comparison route and both pre-existing kept-lead / fitted
version cases passed real disposable PostgreSQL 17.12 locally (3/3, zero
skips). The full API build and API typecheck also passed after building
referenced declarations. The expanded browser acceptance is still
pending hosted execution. All source/model downloads for the measurements
were confined to pinned approved CC0 originals and published model files,
outside Git.

### Real six-lane Deep audition: catch a bank-dependent tempo alias, retain the complete singer

The actual public-domain-dedicated source pair The Spaniard / FREE.99
was separated independently with the pinned six-stem Deep CPU model,
all roles canonical stereo PCM16 at 44.1 kHz. Sources are
8,734,464 and 8,073,216 frames, respectively. FREE.99 Deep complete
bank reconstruction has -0.739 / -0.751 dB low-end difference (74/70
active windows, 2.7/4.3% deficit windows), not ground-truth separation.
The first unmodified six-lane production audition passed plan/render,
Keep/cold reopen, independent fader edit, save version, restore,
worker export (8,745,984 frames, 11 clips, mean 0.3413 PCM16 levels).
However its bank-dependent Deep drum estimate selected 107.666 BPM,
contradicting the actual original candidate 161.499 BPM and previous
Standard audition of the same source. This is a musical timing defect
despite the successful lifecycle. Do not count an incorrect rate as
listening parity.

The original plus exact isolated Deep drums independently corroborate
199.99264 physical pulses/min for The Spaniard (three shared spectral
bands), and 159.99902 for FREE.99 (source low band corroborated; isolated
drum low/middle both independently stable against broadband). The
latter's source broadband phase remains ambiguous, and candidate
107.666 / its octave relatives cannot independently corroborate a
shared frequency. At the selected physical rates the stringent drum
event phase verifier still abstains. The corrected Deep route therefore
authorizes **frequency/ratio only**, normalized within the existing
0.75–1.33 range: 0.80002454× vs 1.08333333× duration. The actual source
and exact drum asset identities, source frames and proof summary bind
the plan. It does not fabricate a phase, meter, downbeat or shifted
phrase. Entry is zero; all five original backing roles remain pitch 0,
rate 1, complete native source and sample-clock intact. An already
supported conflicting coarse family, missing shared spectral witness,
non-3:2 disagreement or changed source refuses the override. Standard
paths are unchanged. No fitted vocal groove or harmonic pitch claim.

The corrected repeated-vocal production route passed the entire
lifecycle: 8,734,464 frames (3:18.0604), 7 clips,
mean 0.343041 PCM16 levels between preview/export. The repeated
partial singer ends inside active audio (-24.36/-21.16 dB RMS
before/after the cut; peaks -14.34/-10.75). The six-lane exact
once-only option now retains all five backing lanes and the
entire fitted vocalist before a 2,275,693-frame (51.6030s)
instrumental outro. Actual separate audition passed the full
keep/reopen/edit/restore/export route (8,734,464 frames, 6 clips,
mean 0.341284 PCM16 levels). Source-role and stem checksums,
all backing passes, complete first vocal pass, pitch, rate and entry
are identical between the repeat and once results. The measured
cut prompts an explicit alternate rather than silently removing the
repeat. Same-bank, same-mix reference A/B stays explicit and is
invalidated when the bank, roles, or levels change. Deep measured
opening and Deep vocal-lift automation are not claimed for this
once-only variant. Both actual harmonic assessments remain unverified
(Bass and Other coverage inadequate; Guitar carries useful separate
observations). No auto-transpose, no listening-quality verdict.
The new regression replays actual provided complete model outputs
opt-in without downloading recordings or exporting them to Git.

Local verification: 13 native role/physical rate tests passed;
40 frontend helper + vocal ending + physical-rate tests passed;
expanded ending geometry including all five native roles passed 8/8;
API and UI typecheck exit 0. Actual rate-only and once Deep database
replays each passed with exact full first performance.

Further verification: the actual Chromium Studio regression passed,
including both Standard and Deep same-timestamp A/B, exact alternate
bank fingerprint, all five native Deep backing lanes, explicit save of
the selected once-only version, and no unsupported Deep groove-opening
option. API and UI typechecks passed. A final pure geometry check is
shared by the browser and native renderer; malformed or inconsistent
rate markers are rejected, not used as proof for a wrong source.

A same-host Standard CPU run completed real four-role inference on the
exact 8,734,464-frame bed. Pinned four model SHA256s and every decoded
finite stereo role passed the geometry checks. The *full test did not
pass*: longest playback timer gap 1,827 ms during concurrent cloud
workloads, four-thread inference elapsed 1,138,147 ms. Do not infer a
controlled speed benchmark or waive that responsiveness failure. Exact
Standard outputs were independently used for the real database-backed
two-bank comparison. Both same-host measured halves reproduce the
previously observed Standard deficits (-2.769/-2.871 dB) and Deep
complete-bank recovery (-0.299/-0.366 dB), and the actual bank-audit
route recommends the identified alternate Deep separation. Selected
exact Deep backing then passes plan/render/Keep/cold reopen/fader
edit/version restore/export of the complete once singer with its
51.603-second outro, 8,734,464 frames and 0.341284 sample mean delta.
The incoming bank in this replay is actual Deep, not mislabeled
Standard. No need to rerun the expensive Standard inference just to
reproduce its already verified PCM outputs.

The actual once-vocal harmony report exposed a separate geometry bug:
quarter 4 was empty because time was divided by the entire backing
length rather than the placed complete singer. Partition every actual
placed singing pass into its own four quarters, excluding the leading
instrumental interval and trailing instrumental outro. Do not relax
any sustain, overlap, pitch or separate-passage thresholds. The real
observations now populate all four quarters (30, 78, 49, 82; matched
14, 26, 1, 28). Bass/Other coverage remains insufficient, so no
automatic pitch change is justified. A diagnostic-only check on the
Deep postpunk source also found sparse phase corroboration in isolated
bass and named-layer attacks; recurring physical frequency alone does
not establish semantic meter or the vocal's local pocket.

### High physical subdivision recovery, 29 December 2026

The 80beec integration checkpoint passed all seven hosted workflows,
including six complete CC0 song lifecycle comparisons (one acoustic
fallback), both explicit instrumental outro alternatives, and the
independent drums/Other role alternatives. No whole-pocket windows or
subjective listening parity were established. The disputed Bass/Other
restart and incompatible drums/bass selections remain refused.

The prior actual Deep-only Slow Pogo / FREE.99 comparison found a
corroborated physical subdivision of 259.980 BPM on the original and
isolated drums, above the old semantic-BPM cap. FREE.99's measured
159.999 physical pulse was independently supported, while its
3:2 selected estimate was not. Allow the existing acoustic verifier to
inspect the original octave family above 240, to a maximum of 480;
keep the semantic metadata cap and every strength, spectral,
phase-stability, and held-out test. The unsupported selected family
must remain unsupported at the available higher subdivision as well.
The shared frontend/renderer binding checks the measured rate and
seed, not an arbitrary high BPM.

Previous locally observed production replay: the incorrect 0.821185x
vocal duration generated a cut partial repeat; the corrected
1.230856x complete vocalist is 9,936,968 frames, 225.328 seconds.
All five native backing lanes retain their exact 8,796,254-frame first
pass, with a common original-clock repeat. Keep/reopen, individual
fader edit, version restore and WAV export passed (11 editable clips,
0.342540 mean PCM16 level delta). 199/200 observed vocal articulations
matched; a separate exact affine context diagnostic corroborated
all 8 measured quiet gaps (the old fixed-output-context detector
missed one preserved breath). That diagnostic changes no audio and
is not integrated here. No automatic pitch change, semantic phase,
or restart fit is asserted. Actual alternating accents in the lead
vary across quarters, so the repeat seam remains explicitly unverified.
Both rate and seam cautions are now visible in the audition UI.

The cloud checkout was subsequently re-provisioned before publication.
This replacement candidate is reconstructed from the published 80beec
tree; the core physical-rate implementation matches the previous
local candidate's exact blob identity. The earlier actual Deep
reports above are prior measured evidence, not a newly executed
replay of this reconstructed tree. The new controlled full-spectrum
transient test traverses the actual physical-rate verifier at 260 BPM,
and exact geometry tests require the whole vocal and all five backing
passes to remain intact while rejecting out-of-range or wrong-family
proofs. Rebuilt focused tests: 47 passed, zero failed. Fresh full
Deep inference and DB-backed replay remain a next acceptance task,
not a claim of listening parity.

### Recovered actual Deep rerun and isolated media EOF recovery

The reconstructed public 7477865 rate correction was re-run with
three fresh production htdemucs_6s CPU separations of the previously
verified CC0 source identities. Model checksum matched the pinned
checkpoint and every role's decoded stereo frame count matched its
complete source. All three fresh six-lane production route lifecycles
passed, including save, cold reopen, independent fader edit, version
restore and export:

* Slow Pogo + FREE.99: ratio 1.230856184, 9,936,968 frames, 11 clips,
  0.342841 average PCM16 level difference, both explicit frequency-only
  and unverified repeat-seam notices present.
* The Spaniard + FREE.99 once: ratio 0.800024541, 8,734,464 frames,
  6 clips, 0.341064 level difference.
* Slow Pogo + The Spaniard once: ratio 0.769231960, 8,796,254 frames,
  6 clips, 0.347750 level difference.

On this fresh independently separated hip-hop stem, all 199/199
measured vocal articulations matched the intended affine clock,
quarter P90 5.01–10.02ms. The exact source-time context quiet-gap
prototype corroborated 7/8 measured gaps (old fixed-output context
6/8), including the 180ms pause. The remaining long pause had a
single 20ms rendered analysis block at -44.946 dB, against the
unchanged -45 dB threshold. Do not report it as verified or alter
audio/gain to make a diagnostic pass. The distinct postpunk diagnostic
1.15x preparation corroborated 14/15 versus old 13/15; same-voice
alternate 1.0833x 8/8 unchanged. These are report-only acoustic
observations, not a subjective music assessment or a new preparation
algorithm. The complete recorded vocal and all backing lanes remain
editable; repeat phase and harmonic compatibility are still unverified.

The first browser timing workflow on 7477865 failed real WebKit
session continuity: original Drums reported ended at its 60s EOF
while Vocal/Bass were around 12s and the other retained media continued.
The unchanged same-revision browser rerun passed, but the transport
explicitly excluded ended elements from paused-channel recovery,
leaving this real unilateral EOF failure silent. Reproduced the same
geometry with actual Chromium media by driving only the retained
drum element to its full duration: on the original code it remained
ended for the entire 3s observation, while all three peers advanced
without interruption. No synthetic claim of audio parity.

Now a single bounded recovery is available only for an isolated
premature full-length EOF with at least two settled, mutually
corroborating peer clocks constituting a strict majority of the
other active lanes, safely inside the ended lane's own duration.
Recover only that lane at the corroborated clock; no healthy-lane
restart, no legitimate source-end restart, no guessed clock, no
repeated retry. Existing request ownership cancellation and failure
surface remain. An explicit actual-browser fault regression measures
the interruption and requires <=400ms, no peer pause or rewind,
same song and corroborated recovered clock. Same existing live-swap/
handoff assertions and deadlines remain intact.

Local focused session logic, media start and recovery regressions:
100 passed. Frontend typecheck passed. Real Chromium fault control
recovered in 99.2ms on first patched attempt and 223.6ms on retry;
healthy peers never paused or rewound and subsequent live-swap retained
three channels uninterrupted. First local execution later timed out
opening Studio, the complete second execution passed play/pause,
isolation, queue, live-swap and Studio handoff. Cross-browser validation
of the new injected fault remains pending; do not waive the WebKit
check or treat the earlier successful rerun as proof of this fix.
