# Waveyard parity checklist

Owner: Mote. Use this as the sign-off sheet for the two-song workflow, alongside the [agent plan](WAVEYARD-PARITY-PLAN.md) and [current checkpoint](WAVEYARD-NEXT.md). A case passes only for the named build, masters, lead direction and passage. Repeat after changes to a stage that could invalidate it.

**What we can promise:** Waveyard respects the lead and chosen stems, and tells the user when it cannot verify a fit. We can demonstrate Stem.fm parity on a defined, independently chosen benchmark. We cannot promise that arbitrary songs form a musically good mashup, or count refusing every difficult pair as parity.

## Run in this order

- [ ] **Freeze the comparisons before tuning.** Use the same authorized master in both apps, with each doing its own separation. Record source identity, duration, direction, source per role, mode and time. Include a repeatable control, an unused cross-genre pair and a difficult timing pair. Run both lead directions wherever Stem.fm makes a usable blend; keep unsuccessful cases in the matrix. Use normal player controls and no Stem.fm stem-export credits. Keep media and account details off Git.
- [ ] **Compare separation first.** Solo vocals, drums, bass and Instruments; compare the same passages, including one intentional rest. Check voice/kick bleed, bass notes and harmonics that went missing, smeared drum hits and stereo low-end loss. Log Standard and Deep separately. Separate source defects from fit/render defects by checking the raw donor at its actual mapped time, the routed lane after the deliberate trim, and then the full sum.
- [ ] **Verify automatic fit before Play.** Replace each role independently, then combine all four user-selected parts. Preserve lead pulse, groove and existing choices. Check entry and several phrases through a section change, not just the first beat. Pitch/tempo/placement/trim are separate. Check an exact active note/fill and a real rest for each role where present; don't use one loud phrase average to hide a gap. If the cue fails, try verified alternatives without changing another layer. If a match cannot be verified, say why and leave the blend alone.
- [ ] **Verify the actual controls and save.** Show the lead and four audible sources separately from pending selections. Test solo/mute/unmute, level, single-role Restore, cold Play, seek and reopen. Flip the lead on purpose with the same four picks, show what needs refitting, and do not silently move a previously chosen vocal. Confirm that the persisted choices and audible choices match. Record preparation time separately from a future musical entrance; repeat cold/warm and under load on the laptop and an independent device.
- [ ] **Verify the editable render.** Send the exact saved blend to Studio. Reopen it and render a span across a fitted vocal entrance, a span that starts inside the fit, and Full Tracks. Compare source offsets, tempo, pitch, gain, retained old part before the boundary, and output length. Keep the lead tail available to trim and allow the original before/after/between; do not force a polished ending or an automatic arrangement.
- [ ] **Listen to the right comparisons.** Loudness-match Waveyard and Stem.fm without compression or limiting, randomize labels, and listen to the same sustained phrase and section change in both directions. Judge intelligibility, groove, timing, natural pitch/stretch and bleed. Require an actual listening verdict for every benchmark-positive case, and retest a new pair after tuning. Measurements reject broken takes; they do not decide taste. LOCO PR?D remixes are references for what Studio should let the user make, not evidence for automatic mashup parity. Compare the dry fits before adding intentional effects.
- [ ] **Make the release decision.** Record the result per direction and gate as pass, fail, or unverified, plus exact evidence. Any confirmed audible regression, incorrect saved/output choices, or open listening comparison blocks a parity claim. A deliberate negative control can pass the fallback check, but a pair that Stem.fm fits well and Waveyard refuses remains a coverage gap. Say ?tested parity on these cases,? not ?any two songs will work.?

## Per-case record

    case / build / same master confirmed privately / lead direction / four role picks
    pair class and mode / cue and span / exact checks run and observed values
    separation | placement | controls | save/reopen | Studio/WAV | listening
    pass / fail / unverified for each; one next action; don't include private media or paths

## First gate exercised

The new window check applies to any routed role. Set its level band from a source-verified control **before** inspecting the candidate. Use negative and positive controls; treat bounds as specific to that passage, not as mastering targets. Example for the verified Instruments activity window:

    python scripts/waveyard-duet/verify-layered-capture.py CAPTURE.json MIX.pcm --phrase 81.605:86.105 --require-restore --expect-level instruments:83.60:84.70:-40:0

**Verified on checkpoint 82889144:** Under My Skin leading at 77 s with Let It Happen Instruments. Across 83.60?84.70 s the earlier routed part measured -50.73 dBFS and failed, while the corrected capture measured -35.35 dBFS and passed the same -40 dBFS floor. The earlier capture passed the phrase-only check. This verifies that the checklist catches the local regression; it is not a listening comparison or a claim that the two captures differed only in Instruments. A separate full-song Set Me Free donor capture passed the annotated bass and Instruments controls (-18.85 and -27.64 dBFS). Test command: python -m unittest discover -s scripts/waveyard-duet -p 'test_*.py' (14 passed).

**Verified synthetic bridge (2026-12-21):** the real browser Send to Studio action carried independently fitted vocal, bass and staggered Instruments through Studio reopen and exact 6–12 s / 10–12 s WAV renders. The 8 s vocal and 9 s Instruments handoffs, original prefixes, donor source markers, pitch shifts, mixer faders, exact frame counts and 12 s lead cap passed in local synthetic audio. The sequential service suite passed 56, with 6 optional skips.

**Still open:** the real saved-player-to-Studio bridge on Mote's authorized Set Me Free / Let It Happen pair (those audio files are not present in this worktree or the available attachments), matched Stem.fm listening coverage, and lead A/B across benchmark cases. Synthetic files verify transform plumbing, not musical quality. Passing one audio window does not close those gates.

Next: replay the saved blend through Save ? Reopen ? selected-span Studio export once the authorized Mote pair is available. Keep the independent listening gate open until a listener actually compares the renders.
