# Waveyard: a practical route to stronger musical understanding

**Research Date:** 6 December 2026, Australia/Brisbane  
**Depth:** Standard  
**Sources Consulted:** 16

## Executive Summary

**Recommendation: stop treating additional rules over short audio windows as the main route to semantic song understanding.** Evaluate a trained whole-song structure model and a separate singing-alignment stage, then connect their source-bound outputs to the same placement decisions that already use rhythm, harmony and vocal activity. This is an architectural recommendation, not a benchmark result.

There are credible open-source candidates for each missing capability. SongFormer and All-In-One explicitly target musical form, rather than merely repeated waveform patterns. SOFA targets alignment of known singing text; turbo-lyrics demonstrates a local recognition-plus-alignment workflow; Qwen3-ASR advertises singing support. None of these project claims establishes quality on Waveyard's recordings. [[1]](https://github.com/ASLP-lab/SongFormer) [[2]](https://github.com/mir-aidj/all-in-one) [[3]](https://github.com/qiuqiao/SOFA) [[4]](https://github.com/LoggeL/turbo-lyrics) [[5]](https://github.com/QwenLM/Qwen3-ASR)

The repository review exposed an immediate integration gap: the existing browser transcript and lyric-recurrence notes are displayed and downloaded, but are not planner inputs. This finding comes from the checked-out code, not the external literature. Connecting unreliable text directly to a score would not solve it: text recognition, acoustic alignment, structural role and placement usefulness need separate validation.

No production engine, audio, database or dependencies were changed during this research. No model was downloaded or run, and no claim of better-sounding output is made.

## Background: what the checked-out code actually does

This audit examined the local transcript component, timing-note and recurrence helpers, musical-form inference, full-track placement search, handoff, and ground-truth protocol.

The transcript uses browser-whisper's tiny timestamped model, bound to source and stem checksums. Its result stays in browser storage and feeds a transcript/timing-note display. The interface blocks transcription without WebGPU because a previously documented CPU attempt was too slow. That observation concerns this browser path; it does not prove that native CPU ASR is impractical.

Current form inference applies recurrence and contextual rules to eight-bar observations. It requires, among other conditions, recurring vocal arrangements and a dynamic lift for chorus hypotheses. Its own documentation acknowledges missed quiet choruses and ambiguous forms. The placement search already compares measured passages and rolling windows; rebuilding that search in a parallel subsystem would duplicate substantial work.

The existing private manual-range editor remains valuable. A person's corrected range should be reusable evidence with explicit provenance, not silently converted into an automatic prediction or an accuracy reference used to tune the same song.

## Key Findings

### 1. Whole-song structural models address a different problem

SongFormer produces timestamped musical-section labels using a trained music-structure model. All-In-One jointly exposes tempo, beats, downbeats and functional segments. They are materially different baselines from a hand-written rule that a repeated energetic passage is probably a chorus. These are upstream capabilities, not an independent head-to-head result. [[1]](https://github.com/ASLP-lab/SongFormer) [[2]](https://github.com/mir-aidj/all-in-one)

An unsupervised alternative remains useful: correlation block-matching segmentation proposes barwise segments with configurable length penalties, while MSAF provides a framework for structural algorithms and evaluation. These can test whether better variable-length segmentation helps even without trusting semantic labels. They do not themselves identify lyric phrases. [[6]](https://transactions.ismir.net/articles/10.5334/tismir.167) [[7]](https://github.com/urinieto/msaf)

| Candidate | What it supplies | Adoption constraint |
|---|---|---|
| SongFormer | Whole-song structure labeling; repository documents local GPU inference | Code states CC-BY-4.0; model weights and MuQ/MusicFM dependencies need separate permission and footprint checks. [[1]](https://github.com/ASLP-lab/SongFormer) |
| All-In-One | Joint beats/downbeats and functional segments | Upstream code is MIT; inference fork explicitly identifies structure checkpoints as CC-BY-NC-SA-4.0. Do not infer commercial permission from code licensing. [[2]](https://github.com/mir-aidj/all-in-one) [[8]](https://github.com/openmirlab/all-in-one-infer) |
| CBM / MSAF | Variable-length structural baseline and comparison framework | Structural recurrence is not semantic form; dependency compatibility and exact implementation terms still require review. [[6]](https://transactions.ismir.net/articles/10.5334/tismir.167) [[7]](https://github.com/urinieto/msaf) |

**Implication:** compare a trained semantic model against an unsupervised structure baseline and the current detector. Do not select a model on its example screenshots, label vocabulary or self-reported speed.

### 2. Recognizing lyrics and locating lyrics are separate tasks

SOFA is a singing-oriented forced aligner: it needs the text to align. turbo-lyrics implements both reference-text alignment and ASR followed by alignment. Qwen3-ASR provides recognition with a separate forced-aligner option; its model documentation describes word/character alignment and a five-minute alignment input limit. A whole-song workflow must respect that limit rather than extrapolating timestamps across chunk seams. [[3]](https://github.com/qiuqiao/SOFA) [[4]](https://github.com/LoggeL/turbo-lyrics) [[9]](https://huggingface.co/Qwen/Qwen3-ASR-0.6B)

whisper.cpp provides a native local deployment route with CPU and acceleration options. It is worth distinguishing from Waveyard's slow browser fallback, but neither native execution nor word timestamps establish accurate singing transcription. [[10]](https://github.com/ggml-org/whisper.cpp)

My recommended representation separates recognized text, aligned word intervals, acoustically supported phrase ranges, and repeated-content groups. Preserve original source-time coordinates and distinguish word-level measurements from coarse segment interpolation. A forced aligner can assign plausible times to incorrect text; agreement among related ASR/alignment systems is not an independent reference.

The likely engineering benefit is stronger phrase boundaries and recurrence evidence, not permission to call every repeated line a chorus. For rap, ad-libs, unvoiced consonants and background vocals, retain the existing activity evidence and human correction path instead of replacing them.

### 3. A compatibility model is a useful comparison, not an audio director

COCOLA learns coherence between stem excerpts. Its example interface uses five-second inputs with 80,000 samples per channel: 16 kHz, despite a unit typo in the README. AutoMashup is a relevant published system combining separation, structure/beat analysis and learned compatibility. This supports benchmarking a learned ranking signal alongside Waveyard's existing features; it does not establish that its ranking generalizes to this product. [[11]](https://github.com/gladia-research-group/cocola) [[12]](https://arxiv.org/html/2508.06516)

Short-window compatibility cannot alone verify a complete vocal sentence, the following silence, a breakdown or a later modulation. My recommendation is to rerank candidate passages only after their actual tempo and pitch transformations, evaluate several windows covering the complete phrase, and keep hard timing/content-preservation constraints outside a learned score.

Beat This supplies another concrete baseline for the underlying beat clock. Its documentation states MIT terms for code and published weights, provides CPU/GPU inference, and warns about inflated evaluation when testing on training material. It is a beat/downbeat tracker—not a phrase or section classifier. [[13]](https://github.com/CPJKU/beat_this)

### 4. Existing reference data can reduce dependence on owner annotation

SALAMI offers music-structure annotations; the MUSDB18 word-alignment release supplies word-level references for 45 English test songs, with model-assisted alignment and manual adjustment. They cover different tasks and neither is a universal benchmark for Waveyard's repertoire. Their audio and annotation permissions must be checked separately before use or redistribution. [[14]](https://ddmal.ca/research/salami/annotation) [[15]](https://zenodo.org/records/15547046)

The Mix Evaluation Dataset provides a precedent for randomized, double-blind comparison of actual mixes. Timing and section scores answer whether evidence extraction improved; listening answers whether the resulting arrangement is preferable. The older study is a methodological reference, not evidence about contemporary tools or a universal acceptance threshold. [[16]](https://www.dafx.de/paper-archive/2017/papers/DAFx17_paper_49.pdf)

## Analysis: the product decision

I used a narrowed Double Diamond approach: identify the actual failure before choosing solutions. The user job is not “receive more analysis.” It is “replace a stem and hear a coherent performance, with control when the first placement is wrong.”

Three observations determine the recommendation. First, whole-song role inference and local phrase timing are distinct problems; one detector should not be stretched into doing both. Second, Waveyard already has a placement and transform pipeline, so new evidence must change that pipeline rather than create another isolated dashboard. Third, external tools offer testable alternatives, not a reason to declare the current product proven.

The proposed design is one source-bound evidence record with independent layers: structural intervals; lyric/phrase timing; beat/downbeat coordinates; activity and pitch; harmonic context; and human corrections. Each layer keeps its producer/version, source and stem identity, temporal resolution and validity. A user label, a model hypothesis and an acoustic measurement must remain distinguishable. Missing evidence is not a vote against compatibility, and two correlated model outputs are not two independent confirmations.

For a vocal swap, the planner should evaluate complete phrases against the currently audible backing, after proposed transformations. For a drum change, rhythmic authority and section-specific drum rests matter. For an instrumental change, retained vocal/bass harmony must be reassessed. These are proposed behavioral requirements, not claims that this research implemented them.

The primary risk is resource cost and reliability, not lack of candidate algorithms. A large GPU model could improve a benchmark while making the user's laptop experience worse. Therefore compare real completion time, peak memory, model/cache size, cancellation and offline behavior before choosing a default.

From a design perspective, the appeal is a useful first mix with editable phrase placement; the adoption barrier is another large installation that produces confident mistakes. The existing manual editor reduces that barrier only if corrections actually affect subsequent placement, remain private and survive reopening. My conviction is **medium**: the architecture has stronger precedents than more ad hoc thresholds, but none of these candidates has yet demonstrated a Waveyard-specific gain.

## Limitations

This was source research and a focused code audit, not inference benchmarking or a listening test. Project documentation is primary evidence of advertised interfaces and stated licenses, not independent performance evidence. Individual tool capabilities often have only one authoritative upstream source; the research does not meet a three-independent-source standard for comparative quality claims, and makes none.

Several methods and evaluation papers predate June 2025. They remain useful baselines but are explicitly not evidence of current model leadership. Repository recency was checked from saved upstream pages; exact releases, open-issue response rates, stars, and reproducible dependency installation were not exhaustively audited. Current laptop RAM/VRAM and CPU-only feasibility remain unmeasured.

No source establishes stem.fm's private implementation. No claim is made that any candidate matches or exceeds it, or that arbitrary song pairs will sound good. Independent owner-track form annotations and blinded acceptance of rendered output remain missing.

## Recommendations

**The next bounded engineering increment should be a real, non-default comparison of whole-song structure and vocal alignment—not another production threshold change.** Start with SongFormer as a semantic-structure candidate, CBM/current inference as baselines, and SOFA or a recognition-plus-alignment path for vocal boundaries. Resolve model/dependency permissions before downloading or integrating a candidate. If SongFormer's dependency terms or footprint fail that check, do not disguise that as an algorithm failure or silently switch to restricted weights.

Use existing authorized audio and pinned stems where appropriate, and independently annotated licensed datasets for baseline accuracy. Keep human references locked before predictions. Measure section boundary and label performance, word/phrase timing, missed/false events, full-song coverage, processing cost and unknown rates separately. Evaluate untouched held-out songs; do not optimize against the owner's two provisional examples.

Only promote evidence that demonstrates an improvement into the existing placement pipeline. Its practical acceptance condition is traceable: the source-bound evidence changes a candidate choice; the rendered audio uses the chosen transformation; save/reopen/export preserve it; and blinded listening finds the result preferable without cutting words, duplicating drums or erasing intentional rests.

COCOLA and Beat This are useful secondary comparisons where ranking or the beat clock proves to be the limiting factor. Do not install all candidates or replace every subsystem at once. Keep manual vocal ranges first-class, but do not require the owner to annotate a research corpus before any engineering comparison can begin.

## Sources

Rendered from `research/sources.json`; evidence copies are retained under `research/sources/`. Tier 1 denotes academic or academic-dataset evidence; Tier 3 denotes project/model documentation. A project is authoritative for what its documentation says, not an independent verifier of its own quality.

1. [SongFormer upstream repository](https://github.com/ASLP-lab/SongFormer) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
2. [All-In-One upstream repository](https://github.com/mir-aidj/all-in-one) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
3. [SOFA singing-oriented forced aligner](https://github.com/qiuqiao/SOFA) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
4. [turbo-lyrics local transcription and alignment](https://github.com/LoggeL/turbo-lyrics) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
5. [Qwen3-ASR upstream repository](https://github.com/QwenLM/Qwen3-ASR) — Published 2026-01-29, Tier 3.
6. [Barwise Music Structure Analysis with Correlation Block-Matching Segmentation](https://transactions.ismir.net/articles/10.5334/tismir.167) — Published not specified; retrieved 5 December 2026 UTC, Tier 1.
7. [Music Structure Analysis Framework](https://github.com/urinieto/msaf) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
8. [All-In-One-Infer packaging and checkpoint terms](https://github.com/openmirlab/all-in-one-infer) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
9. [Qwen3-ASR-0.6B model documentation](https://huggingface.co/Qwen/Qwen3-ASR-0.6B) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
10. [whisper.cpp upstream repository](https://github.com/ggml-org/whisper.cpp) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
11. [COCOLA coherence model repository](https://github.com/gladia-research-group/cocola) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
12. [AutoMashup: Automatic Music Mashups Creation](https://arxiv.org/html/2508.06516) — Published 2025, Tier 1.
13. [Beat This beat and downbeat tracker](https://github.com/CPJKU/beat_this) — Published not specified; retrieved 5 December 2026 UTC, Tier 3.
14. [SALAMI structural annotation data](https://ddmal.ca/research/salami/annotation) — Published not specified; retrieved 5 December 2026 UTC, Tier 1.
15. [Word-Level Lyrics Alignment Annotations for MUSDB18 Test Set](https://zenodo.org/records/15547046) — Published 2025-05-29, Tier 1.
16. [The Mix Evaluation Dataset](https://www.dafx.de/paper-archive/2017/papers/DAFx17_paper_49.pdf) — Published 2017, Tier 1.
