# Waveyard: repeatable Stem.fm benchmark

## Standard vs Deep mashup-start benchmark

Run the generated-control benchmark without model weights or downloads:

```sh
pnpm --filter @workspace/scripts waveyard-separation-benchmark -- demo --out generated-artifacts/waveyard-standard-deep-demo
pnpm --filter @workspace/scripts waveyard-separation-benchmark-test
```

Generate the exact corpus once. Then run either model independently on its own machine;
these commands require only the corresponding model family and never download weights:

```sh
pnpm --filter @workspace/scripts waveyard-separation-benchmark -- generate --out generated-artifacts/waveyard-standard-deep-corpus
pnpm --filter @workspace/scripts waveyard-separation-benchmark -- run-standard --corpus generated-artifacts/waveyard-standard-deep-corpus --out-bank generated-artifacts/waveyard-standard-bank
pnpm --filter @workspace/scripts waveyard-separation-benchmark -- run-deep --corpus generated-artifacts/waveyard-standard-deep-corpus --out-bank generated-artifacts/waveyard-deep-bank
```

On a machine where automatic device detection times out, append `--device cpu` to `run-deep` (or `run`). Deep records the requested and resolved device in the completed bank; the default is still automatic.

`run-standard` calls the production MDX `stems_4` recipe via `demixMdx` and
`openMdxEngine`; it does not probe Deep. `run-deep` calls production `runDeepSeparation`;
it does not require Standard weights. Both write a separate bank with corpus SHA identity,
engine/model/checkpoint identity, per-passage sample rate/frame count, and hashes of every
output stem. Transfer the generated corpus and completed bank folders between machines;
compare later without rerunning either engine:

```sh
pnpm --filter @workspace/scripts waveyard-separation-benchmark -- compare \\
  --corpus generated-artifacts/waveyard-standard-deep-corpus \\
  --standard generated-artifacts/waveyard-standard-bank \\
  --deep generated-artifacts/waveyard-deep-bank \\
  --report generated-artifacts/waveyard-standard-deep-real-report.json
```

Comparison refuses a bank with a different corpus identity, changed output WAV, missing
passage/stem, or sample-rate/frame mismatch. A runner creates a fresh destination only; it
will not resume or silently reuse an existing/partial bank. If inference stops mid-bank,
keep it for diagnosis and choose a new output folder after deliberately removing the
partial one. No model weights are downloaded or replaced by synthetic output.

It generates three original exact-truth passages (bass/keys register crossover, kick-heavy
bass rest, sustained vocal over dense instruments), their full stereo inputs, references,
and explicitly *degraded synthetic controls*. The report distinguishes active-stem level
loss from leakage into reference-quiet windows and includes existing SI-SDR by stem and
passage. Synthetic `Standard`/`Deep` banks are labeled controls, never inference results.

A completed bank contains `<bank>/<passage-id>/{vocals,drums,bass,other}.wav`, at the
corpus sample rate and full duration. Native Deep `htdemucs_6s` banks also contain
`guitar.wav` and `piano.wav`. The report keeps two distinct Deep results: playback-equivalent
**Instruments** uses persisted `other` alone (the Library/player's `other` fit/swap target),
while the full Deep `Other` comparison aggregates aligned `other + guitar + piano` against
the four-role reference. Thus the separate guitar/piano channels aren't incorrectly
claimed inside one Instruments swap, but their contribution to the full Deep melodic bed
is still measured.

`compare` checks the exact reference banks are aligned to the full mix before evaluating
estimates; it refuses unverified alignment or length/rate mismatches. Findings include
model, passage, stem, and exact one-second audio interval. `summary.nextFix` exposes level
mismatches and bleed; `issueDifference` shows where one bank improves or regresses versus
the other, making trade-offs visible. Use `demo` as a tool self-check, not a substitute for
running both production models. The generated demo in this checkout is intentionally not
an actual model comparison because no model checkpoints are installed here.

## What this is for

Waveyard should replace the way Lochie uses Stem.fm: find a musical match, swap an individual stem during playback, keep the other stems moving, then audition, restore or save. Studio is optional for adding layers, sounds and effects. This is a comparison of observable product behavior, not a reconstruction of Stem.fm's internals. The controlled demo is a regression check, not the target.

## Account and source boundaries

- Codex Desktop can use an approved existing browser tab if @Chrome is available. The built-in browser and a Dot cloud browser do not inherit a regular Chrome login. If signed out, let Lochie sign in in the browser; do not read or preserve credentials, cookies, session tokens, private endpoints or account screenshots.
- Use existing, authorized library selections and normal on-screen controls. Download full original mixes only when the built-in download explicitly supplies those files and local reuse is allowed. A preview, isolated stem, export of the mashup, or a playable stream is not a substitute for the original mix. No extraction from streams or unofficial downloads. Do not buy, publish, push or deploy.
- If the reference account cannot be opened, run Waveyard's independent test now with authorized local material. Say the reference comparison is pending. If the reference has no permitted full-mix download, use the exact same authorized source files in both products only if you are allowed to put them there. If identical source files cannot be established, label the comparison exploratory rather than matched.

## Paired run

1. Select two distinct full songs, donor and recipient, with different arrangements; do not use versions of the same backing as proof of cross-song behavior. First choose a plausible phrase match; add a held-out pair and a deliberately incompatible pair before drawing broad conclusions. Keep the existing original-song control.
2. Record title/version or private fixture alias, decoded duration, sample rate and, where the raw files are available, local hashes. Retain fixture IDs and repo-relative evidence paths, not signed URLs. A remaster, edit or trimmed intro changes the timeline: establish equivalent playheads or flag the mismatch.
3. Start from each full mix on both platforms. Each platform must separate its own stems. For Waveyard, require its normal ingest, separation and fresh analysis, not cached stems or a replacement DB fixture. On Stem.fm record only what was actually observable; if its separation source or freshness is opaque, say so. Do not import Stem.fm stems into Waveyard for the paired run.
4. On the real session player, start playback at the same recipient position, select the same donor and stem role at the same musical moment, leave the same key/tempo mode where comparable, and restore after the same number of bars. Call out essential differences in controls. Record the click, audible entry if observable, target beat/phrase, elapsed wait, whether playback or non-swapped stems dropped out, original stem attenuation, restore behavior, and any refusal. Capture what the app did automatically versus what the operator had to do.
5. Separate two judgments: (a) native separation, e.g. audible bleed, missing attacks or artifacts in soloed stems; (b) live mix, e.g. phrase fit, clashes, level jumps, clock resets and abrupt entry/restore. If an isolated clean-stem control helps, report it separately. Logs and meters can confirm routing, timing, gain, continuity or clipping, not whether a mashup sounds good. If audio cannot be heard or measured, explicitly mark that field not verified. Do not make Lochie debug a series of samples; bring him a concise side-by-side only if a listening decision remains.
6. Turn the largest repeatable Waveyard gap into a test at the real entry point. Preserve successful refusal on the incompatible control; do not lower a musical gate merely to force a positive. If the matcher refuses a plausible pair, report which stage blocked it (input/provenance, separation, timing, compatibility, or player/routing) with evidence rather than blaming the songs by default.

## What was known when this was written (2026-12-19)

- Stem.fm's login page was reached in a fresh cloud browser. The signed-in experience, full-mix download availability and same-pair comparison were **not verified**. No tracks were downloaded and nothing was sent into the running Codex chat.
- The earlier Waveyard Chrome/API/PostgreSQL run at a9521fc3 showed a real automatic Paper Lanterns / River Glass swap using authored clean stems. Its capture is referenced in [the resume note](WAVEYARD-NEXT.md). That is not an end-to-end separation pass, a listening verdict or a Stem.fm comparison.
- The Windows Waveyard worktree was seen at 6538ee92 when preparing this runbook. This is an observation, not a tested checkpoint; re-read Git status and the latest handoff before running anything. The Waveyard harness starts at [scripts/waveyard-duet/README.md](../scripts/waveyard-duet/README.md).

## Save at the end of every pass

Update [the resume note](WAVEYARD-NEXT.md) with exact HEAD/worktree, a portable code checkpoint if needed, test commands and artifact paths, what was and was not verified, and the one next action. A reference account is optional for continuing the Waveyard work; never make a future agent repeat a comparison that already has reproducible evidence. Keep protected song files outside Git. If they cannot be shared, document how to repeat the test with authorized substitutes and do not equate that result to the original run.



### Signed-in follow-up (2026-12-19)

Verified signed-in access and an existing session containing Radiohead's Weird Fishes / Arpeggi and Tame Impala's Let It Happen (Soulwax Remix). Track options > Export for the Radiohead track opens a dialog with Whole track (One audio file) and Stems (Vocals, melody, bass, drums). Selecting Whole track showed Preparing download but no completed file was verified. The existence of the button does not establish that its output is the original master, how it was rendered, or what reuse is allowed. Tame Impala export and the paired live-playback run were not completed.

Resume by verifying whether the pending file completed. If repeating on an approved signed-in tab, arm the browser download capture before clicking, then compare duration, version and the waveform or decoded audio with the already authorized local original. If no comparable full mix is obtainable, use matched, authorized local inputs or record an exploratory reference benchmark. Do not substitute exported stems or call an unverified export the source master.


### Whole-track WAVs captured (same day, supersedes pending export status)

Only Whole track was selected, never Stems. Both exports completed and were verified as stereo 44.1 kHz, 16-bit PCM WAV. Radiohead Weird Fishes / Arpeggi: 338.128980 s, SHA-256 ac1b903c1b8e5e0f8aa103cf0e188517715e52ce9bd8f665400bafd4d3c632fe. Tame Impala Let It Happen (Soulwax Remix): 556.940771 s, SHA-256 018c6f9821aea0a5c0b11e571059a76bc9aad8b0b6abd3c9403e1e97108e1120. Keep the audio outside Git. Radiohead is about 20 seconds longer than the earlier 317.8-second test source. Do not reuse its stem analysis or timestamps blindly: align the two source timelines or ingest this WAV and analyze it from scratch. The fact that these are whole-track exports does not verify an exact original-master match. No paired playback or independent separation was verified in this pass.


### Seed versus stem routing: controlled A/B

Observed in the signed-in live player, same pair, same Balanced Mix transition mode and same physical sources: Radiohead vocals + Tame Impala drums, bass and other. Start Let It Happen (Soulwax Remix) first and the player reports 9:12; start Weird Fishes / Arpeggi first and the player reports 5:15. Verified both routing matrices in the expanded Stems view: vocal is mix and the backing is seed in the first run; vocal is seed and the backing is mix in the second. Reversed by starting the other song from its row and explicitly reselecting Balanced Mix and the stem roles; starting the other song had initially changed the mode. No saved row reorder, recording, or export was used for this A/B. These are displayed player times, not measured render durations. Audio, exact time stretching, anchor BPM, key handling, and phrase offsets were not verified. Do not infer the proprietary algorithm or assume the player duration equals either whole-track WAV length.

Waveyard test to add: model timeline anchor independently of source per stem. With identical source assignments, compare A-anchored vs B-anchored at the same musical phrase and fixed settings. Measure beat-grid drift, phrase offset, actual ending, and whether any audible changes come from tempo, key, alignment or arrangement. Keep live swap/restore continuous on a fixed anchor; switching the anchor should be explicit and auditionable, not an accidental side effect of stem routing.

### Playback audio experiment (2026-12-19)

Captured two 25-27 s WebM excerpts using Record playback audio output > Stop recording > Download to Your Device. Did not use Save to StemFM, publish, or spend stem exports. Both ran in Balanced Mix: Radiohead vocal + Tame Impala drums, bass and other. Radiohead-first excerpt starts at about player 0:19; Tame-first starts at about 0:16. These are positions on different rendered timelines, not identical source phrases. Private evidence names: Stem.fm A-B - Radiohead first.webm and Stem.fm A-B - Tame Impala first.webm; do not add audio to Git.

Reproduce with python scripts/waveyard-duet/measure-pulse.py and the two recordings plus the two full WAVs (requires ffmpeg, numpy and scipy). It measures repeated onset spacing, not the site's reported BPM or its internal algorithm. Radiohead-first: strong peaks at 390 and 780 ms (about 154/77 BPM). Tame-first: related peaks at 480 and 960 ms (125/62.5 BPM), matching the 480 ms pulse of the Tame original. Radiohead original has its main peak at 770 ms, with a secondary peak at 390 ms. Thus the captures run on different beat grids, with the strongest pulses consistent with the lead tracks up to half/double time. Do not infer pitch correction or a full-song tempo map from this.

The earlier Tame-first 9:12 display did not reproduce: this capture consistently displayed 0:59; Radiohead-first displayed 5:15. Do not assume first song determines a fixed render length by itself. Log the session/action history, alignment window and transition preset in addition to anchor and stems. On the paused Tame-first run, selecting Full Tracks, Short & punchy, No Transition and Balanced Mix moved the selected checkbox, but all immediately kept 0:46 / 0:59 and identical stem labels. That is a paused-control observation, not proof those modes sound identical or do not govern later transitions. An all-stems-to-Radiohead click on the unsaved mix changed the routing indicator without changing the displayed pair, playhead or duration. Donor search opened a replacement picker with suggested tracks for the current mix; selecting a suggestion while paused did not verify a replacement. No proprietary implementation was inferred.

Waveyard design: keep stem assignments, timing anchor, phrase/arrangement window, and transition policy separate. For the next audio test, find the same vocal phrase and drum pattern in both captures (or record longer excerpts that contain both); only then compare pitch and relative phrase placement. For preset research, compare audio around an actual handoff under each setting, not the paused duration label.


### Transition preset experiment: standard Next tap while playing

Use the existing two-song session, start Let It Happen (Soulwax Remix), then explicitly set Radiohead vocals and Tame Impala drums/bass/other. Verify the stem routing after playback starts: it can change when launching a row. Start Record playback audio output, then tap Next normally, not long-press. Do not use Save to StemFM or export stems.

- Balanced Mix: tapped at the displayed 0:09 of 9:12. The player marked Radiohead as transitioning to, restored all four outgoing stems to the seed, and showed a new outgoing end of 0:17. It then switched to Radiohead-first and displayed 5:12.
- No Transition: same pair, routing and displayed 0:09 of 9:12. The same 0:17 end appeared, all outgoing stems reverted to seed, then Radiohead started. The selector icon changed on the incoming track, so a preset is not proof of which path ran. On the outgoing section, 8 kHz mono waveform matching found about a 0.264 s capture offset and normalized correlations around 0.99 on several one-second windows before the cue. Around the command they dropped as low as ~0.67, then returned to ~0.99 on seconds 11-13. This does not prove the audio transitions are identical: no comparable post-handoff window was present in both clips.
- Short & punchy: after starting playback with the same sources and stem assignments, initially displayed a 0:32 window versus 9:12 for the other two. A normal tap at 0:15 scheduled a 0:23 end and likewise restored outgoing stems. The cue was later, so do not attribute the 0:23 vs 0:17 endpoint to preset alone. No third recording was saved. Full Tracks was not tested through a live handoff in this pass.

Private evidence in Library: Stem.fm - Next tap - Balanced Mix.webm (19.02 s) and Stem.fm - Next tap - No Transition.webm (14.70 s). Do not check them into Git. The next decisive test is a natural end under both presets, plus tap versus deliberate force-skip at the same cue. Capture 10 s after the incoming track starts and measure any gap and overlap. For Waveyard, keep clip-window policy separate from a queued beat-aware Next action, and make the reset/preserve choice for a live stem mix explicit.


### Sound-quality control: tempo and pitch can move independently

In the same existing pair and Balanced Mix, used only Tame Impala's Let It Happen (Soulwax Remix) for all four audible roles in BOTH runs. First it was the seed (all four role labels seed); then Radiohead was the seed and Switch all stems to Let It Happen gave all four mix labels. Used only the normal playback recorder and Download to Your Device. Nothing was saved to StemFM or published. No stem exports used.

Two ~15 s private Library artifacts: Stem.fm pitch control - Tame clock.webm and Stem.fm pitch control - Radiohead clock.webm. Kick-envelope periodicity was 958/479 ms vs 778/389 ms, giving about 23% faster on the same count (roughly 125 to 154 BPM). Correct for that time ratio first, then compare log-frequency fingerprints across source offsets and candidate pitch shifts. In three separate 4-second windows and two bands, the best match was -2 semitones for Radiohead-clock audio versus Tame-clock audio. Similarity 0.62-0.73 at -2 vs 0.35-0.41 at 0; simple rate change should instead be about +3.6 semitones. Use python scripts/waveyard-duet/measure-anchor-pitch.py TAME_CLOCK RADIOHEAD_CLOCK with the two recordings (FFmpeg, numpy, scipy). This is mixed-output evidence of independent pitch and tempo for this pair; not proof of each stem's transform, overall quality parity, hard-coded offsets, or knowledge of Stem.fm's algorithm.

Waveyard acceptance test: hold source routing fixed, change anchor, measure the target beat grid and separately verify the expected semitone shift with a sustained musical note. Include a no-shift control at the same tempo ratio and reject chipmunk/resample coupling. Next sound question: whether the vocal and the backing are independently retuned while both are audible; use the same phrase and short before/after recordings at fixed level.


### Cross-genre session and source-selection control (2026-12-21 AEST)

- Started with Beach House's Space Song because Lochie has already made a version with Steve Lacy's Oh Yeah?. That finished work is a taste reference, not a stem quality measurement. The exact Steve Lacy result was not established in this run.
- In Stem.fm's live recommendations, New boy by Pet Shop Boys appeared for Space Song. In the player, replacing only vocals routed New boy while drums, bass and Other remained on Space Song (Full Tracks showed 5:16). The recommendation and active route do not prove the vocal sounds good. Digital Love by Daft Punk also appeared in the catalogue suggestions and loaded after the temporary unavailable state. Replacing the donor in Balanced Mix retained the role pattern, but the separate Lead with mix action routed all four roles to Digital Love. That control did not verify an independent tempo-only re-anchor. The display was 1:31 in that test, not a rendered-length measurement.
- No stems, downloads or recordings were exported. The two temporary rows were removed from the session and the original reference session was reopened. Use fresh, explicitly separate test sessions in future. These were observables from the signed-in player, not same-source Waveyard A/B or listening sign-off.
- The quality target is the user's chosen parts through a usable phrase, with the backing groove and vocal intelligibility intact, no weak gaps or inadvertent source changes, and room to edit afterward. Follow with the known Beach House ? Steve Lacy arrangement and a distinct hip-hop/rock control such as Encore vocals over Numb backing, only with exact, authorized masters. Record direction and roles; a suggestion is not a compatibility or listening pass.
