# Waveyard product decisions and acceptance ledger

This preserves product intent alongside code checkpoints. Dates are the
owner's requirements, not claims that a feature was completed. In the
case of a later clarification, the latest design boundary wins. No
private conversation content, recordings or machine paths are needed
to replay these engineering acceptance checks.

| Decision | Current interpretation | Evidence / open replay |
| --- | --- | --- |
| 2026-11-15: stems adapt to each other, including different drum patterns and lengths. Clarified 2026-12-23. | Selected lead owns the musical clock. A saved per-role Fit must not retime another already accepted role. An explicitly requested new Fit may change that role; a raw replacement must adapt to the existing clock when a Fit is pinned. | Current live session and Studio handoff share a pinned-Fit clock rule. Actual DB/export regression checks saved vocal identity, cue, rate and fader after raw drum replacement and reanalysis; new Fits persist the exact selected rate, legacy rates remain unknown until explicitly refitted. Browser replay is a separate gate; fixture exists, pending actual browser. |
| 2026-12-23: complete song performances; short backing loops instead of skipping music. | Preserve complete selected vocal on Instant Mashups; repeat shorter coherent backing as needed, retain full first native pass, do not globally change rate merely to make lengths equal. Existing live queue timing remains a separate contract. | Native Standard and Deep route preview/save/reopen/export now have odd-frame, longer-vocal/shorter-backing exact clock controls, including non-unity vocal stretch. Historical full-song authorized replays have technical verification, not universal musical approval. Repeat joins need independent groove, quiet-edge and vocal-phrase evidence, with abstention on uncertain seams. |
| 2026-12-21 and 22: independent role cues, alternate lead, Keep and reopen, export what was heard. | A selected lead changes the authoritative clock intentionally; preserve role choices and exact transforms. Original lanes remain until their individual replacements. | Actual Keep B copy POST, cold session GET, production player setup, Studio handoff and two saved crop exports now cover a constant B clock with staggered vocal/Other entries and independent bass pitch/trim. The server records and replays the exact measured clock and fitted trims accepted with Keep, rejects stale rate/span/pitch/trim, preserves native deck pitch, and labels Studio with the audible B tempo. Later analysis cannot alter the accepted clock or reset a fit trim. Non-affine retained clocks still cannot be exported. Real full-song browser/audio replay and variable-clock support remain outstanding; a generated diagnostic fixture is not a listening verdict. |
| 2026-12-22 and 23: vocal delivery follows the instrumental pocket, not a square BPM grid. | Preserve offbeat phrasing, natural pauses, voice-specific delivery and backing accents. Use the actual source and prepared waveform; do not force measurable but musically harmful corrections. | Single-phrase measured local groove and pause helpers, approved draft offset, prepared timing safeguards. Real musical comparisons across diverse genres remain outstanding. |
| 2026-12-24: rough Draft placement, then intelligent cleanup and experimentation. | Manual placement is optional creative control. Proposals require immutable source/backing evidence, exact timing, explicit approval and reversible save; retain decision provenance. | Actual Deep-bank draft transaction and prepared-map validation passed; protected phrase-fit candidate is not automatically enabled. User-approved evidence is saved, not a claim of automatic learning. |
| 2026-12-23 through 27: match Stem.fm's useful automatic arrangement intelligence, then offer more creative control. | Two complete authorized source tracks and independently chosen roles; compare against diverse authorized full-song references, not screenshots, isolated snippets or metric-only results. No external protected music acquisition. | Measurements and controls help identify defects, but none establish general listening parity. Keep music quality, player/save/export integrity and user listening approval as distinct gates. |

## Repeatable acceptance order

1. Pin exact source and stem bank identities, including all Deep lanes.
2. Fit a vocal at a known source offset on the native lead clock; record the
   selected asset, entry, rate, transpose, gain and target arrangement span.
3. Change drums to a different measured tempo using the ordinary selection.
   Assert the saved vocal and lead clock do not move. Check a deliberate
   new Vocal Fit separately; don't apply one as a side effect.
4. Cold reopen, Send to Studio, inspect exact clips, save and render. Confirm
   the two role decisions and unchanged retained backing on one sample clock.
5. Separately test a longer vocal and shorter backing, and actual Keep B.
   Check replayed source positions and full performance before claiming
   technical parity. Obtain a listening verdict before claiming musical
   parity.

Evidence labels: documented intent; isolated logic/control; production
database/route/render; actual browser/player; real authorized music;
owner listening approval. A result in one tier never implies the next.

### Kept alternate lead, 28 December 2026

The actual Keep B POST creates a separate session; A's choices and history
remain unchanged. A diagnostic control uses A at 120 BPM, B at 108 BPM, a
native A drum layer, a fitted B bass, and fitted vocal/Other entries at
4 and 6 seconds on A's internal clock. Its cold B session begins at A's
2-second cue, maps the verified span to B's audible 108 BPM and retains the
original parts until the appropriate entry. The previous handoff incorrectly
accepted a rate of 0.93 instead of 0.90 and also labeled the resulting
Studio arrangement 120 BPM. The new server reproduces the same measured
lead plan and refuses a stale rate, premature end, or newly variable clock
before creating any project. The saved native deck pitch remains independent
of donor pitch. Studio crops crossing and after both entries are saved and
rendered from immutable versions; expected stereo WAV lengths are 264600
and 88200 frames at 44.1 kHz. The six-role diagnostic also retains the
original guitar and piano separately from the Other swap.

Replay:
```sh
pnpm --filter @workspace/scripts exec tsx --test --test-name-pattern="kept alternate lead derives|saved vocal Fit pins|Studio reload routes and exports preserve both saved donors" ../lib/arena/src/lib/waveyard/library/service.test.ts
pnpm --filter @workspace/scripts exec tsx --test ../lib/arena/src/lib/waveyard/library/lead-groove.test.ts ../lib/arena/src/lib/waveyard/library/session-logic.test.ts
node --test scripts/waveyard-pinned-vocal-clock-setup.mjs
pnpm --filter @workspace/api-server typecheck
pnpm --filter @workspace/arenaforge typecheck
```

These are diagnostic banks, not a real song or listening verdict. The
production player setup is checked through its resolver, not a live browser
capture. Remaining acceptance work: replay the actual kept blend on authorized
music, investigate native residual coverage in cropped/transformed B,
and support verified non-affine clock maps without flattening the groove
or changing the selected take.

### Accepted clock survives reanalysis, 28 December 2026

A new Keep saves the two exact measured beat grids, tempos, source-bank
identities, and each chosen route's timing, level trim and measured gap
decision. The server validates them against the preview's still-current
selection and PCM-derived level evidence. A stale/malformed preview does not
create a copy. The new B copy also materializes a legacy Fit rate explicitly
approved in this audition; the original A selection is not rewritten.
Existing pre-witness B rows retain their previous behavior; corrupt evidence
or a different source bank cannot silently become a newly calculated blend.

The production player and Studio share the saved clock resolver. After the
diagnostic B analysis changes from 108 to 110 BPM, its new grid becomes
variable and the original section-level evidence is unavailable. The cold
kept copy still uses 108 BPM and its accepted non-unity Bass and Other
trims; a request with newly derived pitch/rate/trim is refused. Explicit
Bass restoration retains the same B clock and restores A's original Bass
without moving the other two entries. Beat-based playback controls use the
accepted internal clock; an inconsistent newly analyzed downbeat grid does
not enable bar snapping. Both Standard and Deep diagnostic banks are
saved/reopened and cropped/exported through the actual database/API/worker
route, including later-source markers and original guitar/piano retention.

Replay as above, plus:
```sh
pnpm --filter @workspace/scripts exec tsx --test ../lib/arena/src/lib/waveyard/library/lead-clock-witness.test.ts ../lib/arena/src/lib/waveyard/library/lead-groove.test.ts ../lib/arena/src/lib/waveyard/library/session-logic.test.ts ../lib/arena/src/lib/waveyard/library/live-passage.test.ts
```

A variable accepted B clock is preserved by the player plan, but Studio
still refuses non-affine export rather than inventing a replacement.
A separate retained-bank check now reopens the exact witnessed old bank
when a newer separation becomes the Library default. Missing or incoherent
old assets remain unavailable rather than substituting audio. Diagnostic banks
measure timing/level/pitch behavior; real authorized music and actual
browser playback capture remain required for listening parity.

### Exact trim for ordinary Fit decisions, 28 December 2026

A new fitted selection now persists its relative level trim with its exact
source asset, source cue, pitch and rate. It is independent of the fader.
The Fit click computes that trim from the same measured passage evidence;
the selection-only response, retry and guarded restore preserve it rather
than reanalysing the selected take after saving. The nullable additive
migration does not fabricate a historic trim for older rows. A same-take
pitch-only change retains an existing trim; a deliberate new role Fit may
accept a new trim without moving another selected part. A new Keep B
materializes the accepted legacy trim only in its independent copy.

The actual ordinary-session route test saves a 0.8 relative trim and
0.72 vocal fader, changes the drum donor and the vocal tempo analysis,
cold reopens, sends the saved clip to Studio, and renders the immutable
12-second WAV with the measured trim intact. Stale unity-trim or wrong-pitch handoff,
unbound/out-of-range values and a late guarded rollback are refused or
leave the current choice untouched. An explicit failed-choice recovery
restores the original exact trim. Standard/Deep B tests also verify a
new intentional Other Fit may change its own trim without changing the
accepted clock or vocal placement. Explicit Preserve key mode bypasses the
donor pitch without changing its saved clock or trim. The user can still
adjust mixer faders.

The same route and player replay commands above cover these cases. The
generated controls are not real-song musical or listening approval.

### Retained historical separation, 28 December 2026

The kept session resolves its own complete bank by exact source-owned asset
IDs and canonical PCM geometry, separately from the latest Library bank.
New Keep receipts explicitly record the hidden correction asset ID or its
absence; old receipts do not invent a historical correction. A fresh
separation cannot silently change either side. Studio handoff, per-stem
analysis and deliberate single-role refits operate on the same selected
bank. Missing historic assets leave the kept copy unavailable; existing
Library audio is unaffected. No transformed residual was activated.

Standard and Deep diagnostic B sessions were kept, two new complete banks
with different markers and a different frame count were published in the
isolated test database, and both kept sessions reopened with their original
exact stem IDs and source coordinates. Cross-cue and later crops exported
at the same expected frame counts using the original markers. Exact Other
refit and restore remain possible against the retained bank; a donor from
the wrong new bank is refused. Removing a generated historical source file
after testing makes its kept playback unavailable without replacing it
with the newer bank. Reopening the actual authorized music remains a
separate listening gate.
