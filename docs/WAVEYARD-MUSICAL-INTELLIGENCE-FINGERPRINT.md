# Waveyard — musical intelligence fingerprint

Opened 31 December 2026 (AEST); Waveyard baseline `46b2ba0`.
This is an independently implemented **behavioural** research program, not
an attempt to obtain a competitor's proprietary implementation. Use normal
user-facing controls and permitted metadata, and compare authorised local
or user-provided audio only. No external protected audio acquisition,
recording, stem extraction, private endpoints, or invented listening observations.

## January 1 continuation

[Measured decision replay](WAVEYARD-JAN01-DECISION-REPLAY.md) records the source-bound timing, contradictory vocal repetition and natural native-ending experiments, including negative results, actual lifecycle scope, and pending listening evidence.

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

### SF-EXP-003 — variable native lead versus fixed electronic donor

**Question:** Is a global 3:2 subdivision relationship sufficient to admit a
rigid percussion donor over a live performance? Freeze Radiohead's
*Weird Fishes / Arpeggi* original and full exact Deep four-role bank as lead.
Select Gesaffelstein's *Hate or Glory* drums only (ABAA, SUP40). Then change
only the donor to Kelela *Contact* (SUP42) as an independent controlled
variation; do not tune the lead or manual timing.

Reference normal search in authenticated UI displayed 153 BPM / D for
Radiohead's track (different cover versions separate). The same recording
edition remains unverified. The donor metadata above reports 103 BPM / Gm.
Prior independent source measurements supported variable Radiohead pulse
rather than a single fixed tempo. The Waveyard ordinary SUP40 production
route returned 422: legacy 77.13 and 103.36 BPM imply 1.340 outside existing
verified limit. The actual source-only independent original and isolated
percussion diagnostic tested 20 fixed windows, with no contiguous accepted
variable-anchor consensus. The projected lead 2× vs donor 3× rate would
vary between 1.001 and 1.058 across measured windows. Donor source original
corroborates ~309 BPM subdivision, but isolated donor drums do not establish
stable whole-source 3× at the existing gate. Retained bass only supports
a measured full-beat envelope in 5/20 windows; Other supports the doubled
pulse in 12/20. These are separate selected-role evidence gaps. No automatic
rate forced or external audio fetched. No listening verdict.

**Hypothesis:** the displayed 153 BPM summarizes a variable performance;
a rigid donor's subdivision can match its median but cannot define the
changing lead clock or musical accents without independent ordinal and local
phase evidence. Alternative: another legitimate meter choice may work, or
the reference edition differs. Confidence high in source-specific diagnostic
failure, low in Stem.fm's actual arrangement choice. A verified inverse map
from stable donor to variable native lead is a different requirement from
the existing donor-variable/lead-stable path. Preserve native vocals, bass
and Other geometry and require actual complete rendered drum attacks and
held-out phase across the introduction, ordinal transitions and tail before
admitting it. Do not soften the ratio gate or hardcode 153/103.

**Controlled donor variation SUP42 (Contact drums, same native lead):**
ordinary unmodified product accepted 1.098x coarse placement and the complete
5:38 arrangement. All exact sources/roles preserved; 14,911,488 frames,
Keep/cold reopen/edit/restore/export succeeded, average 0.361 PCM16 levels.
The actual prepared drum renderer was independently probed against the
original native drum witness in 20 local variable-tempo windows. Only five
qualified common full-beat witnesses (worst 196 ms), zero doubled-beat,
eight triple-beat (worst 56 ms), and one quadruple-beat. A plausible 3:4
polyrhythm could still be musical, but this is not verified and the candidate
clearly lacks sustained measurable phase authority; do not call it musical
success, or force a 0.83 rate based only on reference labels. Treat the
difference from SUP40 as an ordinary admission-versus-refusal control.
Human listening and genuine matched reference remain missing.

### SF-EXP-004 — stable, longer percussion donor and native backing reprise

**Question:** Can an independently measured steady donor clock improve
the first and repeated retained native accompaniment when the donor drums
outlast the singer? Libianca *People* lead, Gesaffelstein *Hate or Glory*
donor drums only (ABAA, SUP41), both exact archived Deep four-role banks.
No external reference output. User-facing ordinary product accepted and
rendered 5:00.361 with the full vocal once and bass/Other reprise; 13,245,926
frames, exact Keep/cold reopen/edit/restore/export, mean 0.349 PCM16 levels.
The preview uses nominal 1.039996x drum duration, initial entry at zero
and native backing reprise at 184.645079s. Full-source original and isolated
drum doubled pulse agrees at 197.99 versus 205.99 BPM (physical 98.995 /
102.995), so ratio 1.040406 is independently plausible. The actual prepared
donor's qualified doubled-beat phase error rises from +45 to +107 ms
before the native reprise; then approximately -90 to -51 ms, with a
median absolute 69 ms across qualified windows. This diagnoses a possible
drift **and** shared native restart error even though two global rates are
close. No listening judgment; the repeated backing can be creative.

The native bass/Other tails were quiet; Other's opening is active, so
do not trim it. A separate clock-calibrated candidate may adjust the shared
reprise with a positive gap and independently verify actual prepared drums'
entry, rate and all retained-role phase across held-out windows. Never change
the original vocalist, remove musical material, alter only one of the two
native repeated roles, or accept a weaker full-beat relationship based on
one good doubled subdivision. Existing drum entry fitter is restricted to
unchanged native arrangement duration; this longer-donor case requires
its own independently guarded shared backing reprise proof.

**Exploratory candidate withheld:** actual prepared incoming PCM at measured
1.040406x, entry approximately +42ms, common 212.742ms native backing gap
after the quiet tails, yielded held-out qualified doubled-phase median
78.9→6.1ms across 63 observations, no >15ms doubled regressions. But full
beat witnesses had median 132.5→84.3ms across 70, worst 269.7→301.0ms
and 31 regressions >15ms, concentrated after reprise. This is useful
evidence of an ordinal/full-beat versus doubled-subdivision conflict, not
an accepted timing map. Do not publish candidate, force the measured
phase, or present as a better mashup. Investigate complementary bass/Other
attacks and high/low drum accents at the reprise, independently verify actual
prepared full-beat geometry on unrelated pairs, then integrate only if
full arrangement improves without sacrificing half-beat coherence.

**Independent attack-envelope challenge to the full-phase metric:** use
alternate eight-beat windows to train a single drum entry and one common
reprise gap from projected source onset correlations (fixed physical rate),
then evaluate the actually prepared donor on disjoint held-out windows.
This selected +40ms entry, 200ms shared gap. In 18 held-out first-pass
windows, median three-band correlation with original native drum attack
envelopes increased −0.105→0.450; in 11 separate held-out reprise windows
−0.089→0.337. Measured low-band retained Bass correlation also increased
−0.030→0.083 and 0.023→0.057; retained Other midband correlation
−0.084→0.232 and −0.074→0.166. These are not calibrated taste scores,
but distinct evidence beyond nearest beat/phase matching.
Whole drum source actual preparation preserved attacks better: 34 matched,
17 held out, timing median 45→10ms and P90 95→10ms, correlation
.901→.939. No source-role identity changed; both Bass/Other repeat together;
the original complete vocalist remains untouched. Independent per-role
research render reconstructs the original ordinary baseline within
0.271 PCM16 levels and produces a full alternate of 13,252,909 frames
without clipping. The candidate is **not** an ordinary product decision,
not saved/export accepted, and not proof of subjective improvement. The
previous full-beat disagreement remains a real uncertainty; a level-matched
blind research audition can test whether aggregate phase or actual attacks
better predicts listener groove, before any general default behaviour.



**Reference identity control:** the two archived LAB-07 The 27 Club × Hate
or Glory reference files are not new independent comparators. Their decoded
duration was 236.220 / 236.224s and zero-offset waveform correlation in
six disjoint windows was .991–.999; both are effectively the same capture.
Prior donor role/identity remained unverified. Do not inflate the reference
count or retune based on it. Fresh same-role authorised recordings required.


**SF-EXP-001 bank follow-up:** both exact Standard and independently produced
Deep donor banks returned 422 for the same Admit It × Helicopter AABA route.
At a diagnostic 134 BPM hypothesis, the first-quarter selected bass phase
projected Standard errors 0/18.5/6.9/58.5 ms across four quarters, Deep
0/15.2/9.0/17.8 ms. Deep improves this particular phase observation, but
the final low-band bass phase strength remains weak (0.012), and neither
bank's low-band full-rate witness establishes independent stable support.
The broad/upper 268 subdivision does corroborate the meter ambiguity,
not enough to trust bass timing, pitch or repeat geometry. Keep both
refusals; no partial bank substitution, no selected-role stretch or render.

### Official product documentation as a separate evidence class

- [Key matching](https://help.stem.fm/articles/app-key-matching): documented
  modes include closest Camelot compatibility, exact key matching, original
  key preservation and automatic adjustment disabled. A visible distinction
  between preservation and Off does not establish audible difference or
  chord-aware scoring. Test role dependency and source pitch independently.
- [Transition mode](https://help.stem.fm/articles/choosing-a-transition-mode):
  modes choose longer, balanced or shorter sections and can reposition at
  a mode change. This corroborates earlier playing-window observations, not
  the paused-state mechanism or a guarantee of complete performances.
- [DAW master track and badge](https://help.stem.fm/articles/starting-your-first-project-in-stem-daw):
  product docs describe first-track master, per-song original→target tempo/key
  badges and manual overrides affecting only that song. This is a potential
  high-information observable for a user-authorised existing DAW project.
  Do not infer the live player uses the same algorithm or that track-wide
  key/tempo matching explains phrase selection. Prefer exact user-supplied
  badges and authorized outputs to invented pitch/tempo measurements.

### 31 Dec listener challenge: drum source texture is not a beat grid

Three supplemental Waveyard-only auditions failed the owner's listening
assessment. SUP33 (Tipsy native vocal/Bass/Other, People drums): both
versions sound sporadic and hollow. SUP34 (Helicopter native
vocal/Bass/Other, Lean On drums): rejected. SUP41 (People native
vocal/Bass/Other, Hate or Glory drums): out of time/disconnected but
the idea is more promising; no version preference established. None
is a matched Stem.fm verdict, none counts as a listening win.

Independent stereo fixed-band observations on the complete exact source
estimates, normalized per accepted physical beat rather than seconds:

| Case | Native / incoming prominent low impacts per beat | Other source evidence |
| --- | --- | --- |
| SUP33 | 1.069 / .236 | incoming low gaps P90 6.52 vs native 1.08 beats; same pattern in independent Standard isolated drums (.243 of native event density) |
| SUP34 | 1.049 / .693 | relative to low-frequency power, donor 140–400 Hz body −9.54 dB, 2–8 kHz −10.52 dB versus native; four quarters corroborate |
| SUP41 | .235 / .848 | donor has 3.60x the native low-frequency impact density; median relative phase improvement did not produce a listening success |

The actual prepared SUP33 drums retained low impact counts and level
within about 0.12 dB; selective high attacks did not change the
underlying low rhythmic pattern. SUP34's prepared drums retain the
same broad spectral contrast. Thus neither is evidence that more
micro-timing correction will necessarily improve the arrangement. The
S33 cross-model agreement supports source rhythm as a contributing
explanation, not proof that either separation is perfect. S34 tonal
contrast may arise from source production, role separation or both.
No hypothesized drum technique/genre is inferred from these bands.

Implement source-bound whole-performance stereo tone/density warning and
explicit linked Drums+Bass audition option. This is musical decision
context, not a reason to silently change the exact chosen stem. Native,
incoming and retained role geometry must be bound to current verified
identities. Compare four quarters and require persistent contrast; common
gain and one changed section are negative controls. Product warnings are
separate from persisted rendering. SUP43/44 controlled distinct lead and
donor swaps can help test the specificity; no listening claims.

The alternative configuration using both incoming drums and bass for
SUP33 and SUP41 returned 422 in the ordinary route because the original
and isolated pulses did not independently establish a common rhythm
clock. Do not count harness success as accepted arrangements. Keep
those refusals; investigate a cohesive full donor backing with the native
vocal separately rather than forcing a mismatched pair. Any change of
routing must be labeled as an alternative, not the same swap.

### 31 Dec supplementary full-vocal arrangement stress test

SUP45 preregistered a different source-only pairing: Kelela Contact
complete native backing, Flying Lotus Descent Into Madness incoming
vocal. Both complete authorized original recordings and four-role Deep
separation banks independently hash verified. This is not a matched
Stem.fm reference. The ordinary automatic ending produced three complete
vocal performances followed by a 41.03-second fourth partial repeat.
The final repeat cut active material (actual prepared RMS −25.98 /
−25.30 dB on either side). The complete source and prepared vocal end
quietly (worst 20ms RMS −86.26 / −86.38 dB); the original backing has
active rhythm and at least one melodic role for 80.4% of that 41.03s
tail. No verified quiet phrase rest within the existing bounded
800ms search; the old once-only automatic outro was restricted to two
passes and did not apply.

Implement an independently validated **complete-pass automatic outro**:
only remove the final audible-cut partial repeat when at least two full
performances are already retained unchanged, the source and actual
prepared full vocal end quietly, and the intact backing carries a
bounded active instrumental ending. The original source, all complete
pass coordinates, pitch and timing, native accompaniment and faders
remain untouched. Existing once-only policy, explicit repeat, quiet
phrase trim, and manual arrangements remain distinct. Render independently
rechecks the actual source and prepared ending and the checksum-current
backing activity; reject forged geometry, incorrect source, a new
partial intermediate pass or a silent accompaniment. UI receipt and
renderer regression tests preserve explicit user choices.

The actual ordinary new SUP45 plan keeps all three complete passes, then
41.03s instrumental outro. All prior 8,805,114 frames are **PCM16
sample-identical** to the previous master, full 10,614,575-frame
duration unchanged. Save, cold reopen, independent edit/restore, full WAV
export succeed (mean 0.355 PCM16 levels). This is a specific structural
improvement, not a quality verdict: native timing estimates 84.721 BPM
do not independently support a stable full pulse (original/isolated
upper subdivision near 254 BPM is strongly corroborated); Flying Lotus
source's proposed 129.199 BPM and tested subdivisions do not provide a
stable shared physical clock. The accepted 0.7625x vocal duration and
pitch/phrase alignment remain unverified. Do not send as a successful
listening comparison. Preserve the earlier user-approved mixes and
investigate an independently supported physical rhythm relationship.

## Source-bank evidence: hollow low end is not always a clock problem

SUP33 (A Bar Song × People, incoming Drums) received a negative listener
verdict on both trials: hollow, sporadic drums. Auditing the exact source
banks before any stretching finds that the native four-role bank sums
to 4.67 / 3.45 dB less low-frequency energy in the two original halves;
the deficit occurs in 98.8% / 96.9% of analysed windows. The independently
recovered People production Standard bank loses 3.20 / 3.89 dB, while
the complete Deep four-role bank differs by only -0.055 / -0.046 dB.
The exact production Standard four estimates plus its mixed reconstruction
correction reconstruct a gain-scaled original to -80.2 dB residual.
This is evidence that some original content was omitted from the four
separate role estimates, not ground truth for which individual role
contains it. Never add the whole mixed correction to a stem swap: it
can bring back the discarded original drummer or singer.

The incoming People's low-impact density remains only about 22–24% of
the native Tipsy rhythm across the two independent separation families.
A different backend alone cannot establish an appropriate groove.
An additional cross-model percussion-bleed review corroborates nine
Deep candidate events (0.54s combined) and one Standard event (0.06s);
those sparse events do not explain or repair the entire performance.
The latest ordinary plan surfaces the exact native-bank loss before
fitting and directs the listener to an explicit complete-bank comparison;
the original rejected render remains byte-identical and its save, cold
reopen, independent edit/restore and export pass. This is a diagnosis,
not an audible repair. SUP34 (Helicopter × Lean On) did not show the
same systematic four-role bank deficit. Keep its donor texture issue
separate. SUP41 (People × Hate or Glory) was also rejected as disconnected
but with more creative potential; preserve it as a musical development
case rather than an approved render. No new subjective acceptance.

SUP46 (Contact × E.G.G.M.A.N., incoming vocals) and SUP47 (E.G.G.M.A.N.
× The 27 Club, incoming vocals) both completed the ordinary full-length
save/reopen/edit/export lifecycle, but independent whole-performance
phase/harmony coverage did not substantiate either arrangement. In SUP46,
original and isolated upper subdivision frequencies support a possible
near-unity 1.047x duration instead of the accepted 0.782x estimate;
bandwise ordinal, held-out phase and harmonic verification did not pass.
This is a rejected hypothesis, not a musical decision to publish.
Do not promote these outputs or tune the locked holdout set.

## Playback clock evidence: unresolved split despite intermittent majority

Hosted b47af08 WebKit ended with a vocal clock more than a second ahead
of the other reports. The snapshot does not establish actual decoded
source positions. A controlled report-only fault with retained reports
alternating 60/80ms spread independently reproduced 2.928s of unresolved
playback, despite intermittent valid majority anchors and no seeks.
A separate full-bank, settled-running 900ms unresolved >=250ms spread
watchdog now prevents those intermittent anchors from resetting the
whole-bank safety budget. Full consensus or interrupted evidence resets
it; actual isolated PCM recovery keeps priority. No guessed corrective
seek, no threshold relaxation and no automatic role substitution.

Actual generated WebKit fault stops after 968ms, silent, zero native
seek writes, exact common PCM retry at source frame 156996 (3.56s),
all four independent role bytes/clock verified, no native loads/plays.
Normal complete workflow, valid startup isolated repair, transient stale
controls and 25 focused tests pass. One older staircase control failed
its strict actual pre-fault coherence assertion (one generated marker
127ms ahead despite equal DOM reports); do not count it as passed.
Hosted da74205 still stops correctly on an uncertain fresh WebKit
startup, without completing the normal browser matrix. A separate
synchronous four-channel audio-thread witness is being investigated to
distinguish measurement artifacts from true decoded-source displacement.
Do not claim hosted green or musical listening parity from fail-closed
behaviour.

SUP48 new role configuration (ENHYPEN Mollasseo native vocal/drums;
E.G.G.M.A.N. incoming bass/instruments) was refused at a 0.731x ratio,
without changing audio. Independent raw and isolated source analysis
corroborates the lead's near-90 BPM fundamental and the donor's 266 BPM
double grid but not the lead's 270 BPM triple grid; do not invent a
3:2 shared musical clock to force this pairing. The archived compressed
original SHA matched its production manifest exactly, as did all four
complete role bytes. This is a negative development example, not a new
listening outcome.

## Separation recovery and new whole-source attempts

The unchanged exact Tipsy original is eligible for a new Deep four-stem
production run. A freshly isolated CPU Demucs runtime imported normally
but actual TorchVersion comparison failed because pkg_resources was absent.
PyTorch 2.0.1 + torchaudio 2.0.2 and the exact Demucs 4.0.1 checkpoint
remain pinned. Managed preparation now explicitly provides setuptools
80.9.0 and exercises the legacy runtime version comparison in readiness
and installation checks. This is a reproduced engine dependency issue,
not a different model or a musical verdict.

The exact Tipsy production Deep4 run then completed on CPU (402.6s)
with all four complete 7,555,072-frame stems, canonical role checksums and
no model substitution. The original low end deficit improved from
-4.666/-3.453 dB to -0.962/-0.752 dB in the two original halves.
The actual same-source database/route bank audit selected the independent
Deep job as the measured alternate; the same People-drum arrangement
preserved explicit source jobs, independently edited/restored Bass pan,
and exported at the exact new preview length. In 17 equal timeline
windows of the first native pass, the audible output's RMS-normalized
35–140 Hz band increased by a median 2.09 dB, while 2–8 kHz decreased
1.88 dB relative to broadband. This is a concrete spectral improvement
in low end, not proof of subjectively stronger percussion or equal
source timing: the new bank also changed the fitted donor duration
slightly. People remains sparse at 21% of the native drum impact rate.
Do not send that rejected configuration as a listening win.

The ordinary product now provides a read-only rhythm bank audit for
either source, not only the backing picker. A verified alternate
recommendation can select the complete alternate only if the exact
selected role layout is supported; both job identities are pinned before
replanning. It does not silently change source roles, the saved mix,
or an already heard arrangement. Same-layout independent models are
preferred; incompatible layouts may be measured but require an explicit
new arrangement. This is necessary for the Tipsy native-bank issue even
when the incoming donor already has an intact Deep bank.

SUP49 (Mollasseo × Hate or Glory, linked Bass/Other) refused the extended
arrangement: no independently refined native source restart clock.
SUP50 (Mollasseo backing × Contact vocal) completed the ordinary
225.55s render, Keep/reopen and exact-length WAV export (mean 0.353
PCM16 levels), but independent whole-vocal pocket coverage was zero
and global/placed harmony was unavailable. Do not present as a
successful listening comparison. SUP51 (Let It Happen Soulwax Remix
backing × Weird Fishes/Arpeggi vocal) independently completed a
556.94s ordinary render, saved and reopened both vocal passes and all
native roles, exact-length export mean 0.341 PCM16 levels. No human
listening claim: 15 independently observed local physical rate comparisons in a late
overlap establish about -3.8 to -2.8 BPM difference at the accepted
rate, not a full corrected clock. A new paired raw/isolated event phase
study with fixed control shifts did not establish robust multi-band
held-out coverage in any of five independent source recordings.
Do not relax the previous phase proof or replace rate on these
unverified local observations.

SUP52 selected a new native Deep Tipsy backing with Contact percussion
from a fixed source-only ranking across five untried donor choices
(relative impact density, spectral body/high tone, tempo and complete
length). Contact had no strong source texture contrast and approximately
1.166x native low-impact density. Actual ordinary 11,092,678-frame
preview, editable independent Bass pan and restoration, exact-length
export (.358 PCM16 levels) pass without a new source texture warning.
The independently refined accepted rate is 1.04504. In 16 of 19
qualified 12-second windows the measured third-subdivision phase is
within a median 28ms, maximum 52ms; full and doubled beat did not qualify.
An independent training-only +35ms delay reduced held-out third-pulse
median from 28.8 to 12.2ms, but 11/49 band observations regressed by
more than 10ms and relative retained-bass phase worsened from 12.7
to 47.5ms. Reject this seemingly better timing correction: the bass
relationship matters more than minimizing one drum-to-drum phase.
Preserve the ordinary version for further matched musical evaluation;
no listening success or full beat ordinal established.

## Opt-in verified original sample clock

A synchronous four-channel generated AudioWorklet diagnostic exposed
real native output discontinuities even when DOM clocks reported equal:
one run matched 118/147 source windows across all roles, including seven
nearly silent Other windows. This does not identify the actual playback
coordinates in an earlier hosted snapshot. A separate user-controlled
verified original clock now exists on eligible local WebKit unity banks.
It defaults Off, persists only an explicit local preference, and leaves
noneligible/remote and preselected nonunity/key/saved-lead playback on
the existing native route. It is not a global replacement for transformed
playback. User can opt out from the same player control before starting.

The exact local source range capability is authenticated and validates
asset/source/job/role/whole-file SHA, canonical header and frame bounds
before delivering bounded reads. Actual fresh production-mode database
fixtures verified four and six role banks, rejected missing-token,
wrong owner, wrong checksum and mutated same-size files, and accepted
restored exact bytes. Generated 900s admission avoids full source
materialization; at most three scheduled multichannel buffers, six-role
Float32 payload 12.7 MB (other overhead excluded). No claim of physical
laptop disk or memory performance.

Final actual generated WebKit opted-in four and six public controls
passed exact synchronous source samples (integrated rerun 77 x 2048
frames per bank, maximum absolute sample error 1.83e-9, common frame
offset zero), pause, resume, seek, individual isolation, donor change
without interrupting retained roles, and independent editable Studio
handoff. Separate preselected 1.2x tempo, +2 pitch and eligible opt-out
tests preserve ordinary native URLs/preload and actual audible native
playback. Touch emulation is not a physical iPhone. The separately
observed native transformed-after-shared fault remains unresolved;
six-role pointer isolation was impeded by a sticky header in a prior
test; accessible keyboard control passed. Old strict matrix controls
remain unchanged. This is a verified playback option, not a new
mashup listening win or a universally reliable transformed clock.

### EXP-032 follow-up: selected Instruments clock, not the discarded drummer

Selected-role-only development observations (not a matched Stem.fm study).
SUP53 was preregistered with an existing four-role native lead, E.G.G.M.A.N.,
and newly separated Black Taffy / Seep Draw Instruments only; native vocals,
drums and bass retained. Both exact authorized local original recordings and
the complete production Deep4 banks were present. Ordinary full-length and
default vocal-space mode, no hidden musical controls. Baseline refused
because the donor original and its isolated, **unselected** drums disagreed
on weak tempo families. The exact selected Instruments and original
independently corroborated a 122.010 BPM pulse, two recurring spectral bands,
all four quarters and 390 beats; phase difference at most 6.13 ms. This does
not establish a clock for the discarded bass, voice or drums.

Changing only that source estimate was insufficient: the retained lead's
coarse 132.512 BPM caused measured full-pulse error of 131 ms (median) in
actual fitted audio. Independently confirming the native drum's full accent
and original/drum double pulse gave 133.00426 BPM instead (no retained
audio is stretched or shifted). Actual selected audio at ratio 0.917342
then preserved 22 source windows including 11 independent held-out windows
with zero median/P90 transfer lag. The uninterrupted first performance
measured 15.1 ms median / 41.7 ms P90 against native drums over 19 of 21
qualified disjoint windows, with all four quarters represented. However,
the naive reprise had approximately 210 ms median full-pulse displacement.
The quiet edges independently allowed the next target beat to begin the
reprise; 10,874 frames (246.58 ms) of space retained the entire first donor
and reduced actual repeat phase to 8.42 ms median / 37.72 ms P90 over all
three qualified repeat windows. Compared with the continuous-repeat
preparation, measured bass harmonic support was 0.289 to 0.291 and vocal
support 0.347 to 0.346; coverage loss was under 0.2%. No change to source
pitch, native role samples, or final arrangement length.

Only a checksum-bound selected donor and independently verified target
may enter this fallback after ordinary source refusal. Actual prepared
pulse, transfer, quiet edges, first/repeat phase and retained harmony
must all pass. Geometry is revalidated at preview, by the player and in
the render path; any unsupported claim or role combination refuses.
Actual database-backed preview, Keep, reopen and export ran the complete
8,982,976-frame arrangement. This is a measurable arrangement improvement,
not a reported subjective listening win. Separate preregistered SUP54 kept
Hate or Glory's native rhythm and selected the same incoming Instruments;
the target's independent full physical clock was not established and the
ordinary route refused. No clock from SUP53 is reused for SUP54. Confidence:
high in the measured SUP53 geometry; insufficient generalisation or
perceptual evidence for listening parity. A wider class of target rhythms
requires a separately justified mechanism, not relaxed thresholds.

### EXP-033: drum-only structural lead-in, independently measured silence

Follow-up to the three rejected unmatched Waveyard rhythm auditions. For
SUP41 (People native vocal/Bass/Instruments × Hate or Glory incoming Drums),
the two earlier listening files were judged out of time and disconnected;
the listener noted the more promising musical concept, not an approved
version. The previously rejected changed source-rate/entry/reprise candidate
is not promoted. Its held-out doubled pulse metric improved, while the
full-beat ordinal was inconclusive and several retained-role conflicts
persisted.

New source-conditioned attack study compared the archived exact ordinary
and rejected preparations without tuning either. At fixed disjoint
eight-second intervals, independently observed native Bass and Instruments
attacks were compared to isolated original low/mid drum attacks that had
previously coincided within 70 ms, then to the actual selected prepared
drums, with a displaced quarter-beat control. Before the donor's measured
entrance, both ordinary and rejected preparations retained **0/14** such
Bass coincidences and **0/23** Instruments coincidences in held-out
windows. After that entrance, original-pass counts remained weak (Bass
14/39, Instruments 9/63 ordinary; Bass 14/39, Instruments 17/63 rejected
candidate). Two-beat ordinal across the first and repeated native passes
was unverified for both preparations. This is measured rhythmic context,
not a universal requirement that bass and drums must share attacks.

A distinct cause is structural, not a new BPM estimate. The exact actual
incoming drum timeline remains quiet until **53.000 s**: maximum
one-second RMS -46.33 dB, maximum protected short peak -33.29 dB; first
protected transient and sustained drum activity at 53 s. The original
native drummer is active in 81.1% of that opening. Offer a separate
**explicit** native drum lead-in alternative only when the existing
strict quiet/sustained activity detector and unchanged native source
geometry agree; do not silently add back a discarded drum role. The
original drums occupy their exact original timeline, fade for 302 ms
before the incoming sustained entrance, and remain a separate editable
Studio track. No donor samples are removed, no selected role placement,
tempo, pitch or native reprise is altered, and every later sample is
identical to the ordinary render on this case (same master gain). The
actual 13,245,926-frame user-facing route verified ordinary preview
unchanged byte-for-byte, explicit proposal, preview, Keep, cold reopen
with five independent tracks and exact automation, independent Bass pan
edit/restoration, and exact-length export (mean 0.350 PCM16 sample
levels). The support track contributes measured energy in 43 seconds of
the opening, not during the originally quiet first ten seconds. No
perceptual verdict is asserted, and the remaining later rhythmic
relationship is still unverified. Other source selections do not borrow
the same proof; short gaps, early active donor, nonmatching role/source,
or insufficient native activity refuse the explicit alternative.

The explicit opening choice is now reproducible without song-specific
overrides; silence must be re-measured against actual fitted output and
receipt geometry. Ordinary audition and exact bank choice remain intact.
This is an audio arrangement improvement in a demonstrated missing
rhythmic opening, not evidence of full-song listening parity.

### EXP-034: separated-model texture is not original drum truth

Follow-up to rejected S34 (Helicopter × Lean On, incoming Drums only).
Actual ordinary pre/post-preparation measurements: isolated donor bands
changed only -0.35 to -0.90 dB; destructive actual role summation >3 dB
occurred in 0–1.5% of selected low-frequency prominent attacks and 0%
in 140–8000 Hz, median signed held-out summation delta <0.04 dB.
Corroborated high-frequency native percussion bleed into both retained
bank estimates was rare (0/114 and 1/63 held-out events). These do not
establish a systematic preparation or phase-cancellation fault.

Actual independently inferred complete Deep4 Lean On donor (10,175,488
frames, canonical PCM, pinned production model) compared with exact
archived Standard bank of the same original. In held-out quarters 2/4,
isolated Drums 2–8 kHz power was +8.60/+9.28 dB, low -1.15/-1.18 dB,
mid-low body +0.54/-0.67 dB relative to prior Standard. Complete role
sum high-band level relative to the original improved from -3.72/-3.11
to -2.19/-2.02 dB; gain-scaled original residual from -2.35/-3.51 to
-24.25/-24.68 dB. On shared prominent high-band attack windows (176/180),
Deep estimated drums correlated more strongly to the original (.950/.902
vs .703/.654) and signed drum projection increased (.605/.541 vs
.153/.113); retained-role projection changed only -.040/-.018. Displaced
active-high controls also show some extra estimated percussion, so this
does not prove isolated ground truth or justify a role transfer/automatic
bank switch. A complete, explicitly selected alternate bank merits
audition; tonal and pocket judgment remains with the listener.

Measured product contrast compared with the same native Deep4 drummer:
mixed-model body/high -9.54/-10.52 dB; same-model body/high -8.29/-1.41 dB,
with body deficit corroborated across all four source quarters, high
across none. Strong high contrast was largely a separation-estimate
effect; persistent sparse/less-body character remains. The product now
reports sustained body and high contrast separately and explicitly labels
isolated-bank texture, not ground truth, so fixing one band does not
erase a separately verified musical contrast. No fader or automatic
source swap. Full matched ordinary alternate route and listener review
remain separate acceptance tasks.

### EXP-034 follow-up: upper-frequency complete-bank audition

The matched same-model S34 alternative completed the ordinary actual
plan/render/Keep/cold reopen/independent Bass pan edit and restore/export
with six clips and four independently editable lanes, 11,167,264 frames,
0.351 PCM16 average preview/export difference, no clipping. The three
native role checksums were unchanged; only the selected complete Deep4
donor drum estimate changed. Stretch ratio 1.097457128 → 1.097467167
(approximately 2.3 ms duration difference across the entire song), no new
entry, pitch or warp; same tonal outro. Actual prepared high-band gain
+8.05/+8.51/+6.56/+9.19 dB across four quarters, consistent with the
complete source-model contrast. Mid-low drum body remains comparatively
thin. This is not a new matched Stem.fm reference, subjective verdict or
resolution of the cross-song pocket.

The explicit same-source complete four-bank audit now independently
measures stereo 2–8 kHz original/summed waveform at the original sample
clock, without decimation. It reports source-energy distance and a
gain-aligned residual separately. A mere fader boost cannot improve
the residual. Energy-recovery and waveform-fidelity recommendations are
separate, conservative, require both halves and no significant low-end
regression. Waveform fidelity requires at least 10 dB residual reduction
in each half, final residual ≤ -18 dB, and no material energy-distance
deterioration; not a claim of restored level. No automatic switch or
isolated instrument attribution. The exact existing bank comparison
pins both selected jobs, preserves stem layout and only produces a new
audition after the user selects it.

Actual production Lean On audit: Standard upper-band complete sum
-2.73/-3.14 dB relative to original, gain-aligned residual -5.16/-5.35 dB;
Deep4 -2.04/-2.04 dB and residual -23.98/-24.56 dB. The stricter
energy-recovery criterion did not pass the first half; the independently
specified waveform criterion did pass both halves. Low bank distance
improved -1.38/-1.67 to -0.91/-1.18 dB. Separate exact complete-bank
controls, selected before measuring this metric: Helicopter Standard
residual -4.32/-4.96 to Deep4 -30.76/-30.35 dB with upper energy
-4.32/-2.80 to -0.10/-0.12 dB (energy recovery); Tipsy residual
-9.53/-9.67 to -28.56/-28.98 dB, high energy -1.63/-1.93 to -1.52/-1.54
and previously established independent low-end recovery. Existing low
bank recommendation remains the priority on Tipsy. These are same-source
fidelity controls, not human listening or held-out musical matches.
Actual API on exact Lean On bank pair recommended the complete alternate
for upper waveform; stale fingerprint refused, reverse audit did not
recommend the weaker bank, no remix created. Pure source diagnostic
retained a gain-only negative control and UI receipt verification
rejects fabricated metrics and missing exact jobs.

## EXP-031 — retained role pocket is not discarded drum alignment

Development-only exact authorized source case: E.G.G.M.A.N. (native
vocals/Bass/Other) with New Gold Dream (incoming complete drums).
Normal reference search displayed 133 BPM and C# minor for the first
title, 123 BPM and B minor for one of several New Gold Dream entries;
the precise latter reference recording was not established. No reference
playback or comparison captured. Waveyard ordinary full-length fit
used the exact four-role banks, 132.512 BPM, ratio 0.92857250664,
complete incoming drums, complete native first pass plus an unchanged
native Bass/Other reprise, 384.483 seconds. Save/cold reopen, independent
Bass edit/restore and export matched length and mean 0.349 PCM16 units.
This is not a successful listening judgment.

Source-only hypothesis: moving a complete, quiet-backed reprise to the
next two-beat boundary might improve pocket. The candidate was locked
to one independently measured 133.00426 BPM pulse and a 207.642 ms
delay; no search, no new render. Actual prepared donor PCM was kept
constant. Measured role-relative phases through source-identical
8-second windows away from the seam. Some matched full-pulse
drum-vs-discarded-original-drums observations improved from about
198 to 32 ms, but the retained Bass full-pulse sample had only three
distinct held-out time windows; six out of nine correlated broadband/
middle/upper observations worsened by >10 ms. This is not nine
independent regressions. One of three windows improved. The double
subdivision gave mixed Bass evidence and Other improved in some
windows. A whole-source variable tempo path had no independently
qualified map. Do not accept the proposed restart or force a fit.

Independent companion study People × Hate or Glory, a user-rejected
drums-only combination: previously locked whole-source ratio 1.040406,
entry 42.017 ms, quiet native restart gap 212.742 ms. Retained Bass
double-subdivision relation to its own first pass improved, but
absolute Bass distance worsened by a median 21.82 ms; retained Other
full-pulse absolute distance worsened 46.10 ms while first-pass
relation improved. The measures disagree: do not equate one phase
distance with musical preference or promote either candidate.

Independent conservative no-harm regression for the extended
physical drums-only clock path: after existing source/whole-render
proof succeeds, compare actual donor and the same source-coordinate
retained Bass/Other on both prepared arrangements. Require fixed,
disjoint held-out windows and both middle/upper donor bands; count
each window once. A veto requires at least four qualified windows,
75% material deterioration and median ≥25 ms degradation in both
absolute phase distance and departure from that arrangement's first
pass. Also protect a demonstrably stable nonzero pocket: when both bands in
at least 75% of four or more distinct windows previously reproduce the
first-pass relationship within 20 ms and then depart by 60 ms or more,
veto even if absolute phase becomes closer to zero. A fixed quarter-beat
112.78 ms perturbation of the complete original E.G.G.M.A.N. drums'
own repeated arrangement, without changing any retained role, supplied
a real source control: 4/4 full-pulse Bass, 7/7 double-pulse Bass and
10/10 double-pulse Other windows lost the established relationship.
Absolute phase distance *improved* for Bass, exposing why zero phase is
not a universal target. Median relationship deterioration was about
112 ms. Same-source control is an analysis-only injected fault, not
a new mashup or human preference judgment. Inconclusive evidence cannot
manufacture a correction. This is
a new protective guard, not a musical quality score, does not change
existing persisted plans, and does not make a zero offset a universal
target. Synthetic tests show explicit sustained shifted reprise is
refused, unchanged syncopation/whole-beat repeat is not, and a single
band cannot qualify. Exact existing S55/S41 exploratory replays did
not cross the conservative veto threshold; neither is newly approved.
Both remain unresolved listening cases. Confidence: high on geometry,
low on subjective groove, no external comparison or parity claim.

## EXP-032 — an ended song should not restart for less than a second

New preregistered development-only role arrangement: New Gold Dream
(native vocalist, Bass, Other) with Fred again.. Admit It (incoming
drums). Exact archived authorized four-role banks, ordinary full length,
default vocal-space, 123.047 BPM with fitted donor ratio 1.0769218266.
Normal reference search had listed 123 BPM for New Gold Dream and
134 for Admit It, exact recording versions not established. No matched
external audio or listening verdict. First ordinary route produced
18,290,509 frames (414.75 seconds), including just 30,541 frames
(692.54 ms) after the complete native source ended. Its full-save
workflow passed. Actual complete native Vocal/Bass/Other tails were
below -90 dBFS for a second, incoming prepared drums were below
-57 dBFS in the final 10 ms block maximum, yet the auto-reprise began
with Bass RMS -27.56 dBFS, Other -35.52 dBFS, peaks -16.95/-16.12.
This is not a necessary repeat under an active singer or drum phrase:
it reintroduces unrelated activity after both performances end.

Independent correction: only for exact ordinary complete retained
performances and one complete affine incoming drums performance, a
120–1,500 ms tonal reprise where original vocalist, native tonal
tails and actual prepared/unprepared donor are verified quiet in
every final 100 ms block; the tonal prefix must be actually active.
Retain all original clip geometry, pitch, donor timing, singer,
existing independent drum gain and master. Reversible tonal volume
automation falls to zero through the last quiet native second and
remains zero across the fractional reprise. Do not alter any active
source ending or remove a longer intended repeat. Existing longer
native and fitted tonal fades retain their prior scope. Source and
prepared-sample proofs are rechecked at render, and the accepted
automation is persisted rather than baked into source stems.

Actual ordinary-route candidate kept exactly 18,290,509 frames and
the existing independent -6 dB donor drum fader. All 18,215,857
sample frames before the final quiet fade were byte-identical to
the original preview, same peak. At the undesired 0.693 s reprise,
mix RMS fell from -27.81 to -67.80 dBFS (40.0 dB), peak from -15.58
to -51.93 dBFS. Every original stem and all six clips remain
editable, including the suppressed tonal clips. Keep, database-backed
cold reopen, independent Bass pan edit/restore and WAV export passed,
mean preview/export discrepancy 0.348 PCM16 units. This is an exact
audio-measured ending improvement on one new pair; groove and
harmonic intelligence still await listening. Both original and
candidate retained as development evidence, not a new strict matched
Stem.fm win. Independent existing Helicopter × Lean On long tonal
fade control ran the complete workflow again; full preview was
byte-identical to the archived version, with the same 0.350 PCM16
mean preview/export difference and preserved exact existing fade.

## EXP-033 — source clock before cross-song phrase placement

A development-only exact authorized source showed a distinct 3:2 tempo
alias: Joji's complete original was weak at 123.047 BPM, but its isolated
drums had confidently projected 82.031 BPM. Neither old fundamental nor
double family independently stabilized. Original broadband and isolated
low/middle doubled pulse measurements agreed at 247.972–247.991 BPM;
the corrected physical fundamental is 123.9924 BPM. Its fixed first-half
isolated broadband phase origin is 353.9325 ms. All twelve independent
raw/low/middle double-phase checks across four quarters agreed within
14.78 ms, with no contradictory stable alternate-family band. Held-out
raw quarter median errors 189.27/205.19 → 4.62/92.04 ms, normalized by
each candidate period .259/.281 → .010/.190; within-40-ms support
0/.133 → .769/.367. Isolated drums: 201.13/204.88 → 22.23/72.33 ms,
normalized .275/.280 → .046/.149, support .167/.203 → .524/.449.
The second training quarter's normalized timing is worse despite lower
absolute error; no claim of a verified bar, phrase or musical pocket.
Ordinary source-clock default remains 82.031; the explicitly admitted
selected-vocal-only path uses 123.9924 at confidence .842. Complete
native four-role backing only; no change to Deep, native-master or
other-role clock paths. Hate or Glory, Lean On, Contact, E.G.G.M.A.N.
and New Gold Dream controls retained their old source assessments;
Black Taffy retained its independent weak-source refusal.

Two ordinary full-length selected vocal routes used exact complete banks
and unchanged native drums/Bass/Instruments. S65 Hate or Glory × Joji:
vocal duration ratio .793651 → 1.199628, 288.81 s, two complete vocal
performances with quiet ending (prepared final 100 ms −71.28 dB RMS,
versus the old audible partial ending −24.15 dB). Source-rate error against
the independently measured target improves from −45.30 s to −462.63 ms
per full performance; still substantial residual. Coarse independently
measured double-band source-relative attack medians first/second
63.68/74.75 → 79.86/66.50 ms; p90 141.19/128.15 → 120.61/135.35.
Mixed, not pocket acceptance. S66 Lean On × Joji: .843646 → 1.265151,
230.74 s, first-pass measured physical rate error −46.55 s → −3.07 ms,
coarse source-relative attack median/p90 59.19/144.75 → 44.69/53.40 ms.
The second partial performance still has a live vocal cut (−19.27 dB RMS);
it is not comparable to the old complete second pass. Actual preparation
preserved 34/34 selected acoustic attack/release events in both
corrected cases (no ≥50 ms preparation lag). Strict local independent
source/target clock qualification was zero across both final passes in
both cases. Harmonic fit unavailable; no claimed whole-vocal improvement
or subjective listening win. Neither is an exact external reference match.

Both corrected ordinary arrangements passed plan, render, save, reopen,
independent Bass pan edit/restore and complete export at exact native
length. Mean preview/export differences .35183/.35560 PCM16 levels;
stale altered plan receipts returned 409 and the checksum-bound source
alias summaries survived saved-version snapshots. No protected external
audio or reference playback was acquired. This establishes narrowly
corroborated source rate, not complete musical compatibility. Confidence:
high in the measured source family's physical correction, low in
cross-song placement, no listening acceptance.

## EXP-034 — guarded natural partial-repeat ending

S66 Lean On × Joji had an active interruption after its complete first
vocal performance, with no independently quiet short boundary inside
the existing 800-ms correction limit and no eligible complete-pass
outro (the alternative instrumental tail would exceed 60 seconds).
Neither the existing short correction nor complete-performance outro
thresholds were widened. The explicit automatic-ending option now
allows a separate structural partial-repeat choice, only over verified
original native four-role geometry, after the existing choices refuse.
The structural search is fixed at 5-ms intervals, permits 8–60 seconds
and no more than 30% of the timeline, checks at least 70% active native
backing, bounds each source and the timeline to 300 seconds, and
refuses after 512 expensive candidates.

In the exact source-bound S66 route, the retained repeat ends 23.225
seconds before the original accompaniment ends. The complete first
performance and preceding actual PCM prefix remain intact: zero PCM16
difference through frame 9,150,911, excluding the new <=8-ms end taper.
At the independently measured retained boundary, original vocal RMS/peak
were -45.92/-33.14 dB and actual prepared vocal RMS/peak -47.09/-33.24
dB; neither had a detected high-confidence pitched frame or attack
within 120 ms. The native accompaniment remained active for 18.0 seconds
(77.5%) of the new tail. All three native backing roles, source rate,
entry, pitch, length and previous common-prefix gain were unchanged.
The alternative is a different arrangement, not a word-boundary or
verified cross-song phrase-pocket claim.

The final bounded candidate passed ordinary plan, render, Keep, cold
reopen, exact independently prepared range checks on all five clips,
independent Bass pan edit, explicit version restore and complete WAV
export (10,175,488 frames; mean preview/export difference .35429 PCM16
levels); stale receipt returned 409. A newly saved structural proof
binds all five clip maps and exact original roles, revalidated on
render, range access, restore and export. Earlier unaffected SUP45
ordinary full-song control retained an exactly byte-identical preview
and passed lifecycle/export at 10,614,575 frames. Deterministic budget
regression refuses a long run of early quiet candidates with
insufficient backing even though a separately isolated later rest
qualifies. No new comparison against external playback, harmonic or
pocket acceptance, or subjective listening verdict; S65 remains
unverified and the prior full arrangement remains independently
available.

## EXP-035 — a matching label is not necessarily the current audible blend

31 December 2026, paused ordinary Stem.fm Popular UI, 434 songs shown.
The existing player labelled Fred again.. & I. JORDAN's *Admit It (u don’t
want 2)* (134 BPM, C-sharp minor) and A$AP Rocky's *Helicopter* (67 BPM,
C-sharp minor). Expanded stem controls explicitly labelled all four roles
`seed` (AAAA), although the player title still contained both tracks. At
00:00, the displayed current window was 01:34. Changing only Balanced
Mix → Full Tracks → Short & punchy → Balanced Mix changed the selected
preset each time; the 01:34 window and all seed role labels remained.
The pre-existing balanced preset and collapsed blob view were restored.

In the same settled page, the Suggested header explicitly read
`MATCHING LORD LIFT ME UP · YE`, not either displayed player track.
Of 20 visible suggestion rows, 19 named rows with visible keys all
showed C. Eighteen were 117–123 BPM and *Distance of Living* was 90 BPM;
one 89 BPM row lacked a visible title/key. The immediate observed
suggestions therefore cannot be attributed to the current pair without
additional context. They may correspond to a persisted prior anchor,
queue context, a stale display, or a separate recommendation surface.
No current audible clock, full-track duration or ranking mechanism is
established by this UI-only observation. No protected media were
captured, downloaded, transferred, or listened to for this experiment.

Implementation implication: retain independent current lead, exact
active role source identities, next-transition preference, arrangement
scope, and explicitly labelled recommendation anchor. Waveyard's
current discovery code already binds current selected role and tempo
metadata rather than a stale historical bank, and separates the current
and next deck. Regression: switching view, transition preference, or
inactive donor must not silently relabel a recommendation as applying
to the current audible arrangement. A genuine actual anchor change
must re-rank the fixed candidate pool; ambiguous context should say so.

## EXP-036 — sparse selected Bass cannot certify a metrical family

Exact existing authorised E.G.G.M.A.N. native vocalist, Drums and Other
against Kelela *Contact* incoming Bass only (AABA), ordinary source-only
SUP70 at revision `7d5c216`. Same original/drum identity as SUP39.
Ordinary successful technical lifecycle accepted 1.27869174 duration
ratio (effective donor 169.442 BPM vs native master 132.512), complete
307.77 seconds / 13,572,769 frames through Keep, reopen, independent Bass
fader/version restore and export. Mean preview/export difference .34462
PCM16 levels. Harmony evidence unavailable; not a musical success.

Both ordinary raw and isolated Drums detectors returned 84.721 BPM
(raw confidence .448, drums .603; both beat-grid confidence 1). Fixed
physical pulse evidence found stable independent raw and isolated
Drums double subdivision about 254 BPM, consistent with earlier source
126.99 estimate, and selected Bass middle-band at 254.01. All 48 fixed
band observations across raw, isolated Drums and selected Bass, at the
old 42.36/84.72/169.44/338.88 family, had no stable support. The accepted
length differs from an independently measured family hypothesis by
about 78 seconds, warranting investigation rather than acceptance.

**Negative evidence:** selected Bass is genuinely sparse in early and
late parts (quarter P90 RMS about -66/-44/-17/-45 dBFS). A preregistered
stable note/role-owned attack test qualified only four events in Q3,
none in the other quarters. Even selected Bass attacks distinct from
isolated Drums had insufficient held-out normalized gain. Actual
isolated Drums full-126.99 beat support was only .115/.064/.087/.079,
although double timing was highly corroborated. Neither a unique full
accent nor independent role-owned timing was verified across the complete
performance. The narrow existing vocal-only alias helper correctly
refused its different prerequisites; it was not broadened. Do not
force a different clock, cut sparse material or implement a new automatic
Bass refusal from this insufficient witness. No output was presented to
the listener, and no new reference match was claimed.

Implication: distinguish a conflicting physical source family advisory
from an independently supported selected-role correction. A sparse
role's deliberate silence must not itself be penalised, and common raw,
drum and bass spectral activity may include separation bleed. A future
correction needs independently supported source/target rhythm, qualified
role-owned active-note or attack proof, actual prepared full and reprise
geometry, and retained harmonic/rhythmic relationships; a negative or
ambiguous result leaves ordinary decisions unchanged and the experiment
unverified. The existing successful cases must remain reproducible.

## EXP-037 — identical native time reports can all be wrong at startup

Generated nonrepeating 44.1 kHz stereo chirps, ordinary default-Off native
start in WebKit, exact revision `7d5c216`. These are original diagnostic
signals, not protected music or an audition. Separate four-stem verified
local bank, six-stem verified local bank, and an unverified-locally-available
capability control. No fault injection, fake clock, extra replay or user
preference change. Each actual media `play()` dispatch saw position zero.

| Control | Full native source observations | Distinct impossible windows | Actual initial source advance beyond per-lane elapsed | Automatic stop / exact reads |
| --- | ---: | ---: | --- | --- |
| Local four-role | 341 | 157 | +1.005–1.022 s | None |
| Local six-role | 322 | 154 | +1.025–1.166 s | None |
| Unknown local capability four-role | 332 | 148 | +1.025–1.028 s | None |

The all-lane readings remain approximately one second ahead throughout the
4.5-second capture. In the four-role case, first full row at 227 ms after
click reports 1.12 s from every HTML decoder; actual decoded chirp is at
1.092–1.106 s after only .084–.087 s per-lane elapsed audio time. The old
relative-bank clock guard never stops a unanimous but physically impossible
origin. It is not enough to verify inter-lane phase or steady progress if
all stems start from the wrong source coordinate. This is an objective
startup defect, not proof that a particular listener's music was affected.
The existing explicit verified-original-clock option had an independent
sample-exact four- and six-role generated proof; it remains distinct from
native starting behavior. The earlier graph-before-src experiment was
rejected because of pre-dispatch audible leakage; do not replace the
verified player with that proposal merely because its later phase looks good.

Implementation direction: observe requested cue and monotonic dispatch time
before native start, use a conservative upper bound on physically possible
source progress, and consider a persistent all-lane impossible jump a
strict fault at the original requested cue. Only the existing exact verified
local-bank recovery can resume automatically; unknown source capability
must stop safely. Preserve the user's original clock preference, never guess
an offset, and verify actual regenerated samples and exact requested cue
independently. Earlier strict browser controls that failed before their
injected fault remain noncoverage, not passing tests. A rapid detection can
still allow a small opening blip before stopping; do not claim sample-exact
pre-dispatch silence solely from overlapping analyser snapshots.

### EXP-035 implementation and generated verification

The active discovery panel now explicitly states its lead, rhythm source
and key source. A donor drum can supply rhythm even at a unity rate; a
complete donor backing can supply the key estimate, and a partial backing
is marked unverified. An invalid or accepted variable kept clock does not
become a verified fixed BPM or whole-blend key. Manual key-cell browsing
is explicitly not a fit to the current mix; a manually set tempo is
labelled as such. Actual WebKit generated player regression verified
current and next-deck changes, donor drum authority, complete backing,
manual 124 BPM, original ranking order/eligibility, and no playback,
queue or saved swap mutation. This is contextual explanation, not a new
music recommendation model or parity claim.

### EXP-037 implementation and generated verification

An absolute native-start origin guard observes the requested cue and
monotonic dispatch time, checks every running native role for an
impossible source coordinate, allows the existing 150-ms forward
quantisation bound, and requires two consistent observations before
stopping. It is scoped to a visible, running, unity-rate four/six-role
native start with unchanged request, source bank and seek epoch. It
shares the existing strict recovery path; one accepted exact-local bank
can restart at the requested cue using authenticated source-bound ranges,
while an unverified local capability stops without requesting ranges.
The original clock preference remains unchanged. It does not assert
that ordinary currentTime is equivalent to decoded PCM, nor guarantee
that the very brief wrong native opening was inaudible before recovery.

Actual generated WebKit combined candidate independently reproduced the
impossible native start before stopping all four or six decoders. The
shared exact-local clock restarted from source frame zero: 77
simultaneous nonoverlapping 2048-frame capture windows, 157,696 samples
per role, maximum normalized sample error 1.84e-9, common offset zero.
Four/six role cases used 24/36 bounded authenticated source range
requests during the measured recovery; no native reopens or guessed
seeks, and default preference remained Off. The unknown-local-capability
control stopped instead with zero bound range reads. The earlier six
injection controls still require actual native baseline coverage;
neither a healthy/non-reproduced diagnostic nor this exact recovery
proof silently substitutes for those controls. This generated transport
verification is distinct from automatic musical arrangement quality.

The combined candidate also reran the original explicit verified-clock
four- and six-role startup, warm resume, seek, donor isolation and Studio
handoff without native decoder seeks/starts. An isolated four-role
candidate run had a 500-ms retained-channel test timeout after actual
initial, resume and seek proof; the exact combined rerun passed at the
unchanged threshold. This is not a claim that all hosted browser tests
are green. The new deterministic absolute-origin tests are included in
the hosted clock unit check, and actual fault diagnostics are separately
runnable without disabling older native baseline requirements.

## EXP-038 — do not transfer a single-role source clock to a compound swap

SUP74 actual ordinary E.G.G.M.A.N. native Vocal/Drums and Black Taffy
*Seep Draw* incoming Bass/Other (AABB), revision `7d5c216`, exact held
complete local banks, failed before rendering (422). Conventional donor
raw 123.047 BPM confidence .095 vs isolated Drums 178.206 confidence
.062. The existing selected-Instruments-only independently corroborated
122.010365 BPM witness had passed on an earlier distinct role selection,
but the same diagnostic on the selected Bass did not. Every assessed
Bass band was unstable; Bass upper strength in the first/last quarter
was .0349/.0528. A valid selected Instruments source clock cannot itself
justify moving its Bass or choosing a compound family. No manual fit or
weaker acceptance was used.

Four separate prospective source-bank screens (SUP71–73 and SUP75) were
recorded separately from ordinary route attempts. People and Kordhell
native backing with Lean On incoming drums had no qualified full target
anchor; even the same-source Deep drum bank with better highs retained
large body/attack-density differences. Lean On native with Tipsy drums
lacked an independently qualified full donor clock in either complete
bank, despite the Deep estimate's stronger drum-body/high balance.
E.G.G.M.A.N. native with the held 385.13-second Admit It donor exceeded
the prior bounded full-clock/texture screen and lacked stable full-band
source corroboration. Neither an unattempted prospective candidate nor
a refused ordinary route counts as a listening success or as an ordinary
technical completion. The separate catalogue retains these negative
results, every actual attempt, and the unchanged held-out pool.

An independent S34 existing-route screen also tested source-associated
native discarded-drum ghost attacks in retained roles. In fixed held-out
quarters, only 2 of 57 qualified body events and 2 of 22 high events
showed sufficient retained association, with zero displaced controls;
only sparse distinct donor hits were present. This does not establish
systematic ghost percussion or warrant automatic role subtraction/EQ.
Previously verified complete-bank high-frequency differences and the
listener's outstanding body/pocket feedback remain separate evidence.

## EXP-039 — source-bound drum-character discovery

The controlled question is whether selected drum banks expose measurable
texture differences that the current key/tempo discovery alone cannot
describe. Nine exact held, authorised local source/role banks were locked
before measurement. The source-clock descriptors measure low/body/high
band energy, events per elapsed second and active fractions over the full
source and four quarters (not inferred drum names, BPM, swing or fit).

- Tipsy Standard low-band events 1.442/s vs People .428/s (0.297×);
  Deep 1.529/s vs .390/s (0.255×). Low-band 90th percentile inter-event
  gaps: Tipsy .80/1.07s vs People 3.94/3.95s (Standard/Deep).
- Helicopter Deep body/high relative to low −7.67/−7.03 dB vs Lean On
  Standard −17.21/−17.55 (differences −9.54/−10.52 dB), Lean On Deep
  −15.97/−8.44 (−8.30/−1.41 dB). Lean On high-band inter-event P90
  .60s Standard to .32s Deep; Helicopter .25s.
- E.G.G.M.A.N. low rate 3.294/s with body/high relative to low
  −1.44/−5.84 dB vs Black Taffy 1.217/s, −8.66/−16.23 dB.
- Earlier S41 Hate or Glory low-band gap P90 .59s vs People 3.95s;
  incoming Hate first-quarter low rate .111/s, active fraction 1.69%,
  versus later quarters 1.30–2.55/s. This is consistent with the earlier
  quiet-introduction observation. Inter-event P90 is not maximum silence:
  it excludes head and tail, so quarterly activity is essential.

These distinguish source characteristics, not the quality or suitability
of a mashup. Source-time rates are unwarped and may differ after tempo
adaptation. The observed classifications were closer for the same-track
Tipsy Standard/Deep and People Standard/Deep, contrast for Tipsy/People
in both banks, Helicopter/Lean in both banks and E.G.G.M.A.N./Black Taffy.
Even Lean Standard/Deep themselves differ in measured coloration.
The nine source measurements took approximately 0.76–1.25 seconds each.
No fresh subjective approval or Stem.fm sonic parity is asserted.

Waveyard now exposes a separate optional Drums donor discovery focus,
retaining the existing key/tempo tier and ordering; measured source
character sorts only within that tier, with contrasts still visible
and no hidden exclusion. Missing/weak/stale evidence is unknown.
The receipt is bound to the exact completed selected bank, source,
drum bytes, geometry, job and model, with no historical bank substitution.
Explicit authenticated analysis of one selected current/donor or visible
library candidate measures archived exact bytes, not a reseparation.
The endpoint persists only its source profile and validates identity
before metadata merge; playback, queue, assignments and gain are unchanged.
Existing banks remain unknown until measured explicitly.

Verification: producer pure/worker 10/10 (generated/stub model, not
production model inference). Authenticated generated route checks reject
unauthorised, malformed, incomplete, stale and mutated-byte inputs, and
verify concurrent unrelated metadata merge and stale identity rejection.
Actual held Tipsy Standard and Deep separate route requests persisted
all full/quarter measurements including inter-event P90, with all eight
original stem bytes, row identities, unrelated metadata and timestamps
unchanged. Selected/historical-bank consumer database regression and
generated WebKit explicit discovery focus/action passed; prior ordering
and existing playback/queue decisions were retained. A separate generated verified-local startup candidate was tested: combined six-role
passed, four-role did not establish an exact-origin witness and is deferred.
No native acceptance checks were changed or suppressed. User's prior listening
rejections remain valid separate evidence.


## EXP-040 — a genuine native pickup does not certify a cross-source melodic reprise

31 December 2026, SUP76, exact already-authorised Libianca *People* native singer and Drums × Gesaffelstein *Hate or Glory* linked Bass and Instruments (AABB). Both full Deep4 source banks and eight exact role identities verified; ordinary full-length / vocal-space, no manual phase or pitch. At a6e4c21 the ordinary plan refused at semantic-phase because independently trained raw and drum physical double BPM phase had been compared in different frequency coordinates. A narrow separately reviewed common-coordinate candidate on ee4de49 re-measured both at 197.985722 BPM, held-independent original/Drum quarter cross-phase max17.30° (unchanged 35° gate), but the same ordinary replan advanced only to the legitimate held-out-phase refusal. No preview, forced fit, Keep or export.

The native returning head is not silent: first 10s −66.65/−66.18dB RMS and no qualified absolute texture, then 10–15s −29.38 and 15–20s −18.19dB. Its first 20s physical-double strength .04874 is below .1, despite later source and timeline stability. Exact source/Drum analysis identified nine off-grid >60ms percussion events between 10–20s, of which six were directly corroborated in unshifted raw source (original attack within50ms, signed waveform correlation≥.6, relative Drum/raw power≥−20dB). Two 10–15s events were both genuinely source-associated; three of the seven offgrid 15–20s events remain uncorroborated (nearest raw +80ms/corr .413; raw−31ms/corr .335; same-time corr .585). No unshared-event strength was retained, so they cannot be dismissed. The verified source-origin restart candidate translates native Drum by 8,152,406f, nearly exactly 305 accepted semantic cycles (frame rounding error −.0531 sample, double phase −.00143°); an authentic event's native offbeat phase would be preserved, but source authenticity remains incomplete and does not prove donor compatibility.

A separately preregistered source-only donor report re-derived the exact ordinary linked tonal proposal from both checksum-bound originals and isolated drums. People refined semantic 98.992715 BPM, phase intercept41.81549ms; Hate nominal103.359 BPM. Both incoming Bass and Other share ratio1.039996377686549, entry0, one complete donor pass 12,736,512→13,245,926 frames (300.361s). Against the frozen accepted target grid 98.992861 BPM, source coverage was .99887 both:

| Role | Q1 mean / P90 abs beats | Q2 | Q3 | Q4 |
| --- | --- | --- | --- | --- |
| Incoming Bass | .25830 / .62669 | .01872 / .04095 | .07184 / .09425 | .13002 / .17985 |
| Incoming Instruments | .27281 / .63696 | .02008 / .04052 | .06670 / .08878 | .12250 / .16516 |

Existing mean≤.1 / P90≤.2 bounds fail for both roles (Q1 and Q4). The specific returning pickup 20s target window is locally better (Bass 61 events mean.07890/P90.08802, Other 60 mean.07645/P90.08666), but cannot override the failed complete donor. Harmony was not run after this independent timing failure; no harmony, actual prepared group, separation or subjective verdict inferred. This was an analysis-only diagnostic, not an additional ordinary route or audibly accepted arrangement.

**Implication:** preserve real native syncopation and differentiate a structural active pickup from a quiet head, but never grant it permission solely because a later strong phase window or source identity exists. Exact source-level early events must independently corroborate native origin, and unaltered integer-cycle restart geometry must preserve their timing. The incoming linked tonal group also needs source-wide and local actual prepared phase/pocket, harmonic and paired-attack/level proof before preview/save/export. A constant extra offset is not justified: middle quarters already align much better while early and late intervals differ. Investigate whether the early donor/target beat-grid local timing or origin is accurately measured before attempting any structural reprise adjustment. A source section cue is a distinct explicit creative option, not a new automatic default. Current actual refusal retained; no active-pickup bypass, no new audio, no new configuration or listening count.

## EXP-041 — a corrected incoming vocal cannot compensate for a wrong native target clock

Fresh SUP77 ordinary development configuration: Kelela *Contact* retains its complete native Drums/Bass/Instruments; Joji *PIXELATED KISSES* supplies the selected vocal (BAAA). Exact already-held complete local source banks and all eight role identities were preregistered independently. This is distinct from prior Contact/New Gold Dream combined vocal+drum, Contact donor Bass (SUP70), Lean On/Joji or E.G.G.M.A.N./Joji; no held-out pair changed. On `ee4de49` the ordinary plan refused (HTTP422) with native 84.72 BPM, selected incoming vocal 123.99 BPM and duration ratio .732 outside existing .75–1.33. The previously validated incoming-vocal alias correction is active; the earlier native/selected Contact coarse family is the remaining blocker. Physical source-family measurements near Contact 127 (double 254) and Joji 124 (double 248) indicate a plausible .976 rate ratio, not independent proof of full semantic target origin/downbeat, variable phase, actual selected vocalist placement or harmony. No manual override, rendered output, full lifecycle or subjective verdict.

Code review: the existing selected-vocal source-only triple alias is deliberately narrower, requiring disagreement between coarse original and isolated estimates; Contact's original and isolated Drums both accept the same erroneous 84.72 family. The selected-Instruments-only target clock helper requires a within-2% established full clock and unique isolated full accent. Neither can be generalized by just removing its scope conditions. An explicit frequency-only vocal audition is separate from ordinary automatic acceptance and not a substitute for the requested full arrangement.

Next investigate independently measured complete native target raw+drum physical family and retained Bass/Instruments supporting phase, compare the fixed candidate to the old family across locked disjoint quarters and active-event identities. Only allow corrected target when source role/phase/geometry and both complete source/retained roles plus actual whole selected vocal placement are independently supported. Handle ambiguous semantic accents honestly; no tempo-ratio override, song-specific tuning or shifted source. If insufficient, preserve the actual refusal. Full ordinary save/reopen/edit/restoration/export is necessary but not musical success. No new comparison verdict or inferred parity.
Follow-up native target examination (preregistered, same exact source role bank): original and isolated Drums coarse 84.721 BPM confidence .448/.603, beat confidence1, yet no stable band from raw, Drums, Bass or Other independently supports84.721 or its double169.442. Physical127 full raw low/upper127.02/126.98 stable; isolated Drums all/low/middle127.03/127.03/126.99 stable. Raw broadband train.191 but isolated-family heldout phase39.6° exceeds existing35°; common raw→Drum full phase differences12.7/39.1/30.8/2.9ms. At independently measured double254, original all/middle/upper253.98–253.99 stable and Drum all/three disjoint bands253.99–254.01 stable, common cross1.6/4.9/6.1/1.7ms. This contradicts the old tempo family physically, not a secure semantic origin. Retained Bass middle stable127.01 and254.01 but Q RMS −63.38/−44.56/−23.78/−51.23dB; independent noncoincident attacks within40ms .21/.12/.20/.22. Retained Other active around−21 to−22dB each quarter, no stable band at either family, full cross116.0/105.8/67.5/120ms, independent noncoincident within40ms .09/.26/.19/.29. No reliable selected accompaniment phase witness through the full native performance; do not promote the double-subdivision frequency observation into a new automatic metrical origin or reuse a different role's recovery. Existing ordinary refusal remains correct. No patch, new route, render or listening claim. These negative observations prioritize separate local structure/pocket and phase-origin evidence over a tempo-only adjustment.

## EXP-042 — same visible search score across paused stem assignments, anchor unresolved

Controlled normal user-facing Stem.fm metadata experiment on an already-authorised existing Popular session, Fred again.. & I. JORDAN *Admit It (u don’t want 2)* (displayed 134 BPM, C♯ major) × A$AP Rocky *Helicopter* (67 BPM, C♯ major). Playback remained paused. Exact same candidate search row, Kelela *Contact*, displayed 127 BPM/B minor, displayed 46% match after returning to the existing Popular context in each of four selected role configurations: all four seed roles; only Instruments from mix; all four mix roles; only Instruments from seed. Switching the visible lead to mix corresponded to all mix roles in that interaction. No audio acquisition, import, recording or listening assertion; original session and paused four-role assignments restored after the experiment.

Caveat: search initially opened a blank-new context without a match score. Browser Back restored the same query and a Popular-based new-session label; the suggested header continued to display an unrelated prior matching anchor. Thus four identical displayed scores could reflect a track/source metadata reference, unchanged cached search result, rounding, same key/octave relationship or another behaviour. This experiment establishes only the observed equality in this paused visible condition. It does not prove insensitivity to role choices, exact ranking weight, a direct tempo correction, or how playback actually sounds.

Public documentation https://help.stem.fm/articles/how-to-create-a-session (updated 12 November 2026) describes Match Score as a compatibility estimate for the new song against the song already in the session, without specifying a blend-aware formula. Future control: lock a candidate query and existing displayed search pool, use already available paused tracks with different keys and non-octave tempos, change one active track/role at a time, repeat initial state to detect caching, record displayed anchor/score and exact candidate metadata. If the anchor can't be refreshed, classify inconclusive rather than infer internal ranking. Waveyard's discovery retains explicit actual source-role/current anchor provenance and separates acoustic drum character from musical suitability.

## EXP-043 — a credible selected Instruments clock does not establish every arrangement length

New ordinary SUP78: Major Lazer et al. *Lean On* retains native vocals,
Drums and Bass; Black Taffy *Seep Draw* supplies only Instruments (AAAB).
Exact already-authorised full source banks and eight role identities
prelocked. Different from E.G.G.M.A.N. native × Seep Draw earlier
selected Instruments control (SUP53) and failed linked Bass/Other SUP74.
Native target selected coarse97.509 refined98.008820 BPM, origin5.108ms,
raw/Drum double cross6.61/3.81/11.15/5.27ms; full Drum per-quarter hit
support .288/.321/.298/.311 (139/234/225/241 source events), original
double support .553/.518/.563/.587. Incoming discarded drum/raw alone
fails source clock as previously known; exact actual selected Instruments
source witness independently supports122.010365 BPM. Ratio1.244891686
lies inside existing ordinary stretch bounds.

Actual ordinary `ee4de49` route refused HTTP422, saying selected
Instruments pulse credible but actual prepared role/quiet reprise had not
independently verified complete target pocket and retained harmony.
Exact source-only reconstruction of the ordinary planner geometry
distinguishes the first failing gate: native source10,175,488f
(230.736689s), incoming Other source8,445,952f →10,514,295f prepared
duration, entry20,262f, resulting10,534,557f (238.878844s). Native singer
complete once, native Drum/Bass first complete plus359,069f (8.142s)
reprise, incoming Other single complete pass. Existing selected-Instruments
helper requires native target duration and exactly two incoming Other
passes; this geometry fails immediately before actual prepared source
transfer, quiet reprise, phase/pocket or harmonic re-evaluation. Initial
route already required measured harmony before the helper; no actual
prepared acoustic failure or harmonic rejection inferred. No audio or
complete fit accepted.

Further source-only tail screen: extra8.142s output maps last6.540s
incoming Other source, RMS−23.19dBFS, peak−3.05dBFS,45/66 100ms cells
above−45dBFS,30 strong source detector events. Its final100ms is quiet
(−76.39dBFS) but full extra passage materially active; cannot crop it as
silence. Native Drum opening8.142s RMS−72.56 with0/82 active cells,
native Bass opening RMS−26.18,66/82 active cells, peak−16.12. Native
terminal8.142s Drum/Bass active RMS−20.63/−18.62, last100ms quiet
−76.50/−68.80; original heads Drum−71.63/Bass−24.01. Repeating source-zero
would remove drums while Bass actually resumes; a different outro change,
not verified continuous pocket or harmony.

Do not loosen the two-pass witness, mistake native reprise for incoming
reprise, truncate active source or claim that arbitrary short repeats
are safe. A distinct long-donor-once/native Drum/Bass reprise proof must
verify exact untouched native first performance, actual returning pocket,
complete incoming source transfer/phrase/phase through its ending and
independent retained harmonic support, with source-bound persisted
geometry and prior shorter-donor positive control unchanged.

The refusal now accurately names the exact unsupported longer-donor
and native-rhythm-reprise stage, with source-bound frame geometry. The
isolated patched ordinary actual route returned HTTP422 with exact
geometry unchanged in a 1/1 native PostgreSQL test; three focused
geometry/control tests passed, including mutated source and role
identity negatives. No acceptance predicate, audio algorithm, branch
selection, or subjective assessment was changed; no audio delivered.
The replay is not a new distinct route. Previous and held-out counts
remain honest.

## EXP-044 — a measured near-unity Other clock still needs real prepared phase

The existing authorised full Empire of the Sun *We Are The People*
archive matches the held LAB05/28/29 original bytes and decoded PCM.
A new offline production Deep4 CPU worker (pinned local model verified)
completed an independent four-role bank, each canonical 44.1k stereo
PCM16, 12,005,376 frames. Exact source and all four separated hashes and
completed job metadata were checked; selected drum texture persisted
full and four quarter observations. This is an additional development
bank, not a replacement for LAB05's prior listener-approved arrangement
or proof of the live reference's exact master.

New ordinary SUP79 on `5ad3fcb`: Empire native singer/Drums/Bass ×
Black Taffy *Seep Draw* incoming Instruments (AAAB). Exact full banks
and role identities prelocked. Existing independent selected Other
witness 122.010365 BPM, native full target witness 122.973560 BPM
(origin28.441ms). Native raw/Drum double phase cross
6.36/9.35/10.76/10.56ms, native full Drum attack support
.474/.431/.433/.433 across 192/320/323/314 events, raw double support
.800/.874/.826/.515. Expected exact rate 0.992167464.

Ordinary product originally refused despite these credible source
witnesses. Exact base geometry reconstruction showed a generic near-unity
snap to 1.0: selected donor 8,445,952f prepared instead of measured
8,379,799f, adding 66,153f (1.500068s) to a complete donor. The selected
Instruments helper requires the measured ratio and refused structurally.
The first private measured-rate candidate revealed a second structural
overwrite: the default single-role harmony entry search replanned the
already verified geometry, dropping the exact rate and restoring the
unity snap. Neither refusal demonstrated an acoustic fit failure.

The narrow selected-Instruments path now uses the exact measured
near-unity ratio only when both existing source and native target
witnesses match the complete actual source/role IDs, checksums, frame
counts, BPM and origins, sole incoming Other with untouched native
singer/Drums/Bass, no alternate or manual entry. Ordinary generic
near-unity and other-role behavior are unchanged. The existing harmony
fitter's fixed-placement path retains those exact measured source-clock
decisions; it still measures harmonic evidence and the same final
prepared/reprise validator must pass. The generic harmony entry search
still enumerates its original alternatives.

Final exact same ordinary SUP79 request on the isolated candidate
returned HTTP422 at the actual prepared phase gate, not structural
geometry. The source-bound refusal receipt reported ratio
0.99216746395, 8,379,799 prepared frames, entry17,224f and measured
prepared122.964089 BPM. Private production preparation reconstruction
confirmed full native geometry untouched, selected pitch zero, source
and prepared quiet edges, gap11,761f, matched source transfer 22
(including11 held-out), median/P90 0ms, correlation .8801. Two
independent prepared spectral bands corroborated the target rate.
Reprise 9/9 qualified windows, median29.65ms/P90 46.55ms/max62.62ms
passes existing criteria. First complete pass 19/23 windows,
median25.17ms/P90 122.72ms/max176.42ms fails existing criteria, most
severely around 9–25s and 121–129s. No retained-harmony re-evaluation
claim because the actual phase gate refuses first.

This is an independently verified rate and reporting correction, not
an accepted arrangement or listening improvement. No phase threshold,
source truncation, hidden timing cue, musical acceptance predicate or
actual renderer changed. Refusals and positive prior controls remain
visible, and the same-case replan is not a new distinct attempt. Final
actual source-bound phase-stage refusal and existing SUP53 ordinary
positive selected-Instruments regression each passed native PostgreSQL
test 1/1. SUP53's known preview is byte-identical (8,982,976 frames);
Keep/cold reopen five exact clips and export same length, mean .35104
PCM16 sample delta. This replay did not repeat the separate version-edit
test. Seventeen focused placement/harmony/receipt regressions and production API typechecking passed.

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

## EXP-045 — stable source rate does not certify the reprise

Two distinct prospective role configurations were prelocked on `c46db1d` using complete, exact authorized Deep4 source banks. Neither reached an ordinary route request; neither changes the attempt count, held-out cohort or listening verdict.

**SUP81:** Major Lazer *Lean On* native Drums/Bass/Instruments × Empire of the Sun *We Are The People* incoming vocals (BAAA). Independent donor active-vocal double-pulse frequency agrees across three spectral observations (~245.95–245.98 BPM); the fundamental is not semantic beat-phase evidence. Existing ordinary non-unity refinement already corrects ~1.939 s nominal drift: native 98.00597 BPM, donor 122.97618 BPM, ratio 1.254782516 (17.2 ms entire-source difference from independent physical rate). Complete vocal once, 12,005,376→15,064,136 frames; native full source plus its exact prefix. Fixed projected first-pass double-pulse pocket 28/28 qualified, median/P90 7.72/24.61 ms; reprise 13/13, 58.33/72.13 ms, max 93.85 ms. Existing quiet-loop guard cannot qualify active native Bass/Instruments source-zero heads. No automatic adjustment.

One separately preregistered hypothesis appends 2,892 frames (65.578 ms) of silence after the entire native cycle, keeping its original source-zero active head, and the singer's entire placement/rate/pitch unchanged. Each native role's entire terminal 300 ms is genuinely quiet in 10 ms windows. Projected reprise median improves 58.33→9.14 ms, P90 72.13→46.96 ms; six cells worsen >10 ms. No new protected source vocal attack at the seam, but sustained voice is active.

Actual prepared vocal evidence **refuses** this hypothesis. Matched ordinal voiced attack coverage is 80/140 first pass and 29/46 reprise, below existing .70 coverage; candidate actual source-relative acoustic reprise median 46.16→19.08 ms but P90 63.53→58.24 ms and eight qualified spectral cells worsen >10 ms. Actual mapped event reprise P90 97.78→92.60 ms fails the existing 75 ms limit. Nine reliable sustained prepared pitch frames remain uncut at the seam. Independent retained Bass and Instruments do not identify one unique shared pitch collection, before or after. No product change, threshold relaxation, combined render or audible claim. Source-only projected improvement is insufficient for actual performance preservation and harmonic fit.

**SUP82:** Reverse orientation, Empire native vocals/Bass/Instruments × Lean On incoming Drums (ABAA). Existing refined rate .796950856 preserves the complete incoming source and repeat prefix. First projected source pocket 22/22 qualified, median/P90 6.08/20.56 ms; reprise 10/10, 48.20/63.92 ms, four windows >60 ms, also observed relative to retained Bass/Instruments. Incoming drum source edges are quiet, but the existing further-rate correction threshold is not met (~9 ms versus required 60 ms). Source-bound low-band attack density is 2.773/s versus 1.001/s (~.45× after prospective rate); drum body-relative-low is 9.49 dB thinner. These are advisory texture contrasts, not independent quality or suitability criteria; similar tonal concerns were previously listener-reported, not a listening result for this pair. No forced fit or ordinary attempt.

## EXP-046 — complete same-pair vocal replay and quiet-cycle hypothesis remain distinct

The exact authorized LAB05 pairing (*We Are The People* native Drums/Bass/Instruments × Joji *PIXELATED KISSES* vocals) was replayed through ordinary `5ad3fcb` using a newly verified independent Deep4 native bank, not replacing the earlier listener-preferred approved arrangement. Ordinary plan/render, Keep, cold reopen, independent Bass pan edit/restore and full export passed; native 12,005,376 frames retained, complete incoming vocal ratio 1.008263545, two complete performances and verified removal of the active final partial prefix, leaving ~49.4 s native outro. Export mean .353141 PCM16 delta, peak .93164. This is technical lifecycle evidence, not repeat pocket, harmonic or listening equivalence; ordinary replay residual was ~103.3 ms, and independent harmony remained unavailable. Withheld.

A separate exact research-only compact-repeat candidate was preregistered. The broad attack gate initially refused. A source-and-prepared quiet re-examination distinguishes 206/316 low-amplitude generic detections from protected voice; 110 nonquiet/voiced events and all 34 frozen articulations remain protected. Exact terminal 300 ms quiet in both prepared and source. Removing 4,659 frames from the verified 11,320-frame quiet interval (leaving 6,661 frames) preserves all other prepared samples; first entry unchanged. Independent physical replay residual improves ~103.3→2.38 ms; same frozen actual second-pass articulation event quarter means improve from approximately .214/.214/.231 to .035/.018/.015 beats (last quarter has no events). This is exact timing evidence, not independently verified harmonic or overall musical quality.

Full experimental reconstruction with the same gain failed the strict true-peak ceiling .950001 before any output was written. No new audio was delivered; no gain-gate relaxation, product change, acceptance result or new distinct route count. The prior approved 4:36 control remains unchanged. A later level-matched research comparison would require separate explicit gain handling, full actual retained-role/harmonic and lifecycle evidence; ordinary auto gain cannot be silently altered.

All 16 named exact archived source masters currently discoverable as authorized source originals were already represented in the previously verified bank pool, plus the older Tame Impala and Radiohead banks. No additional eligible unbanked master was found in the source-title metadata. Bank availability in a fresh execution environment must be reverified. Do not substitute externally acquired recordings or repeated attempts for new musical evidence.


## EXP-047 — drum category resemblance and uninterrupted attack coverage are not musical acceptance gates

Five exact archived Waveyard arrangements were examined using source-conditioned
held-out retained-role event queries. The three fresh development mixes (SUP33,
SUP34, SUP41) had been rejected by the listener. Two previously revised mixes
(LAB08/#3 and LAB06/#4) had been approved individually, with unresolved comparative
tone/bass caveats; neither is a strict full-source/settings matched parity win.

Protocol: original native source and independently isolated roles fixed by exact
asset identity; source events locked before prepared donor outcome. In fixed
disjoint held-out eight-second windows, query native Bass/Drum or Other/Drum
shared attacks, same-band raw temporal corroboration within 70 ms, and an
unchanged target half-beat tolerance. Dominant normalized spectral band is an
acoustic category, not an instrument label. The donor original events were locked
before actual production source preparation; source-transfer and target placement
are separate measurements. Native original vs displaced geometry is a limited
sanity control, not a density-adjusted null. Nearest-event queries can reuse a
donor response, so exact uniqueness is separately reported where available.

| Case and retained role scope | Raw-supported expected events | Same category/band within 70 ms | Same category displaced | Contrasting category/band | No corroborated nearby attack |
| --- | ---: | ---: | ---: | ---: | ---: |
| SUP33 rejected, ABAA Bass+Other | 121 | 8 | 35 | 61 | 17 |
| SUP34 rejected, ABAA Bass+Other | 167 | 9 | 44 | 43 | 71 |
| SUP41 rejected, ABAA Bass+Other post-intro | 95 | 16 | 23 | 41 | 15 |
| LAB08 revised approved, ABBA retained Other only | 30 | 9 | 0 | 21 | 0 |
| LAB06 revised approved, BBAA retained Bass only | 137 | 40 | 39 | 40 | 18 |

The LAB08 approved arrangement's exact shared donor drum/bass source geometry
and eight original role hashes were verified; Bass ownership changes, so native
Bass cannot be counted. The native Other witness is unchanged. For LAB06, the
actual approved corrected plan and exact original/source-role geometry were
verified. Only unchanged native Bass was assessed, using the original native
Drum witness with the 25 derived percussion repair regions conservatively
excluded before any donor outcome. No claim about the unavailable derived Other
or corrected Drum outside this partial evaluation. Native unsupported counts
were 5/1/7/10/5, respectively. The scopes and durations differ and must not be
pooled into a universal classifier.

Category mismatch alone is decisively falsified: 70% of the approved LAB08
corroborated Other anchor responses are different categories. A complementary
drum interpretation need not mimic original drums. Category-independent nearby
coverage also cannot be an acceptance gate. For comparable retained Other
queries, approved LAB08 has 26/30 within 70 ms and 30/30 within half-beat;
rejected SUP33 12/39 and 30/39, SUP34 7/30 and 17/30, SUP41 45/56 and 47/56.
The latter's seemingly strong median hides eight expected events at roughly
57–62 s with nearest corroborated replacement impacts 11–16 s away. Moreover
approved LAB06 native Bass had only 75/137 within 70 ms, 119/137 within half-beat,
and a worst observed nearest distance around 8.87 s. Absence can be musical;
neither global coverage nor the longest hole distinguishes the listener-approved
arrangements in this small mixed-scope cohort.

SUP41 independent fixed-window actual source check: isolated donor drum energy
around 53–73 s stays roughly −39 to −44 dB RMS after preparation, native drums
roughly −21 to −24 dB, and raw full donor mix remains active. The isolated
original and prepared roles have no qualifying band attacks at 53–69 s;
the rejected corrected version has none through 73 s. The incoming drum
returns at 73–77 s around −13 dB. This corroborates sustained relative sparsity,
not a true silent rest or stem ownership. Protected transient peaks
approximately −16 to −19 dB preclude simply filling or stretching the region.
The existing 53 s native drum lead-in cannot change later coverage. No
automatic additional intro, truncation, native role insertion, or alteration
was performed.

Actual held-out source-to-prepared nearest same-band/category query coverage
and worst per-band P90 absolute lag, respectively: SUP33 440/524 and 22.78 ms;
SUP34 745/840 and 36.42 ms; SUP41 1454/1550 and 21.59 ms;
LAB08 476/524 and 15.17 ms; LAB06 2159/2376 and 8.28 ms.
The two approved partial scopes have tighter long-tail source-transfer timing,
but SUP41's overall coverage is higher than both, and neither causality nor a
universal numerical threshold follows from five cases. This is an actionable
hypothesis for performance preservation, not a listening score or guarantee.

Preregistered conditional next work: independently verified source-transfer
timing, exact role/context-dependent local availability, contrast and
complementarity as separate evidence. Test on locked previously unseen
compatible/incompatible configurations with density-adjusted temporal control,
unique group identity and complete observation coverage. Keep the ordinary
arrangement intact when evidence is unknown or says only that the alternative
pattern differs. Prior listener feedback and all failed comparisons remain
recorded. No new arrangement, matched reference, source bank claim, route count,
or listening success resulted from this experiment.

Independent full first-native-pass activity check: exact prior selected Drum
source roles were recovered losslessly and checksum verified. Fixed four-second
non-overlapping windows, original native estimate at least −42 dBFS RMS and
original donor estimate (mapped at the archived placement/rate) at least 12 dB
quieter; runs require three or more contiguous windows. The actual prepared donor
comparison has 46 eligible complete windows, 18 qualifying, with one long run
from 8–72 seconds (16 windows). The prepared isolated estimate is 18.69–40.50 dB
quieter than the native role in that run, while actual preparation differs from
the mapped donor original by only −1.179 to +.029 dB. Seventy-three protected
100 ms subblocks are present, so the run is not an authorized quiet trim or fill.
The two additional qualifying windows at 112–120 seconds do not form a sustained
run; 72–112 seconds the prepared donor is instead roughly 7–10.5 dB louder than
the original native isolated role. This fresh source and actual-prepared check
supports a descriptive time-local source-role activity contrast, not universal
compatibility, stem ownership, a timing correction, or any automatic filling.

The ordinary plan-only source-activity advisory implements the same fixed
window rule on an exact, complete, uniform first incoming Drum pass against the
complete native unchanged first pass. It excludes unsupported geometry,
lead-in/structured/variable or transformed arrangements, rejects identity
aliases, and does not flag a uniformly quieter entire measured overlap as a
local contrast. It surfaces the longest sustained measured interval and
source RMS range, explicitly before preparation and faders. User selections,
gain, playback, ranking, acceptance, and render geometry are not modified. A
linked rhythm-pair audition is offered only where that choice already exists.
The independent exact restored role PCM test with reconstructed archived
SUP41 affine geometry reproduced the 8–72 s interval, source delta
17.51–40.48 dB and 74 protected source short blocks. This is not an ordinary
request replay or actual resulting mix verification. Research-only unique
assignment, bounded observation and ambiguity helpers remain separate from
production ranking and acceptance; supported scopes are ABAA and partial
ABBA Other only, not the LAB06 partial BBAA scope.

Release verification remains independent from musical assessment. On the
preceding revision the hosted CC0 production route/lifecycle comparisons all
completed (10/10) and actual separated-file integrity passed. Four runs failed
the existing strict one-second playback responsiveness limit. Other runners or
revisions passed identical inputs; precise blocking stage is unknown. The
browser matrix retains legacy failures and one hosted six-role startup
noncoverage, even though four-role exact local recovery passed. Test-only
bounded timer and generated-fixture trace summaries preserve these failures
and record timing evidence, without changing acceptance, exits or production
audio. No hosted re-run or overall release readiness claimed here.

### EXP-038 — compare source placement, not just synchronization

The listener's new broad feedback is that recent comparisons do not sound in
time and that the decision behavior differs materially from the reference.
The historical individually approved auditions are not new approval evidence;
recent failed comparisons remain failed. No new subjective judgment by the
assistant or strict fully matched ordinary listening success is claimed.

**Question.** Do the same retained role clocks, approximate donor pitch and
duration ratios actually place donor material on the same native timeline?
On the previously authorized archived recordings, prelock source-coordinate
hypotheses with independent training and held-out feature windows. No
reference recording is newly acquired; do not use its measured offsets as
a production optimizer.

- LAB03, Lean On lead, A Bar Song (Tipsy) Other replacement (AAAB).
  Native Drum/Bass/Vocal source-coordinate lag is zero in all three archived
  mixes. With +1 semitone and approximately 0.826 duration ratio, the reference
  supports an approximately 0.7-second source advance and a recurring source
  head at 138.9 seconds. The original Waveyard audition has source-zero entry
  and reprise at 141.445 seconds; a later explicit revision has +2.030 seconds
  entry and reprise at 143.764 seconds. Held-out reference correspondence
  medians (first/repeated pass) 0.682/0.551 for its own prelocked coordinates
  versus 0.304/0.344 old and 0.304/0.438 revised Waveyard coordinates; 10/11
  applicable first-pass windows corroborate within 50 ms (one ambiguous),
  6/6 repeated. Result digest
  `46745eecb0cd548fc5a5a3ae04d439f4152b5923a088a418cdb7119350ec7181`.
  In the reference, strong first-pass source features end before the recurring
  source-head appears, around 1.9 seconds before the mapped complete source
  endpoint. This is consistent with different structural placement; it does
  not prove an internal trim, crossfade, overlap, or mode.
- LAB02, Helicopter lead, E.G.G.M.A.N. Bass/Other replacements (AABB),
  common first 148 seconds only. Native Vocal/Drums lag zero across all
  three archived mixes. Reference supports an approximately 0.967-second
  donor source advance, whereas old and revised Waveyard both support
  approximately +0.998-second timeline entry delay. For reference Bass low
  band and Other mid band, held-out correspondence medians 0.765 and 0.698
  under the source-advance hypothesis versus 0.076 and 0.222 under the
  opposite delay, respectively; all 16 held-out windows identify the
  direction. No later recurrence or exact internal behavior claim.
  Result digest
  `cd30db4475cdc8e65d4e27cc71ef8a5c4dc533447cf1f7dbf112f4c88793c2f4`.

**Source-preserving constraints.** The measured reference entry is not
automatically a safe crop. LAB03 source-only preparation retains +1 semitone
and the exact previously verified rate, but its leading signal has protected
active material; strict last-six-second silence capacity supports at most
1.514 seconds of removal, less than the proposed earlier four/eight-pulse
reprise reductions (2.149/4.598 seconds). LAB02's exact source and actual
prepared Bass/Other have at most 330 ms jointly quiet leading audio, with
65/98 10 ms blocks in the approximately 975 ms reference advance nonquiet
and actual donor attacks present. The prior complete-source policy must not
be weakened by arbitrarily trimming these source portions. Geometry and
source transfer verification are necessary but can omit a constant offset
when estimating relative phase drift; that does not prove semantic alignment
against native drums, vocals or bass.

**Positive control challenge.** The same previously preferred Joji vocal over
Empire of the Sun native backing was replayed through the ordinary current
Waveyard planning workflow on the exact earlier two complete source files
and eight distinct verified separated role files. The actual authenticated
disposable-database native-bank request returned HTTP 200; ordinary plan
returned HTTP 422, not audio. Source clocks 123.05 BPM and 83.35 BPM led to
a 1.355 duration ratio outside the verified range. The independently measured
selected-vocal ~123.9 BPM is offered as an explicit frequency-only audition,
not automatic placement/loop. Run result
`6eb623d6da3c1dfa8760177823a3c0fa7c77ebe79fb12225d55d09793f852512`.
The separately explicit historical quiet arrangement retained all 34 measured
articulations and most prepared vocal frames byte-identically; prior actual
isolated drum timing measurements improved first/reprise/final-prefix median
relative timing from 217/206/226 ms to 3/16/2 ms, respectively. Independent
raw-source phase and harmonic support remain insufficient to automatically
choose this arrangement for new material. Do not imply the ordinary product
currently regenerates the preferred mix.

**Implementation direction.** Distinguish complete-source Full Tracks from
source-semantic musical passages; select phrase and section boundaries through
existing role-bound source analysis, with independently supported tempo
family and musical downbeat/phrase closure, retained-role pocket and chords,
and explicit protected edge/geometry witnesses. Any new passage route must
preserve exact source offsets, independent lanes, pitch/rate and full
render/Keep/reopen/Studio/export identity. Test both full-source and passage
policies without song-specific settings; distinguish geometry from musical
acceptance. Such a policy is not yet implemented or musically verified.

**Actual source-structure analysis.** Complete exact Lean On/Tipsy Standard
source/role banks run through existing section, activity, fingerprint and
repeated-phrase primitives. The source-grid path produced 29 and 37
normalized sections with all four role activity profiles, but maximum
section duration 17.299/17.787 seconds; none is a verified 30–90-second
passage. Downbeat and complete vocal phrase boundary evidence was
unavailable. Choosing the actual independently analyzed, validated isolated
drum grid instead produced 32/18 sections, maximum 22.198/17.798 seconds;
none established a longer semantic passage. Boundaries materially changed
(Lean nearest old-to-alternate median 0.622 seconds, Tipsy 2.206 seconds).
The real Tipsy raw/drum broadband physical 161.989 BPM and finer 323.988 BPM
periods were independently stable; no unique 80/160 tactus or bar origin was
established. On the coarser common physical family, held-out source-grid
absolute median/P90 phase deviation 136/178 ms versus 11/59 ms for the
validated drum grid. Fixed independent train-phase correction does not
resolve the source-grid inconsistency; at the finer frequency both are
closer. Lean has strong independent 98/196 pulse evidence but its two
tracker grids lose an ordinal after the first passage. Do not trust a single
beatConfidence=1 as semantic authority, forcibly halve a tempo, or switch
all sections to isolated drums because one phase measure improves.

LAB02's source-preserving pre-roll alternatives were preregistered from
source geometry alone, not from the reference offset. None of six bounded
delay families plus simultaneous onset independently improved all training
and held-out retained drum/selected Bass and Other rhythmic witnesses;
some local gains coincide with lower chord membership and higher
voice/Bass dissonance. This is negative evidence for a simple universal
constant-offset fix, not a claim all such pre-rolls are musically bad.

The next task is independent semantic structure and role-specific
complementarity (multiple source/role evidence streams, bounded local
phrase grouping, verified source edges), then ordinary playback and
listening assessment. Do not present a structural confidence flag or
geometry-only prototype as a musical improvement.

**Third controlled comparison, LAB08 Mollasseo × People (ABBA).** Common
56–152 seconds after the known native bass intro. Exact retained V/O and
selected donor Bass/Drum source estimates, independently tied to the actual
old production bank. Revised Waveyard native lag zero; true linked donor
entry 7.226s, fitted rate 1.099693. Held-out source-coordinate Bass low/body
correspondence 0.835/0.573 and Drum low/mid/upper 0.325/0.611/0.649 under the
actual plan. Reference native lag −286.168ms independently corroborates the
archived origin. Its held-out Bass correspondence under the old 0.416s
coordinate (0.589/0.312) exceeds the current linked entry (0.173/−0.013).
Repeated phase families approximately 0.9, 11.6, and −9.7 seconds are
plausible in both selected roles, with a ~10.66s repeated pattern. Thus the
reference placement differs but the hypothesized independent absolute
Bass/Drum offset is not uniquely established. Do not equate local repeated
feature correlation with unique source identity or impose those offsets.
Result digest
`cca27f3135714c7141d5306d2ab6496042887222a25f1f326deaff6b388660a9`.

**Source-structure alternative, not a passage admission.** A separate
prespecified source-only multi-role texture-change analysis used native
and donor source/role bands, 0.5s bins, six-second windows on either side,
alternating train/holdout bins, fixed thresholds and suppression. It found
3/9 Lean and 5/9 Tipsy held-out structural-change neighborhoods, without
assuming a beat-grid ordinal or optimizing against the reference. One
independently nominated 59-second native versus 58.673-second fitted donor
interval has close duration, but the actual native vocal edges and donor
Other end are active, including a separately preregistered four-physical-
pulse search radius. Sources remain unchanged. A structural texture change
is not a phrase closure.

The native full-song policy should **not** simultaneously crop the original
native performance simply to match an incoming passage. In the measured
LAB03 reference, retained native V/D/B source geometry is unchanged; the
incoming musical placement differs. Reuse source-bounded section and phrase
evidence for *donor* choices within the preserved full native timeline.
Measure role-specific acoustic and musical closure, not silence of the
whole native ensemble. Keep Full Tracks a separate full-source mode; an
explicit donor-passage mode can represent musically selected source ranges
with independently verified exact prepared offsets and timing, rather than
hidden source trimming. Neither policy currently has new musical acceptance.

### EXP-039 — structural section grid versus request-time physical playback clock

A replay of the existing generic phrase-aware path on the exact old
Empire/Joji sources, using an authenticated disposable database populated by
actual current source, isolated-drum, vocal, section and harmony analysis
workers, returned a plan but not a musically verified native arrangement.
It ranked seven of eight vocal-bearing sections; selected relative score
0.608, rhythm 0.544, harmony 0.672, beat phase 0.994, minimum feature
confidence 0.438, chord fit unmeasured. It would place source 14.594–93.090s
of the 110.434-second singer into 152.686–258.129s of the native lead at
1.355570× duration. The native ordinary plan correctly refused that rate;
the generic path cannot be promoted as full-source native placement.

More importantly, the actual persisted donor structure's 227-point original
grid (about 123.047 BPM) maps all 44 section start/end coordinates exactly.
Request-time separated drum timing replaced it with a 153-point 83.354 BPM
grid while leaving section and rolling fingerprint indices unchanged.
Among 14 comparable sections, using the new grid for old section coordinates
gives median 11.378s, P90 29.014s and maximum 30.755s error; eight of 22
section end indices are outside the new grid. This is a concrete structural
coordinate defect, not proof of the root cause of every native listening
failure. Section geometry and physical transport grid must remain separate.
A section fingerprint may not be interpreted using a different playback
grid simply because request-time timing confidence is better; original
absolute section endpoint identity/current source provenance must hold.
Legacy sections with no reconstructable ordinal authority should abstain
from rolling windows, rather than guess.

The existing role-aware live section comparator returns explicit donor and
recipient rolling windows instead of cropping the full vocalist. On exact
Lean/Tipsy descriptive source-grid and alternate isolated-grid sections,
it yielded no Other placement candidates under the verified affine ratio,
rhythm/harmony and key gates. Its shared fingerprint and placement
mechanisms are reusable, but the actual musical evidence has not yet
admitted a full-native donor-passage arrangement.

**Correction and actual regression.** The planner now binds an independent
source-section ordinal clock before request-time playback timing can be
substituted. The stored source checksum, duration, every ordinal-bearing
section endpoint, and fingerprint coordinates must agree. When the source
worker used a different grid that legacy metadata cannot authenticate, the
ordinal clock is explicitly unavailable; a substituted transport grid
cannot resurrect it. Rolling ranges are checked within both stored section
bounds, and the original structural confidence is used for rolling-window
eligibility. Composed content invalidates the inherited structure clock.
Existing absolute whole-section candidates remain available; no musical
threshold was relaxed and the native complete-source plan is unchanged.

On the same actual old Empire/Joji source banks and worker/store fixture,
the corrected generic plan returns an explicit rolling authority of donor
low-confidence, bed verified, zero compared rolling windows. The old
absolute whole-section fallback is still selected; its prior late,
cropped geometry has **not** become a good musical arrangement merely
because invalid rolling placement is now blocked. Actual native ordinary
control remains the same honest HTTP 422. In an independently generated
verified-source-clock regression, the old substituted-grid coordinate
6000–12000 ms incorrectly produced an 11167 ms vocal entry; the source
clock correctly addresses 4000–8000 ms and yields 12500 ms under the
same placement calculation. Unavailable, mismatched source identity or
duration, and lower-confidence structure do not revive invalid windows.
63 focused existing and new planner checks passed.

**Why harmony must precede reprise timing.** In a separate source-only
Lean/Tipsy recurrence investigation, actual source-derived Other pickup
attacks near 48.44 and 95.85 seconds have independently supported rhythm
and tonal recurrence. Native physical D/Raw/B anchors near 141.475 and
180.646 seconds occur on a coherent independent 64-pulse recurrence.
The existing prepared first donor length is 6,237,720 frames. Exact
source-view span 2,123,259–4,217,667 maps to absolute prepared
1,753,034–3,482,247 (edges independently measured quiet). Two prospective
continuation starts 6,230,606 and 7,958,046 permit the preceding complete
donor quiet tail and incoming source-defined pickup to overlap by 7,114
and 1,773 frames without removing first-pass samples. Actual selected-role
summed overlap peaks were approximately −30.47/−35.73 dBFS; the native
timeline remains 10,175,488 frames. This is coherent geometry, not
musical admission.

The candidate was rejected: actual prepared-role held-out Bass harmonic
support averages fell 0.4155 to 0.2585 at essentially equal coverage, and
selected-source attack transfer fell below the preregistered 70% gate in
the first passage (37/62, 59.7%; second 57/78, 73.1%). A source onset
mark in the second recurrence also disagreed by 71 ms with the prelocked
70 ms tolerance. The prepared timing comparison beat the displaced
90 ms controls, but that cannot overrule actual harmonic degradation.
No mix was generated or delivered. Reuse explicit additive same-role
overlap geometry only after independently selecting a genuinely
complementary source phrase; retain the full native performance.

The earlier Joji preferred explicit vocal timing family was independently
recovered from actual source training windows (+216.01 ms / −271.81 ms).
The positive source-complete hypothesis reduced held-out drum-phase
median errors substantially across first and repeated passages, while
bass phase differences traded off and final voiced continuity crossed
the cutoff. Two bounded quiet-tail recurrence reductions preserved active
source but worsened final bass harmonic support; the nearest verified
earlier vocal closure leaves a 35-second remaining native outro without
measured final timing support. An unrelated in-domain actual other-song
control did not qualify for this frequency-fallback candidate. Do not
promote a source-ranked timing hypothesis into automatic product
musical acceptance without a complete phrase ending and independent
held-out context. No ordinary native rendering success or new listener
verdict occurred.

**Independent actual structural-clock control.** A second exact-source,
authenticated current worker/plan fixture used Tipsy vocals over Lean On
generic BAAA. The verified original structural grid confidence was
0.546 and 0.666 while request-time isolated transport confidence was
0.993 and 0.990, respectively. The corrected path really compared
4,355 rolling windows and ranked 35 of 36 candidates rather than
disabling valid structure universally. The highest relative score
0.582 (harmony −0.337, rhythm 0.669) still does not establish a musical
fit; it crops the actual source and relocates the vocal to 76.505s.
Its generic AAAB retained-role composition independently invalidated
the stale section clock and compared zero rolling windows; it uses the
foreign backing clock and is not the full-native donor-only workflow.
Actual compact result digest
`733fee5b5c63d065138e545ffdad83eb8b824497473d41c774bf0c0d048353aa`.
All 82 focused canonical planner/composition tests passed. The exact
old-bank real plan/native control confirms the targeted correction,
not improved listening parity or a new native full-song arrangement.

### EXP-040 — persist and refresh the exact structural grid

Endpoint equality alone still cannot establish the interior grid that
generated a legacy v3 rolling fingerprint. Extend the existing
checksum-bound v3 JSONB metadata with a versioned worker-authored exact
section-grid witness. The full grid is stored once, with independent source
and section-analysis identities, decoded duration, confidence, and the
measured authority (original source or current isolated drum job and
stem checksum). Each section binds to its exact witness digest.
Readers validate current worker and source/role provenance, exact full
grid and all section bounds; if the structure authority is absent or
stale, ordinal-based local placement abstains rather than interpreting
it on a transport clock. The generic and live role-aware section
paths use the independent structural grid. Neither the witness nor
physical pulse confidence certifies semantic downbeat or musical quality.

Actual authorized Lean On/Tipsy source workers produced 377/462 exact
structural beats, decoded durations 230736/171316ms; same-source verified
generic BAAA evaluated 4,355 rolling comparisons. Removing only the
new witness from 39 legacy donor sections preserves the absolute markers
while withholding ordinal matching. The actual authenticated refresh API
returned HTTP 503 when its worker queue was unavailable, preserving the
previous complete section job and all 39 original rows. The real local
broker then successfully refreshed the same source/section job (HTTP 200),
preserving all 39 section IDs; the actual session reader recovered the
new exact 462-beat grid, and the generic planner again evaluated 4,355
rolling comparisons. Reanalysis of composed content remains correctly
unavailable. Generated real-worker database controls also verified exact
isolated-drum grid rehydration, rejected wrong active-stem identity and
rejected a one-millisecond interior grid edit with unchanged endpoints.
Compact exact actual test receipt digest
`c17331e3ec3afb4884b36f2ac3e94eae05ae847965f514cd3ffbb62c7ea6b543`.
Existing absolute historical source sections remain intact; refresh
does not require reimport or delete them before the worker succeeds.
216 focused tests and API/UI checks passed, with additional actual
legacy refresh and live-session controls. This is decision-coordinate
integrity and a practical way to regenerate older source analysis, not
a claimed listening improvement or proof of musical passage suitability.

**Follow-up live-consumer coordinate check.** The hosted kept-alternate-
lead Standard test exposed a real distinction: checksum-current earlier
section-wide role energy/texture remains useful descriptive evidence
even if an exact ordinal grid is unavailable. Its generated PCM
fixture had measured actual per-beat levels but did not include the
worker grid witness; it now binds its genuine measurement grid, rather
than weakening its assertion. The actual legacy session round trip
retains measured section-level descriptors, but strips unproved
beat-indexed tones/RMS/subbeat/window and boundary-index metadata.
The verified structural clock is mandatory on browser ordinal consumers,
including when a mixed older server payload omits the witness.

The audit also found actual live passage projection, per-beat/subbeat
drum level and rest detection, retained-role gain fit, source vocal
entrance, and rhythm-gap consumers still mapping stored structural
measurements onto the physical transport grid. These read the independent
validated section measurement grid now; unproved coordinates abstain
instead of becoming a misleading gain, rest, or phrase-placement cue.
An actual playback/transport clock still governs playback itself, and
previously accepted persisted timing and gain remain explicit. The
memoized rest plan includes the new structural witness dependency so
a refreshed analysis is not ignored. Generated alternate-clock tests
verify the same measured role gain and rest location despite a different
transport grid; legacy missing witness does not invent an ordinal fit.

The original failed hosted DB test passed along with all five tests in
the equivalent actual local DB step, including the retained legacy
descriptive context and the Keep–Studio pathway. The focused consumer
checks and actual route validation demonstrate corrected coordinate use,
not a new subjective music comparison or verified native mashup parity.

### EXP-041 — distinguish a dense vocalist from unavailable acoustic activity

The previously unattempted directed source pairing, Hate or Glory native
Drums/Bass/Other with Mollasseo vocals (BAAA), was tested with the actual
ordinary user-facing native plan request on exact archived production
source/role audio. It accepted a source-complete first vocal and a
shortened additional reprise; no new audio was rendered. The actual
selected source's coarse vocal activity detector returned zero intervals,
despite 69 original and 65 prepared voiced continuity runs and 106
protected articulation observations. The dense selected vocal has 30ms
energy-window p20 −23.98 dB and p75 −15.04 dB (8.94 dB dynamic range,
below the existing 12 dB threshold). Absent coarse activity is not
evidence that the vocalist is quiet.

The actual full Native plan had pitch zero and fitted duration ratio
0.877195, entry 881 frames. An independently corroborated physical
source/target ratio of 0.873955 changes the first prepared performance
by 23,983 frames (approximately 0.544s). Both preparations preserved
106/106 measured vocal articulations, but the frequency-only correction
worsened held-out actual source-relative phase. Median first-pass
full-phase discrepancy 164→197 ms, nine of nine windows regressed;
held-out second-pass double-pulse discrepancy 109→141 ms, and isolated
double-pulse median 61.7→136.5 ms. No independently measured full harmonic
core admits the correction. The actual ordinary structural outro ends
the *additional* repeat at independently verified quiet source and
prepared coordinates, leaves the original accompaniment playing, and
does not truncate the first full singer; the actual native ending is
not caused by absence of coarse activity. No alternate rate or musical
output accepted.

A distinct generic cross-stem groove path used only raw coarse activity
intervals to protect an already placed vocalist from an unrelated group
translation. If coarse activity is unavailable, exact current selected
vocal voiced continuity can still defensively identify timing evidence.
This is not lyric, word or syllable recognition. The fallback must bind
the actual selected separated vocal asset, its current source/stem
checksums and database analysis provenance; a different model-bank
vocal or stale evidence must never override the selected performance.
A protected source-relative entrance can veto an unsupported group
translation, but cannot introduce one. Hold an unsupported translation
when the current selected role cannot verify every affected passage.
No native automatic candidate or legacy complete-source receipt is
changed by this correction.

The selected-vocal profile loader also previously read the latest published
vocal regardless of which separation bank was selected. An authenticated
ordinary generic layered P1 plan using real source and stem workers had 66
selected vocalist continuity runs (64 confident), zero coarse intervals.
A later quarantined, wrong-source-checksum vocal bank would have replaced
that evidence under the old loader. The corrected loader retains the actual
selected earlier bank and analysis, rejects the invalid later bank explicitly,
and the actual plan and geometry are identical before and after insertion.
Current selected-vocal section activity likewise requires the exact selected
stem and current analysis identity; otherwise it is unavailable.

In an independently generated non-musical calibrated authenticated route,
actual worker voice analysis returned 12 continuity runs, zero coarse
intervals. The existing 25 ms relative-phase allowance remains: 46 independent
measured role attacks supported an 11 ms shift, relative voice error 19→30 ms,
and the proposal remained applied. A 31 ms proposal raises error 19→50 ms,
and is vetoed. Removing only selected vocal evidence also prevents an otherwise
supported 30 ms proposal. These are plan-only route checks, not listening
approval or an assertion of a newly improved real-song performance.

A separate prospective Tame Impala / Black Taffy instruments-only route refused
placement: the physical subdivision does not establish the retained target
clock over the entire track. Retained bass/vocal harmonic evidence favored
−3 semitones, whereas independently qualified original (discarded) Other/raw
context favored +2; neither satisfied full independent coverage. No pitch or
repetition compromise was admitted. A source-only recurring seam is not a
verified target arrangement. No music output or new listening comparison.

### Same-family source clock arbitration: independent real-source evidence

The current source-structure worker previously preferred the full-mix source
grid at combined confidence ≥ 0.5 even when the exact, current isolated Drum
grid better explained independently detected source attacks. On the authorized
A Bar Song (Tipsy) master, source 161.499 BPM / confidence 0.546 and current
isolated Drum 161.97 BPM / confidence 0.993 share a physical pulse family,
but the former has a substantial phase error. Mutual-nearest paired source
and Drum attacks within 24 ms were selected before either grid was scored.
Fixed alternate 16-second blocks separately confirm the correction: 116
training pairs had both attacks within 30 ms of the same beat 19.8% → 76.7%;
97 held-out pairs 22.7% → 73.2%. Median worst-pair residual 162 → 14 ms
and 151 → 15 ms respectively. Half/third-phase rivals have ≤ 11.2% and 16.5%
support; 90th-percentile residual improved in both folds. An independent,
fixed spectral-flux feature measurement also corroborated the timing family
and phase. No new grid, semantic meter/downbeat or audio was fabricated.

The worker now permits the already-persisted checksum-current isolated
Drum grid to author structural sections in this strict same-period,
cross-validated circumstance; it does not change source/native transport
or infer a downbeat. Actual worker-local database replay on the exact
Lean On / Tipsy masters kept Lean's 377-beat raw witness and switched
Tipsy's 462-beat witness from raw to the selected isolated Drum.
An independently repeated same-database analysis/refresh and ordinary BAAA
phrase-aware plan returned HTTP 200 both times, 4355 → 4680 evaluated rolling
windows and a different selected passage. Vocal arrangement entry changed
76.505 → 56.301 seconds; its 12.318–168.601 second source extent, 98.001 BPM
master and 0.826369 stretch remained identical. A separate AAAB plan still
had zero eligible compared windows (retained bed ordinal unavailable).
These are changed actual structural/passage decisions, not a listening
verdict or proof of improvement in the native full-length mode.

Unrelated Lean and Hate or Glory paired-event folds did not corroborate a
material correction; Tame Impala and Black Taffy lacked a verified equivalent
regular grid. Existing conservative fallback remains. A phase-ambiguous,
unsupported fold or different-tempo candidate cannot override a trusted raw
grid. Generic route section provenance now also pins the exact request-selected
Drum asset, as the session consumer already did. A real older Deep4 bank
for the identical Tipsy master had distinct verified Drum bytes and a completed
80.75 BPM physical analysis; selecting it correctly rejected the newer Standard
ordinal witness while preserving all 33 absolute source sections. This ordinal
restriction is not a rejection of the historical native source bank. Existing complete section
metadata is not destructively invalidated by this change; the normal source,
separation or vocal-analysis provision/refresh path rebuilds derived section
rows and grid witness. This does not alter saved source audio, stems,
projects or accepted arrangement geometry. No subjective parity is claimed.

### Structured Bass preparation: preserve the accepted rhythm pair

An independently measured preparation comparison on the existing Mollasseo
native vocal/Instruments and People donor Drums/Bass arrangement preserved
the accepted source rate (1.099693), pitch (-1 on Bass only), entry, complete
source pass, native lead-in and all user-visible group faders. It did not
replan the earlier accepted structured rhythm or alter the existing
source-bound Drum attack restoration. The optional fused Bass preparation
was independently compared with the actual legacy output, not selected
from a reference recording.

Across the complete prepared donor, paired attack matches increased from
162/179 to 176/179; four-quarter paired p90 timing errors were
5/20/20/10 ms before and 0/0/0/0 ms afterward. Active Bass level error p90
changed from 0.479/0.723/0.706/0.738 dB to 0.322/0.286/0.300/0.322 dB.
Source-relative paired phase remained within the existing 35 ms limit,
with one quarter's absolute error increasing by 4.26 ms (inside the
predeclared 5 ms nonregression bound). Actual pitch, protected quiet
intervals, voice dissonance, and retained Instruments harmonic context
were separately measured. The first retained chord membership was
0.62727 versus 0.62355; the shorter measured reprise was unchanged at
0.88033. The native Bass lead-in retained the exact 49.900-second cutoff
and 333 ms fade, with final quiet RMS -50.46 dB. The independent unrelated
Hate or Glory source preparation failed a final-quarter pitch-coverage
gate (0.732 against 0.8), so apparent improved level was insufficient
to select it.

The actual ordinary automatic route accepted the new additive receipt and
rendered 9,273,288 frames. The previous structured proof and all other role
geometry remained identical; the separate final Bass receipt binds the
actual prepared waveform and lead-in. Actual Keep, cold reopen, exact
prepared ranges at start, lead-in cutoff and end, independently editable
Bass pan, restore and full export all passed. Full export mean error
against the exact preview was 0.349083 PCM16 sample levels, peak 0.948792.
A saved version with the bound render mode removed refused restore rather
than falling back to the legacy preparation. Old unmarked saved maps
retain their prior behavior; original raw map identity is checked without
resurrecting deliberately deleted clips.

The explicit old preparation also reproduced the archived plan and full
preview byte-for-byte. Actual old Keep, reopen and export passed with the
same full frame extent and peak; the mean preview/export error was
0.349527 versus historical 0.349530 PCM16 levels. Export WAV hashes differ
between runs, and archival decoded PCM identity is not established; this
is a separate determinism question, not a demonstrated musical regression.
No subjective listening result, new matched comparison, or general
Stem.fm parity is claimed by this Bass-only preparation change.

### EXP-048 — distinguish stronger drum texture from cross-model allocation

For a previously rejected drum-only arrangement, compare two independently
preserved estimates of the **same complete original source**. The original
stereo PCM is exactly identical after removing its different WAV wrappers;
three older Standard role estimates (Drums/Bass/Instruments) are checksum
verified against their archived representations. This is not a complete
alternate Standard production bank, because the original Standard vocal
estimate is unavailable. No new separation or music retrieval was performed.

In the earlier 53–73-second arrangement interval, the Standard drum estimate
contains roughly 19–22 dB more 180–800 Hz body than Deep, with 36/160
raw-correlated body events versus zero. Neither estimate provides convincing
mid/high drum attack recovery in that interval, and only one of nine raw low
frequency events is represented. Outside that interval, Deep carries more
raw-correlated activity across the complete source. A stronger isolated band
alone therefore does not justify choosing Standard or boosting that region.

A separate, prelocked source-coordinate test of those 36 body events then
compared signed waveform projection onto the exact other role estimates.
The Standard drum body projected strictly onto Deep Bass at 32/36 events
(12/16 training, 20/20 held out), with zero strict Deep Drum or Instruments
matches. Held-out signed correlation median was 0.908, versus a displaced
control of 0.038 (the fit coefficient median was 1.149). Twenty-four of 36
also had independent strict source projection. A separate active-source
control instead projected Standard Drums onto Deep Drums at 16/16 events,
including all seven held-out events, and zero onto Deep Bass.

This is evidence of **different model allocation of the same source
material**, not semantic percussion ground truth or a listening judgment.
The stronger Standard body could bring material that the other model assigns
to Bass into a drum-only exchange over the retained native Bass. Do not
replace the selected drum estimate, fill the silence, or blend source banks
on this evidence. A future non-destructive comparison may expose this
tradeoff only for complete, exact source-bound banks with independent
held-out controls. No default change and no new musical-success count.

### EXP-049 — protect exposed vocal draft edges without removing creative control

The previous 12 ms local quiet-boundary predicate accepted ten of eighteen
cuts inside generated word-final consonant examples even though acoustic
activity existed on both sides. These are generated speech diagnostics,
not a claim to identify sung words or reconstruct lyric timing. The
source-bound candidate measures exact wider prepared and original affine
context; automatic and signed cleanup refuse a two-sided or unverified
exposed boundary. An explicit manual move can still use the original quiet
cut rule with a visible warning, a checkable comparison, and a versioned
approval fingerprint that includes the warning. An ordinary split/rejoin
remains byte-exact, and no other lane is translated.

The generated six-role bank transaction verified original positive controls,
unsafe automatic/signed refusal, warning-bound preview, stale and unapproved
apply refusal, exact deliberate save and unchanged five backing roles.
Thirteen focused tests and the strengthened fingerprint transaction passed;
web and API type checks passed. This protects the user's rough vocal placement
workflow without claiming the app understands words or has learned a personal
preference yet. The previous approved whole-song vocal control retained its
exact explicit plan, preview, editable ranges, cold reopen and export on the
same product revision. This remains a retrospective preservation result, not
new ordinary automatic musical parity.

### EXP-050 — keep playback responsive while measuring selected drum texture

Hosted full-source Standard separation produced all four valid role estimates
and all four complete Instruments route tests succeeded, but two sources
failed the existing one-second playback-timer limit. The longest gaps were
1,083 and 1,195 ms, with matching monotonic time and over one second of
process CPU during finalization after the fourth model's last chunk. This
was not an inference timeout or a failed separation bank.

An isolated length-matched 219.04-second generated numeric stereo input on
the same CPU family reproduced a 1,892.16 ms heartbeat gap in the exact
selected-drum texture function. Vocal coverage and encoding were separately
well below the limit; mix-correction headroom was close to it and is not
changed by this experiment. The new cooperative filter preserves the exact
per-channel SOS state and full hop arithmetic, yielding every 128 hops and
between profile reductions. The same immutable PCM, selected-role identity
and complete-source metadata are used; there is no analysis or audio
threshold adjustment.

On the identical generated input, the new synchronous result remained exact
but still had a 1,343.90 ms heartbeat gap. Cooperative processing reduced the
maximum heartbeat gap to 36.55 ms with 531 yields and identical complete
profile JSON, for 1.412 seconds total versus the new synchronous 1.338 seconds.
This is an isolated processing-responsiveness measurement, not a claim that
all complete production separation timing has passed. The full hosted gate
must remain strict; cancellation and stale-bank publication behavior remain
independent acceptance requirements.

### EXP-051 — the opposite native master is a new musical decision

An earlier listener-approved arrangement retained one source's Vocals and
Drums, with the other source supplying Bass and Instruments. A new ordinary
request retained the **same exact four selected role identities** but chose
the opposite native master (native Bass/Instruments with linked incoming
Vocals/Drums). The ordinary route refused its 1.345 duration ratio outside
the verified 0.75–1.33 range. It did not generate or render an unsupported
arrangement. This is a new directed engine refusal, not a negative listening
review or a regression against the approved first orientation.

An independent prelocked source experiment reproduced the broadband
mismatch: the retained Bass/Instruments recurrence was approximately
0.096/0.105 across halves, without adequate support, while the incoming
isolated Drum recurrence had both halves above 0.65 and full support.
Fixed low/high spectral bands across all four source quarters did support
the shared group period, with minimum recurrence 0.173 and active power
−36.78 dB. The incoming Drum and raw source independently supported the
expected triplet family; their four-quarter cross-phase differences were
all below 8 ms.

However, the retained native Bass/Instruments did not establish a common
physical phase with their complete original source under the fixed group,
full-rate or double-rate hypotheses. The only stable raw/Instruments
middle double-rate pair still had 40.90 and 35.23 ms cross-phase errors in
two quarters, outside the prelocked 30 ms bound. The Bass had no stable
same-family pair. Local original decode wrapper hashes differ from earlier
archived prepared source wrappers; exact original compressed source and all
eight role files were verified, without claiming identical production PCM
wrappers.

A shared periodic relationship does not establish a complete native clock
or group phase. Existing melodic-group phase validation covers the first
orientation, not automatically this reversed one. A new linked incoming
Vocals/Drums arrangement would independently require a complete first
performance, coherent source preparation, a verified native accompaniment
clock, group entry, harmony and actual repeat seam/geometry. Do not invert
the old cue, force the ratio or independently shift the incoming vocalist
to manufacture success. The earlier approved orientation is preserved.

### Release evidence — execute the complete declared browser matrix

Two consecutive hosted browser runs failed at the same native WebKit
opening/precondition before deterministic fault injection. Their outer
session matrix exited immediately at its second item, so the already
listed exact initial four/six-role PCM controls and later discovery checks
were never executed. The live timing matrix similarly omitted Firefox after
a WebKit failure. These are gaps in collected evidence, not established
failures of the omitted product paths.

The matrix runner now records every original declared case in the original
order, retains per-case error/signal/required-engine diagnostics, and exits
nonzero when any required case fails. The optional skip policies and the
original hosted strict flags, case timeouts, fault criteria and product
implementation are unchanged. Seven deterministic runner tests cover an
early failure followed by successful later controls, required-engine absence,
optional skips, child errors/signals, and all original case identifiers.
This does not make the failing WebKit coverage green; it makes the next
hosted verdict more complete and actionable.

### EXP-052 — the Session-to-Studio output law is part of the arrangement

A previously archived, complete Standard four-role source bank (no residual
support lane) was imported into a disposable normal one-source Session. The
ordinary Session handoff, cold reopen and independent Studio faders worked,
but its full WAV export used the historical mono-style equal-power center
law. The exported gain fitted 0.707092 (approximately −3.01 dB relative to
the unweighted bank). The complete original source and the summed bank were
measured separately; no missing reconstruction residual was invented.

Actual 44.1 kHz stereo browser measurements of the ordinary Session's exact
shared PCM path and Studio's old Arrangement Preview corroborated unity in
qualified source-aligned windows. The Session's shared output limiter had a
measured 233-frame delay. The complete bank peak was 1.06964 with ten sample
values exceeding unity, so replacing the historical export gain with an
unprotected sum would not reproduce the Session safely.

The new **verified Session peak mix** contract is restricted at issuance to a
complete, exact owned four-role native bank, ordinary one-track handoff,
unchanged source geometry, no transforms/swaps/residual, and independently
verified source/role bytes. It persists the output law separately from the
initial role/track/clip identities and source frame extent. Old snapshots,
existing residual and Instant Mashup contracts retain their own laws. For a
new marked version the static stereo panner implements the actual Web Audio
crossfeed law, the browser uses the same stereo-linked output limiter, and
export applies that limiter to float audio before one PCM16 dither stage,
compensating its lookahead and draining the exact final samples. No static
whole-song normalization is introduced.

Actual complete source control: all five protected exports retained exactly
8,982,976 source frames and zero clipped samples. Mean PCM16 delta from the
independent bank sum and shared offline limiter was 0.252 at unity, 0.372
with Drums halved, 0.370 with both Drums and Vocals halved, and 0.404 with
independent Drum pan crossfeed; restored unity was byte-identical. At unity
the protected peak was 0.911407. This removes the observed center-level
error while preserving source duration and independent static edits.

A generated real browser acceptance verified all 94,487 program frames
against the same shared limiter with zero premaster/post error, actual delay
233 frames, peak 1.56961 reduced to 0.76550, exact final-frame drain and
source cursor. Static asymmetric pan/fader edits, fresh loop/seek processor,
stale-range cancellation and legacy direct path were independently checked.
The first version of the fixed-rate generated fixture failed to initialize
on WPE; the actual default 44.1 kHz fixture passed without weakening its
sample-equality gate. Other device rates are not a sample-identical claim.

The initial marked contract deliberately limits Preview/Export to currently
verified static raw stereo state. Unverified automation, inserts or timing
transforms are explicitly refused rather than falling back to a different
output law; the user may edit/save/restore. Audible-affecting marked edits
pause the existing audition rather than playing stale faders, and the next
Play applies the updated mix. This is a scoped whole-engine correctness
improvement, not a new musical or listening-parity result.

A final independent actual-source browser probe used the newly issued
server GET contract and exact archived bank, with continuous source playback
through five prelocked 100 ms controls including the maximum bank peak.
At 44.1 kHz both ordinary Session (actual shared recovery path) and the new
marked Studio protected that same right-channel source sample from
−1.069641 to −0.911400, with the measured 233-frame output delay compensated.
At all 44,100 measured stereo sample positions across the five marked
Studio windows, both premaster and compensated post-limiter values were
exact against the independent bank sum and shared offline limiter; the Session's maximum post-limiter error was
2.72e−5. No direct bypass or page errors occurred. This is actual playback
signal evidence from the hook bound to the actual saved GET, alongside the
separate full server/worker lifecycle above, not a listening review or a
claim for native-media-only startup, every device rate or every edit mode.

### EXP-053 — recommendations and displayed match score are different signals

Six normal-catalogue seed searches were investigated without acquiring or
recording audio. Five usable single-seed recommendation lists yielded 100
visible rows. A sixth search distinguished JPEGMAFIA's original explicit
*The 27 Club* listing from the separately titled instrumental, but its new
session did not populate and supplies no recommendation or tempo evidence.

A direct example distinguishes the hypothesis “recommendations are sorted
by the displayed match score” from the observed behaviour. For the *Descent
Into Madness* seed, the first suggested result displayed 57% when queried,
the second 100%, the third 57%, and the nineteenth 50%. The recommendation
order was not descending by that displayed score. The exact internal
mechanism, popularity, weighting and whether the score represents the
current selected roles remain unknown. This is normal catalogue metadata,
not a listening experiment or a reconstruction of proprietary logic.

Waveyard's independent discovery improvement keeps its existing
key/tempo/role tiers, using measured drum texture only as a tie-break for
an exactly identified incoming candidate and active selected drum source.
A separate opt-in favourites shelf finds explicit four/five-star ratings
across the owner's catalogue before its bounded query, rather than silently
limiting curation to recent imports. Labels and ratings resolve existing
fit ties and are not presented as musical compatibility or inferred taste.
These are verified product behaviours, not evidence of better mashups.

### EXP-054 — distinguish unavailable phase proof from bad listening

The complete previously listener-approved Joji × Empire control was
reexamined with the same strict local raw-plus-isolated-drums multiband
phase observer used on a more difficult vocal-only development case.
Neither the accepted rate family nor its doubled subdivision produced a
joint qualifying phase island across the control's complete or partial
vocal cycles: eight affine windows failed the common-band training
requirement. The listener had preferred the actual control arrangement.
This falsifies use of this observer's coverage as a standalone listening
quality discriminator; it does not establish that the detector itself or
any specific phase correction is valid. Missing evidence constrains
automatic timing changes, not the listener's ability to audition.

In a separate actual full-length Contact × Helicopter plan, both chosen
coarse tempo estimates were approximately two-thirds of independent
physical candidates, yet their ratio was close to 134/127. Whole-song
vocal pocket evidence remained unavailable and its final partial repeat
ended in measurable active material. Independent semantic-rate checks did
not justify relabeling either clock or forcing a phase correction. Selecting
the existing explicit complete-vocal-once option retained the full first
vocal performance, original native backing, pitch and faders and removed
the cut, but left approximately 66.4 seconds of instrumental backing and did
not verify pocket or harmony. No mix from this case was rendered or
classified by subjective listening. This is why the product surfaces
timing, harmonic and cut warnings before Keep, without imposing a blanket
audition refusal on missing phase evidence.

The appropriate progression is source-bound, held-out musical evidence,
actual prepared-signal verification, and independent listening, not a
lowered score threshold or song-specific tempo setting. Preserve the
approved control and record the alternative arrangement separately from
the default automatic result.

### EXP-055 — complete-bank separation changes the drum evidence

A complete stock Deep4 production job processed an exact previously held
236.495-second JPEGMAFIA *The 27 Club* recording on CPU, with the pinned
model, without changing source geometry. All four independently checked
44.1 kHz stereo role files contained 10,429,440 frames. The first job was
interrupted by a computer disconnect before any complete roles existed; a
fresh normal queued retry completed. The older comparison consists of the
same original's individually inferred Standard roles, not a newly run
complete Standard job.

The unweighted four-role reconstruction residual SNR improved from 6.09
to 17.93 dB, with improvement in all four quarters; diagnostic sum peak
changed from +3.34 to −0.013 dBFS. These are unfitted sum measurements,
not the production limiter or semantic separation ground truth. Isolated
Drums gained 2.49/4.74/6.95 dB in the low/body/high analysis bands.
Across 4,421 fixed original-source band attack events, one-to-one source
contacts went from 1,028 to 1,074 while selected Drum event count declined
from 1,937 to 1,892. A fixed held-out high-band set of 273 events showed
raw-supported Drum contacts 32 to 79, with strict signed source waveform
projection 31 to 76. Within-bank matching overlap in the three other
roles declined from 0/9/9 to 0/3/5. The low-band held-out changes were
smaller; intermediate-band support remained weak. These source-bound
proxies support a real allocation/reconstruction difference rather than
a simple gain increase, but cannot identify every musical transient or
prove subjective separation quality.

Two distinct new arrangements were selected before the Deep4 result:
a near-unity drum-only swap against an existing exact *Lean On (J Balvin
& Farruko Remix)* recording, and a harder Contact-vocal swap with the
new recording's complete backing. The archived Lean On remix must not be
reported as the generic catalogue version. The actual selected new
Drums show a strong doubled frequency family, while the complete raw
recording does not establish a stable semantic phase family. This requires
ordinary planner evidence; a favourable separation score cannot certify a
musical arrangement. Full-length level-matched isolated-drum A/B files
were prepared from the exact user-held sources to request listener
judgment, not to manufacture a Stem.fm comparison.

### EXP-056 — preserve an audible phrase ending at the real arrangement gains

The actual ordinary Contact-native / Helicopter-vocal case from EXP-054
revealed another structural distinction. The existing structural ending
search was restricted to unity balance, while the ordinary vocal-space
plan had a measured, uniform −6 dB native Drums/Bass/Instruments group
gain (exact linear gain 0.501187) and unity selected vocal. Applying a
unity-based backing evidence receipt to this actual arrangement would
misstate the tail's support.

A separate versioned structural proof supports the existing exactly
source-anchored uniform gain, leaves the V1 unity contract unchanged, and
measures the original accompaniment at that actual gain. Existing
duration limits, source/actual-prepared quiet boundary criteria, active
old cut, independently complete first performance, and source frame
mapping remain unchanged. The exact gains and source/role geometry are
bound to the initial receipt and rechecked during preview and export.
An independent subsequent Studio edit may intentionally change backing
activity; the original receipt is not proof of an edited mix's musical
quality.

The actual default UI request returned the V2 structural result without
a manual cue or tempo/pitch override. The old active repeat cut was
replaced by an earlier source-bound quiet boundary at source frame
948,596, actual prepared frame 1,000,410. Source and prepared RMS were
−64.06 and −65.59 dB respectively, with no qualifying voiced frames or
attacks at the boundary. The corresponding old cut remained clearly
active in both signals. The first entire vocal performance retained
7,289,280 source frames and 7,687,436 prepared frames, and the three
native roles retained their original complete 10,614,575-frame timeline.
The earlier repeated prefix leaves 1,926,729 frames of original
accompaniment, 73.24% of which met the existing gain-applied activity
criterion. This is a verified acoustic boundary, not a word-recognition,
phase or harmony guarantee.

The ordinary render, Keep, cold reopen, five exact clip maps, independent
Bass pan edit/restore and full WAV export all passed. Preview and export
retained 10,614,575 frames; mean PCM16 sample delta was 0.347, peak
0.929169. A separate existing actual Hate × Mollasseo V1 control
reproduced its original source/prepared boundary and backing activity
without modifying the V1 proof. Changing its balance invalidates the
old V1 receipt. New generated controls cover incorrect gain, scope,
stale proof, and a native drum lane that qualifies at unity but fails
with the actual attenuated gain. Missing musical pocket remains visible
in the plan advisory; no listening verdict is assigned to this
development case.

### EXP-055 follow-up — a strong separation bank is not a pocket proof

The preselected ordinary *Lean On (J Balvin & Farruko Remix)* native
Vocals/Bass/Instruments × *The 27 Club* incoming Deep4 Drums request
returned an actual plan, retaining the exact chosen source roles. The
master was 98.006 BPM and incoming 100.847 BPM, ratio 1.028991, consistent
with a plausible physical rate relationship without independently proving
a common semantic beat origin. Entry remained zero. The entire vocalist
retained 10,175,488 frames; the complete fitted incoming drums became
10,731,800 frames. Only Bass and Instruments repeated the opening
556,312-frame prefix. The normal planner verified a quiet source and
prepared drum ending and selected its existing final four-beat tonal fade
to avoid cutting active Instruments at the end. That fade does not verify
the preceding accompaniment restart seam or solve an unverified rhythmic
connection. A real selected-drum high/low texture contrast of −15.2 dB
also remained visible relative to the native bank.

The ordinary plan is recorded as offered but not rendered or kept:
independent raw/source phase and the native repeated accompaniment seam
need further evidence. The source model improvement, a valid plan, and a
quiet final boundary must not be counted as a listening win.

### EXP-057 — a shared physical subdivision is not a common whole-beat origin

The actual prepared isolated replacement Drums from EXP-055 were separately
measured against the exact native source/Drums using fixed training and
held-out windows. The common doubled-pulse family had a small training
offset of −27.876 ms with corresponding improvement in held-out broadband
native Drums and raw-source phase. The full-rate raw training support did
not establish the same origin. A full-rate isolated-Drums-only estimate
instead preferred a substantially different phase. Neither licenses
negative entry, an automatic source crop, or a manually chosen shift.

The new role preserved most fixed source low/high attacks through actual
affine preparation; timing uncertainty is not equivalent to loss of
drum transients. A distinct source-time alternating-accent experiment
found stronger opposite low-band polarity in one candidate but lacked
independent retained Bass/Instruments held-out anchors; an unrelated
partial positive control did not robustly discriminate its true placement
from a half-period-shifted negative. Therefore the source evidence cannot
safely choose a whole-beat interpretation. No mix was produced by either
diagnostic.

The exact source and prepared final tonal fade receipt reverified. The
complete 12.615-second donor extension was not silent: 47 of 127 prepared
100 ms windows failed the existing strict silence condition. The retained
native singer and tonal roles ended quietly, while the incoming drums
continued actively for approximately eight seconds. Suppressing that
entire tonal reprise by expanding an existing 1.5-second silence-based
scope would turn this into an unverified drum-only outro. The existing
automatic joint Bass/Instruments source offset is restricted to verified
triplet-grid evidence and quiet source prefixes; the manual complete
native backing cue belongs to the different vocalist-incoming layout.
Neither is permission to force a new linked reprise. A future section
recurrence choice must independently establish source structure and
held-out prepared rhythmic context, or abstain.

### EXP-058 — same-family agreement can still disagree with physical tempo

The preselected reverse challenge used the exact complete stock Deep4
The 27 Club native backing and the archived exact four-role Contact bank
for the incoming vocal. The ordinary user-facing request selected
100.847 and 84.677 BPM, a duration ratio of 0.839653. It preserved the
complete selected vocalist once at 8,912,562 fitted frames and the
three complete native roles at 10,429,440 frames. The existing automatic
vocal ending correctly removed a repeated prefix that cut active material;
the complete prepared vocal had a verified quiet end. The remaining
34.4-second backing outro met its existing structural criterion.

However, neither this valid arrangement geometry nor the quiet ending
establishes rhythm/harmony: the vocal pocket evidence was unverified
across all eight attempted windows and the native pitch collections were
ambiguous. Independent actual raw and isolated Drums measurements for
Contact support a physical frequency near 127 BPM. A normal paused
Popular-catalogue visit also displayed The 27 Club at 101 BPM and
Contact at 127 BPM; these are catalogue metadata, not proof of identical
recording masters or of the service's internal decision-making. The
current ordinary coarse raw/Drums estimates agree with each other but
can both belong to the same ambiguous 3:2 family.

The existing selected-vocal alias proof is limited to separately
corroborated full semantic phase, not an arbitrary substitution. The
physical-frequency counterfactual ratio near 1.259 would require the
complete selected vocal to run approximately 303 seconds and introduce
another ~66.6 seconds of native backing. The original native drum opening
is active (source peak −0.63 dB), and the corresponding selected vocal
at the repeat seam is active. The existing explicit near-unity
frequency-only alternative does not support this new backing geometry.
No rate, cue or source-repeat override was applied; the plan was
withheld from musical audition. A future correction must separately
verify source frequency, source-role phase and the linked backing
reprise rather than rounding to a more plausible catalogue BPM.

### EXP-059 — expose raw primary reconstruction separately from isolated-role quality

The existing explicit same-source complete-bank audition already verifies
source, completed job, role asset checksums and bank fingerprints and
compares low-band recovery and upper waveform fidelity. It now also
reports unaligned signed stereo primary-bank reconstruction against the
original over every source frame and four disjoint quarters. The hidden
source-minus-stems correction is excluded; common stored headroom gain
can change the numbers. No estimated gain alignment or new automatic
recommendation is introduced. Perfect reconstruction by a single lane
or swapped/compensating lanes is possible without good separation, so
the individual-role quality status remains explicitly unestablished.

A separate existing authorized complete production Standard and Deep4
bank pair for *People* was replayed through the actual authenticated
resource-bound comparison route. Both derive from the same original
compressed source with identical 8,142,848-frame geometry; their historical
source decodes differ by at most one PCM16 level (0.206 RMS level), so
they are not a claim of byte-identical source PCM. The primary stored
Standard sum had full residual SNR 6.443 dB, quarter values
6.488/6.259/6.651/6.400 dB, summed level −2.329 dB and signed
correlation 0.88787. The complete Deep4 sum had residual SNR 26.574 dB,
quarter values 26.741/26.812/26.544/26.244 dB, level −0.226 dB,
correlation 0.99921. An independent source-frame calculation matched
the route metrics within numerical tolerance. The existing low-end
alternate recommendation remained unchanged and no saved arrangement
or processing job was created by the audit itself. A separate generated
authenticated route verified that a documented hidden correction cannot
mask primary reconstruction loss.

This is useful source-level evidence, not a model winner, a role leakage
classifier or a listening verdict. A new exact complete current
Standard-versus-Deep job on another existing recording has been
preregistered with identical original and fixed source attack coordinates
to extend the evidence without conflating older individually inferred
roles and current complete production banks.

### EXP-060 — complementary drum evidence versus foreground perception

A new exact same-original complete Standard and Deep4 production pair
was independently measured over 10,429,440 stereo frames. The Standard
primary-bank sum had raw residual SNR 5.24 dB (6.09 dB against the known
common-headroom-scaled source); Deep4 was 17.93 dB. The separate Standard
residual reconstructs at 82.68 dB against its gain-scaled target, but that
is not an isolated-role quality certificate. A historical independently
inferred drum estimate and the current complete Standard drum estimate
match across all four quarters after the documented 0.828323 common gain
(signed correlation greater than 0.99999999, residual under 0.38 PCM16
levels RMS). Same-clock fixed source-event diagnostics show complementary
low-band support and greater high-band source support in Deep4; the
percussion ownership and desirability of those features remain uncertain.

The existing explicit corroborated-percussion route was exercised with both
complete banks in an isolated authenticated project. The Standard-base,
Deep4-witness direction transferred six sparse source-supported high-band
hits from Other to Drums (0.36 seconds total, 30,762 changed samples),
maintaining exact signed PCM16 Drums+Other sum, untouched Bass and Vocals,
and both original banks. This verifies the existing route, not a broad
model fusion or a musical win.

In a private, level-matched isolated drum audition on the same source, one
listener found the equal blend of the two estimates more human but distant.
A fixed low/high complementary crossover kept identical integrated loudness
and source timing but raised the median measured high-band event peak by
only 0.83 dB; the listener found no meaningful difference. Do not treat that
crossover as an improvement or adopt it automatically. The next hypothesis
is transient-to-sustain contrast, with exact source clock and matched
whole-role loudness; it must be independently supported, with negative
controls and listening verification. A source-sum diagnostic or sparse
repair is not a substitute for this perceptual comparison. No third-party
recording or isolated stem was retrieved for this experiment.

### EXP-061 — local timing context can protect a natural vocal ending

An opt-in original-source-bound, timing-only context may veto an otherwise
quiet repeated-prefix cut. This is not transcription, semantic lyric
understanding or a default arrangement change. Exact selected source, stem,
separation job, sample count and checksums must agree before the request can
use local evidence. Only anonymous protected intervals and origin provenance
are used for planning, never lyric strings. The ordinary no-context route
and existing source geometry remain unchanged. The renderer must still
independently establish quiet natural source and rendered boundaries; it
cannot invent a silence or assume a word is complete from a timestamp alone.

In an actual previously authorized full-song source pair, an artificial
protected interval intentionally covered the earlier accepted source cut.
The ordinary planner chose an earlier independently quiet boundary, with
unchanged native backing, entry, ratio, gain and complete first singer pass;
source cut moved from 948,596 to 795,758 frames. Both measured source/rendered
boundary energy and absence of voiced/attack activity supported that choice.
A nonintersecting artificial interval left the exact earlier full-length
preview bytes unchanged. The bound receipt survived Keep, cold reopen,
independent Bass pan edit/restore and full 10,614,575-frame export, with
mean PCM16 preview/export difference 0.347 levels. Stale and stripped
compound requests refused; the complete-vocal-once option retained every
source singer frame. These artificial timing contexts establish the guarded
mechanism, not accurate automatic real-word segmentation or listening parity.

### EXP-062 — evaluate percussion ownership within a complete arrangement

Isolated drum auditions can mislead when asking whether a drum layer sits
in front of or behind the backing. A same-original-source control held the
complete exact Deep4 vocal, Bass and Other PCM constant and compared the
stock drum estimate with the previously listened equal blend of the two
independent drum estimates. The two selected drum roles were within 0.01 LU
before a common linear master gain; both full 236.495-second phone files
measured −10.47 LUFS. The blend had similar low-band level, but about 2 dB
less body and 1–3 dB less high-band level across matched active windows.
This can motivate a listening test about foreground presence, not a claim
that a higher spectral value or the blend is musically superior. Two
transient-emphasis experiments were rejected before audition because level
matching attenuated the rest of the part beyond the predeclared limit.

An independent test of the existing explicit corroborated-percussion bank
repair on a previously accepted full-song arrangement transferred nine
sparse source-supported events (0.54 seconds) into Drums, maintaining the
exact Drums+Other signed PCM16 sum and original Bass/Vocal bytes. The two
complete historical source decodes differed by at most one PCM16 level;
common compressed identity and exact role bytes were checked. The existing
source, witness and displaced-event evidence supported the transfers, but
there were no mutually Other-dominant protection windows, so the result is
not a general estimate of separation quality. The ordinary explicit derived
bank plan preserved the previous automatic geometry, faders, prepared Bass
PCM and drum attack-restoration mode. Both complete ordinary lifecycles
passed, with exact original accepted preview bytes, 9,273,288 frames, six
editable clips, independent Bass pan edit and restore, and full export.
The derived preview differed in 50,854 stereo samples, all within the nine
predeclared ±150 ms neighborhoods; outside those neighborhoods all
18,308,436 stereo samples were byte-identical. This proves a small local
source change can survive ordinary arrangement and export without changing
the rest of the accepted musical performance. It is optional, not a new
automatic selection or a listener-rated improvement.

### EXP-063 — rank measured drum texture continuously for audition

The existing drum tie-break used broad “closer/contrasting” thresholds; an
evaluation note reported no “closer” winners across six exact profiles and
15 cross-song pairs. The existing ranker now uses a normalized source-time
distance from the currently selected drum role, combining event-rate,
active-fraction, relative-band-level and inter-event-gap differences over the
full track and four quarters. It remains a tie-break inside existing
key/tempo tiers. The UI allows closer, more contrasting or unsorted
audition order; unknown and stale profiles remain visible and do not supply
measurements. This does not infer pocket, percussion complement, bass or
harmonic fit, vocal phrasing, song compatibility or quality.

The same synthetic frozen candidate fixtures re-ranked when the active drum
profile changed, while vocal/backing focus and existing compatibility tiers
remained unchanged. Exact-profile UI verification in Chromium used generated
receipts and did not start playback or alter the queue. Nineteen focused tests
and the ArenaForge typecheck passed. In a fixed generated two-candidate pool,
the prior broad classifier called both candidates “contrasting” and kept
their input order; the continuous distance moved the nearer of those two
ahead without changing either key/tempo tier. This demonstrates the order
change in the algorithm, not a better musical choice. The current development database had no
exact selected-drum profile jobs. An offline measurement of the locally
supplied 355.65-second Radiohead and 556.94-second Tame Impala Stem.fm drum
exports produced a descriptive distance of 0.259 (0 means closer, 1 more
different); both still fall in the previous broad “contrasting” class. Those
exports are not Waveyard-bound receipts and did not enter the app ranker or
any arrangement. This is numerical feature evidence, not an independent
musical judgment, production playback, a 15-pair rerun or parity evidence.

### EXP-064 — distinguish relative vocal presence from whole-performance placement

Two actual incoming-vocal arrangements showed opposite source-relative vocal
prominence changes. A generic arrangement's mapped source-to-mix projection
estimated about +5 dB against its donor's original accompaniment; a native
arrangement's detached placed-role observation measured about -2 dB against
its donor's original accompaniment. The latter accounted for every rendered
sample and reproduced the unobserved output byte-for-byte. These are unlike
source and render geometries, not a controlled native-versus-generic causal
comparison, calibrated listening scores, or a common optimal gain.

Compare actual prepared vocal and summed retained roles on matching mapped
source-active windows, with exact current bank identity, applied role gains
and common-master accounting. A mixed master or isolated fader coefficient
alone cannot identify either contribution; missing prepared-role evidence is
unavailable, not zero. No automatic gain change is justified. Any later
explicit, reversible level audition needs independent source-aligned support.
Likewise, better full-bank reconstruction or additional raw-corroborated
attacks can coexist with a different perceived drum sound; retain separation
accounting, arrangement fit and listening acceptance as distinct outcomes
(EXP-059/062).

At `bae10e6`, the ordinary generic UI explicitly defaults to Full Length.
Its planner retains the complete first vocal source, restarts the backing
from source zero when needed, and schedules only complete vocal repeats
that fit. Explicit passage/other comparison modes and historical
omitted-strategy API plans may crop; they do not establish silent cropping
by the current ordinary UI. Full Length may still choose an inferred
body-section entrance without independent pocket/pre-roll evidence. The
existing fallback warnings and visible rationale disclose the limitation:
a section label, beat snap or complete frame count is not proof of natural
phrasing. Preserve the existing passage contract and saved plans. Future
entrance alternatives must retain the whole performance and independently
support actual retained-role pocket and phrase timing.

Generated checks (run from `scripts/` after the pinned workspace
dependencies are installed):

```sh
./node_modules/.bin/tsx --test \
  ../lib/arena/src/lib/waveyard/studio/native-source-context-observer.test.ts \
  ../lib/arena/src/lib/waveyard/studio/mashup-full-length-mode.test.ts
```

The test-only native observer added at `019a144` verifies exact static
sample accounting, detached observation, bounded geometry and unchanged
normal rendering. These generated checks establish mechanism, not listening
parity, subjective superiority or a universal gain threshold.


### EXP-065 — preserve full donor pre-roll when the measured opening is slightly earlier

Generic Full Length previously abandoned negative pre-roll without cropping,
but the subsequent fallback could stack the complete donor intro after the
retained bed opening. On the frozen 60 s generated diagnostic backing, exact
Bass/Instruments lift over existing Drums indicates an 8 s opening, while
the complete 40 s donor has its sustained vocal onset at 9.5 s. Baseline
source placement at 8 s makes that onset 17.5 s. The corrected ordinary
planner placement at 0 s retains the full vocal and native backing; PCM
markers confirm the avoided eight-second delay.

Admission is narrow: current measured retained-role opening, matching
independent alternating drum accents, compatible pulse grids throughout the
complete source (45 ms correspondence), no earlier qualified pickup,
and a whole donor that fits once without introducing a repeat or backing
restart. Onset must lie within the measured opening context (four observed
pulses and at most two seconds). Existing phrase-pocket placement stays
authoritative. Eight negative controls include missing and conflicting
accents, missing opening, early vocal activity, irregular pulse, late
drift, distant onset and a changed repeat geometry. No benchmark-specific
exception, forced crop, source change, pitch or gain change.

Local baseline regression fails as expected; candidate passes 33 focused
checks (Full Length, role entry, phrase pickup and pocket offset), plus strict
touched-file TypeScript. The generated diagnostic is not a matched full
song, listener preference or evidence for broad musical gain. Real ordinary
HTTP route, held-out comparison and prior archived positive controls remain
separate release evidence.
