Source: https://github.com/openmirlab/all-in-one-infer
Title: GitHub - openmirlab/all-in-one-infer: An enhanced version of All-In-One with integrated source separation and modern PyTorch compatibility · GitHub
Fetched: 2026-12-05T22:06:51.521Z

[Skip to content](https://github.com/openmirlab/all-in-one-infer#start-of-content)

You signed in with another tab or window. [Reload](https://github.com/openmirlab/all-in-one-infer) to refresh your session.You signed out in another tab or window. [Reload](https://github.com/openmirlab/all-in-one-infer) to refresh your session.You switched accounts on another tab or window. [Reload](https://github.com/openmirlab/all-in-one-infer) to refresh your session.Dismiss alert

{{ message }}

main

[**1** Branch](https://github.com/openmirlab/all-in-one-infer/branches) [**8** Tags](https://github.com/openmirlab/all-in-one-infer/tags)

[Go to Branches page](https://github.com/openmirlab/all-in-one-infer/branches)[Go to Tags page](https://github.com/openmirlab/all-in-one-infer/tags)

Go to file

Code

Open more actions menu

## Latest commit

[![ChenPaulYu](https://avatars.githubusercontent.com/u/22783007?v=4&size=40)](https://github.com/ChenPaulYu)[ChenPaulYu](https://github.com/openmirlab/all-in-one-infer/commits?author=ChenPaulYu)

[Use published Demucs dependency](https://github.com/openmirlab/all-in-one-infer/commit/c83bc00800fe5e6edf568ace427fd35587d7d567)

success

3 weeks agoNov 14, 2026

[c83bc00](https://github.com/openmirlab/all-in-one-infer/commit/c83bc00800fe5e6edf568ace427fd35587d7d567) · 3 weeks agoNov 14, 2026

## History

[155 Commits](https://github.com/openmirlab/all-in-one-infer/commits/main/)

Open commit details

[View commit history for this file.](https://github.com/openmirlab/all-in-one-infer/commits/main/) 155 Commits

## Folders and files

| Name | Name | Last commit message | Last commit date |
| --- | --- | --- | --- |
| [.github/workflows](https://github.com/openmirlab/all-in-one-infer/tree/main/.github/workflows "This path skips through empty directories") | [.github/workflows](https://github.com/openmirlab/all-in-one-infer/tree/main/.github/workflows "This path skips through empty directories") | [fix: reproducible Demucs shifts, ModuleList ensemble, drop huggingfac…](https://github.com/openmirlab/all-in-one-infer/commit/1824185fd3a37db2defcb26e94340e2927180790 "fix: reproducible Demucs shifts, ModuleList ensemble, drop huggingface_hub  - stems.py: seed the stdlib random draw behind Demucs' shift trick for each   separation (restoring the caller's random state), so repeated runs of a   file give identical results instead of e.g. bpm 120 vs 122. - Ensemble: keep folds in an nn.ModuleList so .to()/.eval()/.modules()   reach them; compile_model installs compiled wrappers in fold_callables   instead of replacing .models. - loaders.py: remove the never-called hf_hub_download import and the   huggingface_hub dependency; fix the header and threading comment. - CLAUDE.md no longer says the package is published to PyPI; CHANGELOG's   stray \"Unreleased — distribution policy\" block moves into [Unreleased]. - installed_smoke.py approves the rewritten analyze.py, ensemble.py and   loaders.py; new tests/test_ensemble_and_seeding.py; uv.lock regenerated.  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>") | 2 months agoOct 8, 2026 |
| [assets](https://github.com/openmirlab/all-in-one-infer/tree/main/assets "assets") | [assets](https://github.com/openmirlab/all-in-one-infer/tree/main/assets "assets") | [Improve documentation and API](https://github.com/openmirlab/all-in-one-infer/commit/db797d6e3c83e6fa169b3a617b3cd33adf6e794e "Improve documentation and API") | 3 years agoSep 4, 2023 |
| [examples](https://github.com/openmirlab/all-in-one-infer/tree/main/examples "examples") | [examples](https://github.com/openmirlab/all-in-one-infer/tree/main/examples "examples") | [Move ExampleCustomSeparator out of stems.py into examples/](https://github.com/openmirlab/all-in-one-infer/commit/4d1f66ba09d20a37922d8e3e83f1818cdb70f7b3 "Move ExampleCustomSeparator out of stems.py into examples/  ExampleCustomSeparator was demo/placeholder code (creates empty .touch() stem files, not a real separator) sitting inside the production module that defines the real StemProvider interface. Move it verbatim to examples/custom_separator_example.py (a distinct name from the existing examples/custom_separation_example.py, which already covers a working custom-separator walkthrough). No importers of ExampleCustomSeparator existed outside stems.py itself.  Co-Authored-By: Claude Fable 5 <noreply@anthropic.com> Claude-Session: https://claude.ai/code/session_01J1meSbZ1oPTneyYvEYnV4a") | 5 months agoJul 11, 2026 |
| [src/allin1\_infer](https://github.com/openmirlab/all-in-one-infer/tree/main/src/allin1_infer "This path skips through empty directories") | [src/allin1\_infer](https://github.com/openmirlab/all-in-one-infer/tree/main/src/allin1_infer "This path skips through empty directories") | [fix: reproducible Demucs shifts, ModuleList ensemble, drop huggingfac…](https://github.com/openmirlab/all-in-one-infer/commit/1824185fd3a37db2defcb26e94340e2927180790 "fix: reproducible Demucs shifts, ModuleList ensemble, drop huggingface_hub  - stems.py: seed the stdlib random draw behind Demucs' shift trick for each   separation (restoring the caller's random state), so repeated runs of a   file give identical results instead of e.g. bpm 120 vs 122. - Ensemble: keep folds in an nn.ModuleList so .to()/.eval()/.modules()   reach them; compile_model installs compiled wrappers in fold_callables   instead of replacing .models. - loaders.py: remove the never-called hf_hub_download import and the   huggingface_hub dependency; fix the header and threading comment. - CLAUDE.md no longer says the package is published to PyPI; CHANGELOG's   stray \"Unreleased — distribution policy\" block moves into [Unreleased]. - installed_smoke.py approves the rewritten analyze.py, ensemble.py and   loaders.py; new tests/test_ensemble_and_seeding.py; uv.lock regenerated.  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>") | 2 months agoOct 8, 2026 |
| [tests](https://github.com/openmirlab/all-in-one-infer/tree/main/tests "tests") | [tests](https://github.com/openmirlab/all-in-one-infer/tree/main/tests "tests") | [fix(tools): treat only real git checkouts as reference checkouts](https://github.com/openmirlab/all-in-one-infer/commit/3e477dfac24f0b80aa2045e7673705b20010b59f "fix(tools): treat only real git checkouts as reference checkouts  reference_diagnostic.py refused any output below a directory containing a .git entry. Codex's bwrap sandbox keeps recreating an empty /tmp/.git as a read-only mount point, so every pytest tmp_path looked like it was inside a checkout and test_reference_diagnostic failed locally. A directory now counts as a checkout only when .git/HEAD exists or .git is a file (worktree/submodule). The fake reference fixture gains a .git/HEAD, and new tests cover an empty .git above the output and a worktree .git file.  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>") | 2 months agoOct 8, 2026 |
| [tools](https://github.com/openmirlab/all-in-one-infer/tree/main/tools "tools") | [tools](https://github.com/openmirlab/all-in-one-infer/tree/main/tools "tools") | [fix(tools): treat only real git checkouts as reference checkouts](https://github.com/openmirlab/all-in-one-infer/commit/3e477dfac24f0b80aa2045e7673705b20010b59f "fix(tools): treat only real git checkouts as reference checkouts  reference_diagnostic.py refused any output below a directory containing a .git entry. Codex's bwrap sandbox keeps recreating an empty /tmp/.git as a read-only mount point, so every pytest tmp_path looked like it was inside a checkout and test_reference_diagnostic failed locally. A directory now counts as a checkout only when .git/HEAD exists or .git is a file (worktree/submodule). The fake reference fixture gains a .git/HEAD, and new tests cover an empty .git above the output and a worktree .git file.  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>") | 2 months agoOct 8, 2026 |
| [.gitignore](https://github.com/openmirlab/all-in-one-infer/blob/main/.gitignore ".gitignore") | [.gitignore](https://github.com/openmirlab/all-in-one-infer/blob/main/.gitignore ".gitignore") | [chore: stop tracking docs/ (kept local-only by policy)](https://github.com/openmirlab/all-in-one-infer/commit/8cea8039cd616c18c42903bb2ccb7db07210b6d3 "chore: stop tracking docs/ (kept local-only by policy)  docs/ is no longer pushed to GitHub -- files stay on disk, gitignored. No functional code/tests/CI/packaging read docs/ paths (git-grep hits were all prose links/comments); sdist already excluded docs/ by default (no MANIFEST.in entry references it), confirmed via a clean uv build.  Updated README.md links to docs/*.md (they would 404 on GitHub now) to plain local-only references, and pyproject.toml's Changelog URL (was pointing at docs/CHANGELOG.md on GitHub) to the README anchor instead.  Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com> Claude-Session: https://claude.ai/code/session_01SQ7bDhNx1krZFhT8B9ULZ3") | 3 months agoSep 14, 2026 |
| [CHANGELOG.md](https://github.com/openmirlab/all-in-one-infer/blob/main/CHANGELOG.md "CHANGELOG.md") | [CHANGELOG.md](https://github.com/openmirlab/all-in-one-infer/blob/main/CHANGELOG.md "CHANGELOG.md") | [Use published Demucs dependency](https://github.com/openmirlab/all-in-one-infer/commit/c83bc00800fe5e6edf568ace427fd35587d7d567 "Use published Demucs dependency") | 3 weeks agoNov 14, 2026 |
| [CLAUDE.md](https://github.com/openmirlab/all-in-one-infer/blob/main/CLAUDE.md "CLAUDE.md") | [CLAUDE.md](https://github.com/openmirlab/all-in-one-infer/blob/main/CLAUDE.md "CLAUDE.md") | [Use published Demucs dependency](https://github.com/openmirlab/all-in-one-infer/commit/c83bc00800fe5e6edf568ace427fd35587d7d567 "Use published Demucs dependency") | 3 weeks agoNov 14, 2026 |
| [LICENSE](https://github.com/openmirlab/all-in-one-infer/blob/main/LICENSE "LICENSE") | [LICENSE](https://github.com/openmirlab/all-in-one-infer/blob/main/LICENSE "LICENSE") | [Refactor: Use demucs-infer package for source separation](https://github.com/openmirlab/all-in-one-infer/commit/ddcb9941be2b366f05519c76ea8896431d835d38 "Refactor: Use demucs-infer package for source separation  Major refactoring to replace embedded Demucs code with demucs-infer package  Changes: - Remove embedded Demucs source separation code (~4000 lines) - Add demucs-infer as external dependency from GitHub - Update installation instructions for demucs-infer - Update pyproject.toml to use demucs-infer from GitHub - Update documentation to reference demucs-infer package - Simplify dependency management and maintenance  Benefits: - Cleaner codebase (6299 deletions, 216 insertions) - Easier maintenance (separation concerns properly split) - Better attribution to original Demucs research - PyTorch 2.x compatibility maintained via demucs-infer - All functionality preserved with external package  Dependencies: - demucs-infer: https://github.com/ChenPaulYu/demucs-infer  🤖 Generated with [Claude Code](https://claude.com/claude-code)  Co-Authored-By: Claude <noreply@anthropic.com>") | last yearOct 2, 2025 |
| [MANIFEST.in](https://github.com/openmirlab/all-in-one-infer/blob/main/MANIFEST.in "MANIFEST.in") | [MANIFEST.in](https://github.com/openmirlab/all-in-one-infer/blob/main/MANIFEST.in "MANIFEST.in") | [docs: restore the public changelog](https://github.com/openmirlab/all-in-one-infer/commit/e1f989821fe3111e9105a07fe77fbf1035ec803a "docs: restore the public changelog") | 3 months agoSep 14, 2026 |
| [NOTICE](https://github.com/openmirlab/all-in-one-infer/blob/main/NOTICE "NOTICE") | [NOTICE](https://github.com/openmirlab/all-in-one-infer/blob/main/NOTICE "NOTICE") | [chore: clear remaining NATTEN and original-madmom leftovers](https://github.com/openmirlab/all-in-one-infer/commit/5c3e40def07c17d7b7873088ce93801450017b02 "chore: clear remaining NATTEN and original-madmom leftovers  - dinat.py: rename the attention callables to na_qk/na_av (the class   annotation still said na1d_qk/nattendav) and drop commented-out NATTEN   calls. Plain attributes, not module state, so checkpoints are unaffected. - Rename the golden fixture to neighborhood_attention_golden.pt; its   NATTEN 0.17.5 provenance stays documented in the test and CLAUDE.md. - NOTICE: list NATTEN as a reference implementation rather than a   dependency; add demucs-infer and madmom-infer (BSD-2-Clause, fork of   CPJKU madmom); drop links to local-only docs/. - install.sh: install from GitHub source; drop the PyPI install and the   separate CPJKU madmom step (madmom-infer is a declared dependency).  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>") | 2 months agoOct 8, 2026 |
| [README.md](https://github.com/openmirlab/all-in-one-infer/blob/main/README.md "README.md") | [README.md](https://github.com/openmirlab/all-in-one-infer/blob/main/README.md "README.md") | [Use published Demucs dependency](https://github.com/openmirlab/all-in-one-infer/commit/c83bc00800fe5e6edf568ace427fd35587d7d567 "Use published Demucs dependency") | 3 weeks agoNov 14, 2026 |
| [install.sh](https://github.com/openmirlab/all-in-one-infer/blob/main/install.sh "install.sh") | [install.sh](https://github.com/openmirlab/all-in-one-infer/blob/main/install.sh "install.sh") | [chore: clear remaining NATTEN and original-madmom leftovers](https://github.com/openmirlab/all-in-one-infer/commit/5c3e40def07c17d7b7873088ce93801450017b02 "chore: clear remaining NATTEN and original-madmom leftovers  - dinat.py: rename the attention callables to na_qk/na_av (the class   annotation still said na1d_qk/nattendav) and drop commented-out NATTEN   calls. Plain attributes, not module state, so checkpoints are unaffected. - Rename the golden fixture to neighborhood_attention_golden.pt; its   NATTEN 0.17.5 provenance stays documented in the test and CLAUDE.md. - NOTICE: list NATTEN as a reference implementation rather than a   dependency; add demucs-infer and madmom-infer (BSD-2-Clause, fork of   CPJKU madmom); drop links to local-only docs/. - install.sh: install from GitHub source; drop the PyPI install and the   separate CPJKU madmom step (madmom-infer is a declared dependency).  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>") | 2 months agoOct 8, 2026 |
| [pyproject.toml](https://github.com/openmirlab/all-in-one-infer/blob/main/pyproject.toml "pyproject.toml") | [pyproject.toml](https://github.com/openmirlab/all-in-one-infer/blob/main/pyproject.toml "pyproject.toml") | [Use published Demucs dependency](https://github.com/openmirlab/all-in-one-infer/commit/c83bc00800fe5e6edf568ace427fd35587d7d567 "Use published Demucs dependency") | 3 weeks agoNov 14, 2026 |
| [uv.lock](https://github.com/openmirlab/all-in-one-infer/blob/main/uv.lock "uv.lock") | [uv.lock](https://github.com/openmirlab/all-in-one-infer/blob/main/uv.lock "uv.lock") | [Use published Demucs dependency](https://github.com/openmirlab/all-in-one-infer/commit/c83bc00800fe5e6edf568ace427fd35587d7d567 "Use published Demucs dependency") | 3 weeks agoNov 14, 2026 |
| View all files |

## Repository files navigation

# All-In-One-Infer

[Permalink: All-In-One-Infer](https://github.com/openmirlab/all-in-one-infer#all-in-one-infer)

Music structure analysis that installs with one command on modern PyTorch. Given an audio
file, it predicts **tempo (BPM), beats, downbeats, and functional segments** (intro, verse,
chorus, bridge, outro, …) using the unchanged models and algorithms of
[All-In-One](https://github.com/mir-aidj/all-in-one) by Taejun Kim and Juhan Nam.

[![Visual Demo](https://camo.githubusercontent.com/8a48cc912d4b5ca0efd485f74ab91d429196bd91028e6d65ee977113c39dd979/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f56697375616c2d44656d6f2d384132424532)](https://taejun.kim/music-dissector/)[![arXiv](https://camo.githubusercontent.com/aaef6c40a8dc0fe69af54e6ad6b1e29cfc6c9401dc8593da4cecc583b6fa7b31/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f61725869762d323330372e31363432352d423331423142)](http://arxiv.org/abs/2307.16425/)

## Why this exists

[Permalink: Why this exists](https://github.com/openmirlab/all-in-one-infer#why-this-exists)

The original research code depends on compiled NATTEN and a larger setup. This inference-only
fork repackages it for current PyTorch: a pure-PyTorch neighborhood attention replaces NATTEN,
while source separation and spectrogram/beat decoding come from the sibling packages
[demucs-infer](https://github.com/openmirlab/demucs-infer) and
[madmom-infer](https://github.com/openmirlab/madmom-infer). Results, model names, and the
JSON format match upstream. Formerly published as `all-in-one-fix`; see
[Migrating](https://github.com/openmirlab/all-in-one-infer#migrating).

## Acknowledgments

[Permalink: Acknowledgments](https://github.com/openmirlab/all-in-one-infer#acknowledgments)

- **Original model and research:** [All-In-One](https://github.com/mir-aidj/all-in-one) by [Taejun Kim](https://taejun.kim/) and Juhan Nam (KAIST).
- **Checkpoint host:** the authors' [taejunkim/allinone](https://huggingface.co/taejunkim/allinone) repository on Hugging Face; the structure weights are marked CC-BY-NC-SA-4.0 in this package's checkpoint manifest.
- **Separation and beat decoding:** [Demucs](https://github.com/facebookresearch/demucs) by Alexandre Défossez / Meta AI and [madmom-infer](https://github.com/openmirlab/madmom-infer). This repository contributes packaging and tooling, not the research models.

## Citation

[Permalink: Citation](https://github.com/openmirlab/all-in-one-infer#citation)

Cite the original All-In-One work; cite Demucs when using its source separation path:

```
@inproceedings{taejun2023allinone,
  title={All-In-One Metrical And Functional Structure Analysis With Neighborhood Attentions on Demixed Audio},
  author={Kim, Taejun and Nam, Juhan},
  booktitle={IEEE Workshop on Applications of Signal Processing to Audio and Acoustics (WASPAA)},
  year={2023}
}
@inproceedings{defossez2021hybrid,
  title={Hybrid Spectrogram and Waveform Source Separation},
  author={Défossez, Alexandre},
  booktitle={Proceedings of the ISMIR 2021 Workshop on Music Source Separation},
  year={2021}
}
```

## Features

[Permalink: Features](https://github.com/openmirlab/all-in-one-infer#features)

- Predict tempo, beats, downbeats, and functional segments from a song or supplied stems.
- Reusable `AllInOneSession`, one-shot `analyze()`, CLI JSON, visualization, and sonification.
- Verified pretrained checkpoints and pure-PyTorch neighborhood attention.

## Scope

[Permalink: Scope](https://github.com/openmirlab/all-in-one-infer#scope)

Inference on the pretrained `harmonix-*` models, stem handling around it, visualization,
sonification, and research outputs. Permanently out of scope:

- **Training.** Use upstream [mir-aidj/all-in-one](https://github.com/mir-aidj/all-in-one).
- **Reimplementing the sibling packages.** Separation stays in demucs-infer and
spectrogram/beat decoding in madmom-infer.
- **NATTEN.** Its releases that provide the API these checkpoints need build only against
torch < 2.8. The pure-PyTorch replacement reproduces NATTEN 0.17.5's output on recorded
fixtures and is the only backend.

## Install

[Permalink: Install](https://github.com/openmirlab/all-in-one-infer#install)

Install from GitHub; new versions are no longer published to PyPI.

```
pip install "all-in-one-infer @ git+https://github.com/openmirlab/all-in-one-infer.git"
# or
uv add "all-in-one-infer @ git+https://github.com/openmirlab/all-in-one-infer.git"
```

- **Requirements:** Python 3.9+, PyTorch 2.0+ (no upper bound), Linux/macOS/Windows.
demucs-infer installs from PyPI 4.4.0 or newer; madmom-infer currently installs
from a pinned Git revision until its required 0.3.0 behavior is published.
- **GPU:** install a CUDA build of PyTorch first, e.g.
`pip install torch --index-url https://download.pytorch.org/whl/cu121`.
- **MP3 and other non-WAV/FLAC input** needs the `ffmpeg`/`ffprobe` executables on your
`PATH` (`sudo apt install ffmpeg` or `brew install ffmpeg`); see [MP3 input](https://github.com/openmirlab/all-in-one-infer#mp3-input).
- **Check the install:**`all-in-one-infer --help`.

## Quick Start

[Permalink: Quick Start](https://github.com/openmirlab/all-in-one-infer#quick-start)

```
all-in-one-infer song1.wav song2.mp3        # writes ./struct/song1.json, ./struct/song2.json
```

```
import allin1_infer

result = allin1_infer.analyze('song.wav')    # returns results; writes nothing unless out_dir=
print(result.bpm, result.beats[:4], result.segments[0])
```

Both run the same pipeline: source separation (HTDemucs) → spectrograms → the Harmonix
structure model → postprocessing. A result looks like:

```
AnalysisResult(
  path='/path/to/song.wav',
  bpm=100,
  beats=[0.33, 0.75, 1.14, ...],
  downbeats=[0.33, 1.94, 3.53, ...],
  beat_positions=[1, 2, 3, 4, 1, 2, 3, 4, 1, ...],
  segments=[Segment(start=0.0, end=0.33, label='start'),\
            Segment(start=0.33, end=13.13, label='intro'),\
            Segment(start=13.13, end=37.53, label='chorus'), ...],
)
```

The CLI's JSON files contain the same fields; load one back with
`allin1_infer.load_result('./struct/song.json')`.

## Python API

[Permalink: Python API](https://github.com/openmirlab/all-in-one-infer#python-api)

### `analyze()`

[Permalink: analyze()](https://github.com/openmirlab/all-in-one-infer#analyze)

```
results = allin1_infer.analyze(['song1.wav', 'song2.mp3'], out_dir='./struct')
```

A single path returns one `AnalysisResult`; a list returns a list. Main parameters:

| Parameter | Default | Meaning |
| --- | --- | --- |
| `out_dir` | `None` | Save JSON results here; existing results are reused unless `overwrite=True` |
| `model` | `'harmonix-all'` | See [Models](https://github.com/openmirlab/all-in-one-infer#models) |
| `device` | CUDA if available, else CPU | Also accepts `'auto'`, `'cpu'`, `'cuda'`, `'cuda:N'`; `'mps'` is rejected |
| `visualize`, `sonify` | `False` | `True` saves to `./viz` / `./sonif`, or pass a directory |
| `include_activations`, `include_embeddings` | `False` | Add raw model outputs; see [Research outputs](https://github.com/openmirlab/all-in-one-infer#research-outputs) |
| `keep_byproducts`, `demix_dir`, `spec_dir` | `False`, `./demix`, `./spec` | Keep separated stems and spectrograms |
| `stem_provider`, `stems_dict`, `stems_input`, `skip_separation` | — | Supply your own stems; see [Using your own stems](https://github.com/openmirlab/all-in-one-infer#using-your-own-stems) |
| `compile_model` | `False` | Experimental `torch.compile`: ~57 s one-time cost, ~38% faster forward afterwards |
| `demucs_overlap`, `demucs_fp16` | `0.25`, `False` | Experimental; changing them can shift segment boundaries |

`analyze()` loads models on every call. To process many tracks in one process, use a session.

### `AllInOneSession`

[Permalink: AllInOneSession](https://github.com/openmirlab/all-in-one-infer#allinonesession)

A session keeps the Harmonix model and one HTDemucs separator loaded between calls. The
separator loads on the first mixed-audio call; direct stems input never loads it.

```
from allin1_infer import AllInOneSession

with AllInOneSession(model='harmonix-all', device='cuda') as session:   # load() on enter
    for path in ['song1.wav', 'song2.wav']:
        result = session.infer(path)                                   # same options as analyze()
    print(session.status, session.cache_info())
```

`infer()` requires a loaded session. `release()` frees the models and allows a later
`load()`; `close()` is final. `checkpoint_config` / `checkpoint_overrides` replace the
package's checkpoint URLs (`config/checkpoints.toml`).

### Visualization and sonification

[Permalink: Visualization and sonification](https://github.com/openmirlab/all-in-one-infer#visualization-and-sonification)

```
fig = allin1_infer.visualize(result)          # matplotlib Figure (list in, list out)
y, sr = allin1_infer.sonify(result)           # audio with clicks on beats/downbeats and boundary cues
```

Both accept `out_dir=` to save files. From the CLI, `-v` writes PDFs to `./viz` and `-s`
writes `.sonif.wav` files to `./sonif`.

[![Visualization](https://github.com/openmirlab/all-in-one-infer/raw/main/assets/viz.png)](https://github.com/openmirlab/all-in-one-infer/blob/main/assets/viz.png)

Try it online at the [Hugging Face Space](https://huggingface.co/spaces/taejunkim/all-in-one).

## Using your own stems

[Permalink: Using your own stems](https://github.com/openmirlab/all-in-one-infer#using-your-own-stems)

The model analyzes four stems (bass, drums, other, vocals). By default HTDemucs produces them;
you can supply them instead.

```
from allin1_infer import (analyze, StemsInput, create_stems_input_from_directory,
                          PrecomputedStemProvider, CustomSeparatorProvider)

# Stems already on disk: skip separation entirely (Demucs is never loaded)
analyze(stems_input=StemsInput(bass='b.wav', drums='d.wav', other='o.wav',
                               vocals='v.wav', identifier='my_song'))
analyze(stems_input=[create_stems_input_from_directory('song1_stems/'),\
                     create_stems_input_from_directory('song2_stems/')])

# Map each mix to a directory of precomputed stems (any separation tool)
analyze(['song1.wav'], stem_provider=PrecomputedStemProvider({'song1.wav': '/stems/song1/'}))

# Your own separator: an object whose separate(audio_path, output_dir, device) writes
# bass/drums/other/vocals.wav and returns that directory
analyze(['song.wav'], stem_provider=CustomSeparatorProvider(my_separator))
```

The CLI offers the same modes:

```
all-in-one-infer --stems-from-dir ./my_stems --stems-id my_song        # {bass,drums,other,vocals}.wav
all-in-one-infer --stems-from-dir ./stems --stems-pattern "track_{stem}.wav"
all-in-one-infer --stems-bass b.wav --stems-drums d.wav --stems-other o.wav --stems-vocals v.wav
all-in-one-infer song1.wav song2.wav --stems-dict stems_mapping.json   # {"song1.wav": "/stems/song1/", ...}
all-in-one-infer song.wav --skip-separation --demix-dir ./existing_stems
```

## CLI

[Permalink: CLI](https://github.com/openmirlab/all-in-one-infer#cli)

`all-in-one-infer -h` lists every option. The most used:

| Option | Meaning |
| --- | --- |
| `-o, --out-dir` | Results directory (default `./struct`) |
| `-m, --model`, `-d, --device` | Model name and device |
| `-v`, `-s` | Save visualizations / sonifications |
| `-a, --activ`, `-e, --embed` | Save raw activations / embeddings |
| `-k, --keep-byproducts` | Keep separated stems (`./demix`) and spectrograms (`./spec`) |
| `--overwrite` | Re-analyze tracks that already have results |
| `--cache-info`, `--clear-cache`, `--clear-cache-dry-run` | Inspect or free the downloaded checkpoints |

## Models

[Permalink: Models](https://github.com/openmirlab/all-in-one-infer#models)

The models are trained on the [Harmonix Set](https://github.com/urinieto/harmonixset) with
8-fold cross-validation ( [paper](http://arxiv.org/abs/2307.16425)).

- `harmonix-all` (default): averages the 8 fold models.
- `harmonix-fold0` … `harmonix-fold7`: a single fold model, faster.

Checkpoints download on first use from the authors' Hugging Face repository
( [taejunkim/allinone](https://huggingface.co/taejunkim/allinone)), are SHA-256 verified, and
are cached in torch hub's `checkpoints` directory (by default
`~/.cache/torch/hub/checkpoints/`) next to the Demucs weights. Inspect or clear that cache with
`--cache-info` / `--clear-cache`, or `allin1_infer.print_cache_info()`,
`get_cache_size()`, `list_cached_models()` and `clear_model_cache(dry_run=True)`.

**Speed:** on an RTX 4090 with an i9-10940X, `harmonix-all` processed 10 songs (33 minutes of
audio) in 73 seconds; the structure model's own forward pass takes under 0.5 s per song on
that GPU, so most of the time goes to source separation.

## Research outputs

[Permalink: Research outputs](https://github.com/openmirlab/all-in-one-infer#research-outputs)

Frame-level outputs before postprocessing, at `result.activation_fps` frames per second
(100 for the released models):

- **Activations** (`--activ` → `<name>.activ.npz`, or `include_activations=True`): `beat`,
`downbeat`, and `segment` sigmoid outputs of shape `[time]`, and the `label` softmax of
shape `[10, time]` over `allin1_infer.HARMONIX_LABELS`
(`start, end, intro, outro, break, bridge, inst, solo, verse, chorus`).
- **Embeddings** (`--embed` → `<name>.embed.npy`, or `include_embeddings=True`): shape
`[stems=4, time, 24]` with stems ordered bass, drums, other, vocals; `harmonix-all` stacks
the 8 models as a trailing dimension.

## MP3 input

[Permalink: MP3 input](https://github.com/openmirlab/all-in-one-infer#mp3-input)

WAV and FLAC are read with `soundfile`. Every other format is decoded by FFmpeg, and loading
fails with a clear error when `ffmpeg`/`ffprobe` are not on `PATH`; no other decoder is
substituted. Different MP3 decoders can shift audio by 20–40 ms, which matters for beat
tracking (the usual tolerance is 70 ms), so for datasets convert to WAV once and analyze the
WAV files:

```
ffmpeg -i song.mp3 song.wav
```

## Migrating

[Permalink: Migrating](https://github.com/openmirlab/all-in-one-infer#migrating)

|  | Import | CLI |
| --- | --- | --- |
| Upstream All-In-One | `from allin1 import analyze` | `allin1` |
| all-in-one-fix (before 3.0.0) | `from allin1fix import analyze` | `allin1fix` |
| **all-in-one-infer** | `from allin1_infer import analyze` | `all-in-one-infer` |

Function signatures, model names, result fields, and the JSON format are unchanged. The
package needs neither NATTEN nor the old `demucs` package.

## What this project will NEVER bundle

[Permalink: What this project will NEVER bundle](https://github.com/openmirlab/all-in-one-infer#what-this-project-will-never-bundle)

The package never ships pretrained checkpoint bytes, training pipelines, or the compiled
NATTEN extension. The original checkpoints are downloaded unmodified from their author host;
the [checkpoint manifest](https://github.com/openmirlab/all-in-one-infer/blob/main/src/allin1_infer/config/checkpoints.toml) records their provenance
and separate CC-BY-NC-SA-4.0 license. Demucs weights and their terms belong to demucs-infer.

## Development

[Permalink: Development](https://github.com/openmirlab/all-in-one-infer#development)

```
git clone https://github.com/openmirlab/all-in-one-infer.git && cd all-in-one-infer
pip install -e ".[dev]"
pytest tests/ -v                     # offline contracts and golden fixtures, no downloads
pytest tests/ -v -m integration --run-integration --integration-audio /path/to/music.wav
```

CI runs the offline suite on Python 3.9–3.12 with CPU PyTorch and without TorchAudio, then
builds a wheel and checks the installed package. [CLAUDE.md](https://github.com/openmirlab/all-in-one-infer/blob/main/CLAUDE.md) holds the
conventions and verification commands; [tools/README.md](https://github.com/openmirlab/all-in-one-infer/blob/main/tools/README.md) covers
installed-wheel and upstream-comparison checks; [CHANGELOG.md](https://github.com/openmirlab/all-in-one-infer/blob/main/CHANGELOG.md) holds the
history.

## License

[Permalink: License](https://github.com/openmirlab/all-in-one-infer#license)

Package code is MIT, like All-In-One and Demucs. Checkpoint weights have separate
CC-BY-NC-SA-4.0 terms; see the [manifest](https://github.com/openmirlab/all-in-one-infer/blob/main/src/allin1_infer/config/checkpoints.toml),
[LICENSE](https://github.com/openmirlab/all-in-one-infer/blob/main/LICENSE), and [NOTICE](https://github.com/openmirlab/all-in-one-infer/blob/main/NOTICE).

## Support

[Permalink: Support](https://github.com/openmirlab/all-in-one-infer#support)

Report package bugs at [GitHub Issues](https://github.com/openmirlab/all-in-one-infer/issues).
Research and model questions belong with [the original All-In-One project](https://github.com/mir-aidj/all-in-one).

## About

An enhanced version of All-In-One with integrated source separation and modern PyTorch compatibility

### Resources

[Readme](https://github.com/openmirlab/all-in-one-infer#readme-ov-file)

[License](https://github.com/openmirlab/all-in-one-infer#License-1-ov-file)

[Activity](https://github.com/openmirlab/all-in-one-infer/activity)

[Custom properties](https://github.com/openmirlab/all-in-one-infer/custom-properties)

### Stars

**33** stars

### Watchers

**0** watching

### Forks

[**2** forks](https://github.com/openmirlab/all-in-one-infer/forks)

[Report repository](https://github.com/contact/report-content?content_url=https%3A%2F%2Fgithub.com%2Fopenmirlab%2Fall-in-one-infer&report=openmirlab+%28user%29)

## [Releases](https://github.com/openmirlab/all-in-one-infer/releases) 8 (8)

[3.1.0 — pure pip install: madmom replaced by madmom-inferLatest\\
\\
5 months agoJul 12, 2026](https://github.com/openmirlab/all-in-one-infer/releases/tag/v3.1.0)

[\+ 7 releases](https://github.com/openmirlab/all-in-one-infer/releases)

## [Contributors](https://github.com/openmirlab/all-in-one-infer/graphs/contributors) 4 (4)

- [![@ChenPaulYu](https://avatars.githubusercontent.com/u/22783007?s=64&v=4)](https://github.com/ChenPaulYu) [**ChenPaulYu** Bo-Yu Chen](https://github.com/ChenPaulYu)
- [![@claude](https://avatars.githubusercontent.com/u/81847?s=64&v=4)](https://github.com/claude) [**claude** Claude](https://github.com/claude)
- [![@tae-jun](https://avatars.githubusercontent.com/u/8201019?s=64&v=4)](https://github.com/tae-jun) [**tae-jun** Taejun Kim](https://github.com/tae-jun)
- [![@vpavlenko](https://avatars.githubusercontent.com/u/1491908?s=64&v=4)](https://github.com/vpavlenko) [**vpavlenko** Vitaly Pavlenko](https://github.com/vpavlenko)

## Languages

- [Python99.6%](https://github.com/openmirlab/all-in-one-infer/search?l=python)
- [Shell0.4%](https://github.com/openmirlab/all-in-one-infer/search?l=shell)

You can’t perform that action at this time.