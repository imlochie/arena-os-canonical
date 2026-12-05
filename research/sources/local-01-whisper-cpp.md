Source: https://github.com/ggml-org/whisper.cpp
Title: GitHub - ggml-org/whisper.cpp: Port of OpenAI's Whisper model in C/C++ · GitHub
Fetched: 2026-12-05T22:06:14.294Z

[Skip to content](https://github.com/ggml-org/whisper.cpp#start-of-content)

You signed in with another tab or window. [Reload](https://github.com/ggml-org/whisper.cpp) to refresh your session.You signed out in another tab or window. [Reload](https://github.com/ggml-org/whisper.cpp) to refresh your session.You switched accounts on another tab or window. [Reload](https://github.com/ggml-org/whisper.cpp) to refresh your session.Dismiss alert

{{ message }}

master

[**70** Branches](https://github.com/ggml-org/whisper.cpp/branches) [**97** Tags](https://github.com/ggml-org/whisper.cpp/tags)

[Go to Branches page](https://github.com/ggml-org/whisper.cpp/branches)[Go to Tags page](https://github.com/ggml-org/whisper.cpp/tags)

Go to file

Code

Open more actions menu

## Latest commit

[![danbev](https://avatars.githubusercontent.com/u/432351?v=4&size=40)](https://github.com/danbev)[danbev](https://github.com/ggml-org/whisper.cpp/commits?author=danbev)

[ci : add missing git dep to build-cpu.yml jobs (](https://github.com/ggml-org/whisper.cpp/commit/197887742188b0ca0368e350b6815e57a80e1375) [#4224](https://github.com/ggml-org/whisper.cpp/pull/4224) [)](https://github.com/ggml-org/whisper.cpp/commit/197887742188b0ca0368e350b6815e57a80e1375)

Open commit detailssuccess

5 days agoDec 1, 2026

[1978877](https://github.com/ggml-org/whisper.cpp/commit/197887742188b0ca0368e350b6815e57a80e1375) · 5 days agoDec 1, 2026

## History

[6,092 Commits](https://github.com/ggml-org/whisper.cpp/commits/master/)

Open commit details

[View commit history for this file.](https://github.com/ggml-org/whisper.cpp/commits/master/) 6,092 Commits

## Folders and files

| Name | Name | Last commit message | Last commit date |
| --- | --- | --- | --- |
| [.devops](https://github.com/ggml-org/whisper.cpp/tree/master/.devops ".devops") | [.devops](https://github.com/ggml-org/whisper.cpp/tree/master/.devops ".devops") | [devops : update musa sdk image (](https://github.com/ggml-org/whisper.cpp/commit/21ba6d269a02c14309355cb96822db6058d4cf48 "devops : update musa sdk image (#4123)  * devops : update musa sdk image  This commit updates the MUSA SDK image in the Dockerfile. The new version is 5.2.0, and the image is now pulled from a different registry.  This aligns with the image and version used in llama.cpp and resolves the current CI failure.  Refs: https://github.com/ggml-org/whisper.cpp/actions/runs/39199597541/job/117889618928#step:7:3337  * update libs in main-musa.Dockerfile") [#4123](https://github.com/ggml-org/whisper.cpp/pull/4123) [)](https://github.com/ggml-org/whisper.cpp/commit/21ba6d269a02c14309355cb96822db6058d4cf48 "devops : update musa sdk image (#4123)  * devops : update musa sdk image  This commit updates the MUSA SDK image in the Dockerfile. The new version is 5.2.0, and the image is now pulled from a different registry.  This aligns with the image and version used in llama.cpp and resolves the current CI failure.  Refs: https://github.com/ggml-org/whisper.cpp/actions/runs/39199597541/job/117889618928#step:7:3337  * update libs in main-musa.Dockerfile") | 2 months agoOct 27, 2026 |
| [.github](https://github.com/ggml-org/whisper.cpp/tree/master/.github ".github") | [.github](https://github.com/ggml-org/whisper.cpp/tree/master/.github ".github") | [ci : add missing git dep to build-cpu.yml jobs (](https://github.com/ggml-org/whisper.cpp/commit/197887742188b0ca0368e350b6815e57a80e1375 "ci : add missing git dep to build-cpu.yml jobs (#4224)  This commit adds git dependency to ggml-ci-arm64-cpu-high-perf and ggml-ci-arm64-cpu-high-perf-sve jobs.  Currently the following can be seen in the logs: ```console 2026-11-30T12:48:58.7463638Z ++ git rev-parse --short HEAD 2026-11-30T12:48:58.7463916Z ./ci/run.sh: line 335: git: command not found 2026-11-30T12:48:58.7464193Z + commit= ```") [#4224](https://github.com/ggml-org/whisper.cpp/pull/4224) [)](https://github.com/ggml-org/whisper.cpp/commit/197887742188b0ca0368e350b6815e57a80e1375 "ci : add missing git dep to build-cpu.yml jobs (#4224)  This commit adds git dependency to ggml-ci-arm64-cpu-high-perf and ggml-ci-arm64-cpu-high-perf-sve jobs.  Currently the following can be seen in the logs: ```console 2026-11-30T12:48:58.7463638Z ++ git rev-parse --short HEAD 2026-11-30T12:48:58.7463916Z ./ci/run.sh: line 335: git: command not found 2026-11-30T12:48:58.7464193Z + commit= ```") | 5 days agoDec 1, 2026 |
| [.pi/gg](https://github.com/ggml-org/whisper.cpp/tree/master/.pi/gg "This path skips through empty directories") | [.pi/gg](https://github.com/ggml-org/whisper.cpp/tree/master/.pi/gg "This path skips through empty directories") | [pi : init](https://github.com/ggml-org/whisper.cpp/commit/3680f66fa41c8ae781d75c5847ae87e525b48dd3 "pi : init") | 4 months agoAug 25, 2026 |
| [bindings](https://github.com/ggml-org/whisper.cpp/tree/master/bindings "bindings") | [bindings](https://github.com/ggml-org/whisper.cpp/tree/master/bindings "bindings") | [go : replace -fopenmp with -lgomp in cgo LDFLAGS (](https://github.com/ggml-org/whisper.cpp/commit/95b3b2f855e09404499529228de15734cdeeb6a1 "go : replace -fopenmp with -lgomp in cgo LDFLAGS (#4180)") [#4180](https://github.com/ggml-org/whisper.cpp/pull/4180) [)](https://github.com/ggml-org/whisper.cpp/commit/95b3b2f855e09404499529228de15734cdeeb6a1 "go : replace -fopenmp with -lgomp in cgo LDFLAGS (#4180)") | 2 weeks agoNov 20, 2026 |
| [ci](https://github.com/ggml-org/whisper.cpp/tree/master/ci "ci") | [ci](https://github.com/ggml-org/whisper.cpp/tree/master/ci "ci") | [ci : attempt to fix gpu-vulkan job](https://github.com/ggml-org/whisper.cpp/commit/c807cc4c92d5286a2b0e95f902da37d519d5cd7b "ci : attempt to fix gpu-vulkan job") | last weekNov 26, 2026 |
| [cmake](https://github.com/ggml-org/whisper.cpp/tree/master/cmake "cmake") | [cmake](https://github.com/ggml-org/whisper.cpp/tree/master/cmake "cmake") | [ci : add Windows On ARM support to release job (](https://github.com/ggml-org/whisper.cpp/commit/6fb4cd675c1f4d22c2b3217665a61b01faed34db "ci : add Windows On ARM support to release job (#4048)  * ci : add Windows On ARM support to release job (wip)  This commit adds Windows On Arm (WoA) support to whisper.cpp and the release process.  The underlying support was already in place as this had been synced with ggml, but the missing part was producesing release artifacts which is what this commit does.  * ci : add note about CUDA WoA is a preview edition [no ci]") [#4048](https://github.com/ggml-org/whisper.cpp/pull/4048) [)](https://github.com/ggml-org/whisper.cpp/commit/6fb4cd675c1f4d22c2b3217665a61b01faed34db "ci : add Windows On ARM support to release job (#4048)  * ci : add Windows On ARM support to release job (wip)  This commit adds Windows On Arm (WoA) support to whisper.cpp and the release process.  The underlying support was already in place as this had been synced with ggml, but the missing part was producesing release artifacts which is what this commit does.  * ci : add note about CUDA WoA is a preview edition [no ci]") | 3 months agoSep 10, 2026 |
| [examples](https://github.com/ggml-org/whisper.cpp/tree/master/examples "examples") | [examples](https://github.com/ggml-org/whisper.cpp/tree/master/examples "examples") | [cli : write dtw timings as integers instead of floats to ensure accur…](https://github.com/ggml-org/whisper.cpp/commit/b028db2ee0a4cba654c1699b0f5400d515227365 "cli : write dtw timings as integers instead of floats to ensure accuracy for long audio (#4217)") | 5 days agoNov 30, 2026 |
| [ggml](https://github.com/ggml-org/whisper.cpp/tree/master/ggml "ggml") | [ggml](https://github.com/ggml-org/whisper.cpp/tree/master/ggml "ggml") | [ggml : bump version to 1.1.0 (ggml/1699)](https://github.com/ggml-org/whisper.cpp/commit/1b84ebedd0578c8d92b892a95b37712ec93c3adc "ggml : bump version to 1.1.0 (ggml/1699)  * ggml : bump version to 1.1.0  * authors : update") | last weekNov 26, 2026 |
| [grammars](https://github.com/ggml-org/whisper.cpp/tree/master/grammars "grammars") | [grammars](https://github.com/ggml-org/whisper.cpp/tree/master/grammars "grammars") | [whisper : add grammar-based sampling (](https://github.com/ggml-org/whisper.cpp/commit/3e5c7feeffb86555d63ef592f79ce8365a069174 "whisper : add grammar-based sampling (#1229)  * whisper : add grammar-based sampling  * build : fix after master merge  * command : fix exception when recognizing the command  * whisper : fine-tuning grammar functionality  * command : grammar-related improvements  - option to read grammar from file - add sample grammars for colors and chess moves - fine-tune the performance further  * grammars : add assistant + update comments  * command : enable beam-search, add \"no_timestamps\", add \"context\", add p  * whisper : remove comment  ---------  Co-authored-by: Georgi Gerganov <ggerganov@gmail.com>") [#1229](https://github.com/ggml-org/whisper.cpp/pull/1229) [)](https://github.com/ggml-org/whisper.cpp/commit/3e5c7feeffb86555d63ef592f79ce8365a069174 "whisper : add grammar-based sampling (#1229)  * whisper : add grammar-based sampling  * build : fix after master merge  * command : fix exception when recognizing the command  * whisper : fine-tuning grammar functionality  * command : grammar-related improvements  - option to read grammar from file - add sample grammars for colors and chess moves - fine-tune the performance further  * grammars : add assistant + update comments  * command : enable beam-search, add \"no_timestamps\", add \"context\", add p  * whisper : remove comment  ---------  Co-authored-by: Georgi Gerganov <ggerganov@gmail.com>") | 3 years agoNov 13, 2023 |
| [include](https://github.com/ggml-org/whisper.cpp/tree/master/include "include") | [include](https://github.com/ggml-org/whisper.cpp/tree/master/include "include") | [whisper : name greedy and beam\_search structs (](https://github.com/ggml-org/whisper.cpp/commit/79b11911d9d38c4be2fc7dc8b4efeff3324c090f "whisper : name greedy and beam_search structs (#4203)  * whisper : name greedy and beam_search structs  This commit adds names to these structs so that they are not anonymous.  The motivation for this is that currently if a change to the compilation unit is made the apiabi check might fail as the anonymous types will have been given new names.  For example, adding a typedef or another struct prior to these struct in the compilation unit will trigger abidw to name these structs differently: ```c++         typedef struct {} something; ``` abidw uses a naming pattern `_anon_#` where the number is incremented for each anonymous type.  With the changes in this commit we will avoid this in the future but these struct will now also be part of the public API which they were not previously. This will also require a minor version bump. The benefit will be that these types of false positive apiabi errors will not occur and will hopefully make the release process easier and smoother saving us from having to investigate why the checks are failing.  Refs: https://github.com/ggml-org/whisper.cpp/actions/runs/45202526590/job/137789480167#step:4:339  * update struct names from PR feedback") [#4203](https://github.com/ggml-org/whisper.cpp/pull/4203) [)](https://github.com/ggml-org/whisper.cpp/commit/79b11911d9d38c4be2fc7dc8b4efeff3324c090f "whisper : name greedy and beam_search structs (#4203)  * whisper : name greedy and beam_search structs  This commit adds names to these structs so that they are not anonymous.  The motivation for this is that currently if a change to the compilation unit is made the apiabi check might fail as the anonymous types will have been given new names.  For example, adding a typedef or another struct prior to these struct in the compilation unit will trigger abidw to name these structs differently: ```c++         typedef struct {} something; ``` abidw uses a naming pattern `_anon_#` where the number is incremented for each anonymous type.  With the changes in this commit we will avoid this in the future but these struct will now also be part of the public API which they were not previously. This will also require a minor version bump. The benefit will be that these types of false positive apiabi errors will not occur and will hopefully make the release process easier and smoother saving us from having to investigate why the checks are failing.  Refs: https://github.com/ggml-org/whisper.cpp/actions/runs/45202526590/job/137789480167#step:4:339  * update struct names from PR feedback") | last weekNov 26, 2026 |
| [media](https://github.com/ggml-org/whisper.cpp/tree/master/media "media") | [media](https://github.com/ggml-org/whisper.cpp/tree/master/media "media") | [docs : add AGENTS.md and CONTRIBUTING.md \[no ci\] (](https://github.com/ggml-org/whisper.cpp/commit/ee540bf0be55d2a5176872adfb519e70f4fe0e9a "docs : add AGENTS.md and CONTRIBUTING.md [no ci] (#3826)  * docs : add AGENTS.md and CONTRIBUTING.md [no ci]  This commit add AGENTS.md and CONTRIBUTING.md which are based on the same files in llama.cpp. They have been modified slightly to fit with whisper.cpp.  The motivation for this is to clarify the contribution policy in whisper.cpp so that contributers can have a better understanding of the expectations and requirements for contributing to the project.") [#3826](https://github.com/ggml-org/whisper.cpp/pull/3826) [)](https://github.com/ggml-org/whisper.cpp/commit/ee540bf0be55d2a5176872adfb519e70f4fe0e9a "docs : add AGENTS.md and CONTRIBUTING.md [no ci] (#3826)  * docs : add AGENTS.md and CONTRIBUTING.md [no ci]  This commit add AGENTS.md and CONTRIBUTING.md which are based on the same files in llama.cpp. They have been modified slightly to fit with whisper.cpp.  The motivation for this is to clarify the contribution policy in whisper.cpp so that contributers can have a better understanding of the expectations and requirements for contributing to the project.") | 7 months agoMay 27, 2026 |
| [models](https://github.com/ggml-org/whisper.cpp/tree/master/models "models") | [models](https://github.com/ggml-org/whisper.cpp/tree/master/models "models") | [vitisai : add VitisAI Plugin for AMD Ryzen AI NPU encoder offload (](https://github.com/ggml-org/whisper.cpp/commit/52dec9d889cc8e5f0a1978f2eb37a96978a131be "vitisai : add VitisAI Plugin for AMD Ryzen AI NPU encoder offload (#3608)  * Add VitisAI Plugin  * Added VitisAI encoder module placeholder files  * VitisAI build integration  * VitisAI encoder offload functional  * Clean up vitisai integration  * Add c++17 requirement for Windows  * Enabled preemption for windows runs  * Add model cache override option  * Remove vitisai premature log message  * Add rai support through file mapping  * Fixed flatbuffer loading  * Fixed Windows file mapping issue  * Update FlexmlRT resolution  * Use Flexmlrt wheel pkg to build VitisAI plugin  * Clean up  * Remove prints  * Change flexmlrt target from Shared to Interface  * Add c++17 requirement for Windows  * Enabled preemption for windows runs  * Add rai support through file mapping  * Fixed flatbuffer loading  * Fixed Windows file mapping issue  * Update FlexmlRT resolution  * Use Flexmlrt wheel pkg to build VitisAI plugin  * Clean up  * Remove prints  * Change flexmlrt target from Shared to Interface  * Cleanup FlexmlRT integration  * format fix  * Adding AMD Licenses  * Update CMakeLists.txt  Co-authored-by: Kumawat, Sachin <sachin.kumawat@amd.com>  * Update src/CMakeLists.txt  Co-authored-by: Kumawat, Sachin <sachin.kumawat@amd.com>  * Update whisper.cpp  * Added VitisAI encoder readme section  * Remove license headers from common files to whisper.cpp  ---------  Co-authored-by: Sachin Kumawat <sachink@amd.com> Co-authored-by: Jeff Lin <jeffylin@xilinx.com> Co-authored-by: Lin <jefflin@amd.com> Co-authored-by: Lin, Jeff (DCG-ENG) <jeff.lin@amd.com> Co-authored-by: Iswarya Alex <iswaryaalex96@gmail.com> Co-authored-by: Alex, Iswarya <Iswarya.Alex@amd.com>  * Update README.md  - RAI EULA Links - Updated for RAI Whisper instructions  * Cleanup and add runtime print debug guard  * turn off profiling  * Add VitisAI Plugin  * Added VitisAI encoder module placeholder files  * VitisAI build integration  * VitisAI encoder offload functional  * Clean up vitisai integration  * Add c++17 requirement for Windows  * Enabled preemption for windows runs  * Add model cache override option  * Remove vitisai premature log message  * Add rai support through file mapping  * Fixed flatbuffer loading  * Fixed Windows file mapping issue  * Update FlexmlRT resolution  * Use Flexmlrt wheel pkg to build VitisAI plugin  * Clean up  * Remove prints  * Change flexmlrt target from Shared to Interface  * Add c++17 requirement for Windows  * Enabled preemption for windows runs  * Add rai support through file mapping  * Fixed flatbuffer loading  * Fixed Windows file mapping issue  * Update FlexmlRT resolution  * Use Flexmlrt wheel pkg to build VitisAI plugin  * Clean up  * Remove prints  * Change flexmlrt target from Shared to Interface  * Cleanup FlexmlRT integration  * format fix  * Adding AMD Licenses  * Update CMakeLists.txt  Co-authored-by: Kumawat, Sachin <sachin.kumawat@amd.com>  * Update src/CMakeLists.txt  Co-authored-by: Kumawat, Sachin <sachin.kumawat@amd.com>  * Update whisper.cpp  * Added VitisAI encoder readme section  * Remove license headers from common files to whisper.cpp  ---------  Co-authored-by: Sachin Kumawat <sachink@amd.com> Co-authored-by: Jeff Lin <jeffylin@xilinx.com> Co-authored-by: Lin <jefflin@amd.com> Co-authored-by: Lin, Jeff (DCG-ENG) <jeff.lin@amd.com> Co-authored-by: Iswarya Alex <iswaryaalex96@gmail.com> Co-authored-by: Alex, Iswarya <Iswarya.Alex@amd.com>  * Cleanup and add runtime print debug guard  * Update README.md  - RAI EULA Links - Updated for RAI Whisper instructions  * turn off profiling  * Let flexmlrt detect device type  * Add VitisAI model download scripts  * Add encoder + cross projection layer offload  * Add self hosted runner for amd npu  * Update runner  * Update workflow for linux  * Update workflow for linux  * Update flexmlrt packages for linux  * Update flexmlrt packages for linux  * Updated README  * readme: clarify xrt  * readme: clarify xrt  * ci: update test config  * Added supported plarform details with python 3.12 requirement for Linux  * Use refactored helpers  * Deprecate cross_proj .rai naming and cleanup  * Remove stale function code  * Fix: formatting  ---------  Co-authored-by: Jeff Lin <jeffylin@xilinx.com> Co-authored-by: Lin <jefflin@amd.com> Co-authored-by: Lin, Jeff (DCG-ENG) <jeff.lin@amd.com> Co-authored-by: Iswarya Alex <iswaryaalex96@gmail.com> Co-authored-by: Alex, Iswarya <Iswarya.Alex@amd.com> Co-authored-by: Iswarya Alex <47045679+iswaryaalex@users.noreply.github.com>") [#3608](https://github.com/ggml-org/whisper.cpp/pull/3608) | 4 months agoAug 24, 2026 |
| [samples](https://github.com/ggml-org/whisper.cpp/tree/master/samples "samples") | [samples](https://github.com/ggml-org/whisper.cpp/tree/master/samples "samples") | [examples : add support for decoding input with ffmpeg (Linux) (](https://github.com/ggml-org/whisper.cpp/commit/1b51fdf170714dcdd8fb9cfd02dcee684aac6150 "examples : add support for decoding input with ffmpeg (Linux) (#2133)  - search for ffmpeg libs/headers at cmake time - added ffmpeg-transcode.cpp into libcommon if ffmpeg on - hooked ffmpeg trancoding in common read_wav(...) - passed test: ./main -m ggml-base.en.bin -f samples/jfk.mp3") [#2133](https://github.com/ggml-org/whisper.cpp/pull/2133) [)](https://github.com/ggml-org/whisper.cpp/commit/1b51fdf170714dcdd8fb9cfd02dcee684aac6150 "examples : add support for decoding input with ffmpeg (Linux) (#2133)  - search for ffmpeg libs/headers at cmake time - added ffmpeg-transcode.cpp into libcommon if ffmpeg on - hooked ffmpeg trancoding in common read_wav(...) - passed test: ./main -m ggml-base.en.bin -f samples/jfk.mp3") | 2 years agoMay 21, 2024 |
| [scripts](https://github.com/ggml-org/whisper.cpp/tree/master/scripts "scripts") | [scripts](https://github.com/ggml-org/whisper.cpp/tree/master/scripts "scripts") | [sync : sync ggml](https://github.com/ggml-org/whisper.cpp/commit/bd5d85f657b1874772357306fb6109b03402fe81 "sync : sync ggml") | last weekNov 26, 2026 |
| [src](https://github.com/ggml-org/whisper.cpp/tree/master/src "src") | [src](https://github.com/ggml-org/whisper.cpp/tree/master/src "src") | [Fix the use-after-free when the KV cache re-allocation fails (](https://github.com/ggml-org/whisper.cpp/commit/9f255e3bcee6300e98c70815cb2b6ff95b30135a "Fix the use-after-free when the KV cache re-allocation fails (#4218)  * Keep the caller's whisper_state when the KV cache re-allocation fails  `whisper_full_with_state` recreates the KV cache when the decoder count grows and freed the state on failure. That state belongs to the caller (`ctx->state` for `whisper_full`), so after one failed request every later call read freed memory: AddressSanitizer reported a heap-use-after-free in `whisper_state_clear_vad` on the next `whisper_full`, and a caller that passes its own state would double free it.  The failure path now leaves the state alone, puts the cache back at its default size so the context stays usable (a hard failure there still fails the call cleanly), and reports -7 for the request. `whisper_kv_cache_init` also frees its ggml context when the buffer allocation fails instead of leaking it, and `whisper_kv_cache_free` clears the buffer pointer it just freed, so a later free of the same cache cannot double free.  Reproduced on master with an AddressSanitizer build by forcing the re-allocation to fail, as in the report: the first `whisper_full` with `beam_size = 8` returns -7 and the second one aborts under ASan. With the change both requests fail cleanly and `whisper_free` releases the context; without the forced failure, two normal beam-search requests still return 0.  Assisted-by: DeepSeek Signed-off-by: compiler-segfault <238626475+compiler-segfault@users.noreply.github.com>  * Shorten the comment about restoring the default KV cache  ---------  Signed-off-by: compiler-segfault <238626475+compiler-segfault@users.noreply.github.com> Co-authored-by: compiler-segfault <238626475+compiler-segfault@users.noreply.github.com>") [#4218](https://github.com/ggml-org/whisper.cpp/pull/4218) [)](https://github.com/ggml-org/whisper.cpp/commit/9f255e3bcee6300e98c70815cb2b6ff95b30135a "Fix the use-after-free when the KV cache re-allocation fails (#4218)  * Keep the caller's whisper_state when the KV cache re-allocation fails  `whisper_full_with_state` recreates the KV cache when the decoder count grows and freed the state on failure. That state belongs to the caller (`ctx->state` for `whisper_full`), so after one failed request every later call read freed memory: AddressSanitizer reported a heap-use-after-free in `whisper_state_clear_vad` on the next `whisper_full`, and a caller that passes its own state would double free it.  The failure path now leaves the state alone, puts the cache back at its default size so the context stays usable (a hard failure there still fails the call cleanly), and reports -7 for the request. `whisper_kv_cache_init` also frees its ggml context when the buffer allocation fails instead of leaking it, and `whisper_kv_cache_free` clears the buffer pointer it just freed, so a later free of the same cache cannot double free.  Reproduced on master with an AddressSanitizer build by forcing the re-allocation to fail, as in the report: the first `whisper_full` with `beam_size = 8` returns -7 and the second one aborts under ASan. With the change both requests fail cleanly and `whisper_free` releases the context; without the forced failure, two normal beam-search requests still return 0.  Assisted-by: DeepSeek Signed-off-by: compiler-segfault <238626475+compiler-segfault@users.noreply.github.com>  * Shorten the comment about restoring the default KV cache  ---------  Signed-off-by: compiler-segfault <238626475+compiler-segfault@users.noreply.github.com> Co-authored-by: compiler-segfault <238626475+compiler-segfault@users.noreply.github.com>") | 5 days agoNov 30, 2026 |
| [tests](https://github.com/ggml-org/whisper.cpp/tree/master/tests "tests") | [tests](https://github.com/ggml-org/whisper.cpp/tree/master/tests "tests") | [whisper : clear VAD state when VAD is disabled (](https://github.com/ggml-org/whisper.cpp/commit/284029c07012d2000941a08d38a31ffb71f4734e "whisper : clear VAD state when VAD is disabled (#4122)  * whisper : clear VAD state when VAD is disabled  * test hardening") [#4122](https://github.com/ggml-org/whisper.cpp/pull/4122) [)](https://github.com/ggml-org/whisper.cpp/commit/284029c07012d2000941a08d38a31ffb71f4734e "whisper : clear VAD state when VAD is disabled (#4122)  * whisper : clear VAD state when VAD is disabled  * test hardening") | 2 months agoOct 28, 2026 |
| [.dockerignore](https://github.com/ggml-org/whisper.cpp/blob/master/.dockerignore ".dockerignore") | [.dockerignore](https://github.com/ggml-org/whisper.cpp/blob/master/.dockerignore ".dockerignore") | [build : Add Moore Threads GPU support and update GitHub workflow for …](https://github.com/ggml-org/whisper.cpp/commit/50218b935d69513f0fe28499b0ef9fba6470515e "build : Add Moore Threads GPU support and update GitHub workflow for MUSA build (#3069)  * Update PATH for main/main-cuda container  Signed-off-by: Xiaodong Ye <xiaodong.ye@mthreads.com>  * Add Dockerfile for musa, .dockerignore and update CI  Signed-off-by: Xiaodong Ye <xiaodong.ye@mthreads.com>  * Add Moore Threads GPU Support in README.md and replace ./main with whisper-cli  Signed-off-by: Xiaodong Ye <xiaodong.ye@mthreads.com>  * Forward GGML_CUDA/GGML_MUSA to cmake in Makefile  Signed-off-by: Xiaodong Ye <xiaodong.ye@mthreads.com>  * Minor updates for PATH ENV in Dockerfiles  Signed-off-by: Xiaodong Ye <xiaodong.ye@mthreads.com>  * Address comments  Signed-off-by: Xiaodong Ye <xiaodong.ye@mthreads.com>  ---------  Signed-off-by: Xiaodong Ye <xiaodong.ye@mthreads.com>") | last yearApr 28, 2025 |
| [.gitignore](https://github.com/ggml-org/whisper.cpp/blob/master/.gitignore ".gitignore") | [.gitignore](https://github.com/ggml-org/whisper.cpp/blob/master/.gitignore ".gitignore") | [pi : add config](https://github.com/ggml-org/whisper.cpp/commit/099af1c67d26172e2607a57d945e6c4a19a57a6f "pi : add config  [no ci]") | 7 months agoMay 31, 2026 |
| [AGENTS.md](https://github.com/ggml-org/whisper.cpp/blob/master/AGENTS.md "AGENTS.md") | [AGENTS.md](https://github.com/ggml-org/whisper.cpp/blob/master/AGENTS.md "AGENTS.md") | [docs : add AGENTS.md and CONTRIBUTING.md \[no ci\] (](https://github.com/ggml-org/whisper.cpp/commit/ee540bf0be55d2a5176872adfb519e70f4fe0e9a "docs : add AGENTS.md and CONTRIBUTING.md [no ci] (#3826)  * docs : add AGENTS.md and CONTRIBUTING.md [no ci]  This commit add AGENTS.md and CONTRIBUTING.md which are based on the same files in llama.cpp. They have been modified slightly to fit with whisper.cpp.  The motivation for this is to clarify the contribution policy in whisper.cpp so that contributers can have a better understanding of the expectations and requirements for contributing to the project.") [#3826](https://github.com/ggml-org/whisper.cpp/pull/3826) [)](https://github.com/ggml-org/whisper.cpp/commit/ee540bf0be55d2a5176872adfb519e70f4fe0e9a "docs : add AGENTS.md and CONTRIBUTING.md [no ci] (#3826)  * docs : add AGENTS.md and CONTRIBUTING.md [no ci]  This commit add AGENTS.md and CONTRIBUTING.md which are based on the same files in llama.cpp. They have been modified slightly to fit with whisper.cpp.  The motivation for this is to clarify the contribution policy in whisper.cpp so that contributers can have a better understanding of the expectations and requirements for contributing to the project.") | 7 months agoMay 27, 2026 |
| [AUTHORS](https://github.com/ggml-org/whisper.cpp/blob/master/AUTHORS "AUTHORS") | [AUTHORS](https://github.com/ggml-org/whisper.cpp/blob/master/AUTHORS "AUTHORS") | [authors : update](https://github.com/ggml-org/whisper.cpp/commit/33ea03f1315b25eacdcc16bf4b8ab33c90137bc7 "authors : update") | last yearFeb 4, 2025 |
| [CMakeLists.txt](https://github.com/ggml-org/whisper.cpp/blob/master/CMakeLists.txt "CMakeLists.txt") | [CMakeLists.txt](https://github.com/ggml-org/whisper.cpp/blob/master/CMakeLists.txt "CMakeLists.txt") | [whisper : bump version to 1.9.6 (](https://github.com/ggml-org/whisper.cpp/commit/6680804f99c3982b7d59f27ae315ce880570017e "whisper : bump version to 1.9.6 (#4188)") [#4188](https://github.com/ggml-org/whisper.cpp/pull/4188) [)](https://github.com/ggml-org/whisper.cpp/commit/6680804f99c3982b7d59f27ae315ce880570017e "whisper : bump version to 1.9.6 (#4188)") | 2 weeks agoNov 18, 2026 |
| [CMakePresets.json](https://github.com/ggml-org/whisper.cpp/blob/master/CMakePresets.json "CMakePresets.json") | [CMakePresets.json](https://github.com/ggml-org/whisper.cpp/blob/master/CMakePresets.json "CMakePresets.json") | [cmake : add CMakePresets.json \[no ci\] (](https://github.com/ggml-org/whisper.cpp/commit/e414ecf67424f0cd69a3520f99439122ce9aaa1f "cmake : add CMakePresets.json [no ci] (#3808)  This commit adds a CMakePresets.json file similar to the one in llama.cpp.  The motivation for this is that this provides sharable named configuration which can be used with cmake --preset <name>.  It also allows for extendins these preset with a CMakeUserPresets.json for specific hardware (like CPUs), architectures, and toolchains etc.") [#3808](https://github.com/ggml-org/whisper.cpp/pull/3808) [)](https://github.com/ggml-org/whisper.cpp/commit/e414ecf67424f0cd69a3520f99439122ce9aaa1f "cmake : add CMakePresets.json [no ci] (#3808)  This commit adds a CMakePresets.json file similar to the one in llama.cpp.  The motivation for this is that this provides sharable named configuration which can be used with cmake --preset <name>.  It also allows for extendins these preset with a CMakeUserPresets.json for specific hardware (like CPUs), architectures, and toolchains etc.") | 7 months agoMay 25, 2026 |
| [CONTRIBUTING.md](https://github.com/ggml-org/whisper.cpp/blob/master/CONTRIBUTING.md "CONTRIBUTING.md") | [CONTRIBUTING.md](https://github.com/ggml-org/whisper.cpp/blob/master/CONTRIBUTING.md "CONTRIBUTING.md") | [docs : add AGENTS.md and CONTRIBUTING.md \[no ci\] (](https://github.com/ggml-org/whisper.cpp/commit/ee540bf0be55d2a5176872adfb519e70f4fe0e9a "docs : add AGENTS.md and CONTRIBUTING.md [no ci] (#3826)  * docs : add AGENTS.md and CONTRIBUTING.md [no ci]  This commit add AGENTS.md and CONTRIBUTING.md which are based on the same files in llama.cpp. They have been modified slightly to fit with whisper.cpp.  The motivation for this is to clarify the contribution policy in whisper.cpp so that contributers can have a better understanding of the expectations and requirements for contributing to the project.") [#3826](https://github.com/ggml-org/whisper.cpp/pull/3826) [)](https://github.com/ggml-org/whisper.cpp/commit/ee540bf0be55d2a5176872adfb519e70f4fe0e9a "docs : add AGENTS.md and CONTRIBUTING.md [no ci] (#3826)  * docs : add AGENTS.md and CONTRIBUTING.md [no ci]  This commit add AGENTS.md and CONTRIBUTING.md which are based on the same files in llama.cpp. They have been modified slightly to fit with whisper.cpp.  The motivation for this is to clarify the contribution policy in whisper.cpp so that contributers can have a better understanding of the expectations and requirements for contributing to the project.") | 7 months agoMay 27, 2026 |
| [LICENSE](https://github.com/ggml-org/whisper.cpp/blob/master/LICENSE "LICENSE") | [LICENSE](https://github.com/ggml-org/whisper.cpp/blob/master/LICENSE "LICENSE") | [docs : Minor cleanups (llama/19252)](https://github.com/ggml-org/whisper.cpp/commit/0e219ebf89382291f495cdc32f2c83575bf8d21f "docs : Minor cleanups (llama/19252)  * Update old URLs to github.com/ggml-org/  * Bump copyrights") | 10 months agoFeb 8, 2026 |
| [Makefile](https://github.com/ggml-org/whisper.cpp/blob/master/Makefile "Makefile") | [Makefile](https://github.com/ggml-org/whisper.cpp/blob/master/Makefile "Makefile") | [make : add --parallel to cmake build command (](https://github.com/ggml-org/whisper.cpp/commit/ab578879ecba93490fb17c7a57ca2d376088b5ae "make : add --parallel to cmake build command (#4007)  This commit adds the --parallel flag to the cmake build command to speed up compilation. This will hopefully help a little with CI runs even though the are often limited to 2 cores.") [#4007](https://github.com/ggml-org/whisper.cpp/pull/4007) [)](https://github.com/ggml-org/whisper.cpp/commit/ab578879ecba93490fb17c7a57ca2d376088b5ae "make : add --parallel to cmake build command (#4007)  This commit adds the --parallel flag to the cmake build command to speed up compilation. This will hopefully help a little with CI runs even though the are often limited to 2 cores.") | 4 months agoAug 22, 2026 |
| [README.md](https://github.com/ggml-org/whisper.cpp/blob/master/README.md "README.md") | [README.md](https://github.com/ggml-org/whisper.cpp/blob/master/README.md "README.md") | [docs : use Huawei Ascend in the NPU support section (](https://github.com/ggml-org/whisper.cpp/commit/7f3cd9472d94cec3973d030c5ede4bac5dc87a9b "docs : use Huawei Ascend in the NPU support section (#4144)  * readme : use Huawei Ascend in the NPU support section  * Update README.md  Co-authored-by: Daniel Bevenius <daniel.bevenius@gmail.com>") [#4144](https://github.com/ggml-org/whisper.cpp/pull/4144) [)](https://github.com/ggml-org/whisper.cpp/commit/7f3cd9472d94cec3973d030c5ede4bac5dc87a9b "docs : use Huawei Ascend in the NPU support section (#4144)  * readme : use Huawei Ascend in the NPU support section  * Update README.md  Co-authored-by: Daniel Bevenius <daniel.bevenius@gmail.com>") | last monthNov 5, 2026 |
| [README\_sycl.md](https://github.com/ggml-org/whisper.cpp/blob/master/README_sycl.md "README_sycl.md") | [README\_sycl.md](https://github.com/ggml-org/whisper.cpp/blob/master/README_sycl.md "README_sycl.md") | [docs : convert README\_sycl.md to utf8 format \[no ci\] (](https://github.com/ggml-org/whisper.cpp/commit/2bb7694edb4d7a093cafc6e406f3521dd19cdf30 "docs : convert README_sycl.md to utf8 format [no ci] (#3191)  This commit updates the README_sycl.md file to use UTF-8 encoding.  The motivation for this is that while this file displays correctly in github it will fail to render with tools that expect UTF-8 encoding. For example this is the case when using `grip` to view the file locally.") [#3191](https://github.com/ggml-org/whisper.cpp/pull/3191) [)](https://github.com/ggml-org/whisper.cpp/commit/2bb7694edb4d7a093cafc6e406f3521dd19cdf30 "docs : convert README_sycl.md to utf8 format [no ci] (#3191)  This commit updates the README_sycl.md file to use UTF-8 encoding.  The motivation for this is that while this file displays correctly in github it will fail to render with tools that expect UTF-8 encoding. For example this is the case when using `grip` to view the file locally.") | last yearMay 27, 2025 |
| [build-xcframework.sh](https://github.com/ggml-org/whisper.cpp/blob/master/build-xcframework.sh "build-xcframework.sh") | [build-xcframework.sh](https://github.com/ggml-org/whisper.cpp/blob/master/build-xcframework.sh "build-xcframework.sh") | [include parakeet in build-xcframework.sh (](https://github.com/ggml-org/whisper.cpp/commit/6edfe6009f171da1740c7ada5f81aafb96c30324 "include parakeet in build-xcframework.sh (#3899)") [#3899](https://github.com/ggml-org/whisper.cpp/pull/3899) [)](https://github.com/ggml-org/whisper.cpp/commit/6edfe6009f171da1740c7ada5f81aafb96c30324 "include parakeet in build-xcframework.sh (#3899)") | 6 months agoJun 22, 2026 |
| View all files |

## Repository files navigation

# whisper.cpp

[Permalink: whisper.cpp](https://github.com/ggml-org/whisper.cpp#whispercpp)

![whisper.cpp](https://user-images.githubusercontent.com/1991296/235238348-05d0f6a4-da44-4900-a1de-d0707e75b763.jpeg)

[![License: MIT](https://camo.githubusercontent.com/3f66e5c1e948d61ed1824c4de00ca0cfdf12d13a6e274045433807519130c96e/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f6c6963656e73652d4d49542d626c75652e737667)](https://opensource.org/licenses/MIT)[![Release](https://camo.githubusercontent.com/1a0be2a93312938bfc86c5ff5fb91141de9a972088f87a5c248e1fa9a801b349/68747470733a2f2f696d672e736869656c64732e696f2f6769746875622f762f72656c656173652f67676d6c2d6f72672f776869737065722e6370703f66696c7465723d762a)](https://github.com/ggml-org/whisper.cpp/releases)[![Actions Status](https://github.com/ggml-org/whisper.cpp/workflows/CI/badge.svg)](https://github.com/ggml-org/whisper.cpp/actions)[![Conan Center](https://camo.githubusercontent.com/c27449313dd00e8952d3e848c3c748081e2a45ea886655e694e0defa6003cecf/68747470733a2f2f736869656c64732e696f2f636f6e616e2f762f776869737065722d637070)](https://conan.io/center/whisper-cpp)[![npm](https://camo.githubusercontent.com/0a73c6ac3bc6edae435190f6aba7307027f2bbe369f43d0b4f08de287cdab52f/68747470733a2f2f696d672e736869656c64732e696f2f6e706d2f762f776869737065722e6370702e737667)](https://www.npmjs.com/package/whisper.cpp/)

High-performance inference of [OpenAI's Whisper](https://github.com/openai/whisper) automatic speech recognition (ASR) model:

- Plain C/C++ implementation without dependencies
- Apple Silicon first-class citizen - optimized via ARM NEON, Accelerate framework, Metal and [Core ML](https://github.com/ggml-org/whisper.cpp#core-ml-support)
- AVX intrinsics support for x86 architectures
- [VSX intrinsics support for POWER architectures](https://github.com/ggml-org/whisper.cpp#power-vsx-intrinsics)
- Mixed F16 / F32 precision
- [Integer quantization support](https://github.com/ggml-org/whisper.cpp#quantization)
- Zero memory allocations at runtime
- [Vulkan support](https://github.com/ggml-org/whisper.cpp#vulkan-gpu-support)
- Support for CPU-only inference
- [Efficient GPU support for NVIDIA](https://github.com/ggml-org/whisper.cpp#nvidia-gpu-support)
- [AMD ROCm GPU support](https://github.com/ggml-org/whisper.cpp#amd-rocm-gpu-support)
- [AMD Ryzen AI NPU Support](https://github.com/ggml-org/whisper.cpp#amd-ryzen-ai-npu-support)
- [OpenVINO Support](https://github.com/ggml-org/whisper.cpp#openvino-support)
- [Huawei Ascend NPU Support](https://github.com/ggml-org/whisper.cpp#huawei-ascend-npu-support)
- [Moore Threads GPU Support](https://github.com/ggml-org/whisper.cpp#moore-threads-gpu-support)
- [C-style API](https://github.com/ggml-org/whisper.cpp/blob/master/include/whisper.h)
- [Voice Activity Detection (VAD)](https://github.com/ggml-org/whisper.cpp#voice-activity-detection-vad)

Supported platforms:

- [x]  Mac OS (Intel and Arm)
- [x] [iOS](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.objc)
- [x] [Android](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.android)
- [x] [Java](https://github.com/ggml-org/whisper.cpp/blob/master/bindings/java/README.md)
- [x]  Linux / [FreeBSD](https://github.com/ggml-org/whisper.cpp/issues/56#issuecomment-1350920264)
- [x] [WebAssembly](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.wasm)
- [x]  Windows ( [MSVC](https://github.com/ggml-org/whisper.cpp/blob/master/.github/workflows/build.yml#L117-L144) and [MinGW](https://github.com/ggml-org/whisper.cpp/issues/168))
- [x] [Raspberry Pi](https://github.com/ggml-org/whisper.cpp/discussions/166)
- [x] [Docker](https://github.com/ggml-org/whisper.cpp/pkgs/container/whisper.cpp)

The entire high-level implementation of the model is contained in [whisper.h](https://github.com/ggml-org/whisper.cpp/blob/master/include/whisper.h) and [whisper.cpp](https://github.com/ggml-org/whisper.cpp/blob/master/src/whisper.cpp).
The rest of the code is part of the [`ggml`](https://github.com/ggml-org/ggml) machine learning library.

Having such a lightweight implementation of the model allows to easily integrate it in different platforms and applications.
As an example, here is a video of running the model on an iPhone 13 device - fully offline, on-device: [whisper.objc](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.objc)

whisper-iphone-13-mini-2.mp4

You can also easily make your own offline voice assistant application: [command](https://github.com/ggml-org/whisper.cpp/blob/master/examples/command)

command-0.mp4

On Apple Silicon, the inference runs fully on the GPU via Metal:

metal-base-1.mp4

## Quick start

[Permalink: Quick start](https://github.com/ggml-org/whisper.cpp#quick-start)

First clone the repository:

```
git clone https://github.com/ggml-org/whisper.cpp.git
```

Navigate into the directory:

```
cd whisper.cpp
```

Then, download one of the Whisper [models](https://github.com/ggml-org/whisper.cpp/blob/master/models/README.md) converted in [`ggml` format](https://github.com/ggml-org/whisper.cpp#ggml-format). For example:

```
sh ./models/download-ggml-model.sh base.en
```

Now build the [whisper-cli](https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli) example and transcribe an audio file like this:

```
# build the project
cmake -B build
cmake --build build -j --config Release

# transcribe an audio file
./build/bin/whisper-cli -f samples/jfk.wav
```

* * *

For a quick demo, simply run `make base.en`.

The command downloads the `base.en` model converted to custom `ggml` format and runs the inference on all `.wav` samples in the folder `samples`.

For detailed usage instructions, run: `./build/bin/whisper-cli -h`

Note that the [whisper-cli](https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli) example currently runs only with 16-bit WAV files, so make sure to convert your input before running the tool.
For example, you can use `ffmpeg` like this:

```
ffmpeg -i input.mp3 -ar 16000 -ac 1 -c:a pcm_s16le output.wav
```

## More audio samples

[Permalink: More audio samples](https://github.com/ggml-org/whisper.cpp#more-audio-samples)

If you want some extra audio samples to play with, simply run:

```
make -j samples
```

This will download a few more audio files from Wikipedia and convert them to 16-bit WAV format via `ffmpeg`.

You can download and run the other models as follows:

```
make -j tiny.en
make -j tiny
make -j base.en
make -j base
make -j small.en
make -j small
make -j medium.en
make -j medium
make -j large-v1
make -j large-v2
make -j large-v3
make -j large-v3-turbo
```

## Memory usage

[Permalink: Memory usage](https://github.com/ggml-org/whisper.cpp#memory-usage)

| Model | Disk | Mem |
| --- | --- | --- |
| tiny | 75 MiB | ~273 MB |
| base | 142 MiB | ~388 MB |
| small | 466 MiB | ~852 MB |
| medium | 1.5 GiB | ~2.1 GB |
| large | 2.9 GiB | ~3.9 GB |

## POWER VSX Intrinsics

[Permalink: POWER VSX Intrinsics](https://github.com/ggml-org/whisper.cpp#power-vsx-intrinsics)

`whisper.cpp` supports POWER architectures and includes code which
significantly speeds operation on Linux running on POWER9/10, making it
capable of faster-than-realtime transcription on underclocked Raptor
Talos II. Ensure you have a BLAS package installed, and replace the
standard cmake setup with:

```
# build with GGML_BLAS defined
cmake -B build -DGGML_BLAS=1
cmake --build build -j --config Release
./build/bin/whisper-cli [ .. etc .. ]
```

## Quantization

[Permalink: Quantization](https://github.com/ggml-org/whisper.cpp#quantization)

`whisper.cpp` supports integer quantization of the Whisper `ggml` models.
Quantized models require less memory and disk space and depending on the hardware can be processed more efficiently.

Here are the steps for creating and using a quantized model:

```
# quantize a model with Q5_0 method
cmake -B build
cmake --build build -j --config Release
./build/bin/quantize models/ggml-base.en.bin models/ggml-base.en-q5_0.bin q5_0

# run the examples as usual, specifying the quantized model file
./build/bin/whisper-cli -m models/ggml-base.en-q5_0.bin ./samples/gb0.wav
```

## Core ML support

[Permalink: Core ML support](https://github.com/ggml-org/whisper.cpp#core-ml-support)

On Apple Silicon devices, the Encoder inference can be executed on the Apple Neural Engine (ANE) via Core ML. This can result in significant
speed-up - more than x3 faster compared with CPU-only execution. Here are the instructions for generating a Core ML model and using it with `whisper.cpp`:

- Install Python dependencies needed for the creation of the Core ML model:



```
pip install ane_transformers
pip install openai-whisper
pip install coremltools
```






  - To ensure `coremltools` operates correctly, please confirm that [Xcode](https://developer.apple.com/xcode/) is installed and execute `xcode-select --install` to install the command-line tools.
  - Python 3.11 is recommended.
  - MacOS Sonoma (version 14) or newer is recommended, as older versions of MacOS might experience issues with transcription hallucination.
  - \[OPTIONAL\] It is recommended to utilize a Python version management system, such as [Miniconda](https://docs.conda.io/en/latest/miniconda.html) for this step:

    - To create an environment, use: `conda create -n py311-whisper python=3.11 -y`
    - To activate the environment, use: `conda activate py311-whisper`
- Generate a Core ML model. For example, to generate a `base.en` model, use:



```
./models/generate-coreml-model.sh base.en
```







This will generate the folder `models/ggml-base.en-encoder.mlmodelc`

- Build `whisper.cpp` with Core ML support:



```
# using CMake
cmake -B build -DWHISPER_COREML=1
cmake --build build -j --config Release
```

- Run the examples as usual. For example:



```
$ ./build/bin/whisper-cli -m models/ggml-base.en.bin -f samples/jfk.wav

...

whisper_init_state: loading Core ML model from 'models/ggml-base.en-encoder.mlmodelc'
whisper_init_state: first run on a device may take a while ...
whisper_init_state: Core ML model loaded

system_info: n_threads = 4 / 10 | AVX = 0 | AVX2 = 0 | AVX512 = 0 | FMA = 0 | NEON = 1 | ARM_FMA = 1 | F16C = 0 | FP16_VA = 1 | WASM_SIMD = 0 | BLAS = 1 | SSE3 = 0 | VSX = 0 | COREML = 1 |

...
```







The first run on a device is slow, since the ANE service compiles the Core ML model to some device-specific format.
Next runs are faster.


For more information about the Core ML implementation please refer to PR [#566](https://github.com/ggml-org/whisper.cpp/pull/566).

## ANEForge support

[Permalink: ANEForge support](https://github.com/ggml-org/whisper.cpp#aneforge-support)

On Apple Silicon, the Encoder can also run on the Apple Neural Engine via [ANEForge](https://github.com/sbryngelson/ANEForge), which dispatches to the ANE directly instead of through Core ML.
It is about 2x faster than the Core ML encoder from `tiny` to `medium` ( [benchmarks](https://github.com/sbryngelson/ANEForge/tree/main/bench/whisper_encoder_ane)).
The Decoder is unchanged, and no build flag is needed.

Compile the encoder into a bundle (tied to the machine and OS build that produced it):

```
git clone https://github.com/sbryngelson/ANEForge && cd ANEForge
pip install -e ".[models]"
PYTHONPATH=. python3 bench/whisper_encoder_ane/export_bundle.py \
    --model openai/whisper-base --out /tmp/whisper-base-encoder
```

Then point `whisper.cpp` at it:

```
export ANEFORGE_ENCODER=/tmp/whisper-base-encoder
export ANEFORGE_DYLIB=$PWD/aneforge/_lib/libane_e5rt_dispatch.dylib
./build/bin/whisper-cli -m models/ggml-base.bin -f samples/jfk.wav
```

For more information about the ANEForge implementation, see PR [#3905](https://github.com/ggml-org/whisper.cpp/pull/3905).

## OpenVINO support

[Permalink: OpenVINO support](https://github.com/ggml-org/whisper.cpp#openvino-support)

On platforms that support [OpenVINO](https://github.com/openvinotoolkit/openvino), the Encoder inference can be executed
on OpenVINO-supported devices including x86 CPUs and Intel GPUs (integrated & discrete).

This can result in significant speedup in encoder performance. Here are the instructions for generating the OpenVINO model and using it with `whisper.cpp`:

- First, setup python virtual env. and install python dependencies. Python 3.10 is recommended.

Windows:



```
cd models
python -m venv openvino_conv_env
openvino_conv_env\Scripts\activate
python -m pip install --upgrade pip
pip install -r requirements-openvino.txt
```







Linux and macOS:



```
cd models
python3 -m venv openvino_conv_env
source openvino_conv_env/bin/activate
python -m pip install --upgrade pip
pip install -r requirements-openvino.txt
```

- Generate an OpenVINO encoder model. For example, to generate a `base.en` model, use:



```
python convert-whisper-to-openvino.py --model base.en
```







This will produce ggml-base.en-encoder-openvino.xml/.bin IR model files. It's recommended to relocate these to the same folder as `ggml` models, as that
is the default location that the OpenVINO extension will search at runtime.

- Build `whisper.cpp` with OpenVINO support:

Download OpenVINO package from [release page](https://github.com/openvinotoolkit/openvino/releases). The recommended version to use is [2026.3.0](https://github.com/openvinotoolkit/openvino/releases/tag/2026.3.0). Ready to use Binaries of the required libraries can be found in the [OpenVino Archives](https://storage.openvinotoolkit.org/repositories/openvino/packages/2026.3/)

After downloading & extracting package onto your development system, set up required environment by sourcing setupvars script. For example:

Linux:



```
source /path/to/openvino_toolkit_ubuntu/setupvars.sh
```







Windows (cmd):



```
C:\Path\To\openvino_toolkit_windows\setupvars.bat
```







And then build the project using cmake:



```
cmake -B build -DWHISPER_OPENVINO=1
cmake --build build -j --config Release
```

- Run the examples as usual. For example:



```
$ ./build/bin/whisper-cli -m models/ggml-base.en.bin -f samples/jfk.wav

...

whisper_ctx_init_openvino_encoder: loading OpenVINO model from 'models/ggml-base.en-encoder-openvino.xml'
whisper_ctx_init_openvino_encoder: first run on a device may take a while ...
whisper_openvino_init: path_model = models/ggml-base.en-encoder-openvino.xml, device = GPU, cache_dir = models/ggml-base.en-encoder-openvino-cache
whisper_ctx_init_openvino_encoder: OpenVINO model loaded

system_info: n_threads = 4 / 8 | AVX = 1 | AVX2 = 1 | AVX512 = 0 | FMA = 1 | NEON = 0 | ARM_FMA = 0 | F16C = 1 | FP16_VA = 0 | WASM_SIMD = 0 | BLAS = 0 | SSE3 = 1 | VSX = 0 | COREML = 0 | OPENVINO = 1 |

...
```







The first time run on an OpenVINO device is slow, since the OpenVINO framework will compile the IR (Intermediate Representation) model to a device-specific 'blob'. This device-specific blob will get
cached for the next run.


For more information about the OpenVINO implementation please refer to PR [#1037](https://github.com/ggml-org/whisper.cpp/pull/1037).

## AMD Ryzen™ AI NPU support

[Permalink: AMD Ryzen™ AI NPU support](https://github.com/ggml-org/whisper.cpp#amd-ryzen-ai-npu-support)

On AMD Ryzen™ AI 300 and 400 Series processors with a dedicated NPU, whisper.cpp can fully offload the Whisper encoder to the NPU via VitisAI, delivering significant speedup over CPU-only inference.

### Prerequisites

[Permalink: Prerequisites](https://github.com/ggml-org/whisper.cpp#prerequisites)

Supported Platforms

- **Windows 11**
- **Linux** (Ubuntu 24.04 LTS, Python 3.12)

Install the XRT runtime and FlexML runtime for your platform:

- **XRT**: provides the NPU kernel driver and `xrt-smi` diagnostic tool — on Windows this is bundled with the NPU driver; on Linux install it separately following the [NPU driver installation guide](https://ryzenai.docs.amd.com/en/latest/linux.html#install-npu-drivers)
- **FlexML runtime** (`flexmlrt`): VitisAI inference engine used by whisper.cpp — download from the [FlexML runtime releases](https://github.com/lemonade-sdk/whisper.cpp-rocm/releases/tag/deps)

After installing, source the setup scripts in every shell you use to build or run whisper.cpp:

```
# Linux
source /opt/xilinx/xrt/setup.sh
source /path/to/flexmlrt/setup.sh
```

```
:: Windows
cd /path/to/flexmlrt && call setup.bat
```

You can verify the NPU is visible with:

```
xrt-smi examine
```

### Download models

[Permalink: Download models](https://github.com/ggml-org/whisper.cpp#download-models)

Download the ggml model and the matching prebuilt VitisAI encoder cache:

```
# Linux / macOS
sh ./models/download-ggml-model.sh base
sh ./models/download-vitisai-model.sh base
```

```
:: Windows
.\models\download-ggml-model.cmd base
.\models\download-vitisai-model.cmd base
```

Use the same model name with both scripts. To see all available VitisAI encoder caches:

```
sh ./models/download-vitisai-model.sh --list
```

```
.\models\download-vitisai-model.cmd --list
```

The VitisAI script queries the [AMD Ryzen AI Whisper NPU collection on Hugging Face](https://huggingface.co/collections/amd/ryzen-ai-whisper-npu-optimized-onnx-models) and downloads the `.rai` encoder cache as `models/ggml-<model>-encoder-vitisai.rai`.

> Depending on the `.rai` cache, VitisAI may offload the encoder only, or the encoder plus cross-projection layers. whisper.cpp detects this at runtime and logs the selected offload mode during model initialization.

### Build

[Permalink: Build](https://github.com/ggml-org/whisper.cpp#build)

```
cmake -B build -DWHISPER_VITISAI=1
cmake --build build -j --config Release
```

### Run

[Permalink: Run](https://github.com/ggml-org/whisper.cpp#run)

```
./build/bin/whisper-cli -m models/ggml-base.bin -f samples/jfk.wav
```

For more information see the [Ryzen AI documentation](https://ryzenai.docs.amd.com/en/latest/).

## NVIDIA GPU support

[Permalink: NVIDIA GPU support](https://github.com/ggml-org/whisper.cpp#nvidia-gpu-support)

With NVIDIA cards the processing of the models is done efficiently on the GPU via cuBLAS and custom CUDA kernels.
First, make sure you have installed `cuda`: [https://developer.nvidia.com/cuda-downloads](https://developer.nvidia.com/cuda-downloads)

Now build `whisper.cpp` with CUDA support:

```
cmake -B build -DGGML_CUDA=1
cmake --build build -j --config Release
```

or for newer NVIDIA GPU's (RTX 5000 series):

```
cmake -B build -DGGML_CUDA=1 -DCMAKE_CUDA_ARCHITECTURES="86"
cmake --build build -j --config Release
```

## Vulkan GPU support

[Permalink: Vulkan GPU support](https://github.com/ggml-org/whisper.cpp#vulkan-gpu-support)

Cross-vendor solution which allows you to accelerate workload on your GPU.
First, make sure your graphics card driver provides support for Vulkan API.

Now build `whisper.cpp` with Vulkan support:

```
cmake -B build -DGGML_VULKAN=1
cmake --build build -j --config Release
```

## AMD ROCm GPU support

[Permalink: AMD ROCm GPU support](https://github.com/ggml-org/whisper.cpp#amd-rocm-gpu-support)

With AMD GPUs the processing can be accelerated via HIP/ROCm.
First, make sure you have installed [ROCm](https://rocm.docs.amd.com/en/latest/).

Now build `whisper.cpp` with HIP support:

```
cmake -B build -DGGML_HIP=1 -DAMDGPU_TARGETS="gfx1201"
cmake --build build -j --config Release
```

Replace `gfx1201` with your GPU architecture. You can find it with:

```
rocminfo | grep "gfx"
```

Common architectures: `gfx1100` (RX 7900 XTX), `gfx1101` (RX 7800 XT), `gfx1201` (RX 9070 XT).
For multiple GPUs with different architectures: `-DAMDGPU_TARGETS="gfx1100;gfx1201"`.

## BLAS CPU support via OpenBLAS

[Permalink: BLAS CPU support via OpenBLAS](https://github.com/ggml-org/whisper.cpp#blas-cpu-support-via-openblas)

Encoder processing can be accelerated on the CPU via OpenBLAS.
First, make sure you have installed `openblas`: [https://www.openblas.net/](https://www.openblas.net/)

Now build `whisper.cpp` with OpenBLAS support:

```
cmake -B build -DGGML_BLAS=1
cmake --build build -j --config Release
```

## Huawei Ascend NPU support

[Permalink: Huawei Ascend NPU support](https://github.com/ggml-org/whisper.cpp#huawei-ascend-npu-support)

Huawei Ascend NPU provides inference acceleration via [`CANN`](https://www.hiascend.com/en/software/cann) and AI cores.

First, check if your Huawei Ascend NPU device is supported:

**Verified devices**

| Huawei Ascend NPU | Status |
| :-: | :-: |
| Atlas 300T A2 | Support |
| Atlas 300I Duo | Support |

Then, make sure you have installed [`CANN toolkit`](https://www.hiascend.com/en/software/cann/community) . The latest version of CANN is recommended.

Now build `whisper.cpp` with CANN support:

```
cmake -B build -DGGML_CANN=1
cmake --build build -j --config Release
```

Run the inference examples as usual, for example:

```
./build/bin/whisper-cli -f samples/jfk.wav -m models/ggml-base.en.bin -t 8
```

_Notes:_

- If you have trouble with Huawei Ascend NPU device, please create a issue with **\[CANN\]** prefix/tag.
- If you run successfully with your Huawei Ascend NPU device, please help update the table `Verified devices`.

## Moore Threads GPU support

[Permalink: Moore Threads GPU support](https://github.com/ggml-org/whisper.cpp#moore-threads-gpu-support)

With Moore Threads cards the processing of the models is done efficiently on the GPU via muBLAS and custom MUSA kernels.
First, make sure you have installed `MUSA SDK rc4.2.0`: [https://developer.mthreads.com/sdk/download/musa?equipment=&os=&driverVersion=&version=4.2.0](https://developer.mthreads.com/sdk/download/musa?equipment=&os=&driverVersion=&version=4.2.0)

Now build `whisper.cpp` with MUSA support:

```
cmake -B build -DGGML_MUSA=1
cmake --build build -j --config Release
```

or specify the architecture for your Moore Threads GPU. For example, if you have a MTT S80 GPU, you can specify the architecture as follows:

```
cmake -B build -DGGML_MUSA=1 -DMUSA_ARCHITECTURES="21"
cmake --build build -j --config Release
```

## FFmpeg support (examples only)

[Permalink: FFmpeg support (examples only)](https://github.com/ggml-org/whisper.cpp#ffmpeg-support-examples-only)

By default, the examples in this repo use the [miniaudio](https://github.com/mackron/miniaudio) library to decode audio files.
Some of the examples also can use FFmpeg for decoding and broader format support. To enable that, build with `WHISPER_COMMON_FFMPEG`.

First, you need to install required libraries:

```
# Debian/Ubuntu
sudo apt install libavcodec-dev libavformat-dev libavutil-dev

# RHEL/Fedora
sudo dnf install libavcodec-free-devel libavformat-free-devel libavutil-free-devel
```

Then you can build the project as follows:

```
cmake -B build -D WHISPER_COMMON_FFMPEG=yes
cmake --build build
```

Run the following example to confirm it's working:

```
# Convert an audio file to Opus format
ffmpeg -i samples/jfk.wav jfk.opus

# Transcribe the audio file
./build/bin/whisper-cli --model models/ggml-base.en.bin --file jfk.opus
```

## Docker

[Permalink: Docker](https://github.com/ggml-org/whisper.cpp#docker)

### Prerequisites

[Permalink: Prerequisites](https://github.com/ggml-org/whisper.cpp#prerequisites-1)

- Docker must be installed and running on your system.
- Create a folder to store big models & intermediate files (ex. /whisper/models)

### Images

[Permalink: Images](https://github.com/ggml-org/whisper.cpp#images)

We have multiple Docker images available for this project:

1. `ghcr.io/ggml-org/whisper.cpp:main`: This image includes the main executable file as well as `curl` and `ffmpeg`. (platforms: `linux/amd64`, `linux/arm64`)
2. `ghcr.io/ggml-org/whisper.cpp:main-cuda`: Same as `main` but compiled with CUDA support. (platforms: `linux/amd64`)
3. `ghcr.io/ggml-org/whisper.cpp:main-musa`: Same as `main` but compiled with MUSA support. (platforms: `linux/amd64`)
4. `ghcr.io/ggml-org/whisper.cpp:main-vulkan`: Same as `main` but compiled with Vulkan support. (platforms: `linux/amd64`)

### Usage

[Permalink: Usage](https://github.com/ggml-org/whisper.cpp#usage)

```
# Use the main tag or: cublas, main-cuda, main-intel, main-musa, main-rocm, main-vulkan.
IMAGE="ghcr.io/ggml-org/whisper.cpp:main"
MODEL_PATH="/tmp/whisper.cpp-models"
AUDIO_PATH="/tmp/whisper.cpp-audio"
AUDIO_URL="https://github.com/ggml-org/whisper.cpp/raw/refs/heads/master/samples/jfk.wav"
mkdir -p "$MODEL_PATH" "$AUDIO_PATH"
wget -O "$AUDIO_PATH/jfk.wav" "$AUDIO_URL"

# download model and persist it in a local folder
docker run -it --rm \
  -v $MODEL_PATH:/models \
  $IMAGE \
  download-ggml-model.sh base /models

# transcribe an audio file
docker run -it --rm \
  -v $MODEL_PATH:/models \
  -v $AUDIO_PATH:/audios \
  $IMAGE \
  whisper-cli -m /models/ggml-base.bin -f /audios/jfk.wav

# run the web server
docker run -it --rm \
  -p "8080:8080" \
  -v $MODEL_PATH:/models \
  $IMAGE \
  whisper-server --host 0.0.0.0 -m /models/ggml-base.bin
# then:
curl -v http://127.0.0.1:8080/inference \
  -F "file=@${AUDIO_PATH}/jfk.wav" \
  -F 'response_format=json'

# download small.en and run the bench on it using 4 threads
docker run -it --rm \
  -v $MODEL_PATH:/models \
  $IMAGE \
  download-ggml-model.sh small.en /models
docker run -it --rm \
  -v $MODEL_PATH:/models \
  $IMAGE \
  whisper-bench -m /models/ggml-small.en.bin -t 4

# the methods above use the CPU - use your GPU by sharing the device, for example, for an AMD iGPU via Vulkan:
docker run --rm \
  --device /dev/dri \
  -v $MODEL_PATH:/models \
  "ghcr.io/ggml-org/whisper.cpp:main-vulkan" \
  whisper-bench -m /models/ggml-small.en.bin -t 4
```

## Installing with Conan

[Permalink: Installing with Conan](https://github.com/ggml-org/whisper.cpp#installing-with-conan)

You can install pre-built binaries for whisper.cpp or build it from source using [Conan](https://conan.io/). Use the following command:

```
conan install --requires="whisper-cpp/[*]" --build=missing
```

For detailed instructions on how to use Conan, please refer to the [Conan documentation](https://docs.conan.io/2/).

## Limitations

[Permalink: Limitations](https://github.com/ggml-org/whisper.cpp#limitations)

- Inference only

## Real-time audio input example

[Permalink: Real-time audio input example](https://github.com/ggml-org/whisper.cpp#real-time-audio-input-example)

This is a naive example of performing real-time inference on audio from your microphone.
The [stream](https://github.com/ggml-org/whisper.cpp/blob/master/examples/stream) tool samples the audio every half a second and runs the transcription continuously.
More info is available in [issue #10](https://github.com/ggml-org/whisper.cpp/issues/10).
You will need to have [sdl2](https://wiki.libsdl.org/SDL2/Installation) installed for it to work properly.

```
cmake -B build -DWHISPER_SDL2=ON
cmake --build build -j --config Release
./build/bin/whisper-stream -m ./models/ggml-base.en.bin -t 8 --step 500 --length 5000
```

rt\_esl\_csgo\_2.mp4

## Confidence color-coding

[Permalink: Confidence color-coding](https://github.com/ggml-org/whisper.cpp#confidence-color-coding)

Adding the `--print-colors` argument will print the transcribed text using an experimental color coding strategy
to highlight words with high or low confidence:

```
./build/bin/whisper-cli -m models/ggml-base.en.bin -f samples/gb0.wav --print-colors
```

![image](https://user-images.githubusercontent.com/1991296/197356445-311c8643-9397-4e5e-b46e-0b4b4daa2530.png)

## Controlling the length of the generated text segments (experimental)

[Permalink: Controlling the length of the generated text segments (experimental)](https://github.com/ggml-org/whisper.cpp#controlling-the-length-of-the-generated-text-segments-experimental)

For example, to limit the line length to a maximum of 16 characters, simply add `-ml 16`:

```
$ ./build/bin/whisper-cli -m ./models/ggml-base.en.bin -f ./samples/jfk.wav -ml 16

whisper_model_load: loading model from './models/ggml-base.en.bin'
...
system_info: n_threads = 4 / 10 | AVX2 = 0 | AVX512 = 0 | NEON = 1 | FP16_VA = 1 | WASM_SIMD = 0 | BLAS = 1 |

main: processing './samples/jfk.wav' (176000 samples, 11.0 sec), 4 threads, 1 processors, lang = en, task = transcribe, timestamps = 1 ...

[00:00:00.000 --> 00:00:00.850]   And so my
[00:00:00.850 --> 00:00:01.590]   fellow
[00:00:01.590 --> 00:00:04.140]   Americans, ask
[00:00:04.140 --> 00:00:05.660]   not what your
[00:00:05.660 --> 00:00:06.840]   country can do
[00:00:06.840 --> 00:00:08.430]   for you, ask
[00:00:08.430 --> 00:00:09.440]   what you can do
[00:00:09.440 --> 00:00:10.020]   for your
[00:00:10.020 --> 00:00:11.000]   country.
```

## Word-level timestamp (experimental)

[Permalink: Word-level timestamp (experimental)](https://github.com/ggml-org/whisper.cpp#word-level-timestamp-experimental)

The `--max-len` argument can be used to obtain word-level timestamps. Simply use `-ml 1`:

```
$ ./build/bin/whisper-cli -m ./models/ggml-base.en.bin -f ./samples/jfk.wav -ml 1

whisper_model_load: loading model from './models/ggml-base.en.bin'
...
system_info: n_threads = 4 / 10 | AVX2 = 0 | AVX512 = 0 | NEON = 1 | FP16_VA = 1 | WASM_SIMD = 0 | BLAS = 1 |

main: processing './samples/jfk.wav' (176000 samples, 11.0 sec), 4 threads, 1 processors, lang = en, task = transcribe, timestamps = 1 ...

[00:00:00.000 --> 00:00:00.320]
[00:00:00.320 --> 00:00:00.370]   And
[00:00:00.370 --> 00:00:00.690]   so
[00:00:00.690 --> 00:00:00.850]   my
[00:00:00.850 --> 00:00:01.590]   fellow
[00:00:01.590 --> 00:00:02.850]   Americans
[00:00:02.850 --> 00:00:03.300]  ,
[00:00:03.300 --> 00:00:04.140]   ask
[00:00:04.140 --> 00:00:04.990]   not
[00:00:04.990 --> 00:00:05.410]   what
[00:00:05.410 --> 00:00:05.660]   your
[00:00:05.660 --> 00:00:06.260]   country
[00:00:06.260 --> 00:00:06.600]   can
[00:00:06.600 --> 00:00:06.840]   do
[00:00:06.840 --> 00:00:07.010]   for
[00:00:07.010 --> 00:00:08.170]   you
[00:00:08.170 --> 00:00:08.190]  ,
[00:00:08.190 --> 00:00:08.430]   ask
[00:00:08.430 --> 00:00:08.910]   what
[00:00:08.910 --> 00:00:09.040]   you
[00:00:09.040 --> 00:00:09.320]   can
[00:00:09.320 --> 00:00:09.440]   do
[00:00:09.440 --> 00:00:09.760]   for
[00:00:09.760 --> 00:00:10.020]   your
[00:00:10.020 --> 00:00:10.510]   country
[00:00:10.510 --> 00:00:11.000]  .
```

## Speaker segmentation via tinydiarize (experimental)

[Permalink: Speaker segmentation via tinydiarize (experimental)](https://github.com/ggml-org/whisper.cpp#speaker-segmentation-via-tinydiarize-experimental)

More information about this approach is available here: [#1058](https://github.com/ggml-org/whisper.cpp/pull/1058)

Sample usage:

```
# download a tinydiarize compatible model
./models/download-ggml-model.sh small.en-tdrz

# run as usual, adding the "-tdrz" command-line argument
./build/bin/whisper-cli -f ./samples/a13.wav -m ./models/ggml-small.en-tdrz.bin -tdrz
...
main: processing './samples/a13.wav' (480000 samples, 30.0 sec), 4 threads, 1 processors, lang = en, task = transcribe, tdrz = 1, timestamps = 1 ...
...
[00:00:00.000 --> 00:00:03.800]   Okay Houston, we've had a problem here. [SPEAKER_TURN]
[00:00:03.800 --> 00:00:06.200]   This is Houston. Say again please. [SPEAKER_TURN]
[00:00:06.200 --> 00:00:08.260]   Uh Houston we've had a problem.
[00:00:08.260 --> 00:00:11.320]   We've had a main beam up on a volt. [SPEAKER_TURN]
[00:00:11.320 --> 00:00:13.820]   Roger main beam interval. [SPEAKER_TURN]
[00:00:13.820 --> 00:00:15.100]   Uh uh [SPEAKER_TURN]
[00:00:15.100 --> 00:00:18.020]   So okay stand, by thirteen we're looking at it. [SPEAKER_TURN]
[00:00:18.020 --> 00:00:25.740]   Okay uh right now uh Houston the uh voltage is uh is looking good um.
[00:00:27.620 --> 00:00:29.940]   And we had a a pretty large bank or so.
```

## Karaoke-style movie generation (experimental)

[Permalink: Karaoke-style movie generation (experimental)](https://github.com/ggml-org/whisper.cpp#karaoke-style-movie-generation-experimental)

The [whisper-cli](https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli) example provides support for output of karaoke-style movies, where the
currently pronounced word is highlighted. Use the `-owts` argument and run the generated bash script.
This requires to have `ffmpeg` installed.

Here are a few _"typical"_ examples:

```
./build/bin/whisper-cli -m ./models/ggml-base.en.bin -f ./samples/jfk.wav -owts
source ./samples/jfk.wav.wts
ffplay ./samples/jfk.wav.mp4
```

jfk.wav.mp4

* * *

```
./build/bin/whisper-cli -m ./models/ggml-base.en.bin -f ./samples/mm0.wav -owts
source ./samples/mm0.wav.wts
ffplay ./samples/mm0.wav.mp4
```

mm0.wav.mp4

* * *

```
./build/bin/whisper-cli -m ./models/ggml-base.en.bin -f ./samples/gb0.wav -owts
source ./samples/gb0.wav.wts
ffplay ./samples/gb0.wav.mp4
```

gb0.wav.mp4

* * *

## Video comparison of different models

[Permalink: Video comparison of different models](https://github.com/ggml-org/whisper.cpp#video-comparison-of-different-models)

Use the [scripts/bench-wts.sh](https://github.com/ggml-org/whisper.cpp/blob/master/scripts/bench-wts.sh) script to generate a video in the following format:

```
./scripts/bench-wts.sh samples/jfk.wav
ffplay ./samples/jfk.wav.all.mp4
```

jfk.wav.all.mp4

* * *

## Benchmarks

[Permalink: Benchmarks](https://github.com/ggml-org/whisper.cpp#benchmarks)

In order to have an objective comparison of the performance of the inference across different system configurations,
use the [whisper-bench](https://github.com/ggml-org/whisper.cpp/blob/master/examples/bench) tool. The tool simply runs the Encoder part of the model and prints how much time it
took to execute it. The results are summarized in the following Github issue:

[Benchmark results](https://github.com/ggml-org/whisper.cpp/issues/89)

Additionally a script to run whisper.cpp with different models and audio files is provided [bench.py](https://github.com/ggml-org/whisper.cpp/blob/master/scripts/bench.py).

You can run it with the following command, by default it will run against any standard model in the models folder.

```
python3 scripts/bench.py -f samples/jfk.wav -t 2,4,8 -p 1,2
```

It is written in python with the intention of being easy to modify and extend for your benchmarking use case.

It outputs a csv file with the results of the benchmarking.

## `ggml` format

[Permalink: ggml format](https://github.com/ggml-org/whisper.cpp#ggml-format)

The original models are converted to a custom binary format. This allows to pack everything needed into a single file:

- model parameters
- mel filters
- vocabulary
- weights

You can download the converted models using the [models/download-ggml-model.sh](https://github.com/ggml-org/whisper.cpp/blob/master/models/download-ggml-model.sh) script
or manually from here:

- [https://huggingface.co/ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp)

For more details, see the conversion script [models/convert-pt-to-ggml.py](https://github.com/ggml-org/whisper.cpp/blob/master/models/convert-pt-to-ggml.py) or [models/README.md](https://github.com/ggml-org/whisper.cpp/blob/master/models/README.md).

## [Bindings](https://github.com/ggml-org/whisper.cpp/discussions/categories/bindings)

[Permalink: Bindings](https://github.com/ggml-org/whisper.cpp#bindings)

- [x]  Rust: [tazz4843/whisper-rs](https://github.com/tazz4843/whisper-rs) \| [#310](https://github.com/ggml-org/whisper.cpp/discussions/310)
- [x]  JavaScript: [bindings/javascript](https://github.com/ggml-org/whisper.cpp/blob/master/bindings/javascript) \| [#309](https://github.com/ggml-org/whisper.cpp/discussions/309)
  - React Native (iOS / Android): [whisper.rn](https://github.com/mybigday/whisper.rn)
- [x]  Go: [bindings/go](https://github.com/ggml-org/whisper.cpp/blob/master/bindings/go) \| [#312](https://github.com/ggml-org/whisper.cpp/discussions/312)
- [x] Java:

  - [GiviMAD/whisper-jni](https://github.com/GiviMAD/whisper-jni)
- [x]  Ruby: [bindings/ruby](https://github.com/ggml-org/whisper.cpp/blob/master/bindings/ruby) \| [#507](https://github.com/ggml-org/whisper.cpp/discussions/507)
- [x]  Objective-C / Swift: [ggml-org/whisper.spm](https://github.com/ggml-org/whisper.spm) \| [#313](https://github.com/ggml-org/whisper.cpp/discussions/313)
  - [exPHAT/SwiftWhisper](https://github.com/exPHAT/SwiftWhisper)
- [x]  .NET: \| [#422](https://github.com/ggml-org/whisper.cpp/discussions/422)
  - [sandrohanea/whisper.net](https://github.com/sandrohanea/whisper.net)
  - [NickDarvey/whisper](https://github.com/NickDarvey/whisper)
- [x]  Python: \| [#9](https://github.com/ggml-org/whisper.cpp/issues/9)
  - [stlukey/whispercpp.py](https://github.com/stlukey/whispercpp.py) (Cython)
  - [AIWintermuteAI/whispercpp](https://github.com/AIWintermuteAI/whispercpp) (Updated fork of aarnphm/whispercpp)
  - [aarnphm/whispercpp](https://github.com/aarnphm/whispercpp) (Pybind11)
  - [abdeladim-s/pywhispercpp](https://github.com/abdeladim-s/pywhispercpp) (Pybind11)
- [x]  R: [bnosac/audio.whisper](https://github.com/bnosac/audio.whisper)
- [x]  Unity: [macoron/whisper.unity](https://github.com/Macoron/whisper.unity)

## XCFramework

[Permalink: XCFramework](https://github.com/ggml-org/whisper.cpp#xcframework)

The XCFramework is a precompiled version of the library for iOS, visionOS, tvOS,
and macOS. It can be used in Swift projects without the need to compile the
library from source. For example, the v1.7.5 version of the XCFramework can be
used as follows:

```
// swift-tools-version: 5.10
// The swift-tools-version declares the minimum version of Swift required to build this package.

import PackageDescription

let package = Package(
    name: "Whisper",
    targets: [\
        .executableTarget(\
            name: "Whisper",\
            dependencies: [\
                "WhisperFramework"\
            ]),\
        .binaryTarget(\
            name: "WhisperFramework",\
            url: "https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.5/whisper-v1.7.5-xcframework.zip",\
            checksum: "c7faeb328620d6012e130f3d705c51a6ea6c995605f2df50f6e1ad68c59c6c4a"\
        )\
    ]
)
```

## Voice Activity Detection (VAD)

[Permalink: Voice Activity Detection (VAD)](https://github.com/ggml-org/whisper.cpp#voice-activity-detection-vad)

Support for Voice Activity Detection (VAD) can be enabled using the `--vad`
argument to `whisper-cli`. In addition to this option a VAD model is also
required.

The way this works is that first the audio samples are passed through
the VAD model which will detect speech segments. Using this information,
only the speech segments that are detected are extracted from the original audio
input and passed to whisper for processing. This reduces the amount of audio
data that needs to be processed by whisper and can significantly speed up the
transcription process.

The following VAD models are currently supported:

### Silero-VAD

[Permalink: Silero-VAD](https://github.com/ggml-org/whisper.cpp#silero-vad)

[Silero-vad](https://github.com/snakers4/silero-vad) is a lightweight VAD model
written in Python that is fast and accurate.

Models can be downloaded by running the following command on Linux or MacOS:

```
$ ./models/download-vad-model.sh silero-v6.2.0
Downloading ggml model silero-v6.2.0 from 'https://huggingface.co/ggml-org/whisper-vad' ...
ggml-silero-v6.2.0.bin        100%[==============================================>] 864.35K  --.-KB/s    in 0.04s
Done! Model 'silero-v6.2.0' saved in '/path/models/ggml-silero-v6.2.0.bin'
You can now use it like this:

  $ ./build/bin/whisper-cli -vm /path/models/ggml-silero-v6.2.0.bin --vad -f samples/jfk.wav -m models/ggml-base.en.bin
```

And the following command on Windows:

```
> .\models\download-vad-model.cmd silero-v6.2.0
Downloading vad model silero-v6.2.0...
Done! Model silero-v6.2.0 saved in C:\Users\danie\work\ai\whisper.cpp\ggml-silero-v6.2.0.bin
You can now use it like this:

C:\path\build\bin\Release\whisper-cli.exe -vm C:\path\ggml-silero-v6.2.0.bin --vad -m models/ggml-base.en.bin -f samples\jfk.wav
```

To see a list of all available models, run the above commands without any
arguments.

This model can be also be converted manually to ggml using the following command:

```
$ python3 -m venv venv && source venv/bin/activate
$ (venv) pip install silero-vad
$ (venv) $ python models/convert-silero-vad-to-ggml.py --output models/silero.bin
Saving GGML Silero-VAD model to models/silero-v6.2.0-ggml.bin
```

And it can then be used with whisper as follows:

```
$ ./build/bin/whisper-cli \
   --file ./samples/jfk.wav \
   --model ./models/ggml-base.en.bin \
   --vad \
   --vad-model ./models/silero-v6.2.0-ggml.bin
```

### VAD Options

[Permalink: VAD Options](https://github.com/ggml-org/whisper.cpp#vad-options)

- --vad-threshold: Threshold probability for speech detection. A probability
for a speech segment/frame above this threshold will be considered as speech.

- --vad-min-speech-duration-ms: Minimum speech duration in milliseconds. Speech
segments shorter than this value will be discarded to filter out brief noise or
false positives.

- --vad-min-silence-duration-ms: Minimum silence duration in milliseconds. Silence
periods must be at least this long to end a speech segment. Shorter silence
periods will be ignored and included as part of the speech.

- --vad-max-speech-duration-s: Maximum speech duration in seconds. Speech segments
longer than this will be automatically split into multiple segments at silence
points exceeding 98ms to prevent excessively long segments.

- --vad-speech-pad-ms: Speech padding in milliseconds. Adds this amount of padding
before and after each detected speech segment to avoid cutting off speech edges.

- --vad-samples-overlap: Amount of audio to extend from each speech segment into
the next one, in seconds (e.g., 0.10 = 100ms overlap). This ensures speech isn't
cut off abruptly between segments when they're concatenated together.


## Examples

[Permalink: Examples](https://github.com/ggml-org/whisper.cpp#examples)

There are various examples of using the library for different projects in the [examples](https://github.com/ggml-org/whisper.cpp/blob/master/examples) folder.
Some of the examples are even ported to run in the browser using WebAssembly. Check them out!

| Example | Web | Description |
| --- | --- | --- |
| [whisper-cli](https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli) | [whisper.wasm](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.wasm) | Tool for translating and transcribing audio using Whisper |
| [whisper-bench](https://github.com/ggml-org/whisper.cpp/blob/master/examples/bench) | [bench.wasm](https://github.com/ggml-org/whisper.cpp/blob/master/examples/bench.wasm) | Benchmark the performance of Whisper on your machine |
| [whisper-stream](https://github.com/ggml-org/whisper.cpp/blob/master/examples/stream) | [stream.wasm](https://github.com/ggml-org/whisper.cpp/blob/master/examples/stream.wasm) | Real-time transcription of raw microphone capture |
| [whisper-command](https://github.com/ggml-org/whisper.cpp/blob/master/examples/command) | [command.wasm](https://github.com/ggml-org/whisper.cpp/blob/master/examples/command.wasm) | Basic voice assistant example for receiving voice commands from the mic |
| [whisper-server](https://github.com/ggml-org/whisper.cpp/blob/master/examples/server) |  | HTTP transcription server with OAI-like API |
| [whisper-talk-llama](https://github.com/ggml-org/whisper.cpp/blob/master/examples/talk-llama) |  | Talk with a LLaMA bot |
| [whisper.objc](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.objc) |  | iOS mobile application using whisper.cpp |
| [whisper.swiftui](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.swiftui) |  | SwiftUI iOS / macOS application using whisper.cpp |
| [whisper.android](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.android) |  | Android mobile application using whisper.cpp |
| [whisper.nvim](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.nvim) |  | Speech-to-text plugin for Neovim |
| [generate-karaoke.sh](https://github.com/ggml-org/whisper.cpp/blob/master/examples/generate-karaoke.sh) |  | Helper script to easily [generate a karaoke video](https://youtu.be/uj7hVta4blM) of raw audio capture |
| [livestream.sh](https://github.com/ggml-org/whisper.cpp/blob/master/examples/livestream.sh) |  | [Livestream audio transcription](https://github.com/ggml-org/whisper.cpp/issues/185) |
| [yt-wsp.sh](https://github.com/ggml-org/whisper.cpp/blob/master/examples/yt-wsp.sh) |  | Download + transcribe and/or translate any VOD [(original)](https://gist.github.com/DaniruKun/96f763ec1a037cc92fe1a059b643b818) |
| [wchess](https://github.com/ggml-org/whisper.cpp/blob/master/examples/wchess) | [wchess.wasm](https://github.com/ggml-org/whisper.cpp/blob/master/examples/wchess) | Voice-controlled chess |

## [Discussions](https://github.com/ggml-org/whisper.cpp/discussions)

[Permalink: Discussions](https://github.com/ggml-org/whisper.cpp#discussions)

If you have any kind of feedback about this project feel free to use the Discussions section and open a new topic.
You can use the [Show and tell](https://github.com/ggml-org/whisper.cpp/discussions/categories/show-and-tell) category
to share your own projects that use `whisper.cpp`. If you have a question, make sure to check the
[Frequently asked questions (#126)](https://github.com/ggml-org/whisper.cpp/discussions/126) discussion.

## About

Port of OpenAI's Whisper model in C/C++

### Topics

[inference](https://github.com/topics/inference) [openai](https://github.com/topics/openai) [speech-recognition](https://github.com/topics/speech-recognition) [speech-to-text](https://github.com/topics/speech-to-text) [transformer](https://github.com/topics/transformer) [whisper](https://github.com/topics/whisper)

### Resources

[Readme](https://github.com/ggml-org/whisper.cpp#readme-ov-file)

[MIT license](https://github.com/ggml-org/whisper.cpp#MIT-1-ov-file)

### Contributing

[Contributing](https://github.com/ggml-org/whisper.cpp#contributing-ov-file)

[Activity](https://github.com/ggml-org/whisper.cpp/activity)

[Custom properties](https://github.com/ggml-org/whisper.cpp/custom-properties)

### Stars

**55.9k** stars

### Watchers

**418** watching

### Forks

[**6.4k** forks](https://github.com/ggml-org/whisper.cpp/forks)

[Report repository](https://github.com/contact/report-content?content_url=https%3A%2F%2Fgithub.com%2Fggml-org%2Fwhisper.cpp&report=ggml-org+%28user%29)

## [Releases](https://github.com/ggml-org/whisper.cpp/releases) 47 (47)

[v1.9.6Latest\\
\\
2 weeks agoNov 23, 2026](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6)

[\+ 46 releases](https://github.com/ggml-org/whisper.cpp/releases)

## [Contributors](https://github.com/ggml-org/whisper.cpp/graphs/contributors) 1,232 (1,232)

- [![@ggerganov](https://avatars.githubusercontent.com/u/1991296?s=64&v=4)](https://github.com/ggerganov)
- [![@jeffbolznv](https://avatars.githubusercontent.com/u/8260565?s=64&v=4)](https://github.com/jeffbolznv)
- [![@JohannesGaessler](https://avatars.githubusercontent.com/u/18492268?s=64&v=4)](https://github.com/JohannesGaessler)
- [![@danbev](https://avatars.githubusercontent.com/u/432351?s=64&v=4)](https://github.com/danbev)
- [![@slaren](https://avatars.githubusercontent.com/u/2141330?s=64&v=4)](https://github.com/slaren)
- [![@lhez](https://avatars.githubusercontent.com/u/91686602?s=64&v=4)](https://github.com/lhez)
- [![@am17an](https://avatars.githubusercontent.com/u/2929750?s=64&v=4)](https://github.com/am17an)
- [![@0cc4m](https://avatars.githubusercontent.com/u/11707594?s=64&v=4)](https://github.com/0cc4m)
- [![@max-krasnyansky](https://avatars.githubusercontent.com/u/1380796?s=64&v=4)](https://github.com/max-krasnyansky)
- [![@arthw](https://avatars.githubusercontent.com/u/14088817?s=64&v=4)](https://github.com/arthw)
- [![@CISC](https://avatars.githubusercontent.com/u/1629204?s=64&v=4)](https://github.com/CISC)
- [![@IMbackK](https://avatars.githubusercontent.com/u/13803414?s=64&v=4)](https://github.com/IMbackK)
- [![@taronaeo](https://avatars.githubusercontent.com/u/57927438?s=64&v=4)](https://github.com/taronaeo)
- [![@ServeurpersoCom](https://avatars.githubusercontent.com/u/4873680?s=64&v=4)](https://github.com/ServeurpersoCom)

[\+ 1,218 contributors](https://github.com/ggml-org/whisper.cpp/graphs/contributors)

## Languages

- [C++52.1%](https://github.com/ggml-org/whisper.cpp/search?l=c%2B%2B)
- [C29.4%](https://github.com/ggml-org/whisper.cpp/search?l=c)
- [Cuda8.8%](https://github.com/ggml-org/whisper.cpp/search?l=cuda)
- [Metal2.7%](https://github.com/ggml-org/whisper.cpp/search?l=metal)
- [GLSL1.4%](https://github.com/ggml-org/whisper.cpp/search?l=glsl)
- [CMake1%](https://github.com/ggml-org/whisper.cpp/search?l=cmake)
- [Other4.6%](https://github.com/ggml-org/whisper.cpp/search?l=Other)

You can’t perform that action at this time.