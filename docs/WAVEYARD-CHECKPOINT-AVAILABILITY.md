# Separation checkpoint availability — what is missing and why

This is the exact answer to "the checkpoints are not here": which files are
required, what they must hash to, every host known to carry them, and
which of those hosts this environment can actually reach.

**Status: the weights cannot be obtained from this environment.** Everything
below was checked against live endpoints, not assumed.

## What the production engine requires

### Standard (in-process MDX-Net, `lib/arena/src/lib/waveyard/separation/mdx.ts`)

| model id | file | size | SHA-256 |
|---|---|---|---|
| `kim_vocal_2` | `Kim_Vocal_2.onnx` | 66 800 000 | `ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b` |
| `kuielab_b_drums` | `kuielab_b_drums.onnx` | 21 900 000 | `a6fecee758059b33ed99f6dabba297439b3e7cacfac4b1097bd324aff8052208` |
| `kuielab_b_bass` | `kuielab_b_bass.onnx` | 29 700 000 | `b4b7080fe501d0bece62076c5d4eda4d6590c5207ed78ec84a57bac0740a061d` |
| `kuielab_b_other` | `kuielab_b_other.onnx` | 29 700 000 | `b0d0b63950ac332333fea2d58f68c92fd3ab0aae071398c2a8beeae1ad15b655` |

The pinned source URL for all four is
`https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/<file>`.

### Deep (Demucs `htdemucs_6s`, `lib/arena/src/lib/waveyard/separation/deep.ts`)

| what | value |
|---|---|
| checkpoint file | `5c90dfd2-34c22ccb.th` |
| signature | `5c90dfd2` (Demucs' bag signature for the family) |
| checksum | `34c22ccb` (verified by Demucs on load) |
| full SHA-256 | `34c22ccb381c6f9fdbf324f04e1e2fe21aaaf293f5ded163a162697ff9a02ddd` |
| published at | `https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/5c90dfd2-34c22ccb.th` |
| local path expected | `<WAVEYARD_MODELS_DIR>/5c90dfd2-34c22ccb.th` |

The deep pass additionally needs an interpreter with **Demucs and torch**
installed; the probe checks the package metadata and never imports torch.

## Which hosts this environment can reach

Measured, not assumed:

| host | reachable | notes |
|---|---|---|
| `github.com` | yes | API, release and repository metadata |
| `codeload.github.com` | yes | repository tarballs |
| `api.github.com` | yes | blobs, trees, code search |
| `registry.npmjs.org` | yes | packages |
| `pypi.org`, `files.pythonhosted.org` | yes | packages |
| `huggingface.co`, `cdn-lfs.huggingface.co` | **no** | HTTP 000 — the MDX ONNX weights |
| `dl.fbaipublicfiles.com` | **no** | HTTP 000 — the Demucs checkpoint |
| `objects.githubusercontent.com` | **no** | HTTP 000 — Git LFS objects |
| `raw.githubusercontent.com`, `media.githubusercontent.com` | **no** | HTTP 000 |
| `zenodo.org`, `os.unil.cloud.switch.ch` | **no** | HTTP 000 |

## What was recovered, and what was not

**Recovered — the real material.** The three CC0 Holizna tracks and the MTG
Turkish-makam vocal are on disk, hash-verified, in
`generated-artifacts/waveyard-real-audio/` and
`generated-artifacts/real-sources/`. The corpus verifier passes 3/3.

**Recovered — proof that the production pins are authentic.** GitHub code
search found two repositories carrying `Kim_Vocal_2.onnx` as a Git LFS
object:

- `pmgraphics9526-svg/pm-graphics` → `public/audio-models/Kim_Vocal_2.onnx`
- `Ali-Developments/Blur-Shield` → `artifacts/api-server/models/Kim_Vocal_2.onnx`

Both hold the same blob (`89d344b3…`, 66 759 214 bytes) and both hold it as
an LFS **pointer** whose `oid sha256:` line is exactly the production
pin `ce74ef3b…`. The KUIELab models are mirrored the same way in
`hanshounsu/ai618_toplainer` (`mdx/B/mdx-net-submission/onnx_/{bass,drums,other,vocals}.onnx`),
whose pointer oids are exactly the three `kuielab_b_*` pins.

So the checksums in `mdx.ts` are not guesses: they are the hashes of the
files these mirrors actually carry.

**Not recovered — the bytes.** Every one of those mirrors stores the model
through Git LFS, and LFS objects live on `objects.githubusercontent.com`,
which this environment cannot reach. The same is true of the Demucs
checkpoint's home. A search of PyPI and npm for packages that *bundle*
these weights found none (`demucs-onnx` 59 kB, `audio-separator`,
`@audio/neural-separate` 256 kB, `demucs-node` 201 kB, `demucs-web` 31 kB,
`UVR-resources` 96 kB — all code only, all weights fetched at run time).

## What is blocked, precisely

1. **A genuine Standard-vs-Deep comparison.** It needs the four ONNX files
   for Standard and the Demucs checkpoint *plus* torch/Demucs for Deep.
2. **The Deep Bass patch A/B against real banks**
   (`scripts/waveyard-deep-bass-patch-ab.ts`). It needs the `kuielab_b_bass`
   weights for the Standard side and the Demucs family for the Deep side.
   Without either there is no real bank to run it on, and a synthetic stand-in
   would not be the comparison the owner asked for.
3. **`windowChecks` on real stems** (`lib/arena/src/lib/waveyard/separation/quality.ts`).
   The diagnostics need separated stems, which need the weights.

## How to unblock it

Any one of these is enough, and none of them is a code change:

- Open `huggingface.co` (or `cdn-lfs.huggingface.co`) to this environment
  and run the existing provisioning path; the pins in `mdx.ts` will verify
  the download.
- Make `objects.githubusercontent.com` reachable and pull the LFS objects
  from the three mirrors named above; the pointer oids already match the
  production pins, so the pull can be verified before use.
- Copy `5c90dfd2-34c22ccb.th` into `<WAVEYARD_MODELS_DIR>/` by hand, from
  a machine that can reach `dl.fbaipublicfiles.com`, and install
  `demucs` + `torch` for the deep pass.

## What was done instead

With the weights unavailable, the mission moved to the stages that *are*
measurable on real material — the time-stretch, pitch-shift, resampling and
rendering stages — and produced two real fixes on real audio:

- `docs/WAVEYARD-MASHUP-DUCK.md` — the bed ducked under the plan's segment
  window instead of the vocal.
- `docs/WAVEYARD-EXTENSION-FULL-SCALE.md` — the song extension hard-clipped
  the original recording.
