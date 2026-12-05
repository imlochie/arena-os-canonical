# Research Notes: Waveyard vocal understanding and mashup decisions

**Status:** researching
**Depth:** Standard

## Plan

- **Question:** Which maintained open-source analysis and evaluation approaches could improve Waveyard’s full-song vocal section, phrase timing, and evidence-backed placement without breaking its local/private architecture?
- **Scope:** Vocal transcription/alignment, musical structure, vocal-to-bed fit, local execution, and evaluation. Exclude copying product code, relying on cloud-only APIs, or claiming quality from feature metrics alone.
- **Audience:** Arena OS developers and the product owner.
- **Deliverable:** Source-cited research with repository fit, architectural recommendation, risks, and one evidence-gated next implementation step.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | Local timestamped transcription and phrase alignment | pending | -- |
| 2 | Whole-song musical structure and repeated-section detection | pending | -- |
| 3 | Vocal melody, harmony, beat and cross-stem fit | pending | -- |
| 4 | Local model/runtime practicality and licensing | pending | -- |
| 5 | Evaluation methods and real-mix acceptance | pending | -- |

## Coverage Checklist

- [ ] Which tools can produce timestamped words or phrase boundaries locally from separated vocals?
- [ ] What analysis methods can detect repeated sections across variable song forms without assuming fixed 8-bar structure?
- [ ] Which measurements help match a vocal passage to a bed without treating onset coincidences as musical compatibility?
- [ ] What can run locally with practical CPU/GPU and memory requirements, and what licenses constrain distribution?
- [ ] How should Waveyard preserve confidence, provenance, privacy, abstention, and manual correction?
- [ ] What evaluation would prove a real improvement on full songs and rendered mixes rather than synthetic feature tests?
- [ ] Which existing Arena/Waveyard primitives should be extended rather than duplicated?

## Findings Log

_[@key] markers reference sources in research/sources.json; they become numbered citations in the final report._

### Local timestamped transcription and phrase alignment

_Not started._

### Whole-song musical structure and repeated-section detection

_Not started._

### Vocal melody, harmony, beat and cross-stem fit

_Not started._

### Local model/runtime practicality and licensing

_Not started._

### Evaluation methods and real-mix acceptance

_Not started._

## Conflicts & Open Questions

- Existing repo evidence says form labels are weak/unproven; do not turn the owner’s provisional notes into calibrated ground truth.
- A local transcript could improve lyric repetition cues but may add model size/runtime burden and introduces lyric-text privacy/licensing considerations.
- Source-mix harmonic evidence may describe backing that is discarded during a stem swap; verify component-level evidence before using it as a gate.

## Gaps

- Independent review authorization and adjudicated full-song section/phrase annotations are not available in the repository; treat accuracy claims as blocked until supplied.
- Human listening acceptance for current rendered mashups remains separate from analysis benchmark results.
