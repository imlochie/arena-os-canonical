# Research Notes: Reusable Waveyard audio-separation code

**Status:** researching
**Depth:** Quick

## Plan

- **Question:** Which maintained, permissively licensed GitHub code can improve Waveyard's individual stem clarity or live-swap decisions without breaking local/offline use?
- **Scope:** Source-separation inference, model ensembles and audio-quality evaluation. Check model-weight terms and laptop cost separately from code licenses. Exclude cloud-only services and claims based only on repository marketing.
- **Audience:** Waveyard developers and the product owner.
- **Deliverable:** Short source-backed recommendation and a bounded implementation only if fit, license, and runtime are clear.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | Newer stem-separation inference and model families | pending | -- |
| 2 | Role-specific bleed and recombination evaluation | pending | -- |
| 3 | Local runtime, model-weight terms, and integration cost | pending | -- |

## Coverage Checklist

- [ ] What does Waveyard already run for four- and six-stem separation?
- [ ] Which actively maintained permissive repositories add a distinct separation method?
- [ ] Are code, model weights, and training data permissions separately clear?
- [ ] Can candidates run locally/offline with the current ONNX/Python architecture?
- [ ] What model/cache, RAM, CPU/GPU cost is documented or measured?
- [ ] Does any reusable project improve role-level leakage rather than only full-mix reconstruction?
- [ ] Which single candidate has the best evidence-to-cost ratio for a Waveyard trial?

## Findings Log

_[@key] markers reference sources in research/stem-separation-sources.json._

### Separation inference and model families

Pending source review.

### Evaluation and role-specific quality

Pending source review.

### Runtime, licensing, and project fit

Pending source review.

## Conflicts & Open Questions

- The broad web-search endpoint returned HTTP 402; continue with GitHub's public API, upstream READMEs/licenses, package metadata, and papers where available.
- Code, weights, and training-data terms may differ; no model is suitable until all three are checked.

## Gaps

- Local Windows CPU/GPU performance and installer/cache footprint require measurement on the target laptop; repository claims are not enough.
