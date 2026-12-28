# Phase-continuous, protected transient backing preparation

Base: `waveyard/moses-coherent-donor-groove-20261228` at
`a61a7bff2c165e8abdca4cf4d21ec1c62891f881`. No real song/audio is committed.

## Why one shared overlap schedule was not enough

Independent WSOLA searches can choose different input windows within the same
source clock, moving or attenuating originally simultaneous attacks. One common
summed-guide schedule recovered all 15 diagnostic markers, but held-out
steady carrier controls exposed a different failure: 39 Hz tone concentration
at 0.85x fell from 0.9999 to 0.2714. A second attempt that forced common windows
only around attacks also interrupted steady phase. Neither is automatically
selected. The reusable shared program is deterministic and tested, but a shared
program is not a fidelity proof.

## Actual alternative

`protected-spectral-clock-v1` uses common analysis/synthesis frame positions,
measured phase propagation for each stereo bin and local peak phase locking
rather than another instrument's waveform phase. It preserves interchannel
phase differences. It reconstructs only independently isolated, short source
transients at their mapped source time, with quiet source guards and a tapered
transition. Linked stereo detections use the same sample interval. An isolated
single-channel transient may be transferred only with independent evidence
of decorrelation or a stationary opposite channel. Dense or sustained material
never becomes a source-cut instruction.

The native Bass + Instruments planner still verifies the complete donor's
source-relative phase against the retained lead, and leaves every persisted, strong or
specialized preparation unchanged. If the old render is refused or admissible
but meaningfully imperfect, a new default auto mode plan may test this candidate **only** for an exact same-source Bass/Other pair,
zero pitch shift, matching complete clocks, 45–360 second sources and 0.85–1.2x
non-unity duration ratio. Both lanes must still pass the existing complete
paired-attack, source dynamic and pitch checks, plus independent stable
spectral observations (including the individually observed stereo channels)
and the actual retained source-attack waveform checks in all four quarters.
When legacy already passes, both source lanes must additionally recover measured
attacks and at least three complete quarters must improve without degrading
the others. The explicit legacy render request does not enter this fallback. No gates are
relaxed, no source assets are mutated, no role selection, placement, pitch,
fader, master or repeat geometry is changed. Both roles receive the same
versioned preparation mode only when the complete group proof binds to their
exact source/stem identities. The ordinary range renderer and WAV worker
reconstruct the same deterministic whole source and exact saved crop.

## Evidence

* Nine generated, diverse carrier/attack controls at 0.85, 1.13 and 1.2x: legacy
  missed 19 of 135 paired attacks; protected spectral recovered all 135, zero
  relative error, at most 1.23 ms absolute peak error, worst sustained exact
  carrier concentration above 0.9997.
* A 48-second generated source pair with broadband isolated markers tested the
  actual native phase, harmony and render-proof planner. Both roles had 90
  source attacks distributed across all four quarters. The old preparation's
  paired attack proof was refused; the new version passed every role's original
  dynamics, pitch, spectral and attack gates. In the complete prepared pass,
  53 source-selected paired attack windows matched (13/14/13/13) at 100% coverage
  and 0 ms relative and absolute measured lag. No unrelated role was prepared.
* Exact clip map JSON roundtrip and range reconstruction compare actual PCM,
  not rounded positions. Binding changes when the renderer version changes;
  malformed evidence, wrong source or role, changed timing/pitch or weak late
  spectral/attack observations fail closed.

The test controls are not music and do not establish listening parity. Existing
full authorized recordings and actual listening are still required to determine
which real performances benefit. No automatic pitch moves are introduced by
this preparation. If a real source lacks sufficient evidence or its dynamics,
quiet guards, frequency support or paired timing fails, the existing refusal
remains intact.

### Actual API, Studio and export acceptance

The isolated PostgreSQL test `protected spectral native Bass and Instruments use the same audible clock in preview, cold Studio and WAV export` seeded two complete generated four-lane banks. The API independently recovered the 1.1300738303956215 duration ratio. The prior admissible renderer reported 20–30 ms paired timing residuals and 76.9–100% coverage; the fresh plan selected the protected spectral mode for both donor roles after the stricter improvement gates. All 53 matched paired observation windows in four quarters had 100% coverage and 0 ms measured median/P90 relative and P90 absolute error. Native vocal and drums stayed on their original preparation. The actual preview, save with fingerprint, cold Studio GET, both independently requested late-range PCM responses, unchanged Studio save and persisted-version WAV worker all passed. 4,233,600 output frames at 44.1 kHz (96 seconds); preview/export RMS difference 0.5543 16-bit sample levels.

Commands (from `scripts/`, with the isolated PostgreSQL binaries available):

```sh
node --import tsx --test --test-name-pattern='protected spectral native Bass and Instruments' ../lib/arena/src/lib/waveyard/library/service.test.ts
DATABASE_URL=postgresql://test:test@127.0.0.1:1/test node --import tsx --test ../lib/arena/src/lib/waveyard/studio/{protected-spectral-clock-persistence,prepared-timing-persistence,native-fused-bass,native-lead-role-render,local-tempo-map,native-melodic-group-harmony,prepared-range-binding}.test.ts
node --import tsx --test ../lib/arena/src/lib/waveyard/elastic-shared-stretch.test.ts ../lib/arena/src/lib/waveyard/elastic{,-stereo-exact,-side-guide,-drum-attack}.test.ts
node --import tsx --test ../lib/arena/src/lib/waveyard/elastic-spectral-clock.test.ts
node --import tsx --test ../artifacts/arenaforge/src/components/waveyard/studio/native-source-audition.test.ts
```

Results: 1 real-database/API regression, 31 timing/persistence regressions,
30 elastic regressions, 3 new diagnostic spectral tests and 24 frontend
native-audition regressions passed. Frontend and API production typechecks passed.
No protected music was sourced or transferred. These are generated controls;
actual authorized full-song listening and comparison remain the next quality gate.
