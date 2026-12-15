# Research Notes: Reusable Waveyard audio-separation code

**Status:** complete
**Depth:** Quick

## Plan

- **Question:** Which maintained, permissively licensed GitHub code can improve Waveyard's individual stem clarity or live-swap decisions without breaking local/offline use?
- **Scope:** Source-separation inference, model ensembles and audio-quality evaluation. Check model-weight terms and laptop cost separately from code licenses. Exclude cloud-only services and claims based only on repository marketing.
- **Audience:** Waveyard developers and the product owner.
- **Deliverable:** Short source-backed recommendation and a bounded implementation only if fit, license, and runtime are clear.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | Newer stem-separation inference and model families | reviewed | @msst-repo, @scnet-release, @separator |
| 2 | Role-specific bleed and recombination evaluation | reviewed | @fast-bss-eval, @musdb |
| 3 | Local runtime, model-weight terms, and integration cost | reviewed | @signalsmith-repo, @signalsmith-web, @signalsmith-npm, @demucs |

## Coverage Checklist

- [x] What does Waveyard already run for four- and six-stem separation?
- [x] Which actively maintained permissive repositories add a distinct separation method?
- [x] Are code, model weights, and training data permissions separately clear?
- [x] Can candidates run locally/offline with the current ONNX/Python architecture?
- [x] What model/cache, RAM, CPU/GPU cost is documented or measured?
- [x] Does any reusable project improve role-level leakage rather than only full-mix reconstruction?
- [x] Which single candidate has the best evidence-to-cost ratio for a Waveyard trial?

## Findings Log

_[@key] markers reference sources in research/stem-separation-sources.json._

### Separation inference and model families

Waveyard already has a local four-stem MDX recipe (separate target runs) and an
owner-prepared six-stem Demucs route. The maintained
`python-audio-separator` project is MIT and packages MDX/VR/Demucs/RoFormer
inference paths, but it is a wrapper rather than a new model family; its
documented model support does not provide a drop-in SCNet runtime for Waveyard
[@separator].

The MIT-licensed MSST repository includes SCNet and publishes an SCNet XL
checkpoint with a 214,143,287-byte download. The release reports MUSDB18 SDR
9.8286 for a masked SCNet checkpoint; that is a publisher benchmark, not a
Waveyard result [@msst-repo; @scnet-release]. The code license does not by
itself settle checkpoint redistribution, training-data permissions, or local
CPU/RAM cost. The accessible checkpoint/configuration does not provide enough
evidence to treat it as a safe, low-resource replacement. Do not bundle it or
claim better stem quality without provenance checks and a run on the actual
challenge audio.

Demucs remains MIT but its upstream repository is archived, and its documented
runtime is resource-heavy relative to the user's laptop constraints. Waveyard
already has a deep separation path, so another Demucs wrapper would add little
[@demucs].

### Evaluation and role-specific quality

`fast_bss_eval` is an actively maintained MIT implementation of BSS Eval
metrics, including source-to-interference separation measures [@fast-bss-eval].
It is useful when aligned reference stems exist, but it cannot infer role-level
bleed from a full mix alone. The Stem.fm M4A files supplied for this challenge
are full-mix recordings, not separated role references, so they cannot support
a defensible vocals/drums/bass SIR comparison. MUSDB18 is a reference-stem
benchmark, but its dataset terms are separate from the code license and do not
automatically permit redistributing the songs [@musdb].

Waveyard already calculates alignment, SI-SDR, and recombination residual
measures. Adding another metric dependency before obtaining valid references
would produce no new evidence about the user's current stems.

### Runtime, licensing, and project fit

The strongest low-risk *experiment* is Signalsmith Stretch. Its source
repository is MIT-licensed and active; the official WebAudio package exposes a
WASM AudioWorklet with rate/pitch scheduling, incrementally appended buffers,
and old-buffer release [@signalsmith-repo; @signalsmith-web]. The npm package
is small (232,286 unpacked bytes) and MIT, but version 1.3.2 was published in
June 2025, so the current repository and published package must be checked
together before pinning it [@signalsmith-npm].

Signalsmith is not a drop-in replacement for Waveyard's current whole-buffer
WSOLA worker: live swaps also use beat-map time maps, transport seeks,
lifecycle cancellation, and shared session clocks. A worklet experiment could
avoid materializing a fully stretched output buffer and may reduce preparation
delay, but no local browser timing, memory, or listening comparison has been
run. Do not change the default engine yet. If tested, keep it opt-in and compare
identical real stems at the same tempo map, then verify mobile/browser lifecycle
and peak memory before adoption.

**Recommendation:** prioritize a bounded Signalsmith live-stretch A/B prototype
over importing a new separation model. It is the only candidate found with a
clear permissive code license, a small web package, and an API specifically
designed for incremental audio. Keep Waveyard's current engine as default
until real-audio evidence shows an audible and measurable win. Do not bundle
SCNet weights or add SIR reporting until source/weight terms and valid reference
stems are available.

## Conflicts & Open Questions

- The broad web-search endpoint returned HTTP 402; continue with GitHub's public API, upstream READMEs/licenses, package metadata, and papers where available.
- Code, checkpoint, and training-data terms may differ; check each separately before shipping a model.

## Gaps

- The user's actual Windows CPU/GPU performance and installer/cache footprint require measurement on their laptop; repository claims are not enough.
- Signalsmith's real browser audio quality and peak-memory behavior remain unmeasured; this report does not claim it improves Waveyard.
