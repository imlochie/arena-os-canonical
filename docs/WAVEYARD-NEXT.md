# Waveyard: resume here

## Start here in either agent

Fetch **`origin/waveyard/shared-handoff`**. Bring it into a clean task branch or a fresh Replit import; if an existing workspace has uncommitted work, leave that workspace alone. Read [the repo agent instructions](../AGENTS.md). The old donor-integrity ref is for compatibility only, and the old Replit memory-ownership branch stays separate. Do not merge or rebase either into a fresh task. Commit or propose only the specific new work back to the shared branch and update this page with the exact test result.

## Product target

Build the blend before playback: pick the track that carries the groove, fit independent stems to that backing, then audition and tweak. A remix can use new vocals or a new drum-and-bass bed, with the original before, between, or after remix sections. Live swapping is useful for auditioning, not a requirement for arranging. Studio is for added layers, sounds and effects. Preserve musical timing and groove before working on live latency.

## Current checkpoint (2026-12-20 AEST)

- Source: isolated Windows `waveyard-b9` worktree of `arena-os-canonical`, detached at `6538ee92` on top of `b9d09a13`. The shared branch contains the resulting source snapshot of those five local Waveyard commits plus this pass; their local history remains intact. Keep the main checkout and unrelated changes intact.
- Exposed **Fit drum groove** in the live Drum picker and added a ranking change in `live-passage.ts`: when there is clear accent evidence on both halves of the four-bar phrase, prefer a matching strong/weak beat contour over an inverted accent pattern. A steady overall level difference does not affect the contour. Missing/flat measurements are neutral; no eligibility or vocal/bass/instrument checks changed. The regression previously picked donor 7.2 s; it now picks 16.8 s, which follows the backing accents despite being 3 dB lower.
- Verified: `node scripts/node_modules/tsx/dist/cli.mjs --test lib/arena/src/lib/waveyard/library/live-passage.test.ts` 4/4; focused strict TypeScript passed with bundler resolution and the scripts Node type roots; scoped `git diff --check` and reverse apply check passed. The scoped recovery patch is `.local/patches/waveyard-live-drum-accent-fit.patch` against `6538ee92`.
- Browser tests on staged OnAir Under My Skin / Set Me Free, Chrome, Express and disposable PostgreSQL using local staged stems. Manual drums case `generated-artifacts/live-set/1797691361621`: donor played, restore succeeded, 4.62 s cold click-to-audio; this did **not** exercise the new ranking. The first rerun exposed a service 409: a drum fit needs a saved donor entry, but the service only accepted pitchable roles. The final run `1797691813769`, with `WAVEYARD_LIVE_CASES=[["fit-drums","drums",37,41,49]]`, passed through the production picker and API. It saved the donor at 20.257 s with zero pitch shift; the graph applied the layer at 41.259 s on the lead clock and Restore deleted the swap. The prepared buffer was reused; telemetry reports 211 ms from save selection to audible, not total click/prep time. The service now explicitly accepts zero-shift drum fits with a valid donor entry and still rejects pitched drums. Staged audio is not distributed.
- Shared checkpoint packaging: local branch `waveyard/shared-handoff` and incremental Git bundle `.local/patches/waveyard-shared-handoff.bundle`, based on the existing published b9 commit. This includes the Waveyard source snapshot, the current regression, these docs, and benchmark analysis scripts. The original checkout/index stay untouched. Dirty authoring/runner work (AGENTS, duet acceptance edits, separation experiment, verifier, OnAir fixture tooling) is outside this checkpoint; so are media, captures and credentials. Shared destination: the approved public GitHub branch [waveyard/shared-handoff](https://github.com/imlochie/arena-os-canonical/tree/waveyard/shared-handoff). Agents should start here and use the same ref in both tools, not assume main has this work.



### Latest pass: choose a vocal that sits over the fitted backing

- Base: 29d3c63b. For a new Vocal Fit over fitted bass or Other, rank equally consonant donor phrases at the same entry by how closely the measured vocal-to-bass/Other balance follows the original. This compares raw stem levels (not a listening or intelligibility score), needs measurements across both halves of the phrase, and is neutral if that evidence is missing. It does not apply gain, change the user faders, change any eligibility threshold or move an existing vocal. Drums are independent of this tonal-bed calculation.
- Verified 240 focused tests: tsx --test on library/live-passage.test.ts, library/session-logic.test.ts and live-stem-layers.test.ts. Strict focused TypeScript and git diff --check passed. The regression prefers a stronger vocal if a new bass raises the backing level; with the original bass the first choice stays unchanged.
- Chrome / Express / disposable PostgreSQL on the staged Under My Skin / Set Me Free pair: built drums, bass and vocals at the paused 32 s cue, heard no donor until Play, then saw all three installed and verified that restoring only bass left the saved vocal entry unchanged. The fitted backing selected donor vocal cue 26.419 s; the original backing selected 18.550 s at the same lead cue. Harmony also differs between those runs, so this is not a causal A/B of balance alone. Local probe duet.vocal-balance-local.mjs, receipt 1797739178928. No media in Git.
- Next: improve usable-fit coverage across very different pairs without changing the selected source stems. Measure success across candidate phrase positions and verify the final render, not only the top score. The separate lead/Blend worktree contains Codex gain-matching commit 92a7847f: review the actual applied gain when integrating, rather than stacking two level corrections. Keep the shared branch as the base.

### Previous pass: favor drums that keep the groove going

- Base: 8ca361c8. The existing four-bar drum fit still has to pass. When ranking eligible choices, Waveyard now also looks at the following four bars and ranks a verified donor-only bar of silence lower. No new eligibility threshold: a shared pause, missing fingerprint or manual selection does not trigger this penalty. Other stems and the lead clock are unchanged.
- 239 focused tests passed: run the live-passage, session-logic and live-stem-layers test files using tsx --test. Regression: with two matching openings, choose the one that continues; missing evidence and shared breaks remain neutral. Git diff check passed.
- Chrome / Express / disposable PostgreSQL: Under My Skin / Set Me Free with staged original stems. Run duet.drum-gate-check-local.mjs with WAVEYARD_REAL_AUDIO_MAX_SECONDS=75 and WAVEYARD_LIVE_CASES=[["fit-drums-warm","drums",35,43,61]]. The donor began at lead 43.53 s, stayed assigned through Restore at 61 s, and only drums changed. Chrome loaded the patched matcher. Local receipt: 1797734261865. This player smoke is not a matched Stem.fm listening comparison.
- Next: compare vocal intelligibility and balance over the backing that actually plays, on two longer real-song sections. Keep the source selection and lead independent.

### Previous pass: show the lead and each stem source

- Base: 94f3f5a2. The deck headers distinguish Lead track from Queued next. Each source control names the actual selected song and distinguishes Original stem, Donor stem and a donor still saving or preparing. Existing controls and playback behavior are unchanged.
- Both changed TSX files transpiled. Compact Chrome on the real app/API with the staged Under My Skin / Set Me Free pair: verified both deck roles, fitted bass at 43 s, saw only the bass source label change, and restored its original source. Local smoke: duet.source-labels-local.mjs, WAVEYARD_LIVE_CASES=[["fit-bass-warm","bass",35,43,55]], receipt 1797732086501.
- Next: make choosing which song leads easier without overwriting the stem choices.

### Previous pass: reuse the fitted bass buffer

- Base: 6bc5791c. Bass Fit now prepares the same combined tempo/pitch ratio used by the playback renderer. A pitched fit no longer kicks off an extra tempo-only preparation at save. The click still reevaluates the moving playhead and the final resample still preserves the requested duration. Manual swaps and beat-mapped preparation are unchanged; explicit fitted passages do not install a beat map.
- 238 focused tests passed, including one fetch, one decode, one stretch, correct output length and unchanged cue with fitted bass. Run the preceding match/session/transport command. The same compact Chrome player/API harness on Under My Skin / Set Me Free at 43 s installed the prepared +3 bass in 1.63 s with picker warm-up and 1.11 s with Data Saver; both reused the buffer and restored. Previous runs were 4.22 s and 13.15 s, respectively, but chose different passages and are not controlled latency averages. Local receipts: generated-artifacts/live-set/1797731734913.
- Next: check that the chosen blend stays musical over longer sections, and show which song leads without burying independent stem controls.

### Previous pass: prepare likely bass and instrumental layers early

- Base: e40b31af. Bass and Other use the same bounded picker preparation as drums. Load one short session donor only when the existing matcher finds a fit in the next eight seconds; nothing is saved or played until selection. Data Saver skips speculative loading. Clicking still rechecks the moving playhead, so a warmed buffer cannot lock in an old phrase.
- Focused matcher, session and transport tests: 237/237. Both changed UI files transpile; diff check passed.
- Compact Chrome / real API / disposable PostgreSQL, staged Under My Skin and Set Me Free. Ran local `duet.drum-gate-check-local.mjs` with `WAVEYARD_LIVE_CASES=[["fit-bass-warm","bass",35,43,55],["fit-bass-cold","bass",35,43,55]]`. Data Saver disabled picker preparation in the cold case. Physical click to donor-buffer start: 4.22 s prepared vs 13.15 s cold, both saved and restored. The live clock advanced further in the cold case, so the final pitch and passage differed. This is one A/B of the workflow, not repeated latency or sound-quality evidence. Receipts local only: `generated-artifacts/live-set/1797701554088/{fit-bass-warm,fit-bass-cold}.json`.
- Next: bass pitch correction uses a combined stretch/pitch buffer, while the warmup still prepares tempo only. Teach Fit and the cache to prepare the same exact combined ratio without changing the chosen musical fit.

### Previous pass: fit vocals against the selected rhythm and prepare earlier

- Base: 2de92545. Ported the scoped engine/UI and regressions from local Codex checkpoint e6483d48 plus its uncommitted pitch preparation. A new vocal fit now evaluates the bass or other layer that will actually play, including its saved timing and pitch. It does not refit an existing vocal on a backing change. Prepare one eligible vocal and its pitch processor early; speculative preparation respects Data Saver, and paused fits only warm pitch when needed. Codex's local checkout and expanded harness were not changed or published.
- Verified 237 matcher/session/transport tests: `node scripts/node_modules/tsx/dist/cli.mjs --test lib/arena/src/lib/waveyard/library/live-passage.test.ts lib/arena/src/lib/waveyard/library/session-logic.test.ts lib/arena/src/lib/waveyard/live-stem-layers.test.ts`. Focused strict TypeScript, changed UI/transport transpilation and diff checks passed. Codex's earlier browser runs verified its source checkpoint rather than this final shared snapshot. Its recorded Under My Skin / Set Me Free run kept the vocal position when bass restored; a continuous run measured all five donor starts, exclusive stem routing and restore, with one prepared vocal at 1.34 s click-to-audio. A separate tighter vocal attempt did not apply. These are routing/timing results, not a listening verdict.
- Next: measure and reduce cold decode/stretch time without changing the chosen groove. Use the local Codex harness if available; no recordings or third-party audio belong in Git. Keep the Stem.fm-style player direction: clear lead order and compact, independently editable stem controls.

### Previous pass: fit two layers before playback

- Base: 1d5eeb07. **Fit at this cue** saves aligned parts while paused. Fitted drums keep the lead clock in the player and Studio handoff; ordinary manual drum selection still uses its existing tempo rules. You can layer drums with one pitched part. Fitting two pitched donors against a changed bed needs combined harmony analysis first.
- Quick checks: 75 session-logic tests passed (`node scripts/node_modules/tsx/dist/cli.mjs --test lib/arena/src/lib/waveyard/library/session-logic.test.ts`); TSX transpile and diff check passed. Local Chrome / Express / disposable PostgreSQL, staged Under My Skin / Set Me Free: `duet.paused-blend-local.mjs` at 43.2 s saved both drum and bass fits, did not start playback, then started both donors on Play. Local receipt `generated-artifacts/live-set/1797697987349/fit-paused-blend.json`.
- Next: plan against the resulting pitched backing, so vocals can fit a newly layered bass and rhythm without relying on the original harmony.

### Previous pass: match bass movement to the live section

- Base: 383e07c5. The live Bass Fit action still checks timing, activity and dissonance against the backing that stays audible. When equally consonant candidates pass those gates, it prefers the donor whose measured bass pitches best follow the original local progression, after evaluating the candidate's pitch shift. It does not infer a full-song key or require copying the original bass. Flat, ambiguous or thin note measurements are neutral. Manual swaps and other roles are unchanged.
- Deterministic regression: two donor phrases are equally consonant against C accompaniment. The winner changes from the 14.4 s donor entry at the fixture's first section to the 2.4 s entry at its second section. Before the change, the first section incorrectly chose 2.4 s. Ambiguous original bass preserves the eligible results with no movement preference. Focused matcher and transport tests passed 160/160; focused strict TypeScript and diff check passed.
- Reproduce: `node scripts/node_modules/tsx/dist/cli.mjs --test lib/arena/src/lib/waveyard/library/live-passage.test.ts lib/arena/src/lib/waveyard/live-stem-layers.test.ts`.

- Browser: compact Chrome with staged Under My Skin / Set Me Free stems, Express and disposable PostgreSQL. Local `duet.drum-gate-check-local.mjs` with `WAVEYARD_LIVE_CASES=[["fit-bass-verse","bass",35,43,55],["fit-bass-chorus","bass",74,81,93]]`. Both real player cases passed: the fit used +3 semitones at the first position and +1 at the second, with original backing retained and successful Restore in both. Click to buffer start: 3.956 s and 4.707 s cold. The browser test exercises the product path; the fixture isolates the effect of the new tie-break. No subjective sound preference was measured. Local receipts: `generated-artifacts/live-set/1797696920237/{fit-bass-verse,fit-bass-chorus}.json`.
- Next: time the cold bass path through final pitch and tempo preparation separately; target the redundant work in the wait, preserving the same entry and harmonic checks.

### Previous pass: keep the drum groove from dropping out

- Base: 12c98519. Fit drum groove now rejects a donor passage with no measured drum activity for four consecutive beats where the original drums are active. Shared rests still pass. This applies to automatic Fit and its precheck, not manual swaps or any other stem role.
- Regression: the same 16-beat fixture allowed a 4-beat donor dropout before the fix. It now accepts a 3-beat gap, rejects a 4-beat gap, and accepts the 4 beats when both tracks rest. Ran `node scripts/node_modules/tsx/dist/cli.mjs --test lib/arena/src/lib/waveyard/library/live-passage.test.ts lib/arena/src/lib/waveyard/live-stem-layers.test.ts` (159/159), focused strict TypeScript, and `git diff --check`.
- Browser smoke: compact Chrome on staged Under My Skin / Set Me Free stems, Express and disposable PostgreSQL. Ran the local staged `duet.drum-gate-check-local.mjs` harness with `WAVEYARD_LIVE_CASES=[["fit-drums-warm","drums",35,43,55]]`. Fit saved at 43.133 s, the donor buffer started 445 ms after click, and Restore deleted the swap. This checks that a working swap still plays. The new dropout rejection itself is verified by the deterministic regression. Receipt: `generated-artifacts/live-set/1797696248964/fit-drums-warm.json`, local only.
- Next: compare a live bass fit on a verse and a chorus with different chord movement. Look for one decision where the backing changes which donor phrase should win, without changing vocal or drum policy.

### Previous pass: reject unusable drum passages before preparing audio

- Starting commit `23643cf4`. Fit now uses analysis before downloading a donor, skips invalid source entries in rank order, and checks again after preparation against the moving lead clock. Automatic preparation requires a plausible local window in the next eight seconds. No timing or compatibility gate was lowered.
- Compact Chrome (600 px), real player/API with disposable PostgreSQL, staged Under My Skin / Set Me Free stems: at 164 s, Fit declined where fewer than four bars remained. The player clock reached 164.743 s with zero donor starts and no swap saved. One ordinary page-load request occurred before opening the picker; there were **zero donor preparation requests** during picker open / Fit for this rejected attempt. On the usable passage at 43 s, Fit started the prepared donor in **229 ms** and Restore succeeded. Receipts: `generated-artifacts/live-set/1797693824892/{fit-drums-probe-tail,fit-drums-warm}.json`, local only.
- Regression tests: `node scripts/node_modules/tsx/dist/cli.mjs --test lib/arena/src/lib/waveyard/library/live-passage.test.ts lib/arena/src/lib/waveyard/live-stem-layers.test.ts` passed 158/158. The focused matcher TypeScript check and diff check passed. The browser harness passed both cases.
- Next: test a truly cold compatible donor and separate the cost of asset delivery, decoding and stretch. Try reducing the expensive stage without loosening the fit gate or making the backing move.



### Previous pass: prepare drums while the picker is open

- Starting commit `0c726de3`. The live drum picker now prepares one eligible, already-analyzed session donor when playing. It skips the current donor, unavailable tempo fits, donors longer than 180 s, and automatic preparation on Data Saver. Existing bounded buffer caching is used; no route changes until the click. Actual Fit telemetry includes preparation from the button press rather than starting after the wait.
- Laptop Chrome, 600 px compact viewport, real player/API and disposable PostgreSQL, staged OnAir Under My Skin / Set Me Free stems. In both runs playback began at 35 s, Fit was clicked at 43 s and Original at 55 s. Data Saver toggled early warmup only. Tap to donor-buffer start: **1,579.5 ms cold, 181.0 ms prepared**. Both runs verified no swap or sound from prep alone, then recorded a successful donor and restore. The cold and prepared runs picked entries at different playhead positions because the cold playback clock kept going during prep. This measures responsiveness on one pair, not separation or musical preference.
- Ran `node scripts/node_modules/tsx/dist/cli.mjs --test lib/arena/src/lib/waveyard/library/live-passage.test.ts lib/arena/src/lib/waveyard/live-stem-layers.test.ts`: 156/156. Browser receipts: `generated-artifacts/live-set/1797692923692/{fit-drums-cold,fit-drums-warm}.json`, local only. To repeat with the staged Windows runner, start at 35 s, open drums after playback starts, fit at 43 s and restore at 55 s. Compare Data Saver on/off and measure from the real click or the corrected `selectionToAudibleMs` event. Do not redistribute audio.
- Next: reduce **cold** wait for a newly chosen or long donor without preloading multiple files. Capture preparation vs schedule separately and retain the drum accent regression.



## Definition of done for every pass

Replace the checkpoint above, don't append a running diary. Record:
1. Exact worktree/environment and base/HEAD; identify dirty or untracked files and what's already published.
2. The actual change and how to recover it. Save a scoped local checkpoint commit when appropriate, or a verified patch/bundle against a named base. Include required new files and document inputs/dependencies separately. Never sweep in unrelated changes, secrets, or private audio. A machine-local path alone is insufficient for a cross-machine handoff: provide a portable artifact via an approved route or explicitly state that transfer is still blocked. Do not push, merge, rewrite history, or deploy without approval.
3. The exact run command and inputs, what passed/failed/not run, and where the evidence lives. Distinguish authored stems, real separation, fixture APIs, full app runs, and actual listening. Verify paths and that the checkpoint can be read or applied before reporting readiness.
4. One next action, its expected result, and any real blocker. Save the checkpoint before starting a long run or when approaching a limit, as well as at the end. Keep the chat summary short.

Use [HANDOFF.md](HANDOFF.md) for the wider repo history and keep existing repo rules in force.

For the matched reference run, see [Waveyard: repeatable Stem.fm benchmark](WAVEYARD-STEM-BENCHMARK.md).

See [the sound-quality implementation map](WAVEYARD-SOUND-QUALITY-MAP.md) for the measured behavior, source links, existing Waveyard code and ordered acceptance tests.
