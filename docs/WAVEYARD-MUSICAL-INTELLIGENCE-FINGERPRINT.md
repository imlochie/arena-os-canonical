# Waveyard — musical intelligence fingerprint

Opened 31 December 2026 (AEST); Waveyard baseline `46b2ba0`.
This is an independently implemented **behavioural** research program, not
an attempt to obtain a competitor's proprietary implementation. Use normal
user-facing controls and permitted metadata, and compare authorised local
or user-provided audio only. No external protected audio acquisition,
recording, stem extraction, private endpoints, or invented listening observations.

## Evidence contract and experiment register

Each row/experiment needs: identifier and preregistered question; exact
song/version where independently known; lead and donor per role
(vocals/drums/bass/other, A/ B); settings, playback mode and state; observed
reference behaviour; actual Waveyard revision/settings and evidence; measurable
difference; human listening verdict if any; hypothesis and plausible
alternatives; confidence; implementation implication and regression criteria.
Do not equate a track's displayed BPM/key, an enabled button, a routed label,
or an elapsed-time display with audio actually sounding on that clock.
Unverified exact masters, missing settings, incomplete arrangements and
refusals stay visible. Separate four evidence levels: UI observation, independent
source measurement, full ordinary product replay, and matched human listening.
Keep development and locked unseen pairs separate. Report every attempt,
including rejected/failed attempts; do not select validation after seeing results.

## Audit of previous observations

The [sound-quality map](WAVEYARD-SOUND-QUALITY-MAP.md),
[product decisions](WAVEYARD-PRODUCT-DECISIONS.md), and
[intelligence roadmap](WAVEYARD-INTELLIGENCE-NEXT.md) retain prior observations.

- Four transition choices exist: No Transition, Full Tracks, Balanced Mix and
  Short & punchy. Historical playing-state mode tests showed different
  displayed windows (Been Wavey × Once Upon a Time: 2:56/1:11/0:58/2:56 in
  Full/Balanced/Short/No Transition order). A separate paused-state test below
  challenges the assumption this always changes the active window immediately.
- Role replacement, restoration, explicit lead and track replacement are
  separate visible operations. Previous evidence does not establish that a
  displayed role is audible or that lead changes re-anchor a retained lane.
- Earlier observations identified key strategy and transition controls, not
  their hidden selection criteria. Contextual recommendations can use a
  matching anchor and available-track fallbacks; this does not prove chord,
  phrase, or groove-aware scoring.
- Listener comparisons have exposed low-end balance and drum spill,
  incoherent repeat/entry timing, vocal endings, and backing phase as
  distinct failure types. The approved Joji development audition is a protected
  control; subsequent individual listening approvals and the blind comparable
  result are not a quota of strict full-song automatic parity wins.
- Outstanding: source/version and route confirmation for archival references,
  matched independent solos, actual frame/rate/pitch/phrase evidence across
  complete arrangements, and locked unseen validation. Playback, exact Studio
  persistence and export remain required but cannot certify musical quality.

## Experiments — 31 December 2026

### SF-EXP-001 — pause-state transition policy vs playback window

**Question:** Does setting Full Tracks on an already paused DJ-mix immediately
change the displayed song window, or control transition policy independently?
**Frozen input:** Fred again.. & I. JORDAN, *Admit It (u don’t want 2)*
(134 BPM, C-sharp minor shown) lead; A$AP Rocky, *Helicopter*
(67 BPM, C-sharp minor shown) donor; bass-only AABA, position 00:00,
master displayed 1, DJ Mix URL mode. Exact reference masters not verified.
The existing session was paused; no audio was recorded or auditioned.

| Step | Reference UI observation |
| --- | --- |
| Initial | Balanced Mix selected; window 01:34. |
| Change transition only | Full Tracks selected, AABA labels unchanged; window still 01:34. |
| Restore bass only | AAAA labels; window still 01:34. |
| Complete donor selection | BBBB labels; window still 01:34. |
| Restore original state | AABA and Balanced Mix selected; 00:00 / 01:34. |

The visible timeline title "Switch to Classic mode for full track" appeared;
one direct click on the labelled element did not change the URL or displayed
window. No further inference about active playback. The original Popular page
was restored after search. This is configuration-state evidence, not a
rendered mashup, reference recording, or proof that Full Tracks never changes
a playback length.

**Waveyard comparison:** Waveyard separates arrangement scope, accepted clock
and independent role decisions; earlier full-song lifecycle tests support this
as a product contract. The same pair's archived ordinary BAAA/ABAA recipes had
been refused, not the AABA tested here. AABA ordinary full-song evaluation is
still due. Do not grade musical parity on the label behaviour.

**Hypotheses:** transition preset can be deferred until an actual transition,
or mode/route owns the current playback window; alternatively the paused UI
may simply preserve a stale duration. Confidence high for displayed state,
low for mechanism. The 134:67 relation is a metadata-level 2:1 relation, not
evidence that the engine uses a particular beat/bar choice. Independent archived
source estimates had 132.512/89.103 legacy and ~268 shared physical subdivision,
suggesting a one-sided ambiguity (134×2 vs 67×4). Exact reference source not
confirmed. Verify native/selected roles at both plausible physical clocks
before accepting a fit. A mere shared subdivision doesn't establish pocket.

**Regression:** hold current paused cue and independent role selection when
transition policy changes; distinguish next-transition preference from active
arrangement window and current lead. Never turn this UI observation into
an automatic donor rate or a song-specific shortcut.

### SF-EXP-002 — one-sided meter ambiguity, independent reference metadata

**Question:** Is the lead's 84.72 BPM estimate a real performance tempo or
an alias, given conflicting isolated and original physical pulse evidence?
**Inputs:** Kelela *Contact*, Gesaffelstein *Hate or Glory*, ordinary
ABAA (SUP39, incoming drums only) and ABBA (SUP38, incoming drums + bass).
Search only: exact artist/title in the authenticated UI, no tracks played or
added to the library. Results showed:

| Source | Reference displayed BPM/key | Independent original + isolated drum physical estimate | Earlier Waveyard coarse |
| --- | --- | --- | --- |
| Kelela — Contact | 127 / B minor | 126.99 (double subdivision ~254) | 84.72 |
| Gesaffelstein — Hate or Glory | 103 / G minor | 102.99 (double subdivision ~206) | ~103 |

A duplicate Hate or Glory result lacked BPM/key, so same-version identity
remains unverified. Both metadata values independently agree with the measured
physical signal. The original + isolated evidence was obtained independently
from the authorised archived bank before reading Stem.fm's display.
The coarse proposed duration ratio 1.220 conflicts with the physical ratio
0.811 (duration ratio donor / lead pulse). The first ABAA baseline technically
rendered despite the conflict; ABBA correctly refused an unverified common
clock. An independently measured 0.811 candidate still failed low-beat/bass
phase and repeat-seam evidence. No forced tempo, no fresh reference output
or listening verdict.

**Explanations:** Waveyard's original estimate is consistent with a 2:3
metrical alias; Stem.fm's displayed analysis agrees with the physical beat.
Alternative: different edition/analysis conventions, or legitimate cross-meter
interpretation making a different ratio musically appropriate. Confidence
high in the independent measurement conflict and label agreement, low in
how Stem.fm chooses or renders this mixed arrangement.

**Implication:** resolve physical tempo independently from the two originals,
exact selected and original drum banks, and agreement across separate bands
and held-out quarters. Permit verified cross-meter/phase-correct solutions
first. If none is verified, decline only the conflicting coarse fit rather
than force the attractive metadata ratio or lower thresholds. Keep original
role geometry and known accepted arrangements unchanged. Test unrelated
source controls, multiple alias orientations, stale/missing evidence, and
ordinary full-route behavior. Never consume competitor metadata as a hidden
runtime oracle, never hardcode titles or BPM.

**Independent implementation and verification:** the new narrow conflict
guard runs after ordinary clock, rhythm, attack, local entry and variable
timing proof attempts. It binds both original and drum witness identities and
requires a one-sided corroborated alias before refusing a contradictory
ratio. The actual SUP39 ordinary route now returns 422 with independently
measured 126.99 / 102.99 BPM, 1.220 versus 0.811, rather than exporting the
unverified coarse rhythm. No alternative timing forced. Three focused
diagnostic tests passed (including separate source/drum carriers,
missing geometry/checksum/confidence, and pre-existing rhythm proof);
API typecheck passed. Unrelated SUP33 and SUP34 ordinary full-song
controls preserved their exact prior accepted previews (9,961,936 and
11,167,162 frames respectively) and passed Keep/reopen/edit/restore/export.
No subjective quality or reference-match claim. These results are an
honest refusal improvement, not evidence that Stem.fm itself refuses or
accepts this route.

## Highest-information next queue

Priority is expected information gain per authorised access time. Lock
experiments and route criteria before any result; pair them with source-only
decisions and fresh matched audio where both authorisations and exact inputs
are available. Maintain the independent listening catalogue alongside these
experiments, including failed/blocked attempts.

1. **Meter and lead authority** (EXP-002 follow-up): resolve 2:3 versus actual
   2:1 labels using original/drum/witness phase; compare alternate role and
   lead orientation. Check which rate is actually heard via matched authorised
   recording only. Require verified role-specific phase, not merely metadata.
2. **Full-track scope versus transitions** (EXP-001 follow-up): compare
   paused and playing metadata state and genuine authorised full outputs under
   fixed role routing, each profile and lead orientation. Measure actual
   complete vocal and repeat seam; reject an ending that cuts an active word.
3. **Single-role replacement and restoration:** independent percussion,
   bass, Other and vocals cases. Hold all other settings constant; examine
   signal fidelity, gains, redundant percussive bleed and native role clock.
   Separate label change from measured audio, and bank quality from stretching.
4. **Key/pitch decisions**: exact same pair under each supported key-matching
   mode; source role harmonic progression vs global label, local bass/chord
   alignment and pitch preservation. Include intentionally incompatible pairs;
   avoid assuming a good key opens a safe progression.
5. **Phrasing/density:** sparse vs dense singers, short pickup, natural pause,
   repeated vocal hooks; fixed backing. Full-song reference and actual Waveyard
   outputs must use identical route and setting. Examine entering silence,
   rhythmic pocket, mid-song drift, structural reprise and ending.
6. **Discovery:** hold candidate pool constant, change seed, role composition,
   playback or key mode one at a time; record displayed matching anchor,
   recommendation order, unavailable-track alternatives and repeat stability.
   A list changing does not prove a particular ranking feature. Validate
   held-out choice usefulness, not just recommendation counts.
7. **Negative/contrasting corpus:** cross-generational, varied tempo,
   expressive live, acoustic, jazz-influenced harmony and incompatible
   structures. Record refusal, partial coverage and both-musically-unsuccessful
   independently. Do not force a fit to match a benchmark.
8. **Listening gate**: exact authorised input and full outputs, matching roles,
   documented comparable setting and time spans, level-match (retain originals),
   blind labels when practical. If exact evidence cannot be obtained, report
   unmatched/unverified rather than substitute another configuration. No
   subjective verdict from metrics alone.

Continuous loop: observe → hypothesise → isolate → verify → independently
implement → compare → listen → refine → regress. Maintain one advancing
authoritative branch and protect all previously verified audio-engine and
Studio guarantees. Prefer whole-song audible improvement over more diagnostics,
and preserve every listening response including disagreements with metrics.
