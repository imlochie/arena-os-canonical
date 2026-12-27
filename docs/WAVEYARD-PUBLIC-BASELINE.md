# Waveyard public baseline

This checkpoint is based on the verified public `waveyard/shared-handoff` tip `1c7a3bd3cb01c326f136d5a33d35540bf9bef05b` and carries the reviewed tracked source changes from reconciliation checkpoint `344f3d1a450efdae5f5ba0d1c71499d525917c1e`.

## Verification

- Four focused suites passed: 178 tests, 0 failures. They cover native-bank correction, live stem layers, Studio composition clocks and worker export.
- The authorized real-song player → Keep → cold reopen → Studio → export replay remains unverified. No result or audio-quality claim is implied.

## Sanitization

- Private Waveyard handoff and evidence documents from the source delta were omitted. Their measurements and local source references are not part of this public checkpoint.
- No recording, database, generated artifact, credential file or binary media file was present in the tracked source delta.
- Replaced a user-specific Windows profile path in a storage test fixture with a generic example path.
- The new commit is a single child of the public shared-handoff checkpoint. It does not carry the source checkpoint's local commit history.

## Agent assignment

Use this exact commit as the shared starting point. Arena reviews live correction behavior first. Replit reviews persisted Studio handoff and export geometry next. Codex continues the authorized real-song replay separately and records its exact roles, source mappings, cues, timing, gain, pitch, frame count and editable tracks. Keep each result scoped and report unverified checks explicitly.
## Intentionally excluded source-delta documents

The following 75 changed documents were excluded in full because they contain local handoff, evidence, source, or process context. Names are listed to make the exclusion auditable; their contents are not copied here.

- `docs/HANDOFF.md`
- `docs/WAVEYARD-A-BAR-PEOPLE-VOCAL.md`
- `docs/WAVEYARD-AGENT-COORDINATION.md`
- `docs/WAVEYARD-ASTRA-SYNC.md`
- `docs/WAVEYARD-BASS-SOURCE-ENVELOPE-V2.md`
- `docs/WAVEYARD-COHERENT-RHYTHM-GROUP.md`
- `docs/WAVEYARD-CORRECTION-REAL-CLOCK.md`
- `docs/WAVEYARD-CURRENT-INTEGRATION-20261227.md`
- `docs/WAVEYARD-DEEP-BACKING-RESTART.md`
- `docs/WAVEYARD-DEEP-BASS-NATIVE-BUDGET.md`
- `docs/WAVEYARD-DEEP-BASS-PATCH-AB.md`
- `docs/WAVEYARD-DEEP-REPEATED-VOCAL-HARMONY.md`
- `docs/WAVEYARD-DEEP-VOCAL-BALANCE.md`
- `docs/WAVEYARD-DEEP-VOCAL-HARMONY.md`
- `docs/WAVEYARD-DEEP-VOCAL-REST-PROTECTION.md`
- `docs/WAVEYARD-DELIVERY-CONTEXT-TIEBREAK.md`
- `docs/WAVEYARD-DRAFT-PREPARED-PHASE.md`
- `docs/WAVEYARD-DRAFT-REFINE.md`
- `docs/WAVEYARD-DRAFT-REPEAT-POCKET.md`
- `docs/WAVEYARD-DRAFT-SLICE.md`
- `docs/WAVEYARD-EXTENDED-MELODIC-PROTOTYPE.md`
- `docs/WAVEYARD-EXTENDED-VOCAL-ENTRY.md`
- `docs/WAVEYARD-FUSED-BASS-AUDITION.md`
- `docs/WAVEYARD-FUSED-BASS-AUTOMATIC.md`
- `docs/WAVEYARD-FUSED-BASS.md`
- `docs/WAVEYARD-INSTANT-FULL-TRACK.md`
- `docs/WAVEYARD-INTEGRATION-20261222.md`
- `docs/WAVEYARD-LOCAL-VOCAL-PHRASE-RESEARCH.md`
- `docs/WAVEYARD-MASHUP-DUCK.md`
- `docs/WAVEYARD-MEASURED-DRUM-ACCENTS.md`
- `docs/WAVEYARD-MELODIC-GROUP.md`
- `docs/WAVEYARD-MISSING-BASS-DESTINATION.md`
- `docs/WAVEYARD-MUSIC-DISCOVERY.md`
- `docs/WAVEYARD-MUSICAL-STRUCTURE-INTELLIGENCE.md`
- `docs/WAVEYARD-NATIVE-BANK-BOUND-AUDITION.md`
- `docs/WAVEYARD-NATIVE-BASS-CYCLE.md`
- `docs/WAVEYARD-NATIVE-BASS-QUIET-RESTART.md`
- `docs/WAVEYARD-NATIVE-DEEP-AUDITION.md`
- `docs/WAVEYARD-NATIVE-DRUM-ENTRY.md`
- `docs/WAVEYARD-NATIVE-DRUM-QUIET-TAIL.md`
- `docs/WAVEYARD-NATIVE-GRID-SUBDIVISION.md`
- `docs/WAVEYARD-NATIVE-INSTRUMENTS-ROLE-VALIDATION.md`
- `docs/WAVEYARD-NATIVE-LOCAL-CLOCK-DRIFT.md`
- `docs/WAVEYARD-NATIVE-MASTER-REUSE.md`
- `docs/WAVEYARD-NATIVE-METER-ALIAS.md`
- `docs/WAVEYARD-NATIVE-ROLE-PHASE-TRANSFER.md`
- `docs/WAVEYARD-NATIVE-STUDIO-RECONSTRUCTION.md`
- `docs/WAVEYARD-NATIVE-VOCAL-PHASE-PROOF.md`
- `docs/WAVEYARD-NATURAL-VOCAL-POCKET-CONTRAST.md`
- `docs/WAVEYARD-NEXT.md`
- `docs/WAVEYARD-OCTAVE-POCKET.md`
- `docs/WAVEYARD-PARITY-CHECKLIST.md`
- `docs/WAVEYARD-PARITY-EVIDENCE-20261225.md`
- `docs/WAVEYARD-PEOPLE-GESAFFELSTEIN-DRUMS.md`
- `docs/WAVEYARD-PHYSICAL-DRUM-CLOCK.md`
- `docs/WAVEYARD-PHYSICAL-PHASE-ORIGIN.md`
- `docs/WAVEYARD-PLAYER-VISUAL-PARITY.md`
- `docs/WAVEYARD-QUIET-VOCAL-ENDING.md`
- `docs/WAVEYARD-REAL-BASELINE-RECONCILIATION.md`
- `docs/WAVEYARD-RECURRING-BACKING-HARMONY.md`
- `docs/WAVEYARD-REFERENCE-AUDIT.md`
- `docs/WAVEYARD-SELECTIVE-BASS-BLEED.md`
- `docs/WAVEYARD-SEPARATED-BANK-FIDELITY-IMPORT.md`
- `docs/WAVEYARD-SEPARATED-BANK-FIDELITY.md`
- `docs/WAVEYARD-SHARED-PULSE-DRUM-RESTART.md`
- `docs/WAVEYARD-SOURCE-PHRASE-CONTRAST.md`
- `docs/WAVEYARD-SPECTRAL-DRUM-CLOCK.md`
- `docs/WAVEYARD-STEM-BENCHMARK.md`
- `docs/WAVEYARD-STEMFM-COMPARISON-QUEUE.md`
- `docs/WAVEYARD-STEREO-RESAMPLING.md`
- `docs/WAVEYARD-STRETCH-COHERENCE.md`
- `docs/WAVEYARD-STUDIO-SEGMENT-CLOCK.md`
- `docs/WAVEYARD-VOCAL-BACKING-LOOP-TIMING.md`
- `docs/WAVEYARD-VOCAL-ENDING-REAL-REPLAY.md`
- `docs/WAVEYARD-VOCAL-PITCH-AND-PAUSE-PROOF.md`
