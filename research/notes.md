# Research Notes: Waveyard vocal understanding and mashup decisions

**Status:** complete
**Depth:** Standard

## Plan

- **Question:** Which maintained open-source analysis and evaluation approaches could improve Waveyard’s full-song vocal section, phrase timing, and evidence-backed placement without breaking its local/private architecture?
- **Scope:** Vocal transcription/alignment, musical structure, vocal-to-bed fit, local execution, and evaluation. Exclude copying product code, relying on cloud-only APIs, or claiming quality from feature metrics alone.
- **Audience:** Arena OS developers and the product owner.
- **Deliverable:** Source-cited research with repository fit, architectural recommendation, risks, and one evidence-gated next implementation step.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | Local timestamped transcription and phrase alignment | reviewed | SOFA, turbo-lyrics, Qwen, whisper.cpp |
| 2 | Whole-song musical structure and repeated-section detection | reviewed | SongFormer, All-In-One, CBM, MSAF |
| 3 | Vocal melody, harmony, beat and cross-stem fit | reviewed | COCOLA, AutoMashup, Beat This |
| 4 | Local model/runtime practicality and licensing | reviewed with limitations | upstream code/weight terms checked; hardware not measured |
| 5 | Evaluation methods and real-mix acceptance | reviewed | SALAMI, MUSDB word alignment, mix evaluation study |

## Coverage Checklist

- [x] Local timestamps: SOFA for known text; ASR-plus-alignment candidates; word versus segment timing must stay explicit. [@sofa] [@turbo-lyrics] [@qwen-model]
- [x] Variable-length structure: trained whole-song models plus CBM/MSAF baselines. [@songformer] [@allinone] [@cbm] [@msaf]
- [x] Fit: compare role-specific transformed passages; learned coherence is only a candidate ranking signal. [@cocola] [@automashup]
- [x] Local execution and licensing: upstream options identified; measured laptop feasibility and complete permission checks moved to Limitations. [@beat-this] [@whisper-cpp] [@allinone-infer]
- [x] Provenance/privacy/manual correction: proposed separate source-bound evidence layers; never turn a correction into an automatic prediction.
- [x] Evaluation: independent reference tasks plus blinded rendered listening, not feature scores alone. [@salami] [@musdb-alignment] [@mix-evaluation]
- [x] Repository fit: reuse existing transcript, acoustic evidence, private manual editor and placement/transform pipeline; transcript evidence currently stops at display.

## Findings Log

_[@key] markers reference sources in research/sources.json; they become numbered citations in the final report._

### Local timestamped transcription and phrase alignment

- Recognition and forced alignment are distinct. Trusted text permits a separate alignment path. [@sofa] [@turbo-lyrics]
- Qwen is an additional singing-capable candidate, not a verified Waveyard winner. Its aligner documents a five-minute limit. [@qwen-model]

### Whole-song musical structure and repeated-section detection

- Trainable semantic models differ from energy/recurrence heuristics; compare SongFormer and All-In-One capabilities with variable-length CBM baselines. [@songformer] [@allinone] [@cbm]
- All-In-One inference packaging lists non-commercial structure checkpoint terms despite MIT code. [@allinone-infer]

### Vocal melody, harmony, beat and cross-stem fit

- COCOLA provides learned stem coherence; five-second windows do not establish complete phrase suitability. [@cocola]
- AutoMashup is a directly relevant architecture precedent, not independent evidence of Waveyard quality. [@automashup]

### Local model/runtime practicality and licensing

- Beat This states MIT code and published weights; model training data caveat remains. [@beat-this]
- Native whisper.cpp should not be equated with the existing slow browser CPU path. [@whisper-cpp]

### Evaluation methods and real-mix acceptance

- SALAMI structure annotations and MUSDB word alignments can support different independent tasks. [@salami] [@musdb-alignment]
- Randomized blind listening remains separate from timing/label metrics. [@mix-evaluation]

## Conflicts & Open Questions

- Existing repo evidence says form labels are weak/unproven; do not turn the owner’s provisional notes into calibrated ground truth.
- A local transcript could improve lyric repetition cues but may add model size/runtime burden and introduces lyric-text privacy/licensing considerations.
- Source-mix harmonic evidence may describe backing that is discarded during a stem swap; verify component-level evidence before using it as a gate.
- Resolved: beat_this explicitly licenses code and weights under MIT; do not generalize this to other models.
- Resolved: COCOLA example tensor shape indicates 16 kHz, not the README's erroneous "16000 kHz" prose.
- Unresolved: model-weight and feature-backbone permissions for SongFormer; no distribution recommendation until checked.
- Single-source project performance claims excluded from comparative conclusions.

## Gaps

- Independent review authorization and adjudicated full-song section/phrase annotations are not available in the repository; treat accuracy claims as blocked until supplied.
- Human listening acceptance for current rendered mashups remains separate from analysis benchmark results.
- Limitations: actual CPU/GPU memory, installer size, runtime speed and offline behavior were not measured.
- Limitations: exact checkpoint permission chains, dependency compatibility and exhaustive repository health checks remain unverified.
- Limitations: three independent sources do not corroborate individual model quality; no quality superiority asserted.
