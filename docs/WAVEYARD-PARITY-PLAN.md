# Waveyard: three-agent plan to replace Stem.fm for this workflow

Track pass/fail/unverified release evidence in the [Waveyard parity checklist](WAVEYARD-PARITY-CHECKLIST.md).

## The finish line

Pick two tracks and the lead. While paused, choose which song supplies each of vocals, drums, bass and instruments. Waveyard makes those choices work musically without taking over the arrangement. Compare the same picks with either song leading; solo, mute, adjust or restore a part without changing the others. Save, reopen and render the selected span, including the full lead tail when wanted, so the user can cut it, keep it, or splice another blend over the same backing. The last bars do not need a polished or independently usable ending. Studio is for adding sounds, layers and effects; it isn't a prerequisite. Live swapping is an audition convenience, not a gate for this milestone.

## The three lanes

### Mote ? musical fit and benchmark

1. Finish the later-vocal drum case through the player. Keep the four-bar groove check; look farther only where there is measured musical evidence. Next apply the same principle to bass, vocals and instruments: fit the selected part to the actual backing and through the phrase, not just to global key or the first beat. Keep tempo, pitch, placement and trim independent. Do not move another stem or gate on unverifiable evidence.
2. Own the paired comparison and triage. Use the same authorized full master/version in both products, each doing its own separation; no Stem.fm stem exports. Use the same source roles and equivalent passages, test both leads, and include an intentionally difficult pair. Identify whether each defect already exists in the stem, is introduced by the fit/renderer, or comes from the sum.
3. Integrate the others' verified diffs in order. Run one combined picker-to-export test, then coordinate the listening review. No broad merge of divergent agent branches.

### Codex ? separation and rendered sound

1. Compare raw Standard and Deep outputs on identical audio, then the rendered isolated lanes at fixed cue, pitch, stretch and gain, then the combined mix. Start with the reported strange bass: measure/compare Bass and Instruments for misplaced harmonics and kick or voice spill, then check whether the renderer adds wobble, stereo cancellation, smearing or a level jump. Keep unprocessed audio as the control.
2. Fix the first proven bottleneck in the appropriate stage. A separator change must retain wanted notes and preserve other stems on a held-out passage, not just lower leakage by erasing bass. A renderer change must preserve the chosen offsets, vocal timing, real rests and exact Restore. Compare the last local renderer checkpoint before building a new path. Measure tap-to-ready separately from an intentional wait for a phrase. Keep separator model selection explicit until evidence supports a default change.
3. Return the exact scoped patch/commit plus the before/after evidence. Run native/Deep experiments where the models and hardware already exist; do not move private music to another service.

### Replit Free ? product controls and editable full-length output

1. Start by inspecting Codex's existing local lead-switch work with Mote. Reuse the scoped patch once it has been handed over; do not recreate it or merge its whole branch. Make the two-song player easy to read: clear lead, independent stem source, pending vs audible choice, fader, solo/mute and Restore. Re-anchor only on a deliberate action, preview what would change, and don't silently substitute a phrase.
2. Trace the same saved blend through reload and output. Verify the export uses the exact saved sources, cue, timing/stretch, pitch, gain and lead span, without forcing a next-song transition. Leave room to keep or cut the lead tail or choose an original section when wanted; don't generate or polish an ending automatically. ?Return to full track? is not the full fitted export. Reuse existing save/render paths before adding another one.
3. Use short, licensed/synthetic fixtures for UI, persistence and export correctness in Free Mode. Hand the install/run steps and exact patch to Mote for real-song acceptance. No paid upgrades or work blocked solely on a proprietary account or heavy separation.

## Order of operations

| Pass | What can run in parallel | What must be true before the next pass |
| --- | --- | --- |
| 1. Lock the baseline | Mote replays the late vocal; Codex isolates one bass defect; Replit traces lead preview and the export entry point. | Every claim names the shared commit, exact master and conditions. A failure has one place in the chain to investigate. |
| 2. Land three useful changes | Mote improves musical fit; Codex lands one demonstrated sound fix; Replit lands control or export work in an isolated branch. | The original passing case still works, the formerly broken control improves, and saved user choices survive. |
| 3. Run the whole workflow | Mote combines scoped changes; Codex checks the rendered audio against the saved plan; Replit checks the actual UI, reopen and full-length file. | From clean input to full-length output: same four selected roles, correct lead and duration, no unexplained gaps or old vocal leaking through, no forced ending. |
| 4. Listen and decide | Level-match the real comparisons, then repeat on held-out songs. | An actual listening review confirms intelligibility, groove, natural pitch/stretch and separation over the intended blend. An unfinished or disposable ending does not block the listening sign-off. Fix observed defects and repeat; don't certify parity from metrics alone. |

## Release decision

- **Coverage:** use at least three same-master comparisons: one repeatable control, one independent held-out pair and one deliberately difficult pair. Include a vocal-only, drum-only, bass-solo and instruments-only pass across the set, then a layered blend. Compare both leads on the viable pairs; deliberately incompatible choices may abstain with a specific reason and must leave the user's mix untouched. A clean single example is not general parity.
- **Sound:** verify routing, old-stem bleed, onset/phase, clipping, sustained energy and real breaks before handing anyone an audition. Then listen level-matched and without labels if practical. Report per-pair outcomes rather than an average that hides a broken source. If no listener is available, mark the listening gate open; don't make the user troubleshoot rejected clips.
- **Usability:** the paused workflow, independent Restore, lead A/B, reopen and editable full-length output must pass in the actual player. Judge fidelity to the chosen span, not whether the ending is release-ready. Record preparation latency separately from the musical wait. Focus on repeatable wins over the verified baseline, not arbitrary milliseconds.
- **Collaboration:** all three start from `origin/waveyard/moses-native-vocal-intensity-20261228` and read [WAVEYARD-NEXT.md](WAVEYARD-NEXT.md). Use clean isolated task branches, never overwrite uncommitted work, and coordinate before touching shared glue such as `SessionExperience.tsx`. Each pass leaves one small handoff: base/commit, scope, exact replay, confirmed outcome, open issue and next move. Don't commit media, captures, credentials or private links. Moses maintains one advancing GitHub development branch; nobody changes `main` or deploys from a test run.
