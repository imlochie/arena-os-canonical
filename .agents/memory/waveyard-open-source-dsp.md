---
name: Waveyard open-source DSP adoption
description: Evidence and licensing rules for adopting reusable audio-processing code into Waveyard.
---

Adopt audio-processing code only after an A/B on real Waveyard stems shows a
measurable improvement and focused listening confirms it. Treat source-code,
checkpoint, and training-data permissions as separate questions. Use role-level
separation metrics only with aligned reference stems; full-mix recordings cannot
prove instrumental bleed.

**Why:** The user wants Waveyard to compete with Stem.fm on real musical output,
not on repository claims, synthetic tests, or metrics that do not fit the
available references.

**How to apply:** Before enabling a new separation or stretch backend by
default, verify the license and runtime footprint, compare identical real audio
with the current engine, and keep the existing path available until the evidence
supports switching.
