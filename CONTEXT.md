# Arena repository context

Start here for **where to work**, then read [AGENT-GUIDE.md](AGENT-GUIDE.md) for how to work. Existing [AGENTS.md](AGENTS.md) is authoritative for branch, ownership and handoff rules. This map is a navigation aid, not a new specification, status ledger or claim of musical quality.

**Map baseline:** active Waveyard development tree at `406eaa08a08347989e81ac8bc34293eabf5b31a0` (2027-01-01). Inventory covered all 2,739 tracked paths at this revision, grouped by subsystem; the file map is deliberately selective (core entry points, shared contracts and high-information implementation files), not a dump of source. Verify the active ref and file paths before each task.

## Architecture and ownership

Arena is a local-first AI workspace with an Electron desktop distribution and a Vite/React web interface. It includes Core runtime (chat, rooms, council/congress, workers, models, security), Spaces, Arcade, College, archive, creative/media tools and Waveyard music. Waveyard spans library/Session listening and live stem changes, Studio arrangements, analysis, separation, preview, Keep/reopen and export.

| Directory | Responsibility and entry |
| --- | --- |
| `artifacts/arenaforge/` | React UI; `src/main.tsx` → `App.tsx` → `routes.ts` → page and feature components. The `src/app/` names do not imply a Next.js runtime. |
| `artifacts/api-server/` | Express API; `src/index.ts` starts services, `app.ts` handles middleware, `imported-routes.ts` registers ported route handlers. |
| `artifacts/mockup-sandbox/` | Separate prototype/mockup Vite app; not the production Waveyard client. |
| `lib/arena/` | Shared `@workspace/arena` engine, explicit package exports, domain logic, worker code, browser audio hooks, desktop SQL migrations. |
| `lib/db/` | Drizzle PostgreSQL client, schemas, generated DB types and development DB wiring. |
| `lib/api-spec/`, `lib/api-zod/`, `lib/api-client-react/` | OpenAPI source → Orval-generated validation/types and React Query client. |
| `desktop/` | Electron packaging, local data/runtime supervision, embedded PostgreSQL, FFmpeg, native capture and arcade hosts, Windows acceptance. |
| `scripts/` | Focused smoke, browser and musical acceptance tooling; fixture generation and analysis. Not production routes. |
| `.github/workflows/` | Hosted verification gates for browser timing, DB/worker, quality/full-song/semantic timing, Arcade, Windows packaging and isolation. |
| `docs/` | Current and historical audit, handoff, product decisions, benchmark/acceptance evidence. Start with current headings and linked documents. |
| `research/` | Research references and evidence; not a substitute for product source or current tests. |
| `.agents/`, `replit.md` | Existing tool/workspace guidance and historical agent context. Not app runtime code. |

### Runtime stack and dependency purpose

- Node 22+ and pnpm 10.26.1 workspace; TypeScript, ESM, explicit package exports, alias imports. See `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`.
- React 19 + Vite + Wouter route/UI navigation, React Query for API state, Tailwind/Radix-style UI primitives, Zod for validation; `artifacts/arenaforge/package.json` declares frontend packages (many Vite/client packages are build dependencies).
- Express + Pino for HTTP and bounded logs; Drizzle + `pg` for PostgreSQL. PGlite is a disposable local test DB; Redis/BullMQ are queue infrastructure, with explicit local worker routing when appropriate.
- Electron wraps the production web/API, embedded PostgreSQL and native helpers. FFmpeg/FFprobe decode/encode/probe; onnxruntime-node handles Standard separation, pinned Demucs local Python handles Deep4/Deep6. Optional local ASR/semantic rhythm models have separate evidence/provisioning; never silently download or claim their output as musical truth.
- Web Audio handles live monitoring and preview; saved arrangement/export use explicit PCM/tempo/mix contracts. Playwright/Core tests browser behavior. WebAuthn + device/session authorization protect hosted requests; local desktop loopback gate is a different trust mode.
- Local/remote model services (e.g. Ollama, WebLLM, REA/browser execution) are routed by runtime policy; do not implicitly enable a provider, credentials or paid service. OpenAPI/Orval owns generated public client contracts; some imported route clients use explicit domain contracts.

## Critical file map

Paths below are relative to repo root; grouped path prefixes keep the map compact. Use exact path + `rg -n` for symbols before reading surrounding functions.

### Entry points, contracts and cross-domain Core

| File | What to open it for |
| --- | --- |
| `artifacts/arenaforge/src/main.tsx`, `App.tsx`, `routes.ts` | Browser bootstrap, app shell/provider setup, lazy feature routes. |
| `artifacts/arenaforge/src/components/Nav.tsx` | Main feature navigation and workspace shell behavior. |
| `artifacts/arenaforge/vite.config.ts`, `src/waveyard-remote-main.tsx` | Vite configuration and separate local Waveyard remote client entry. |
| `artifacts/api-server/src/index.ts` | Real API startup, local worker registration, recovery, listen and shutdown ordering. |
| `artifacts/api-server/src/app.ts`, `artifacts/api-server/src/routes/imported.ts`, `artifacts/api-server/src/imported-routes.ts` | HTTP middleware/loopback protection, imported route adapter and registration. |
| `artifacts/api-server/src/imported/` | Route folders by domain: projects, rooms/chat/council, spaces, archive, arcade, college, studio, identity/privacy, models, tools, Waveyard. |
| `lib/db/src/index.ts`, `lib/db/src/schema/arena.ts`, `identitySchema.ts`, `college.ts`, `waveyardSchema.ts` | DB access and schema authority for core, device/auth, college and music. |
| `lib/arena/desktop-migrations/` | Ordered desktop SQL migrations; update alongside schema when changing persisted data. |
| `lib/api-spec/openapi.yaml`, `orval.config.ts` | Public API contract/code generation entry. Generated files live under the API client/Zod packages. |
| `lib/arena/package.json` | Explicit supported cross-package import surface; add exports for genuinely new shared modules. |
| `lib/arena/src/lib/executionSession.ts`, `sessionLifecycle.ts`, `workerExecutor.ts` | Execution state, lifecycle and worker execution boundaries. |
| `lib/arena/src/lib/runtime.ts`, `executionPolicy.ts`, `localEngine.ts`, `models.ts` | Runtime/model availability, routing and policy; distinguish local/remote support. |
| `lib/arena/src/lib/arenaRooms.ts`, `chatRunner.ts`, `completeCouncilSession.ts`, `orchestrator.ts` | Room/chat/council/orchestrator workflows and persisted outputs. |
| `lib/arena/src/lib/workforceRuntime.ts`, `workforceResolver.ts`, `toolEffectService.ts` | Resolve workers, execution ownership and controlled tool effects. |
| `lib/arena/src/lib/authorization.ts`, `requestIdentity.ts`, `identityService.ts`, `authenticationCeremony.ts` | Session/device/credential verification and request identity. |
| `lib/arena/src/lib/privacy.ts`, `encryptedBlobStore.ts`, `security/` | Data privacy, protected blob storage and security policy. |

### Other product domains

All have corresponding page/component under `artifacts/arenaforge/src/{app,components}` and actual imported API handlers. Do not edit large unrelated regions for a Waveyard task.

| Core paths | Responsibility |
| --- | --- |
| `lib/arena/src/lib/spaces.ts`, `spaces/`; `artifacts/arenaforge/src/app/spaces/` | Browser/missions workspace, approvals, profiles, execution, evidence. |
| `lib/arena/src/lib/games/`, `arcadeStore.ts`; `artifacts/arenaforge/src/components/ArcadeForge.tsx` | Game validation, sandbox, catalog/mod workflows, native game admission. |
| `desktop/arcade/`, `desktop/native/arcade-host.cpp` | Local game/compatibility hosts, source packages, build and profile isolation. |
| `lib/arena/src/lib/college.ts`, `college/`; `artifacts/arenaforge/src/app/college/` | Timetable, curriculum/class execution, faculty context and governance. |
| `lib/arena/src/lib/archive.ts`, `archiveAssistant.ts`, `archive-assistant/`, `archive-reasoning/` | Archive context, retrieval/validation and temporal/evidence reasoning. |
| `lib/arena/src/lib/modelHub/`, `foundry.ts`, `assistantTools.ts` | Model/agent connection, bridge and tooling; provider settings/approval separate. |
| `lib/arena/src/lib/creative/`, `studio/`, `cut/`, `luma/`, `mediaArchive/` | Media generation, research, video/captions, render/export and archive. |
| `lib/arena/src/lib/personalisation/`, `preferences.ts`, `mind.ts`, `ratings.ts` | Preference, personal context and evaluation logic. |

### Waveyard: library, playback and source jobs

In this section **W** = `lib/arena/src/lib/waveyard/`; **UI** = `artifacts/arenaforge/src/components/waveyard/`; **API** = `artifacts/api-server/src/imported/`.

| File or feature path | What to open it for |
| --- | --- |
| `artifacts/arenaforge/src/app/waveyard/`, UI `library/MusicHome.tsx`, `SessionExperience.tsx` | Library/session entry, active song/queue, role picks, contextual discovery. |
| UI `library/TrackPlayer.tsx`, `LiveStemSwapPicker.tsx`, `CamelotWheel.tsx` | Source audition, live donor review/swap controls, key/tempo browsing and role-focus evidence. |
| W `library/service.ts`, `session-service.ts` | Library source/job identity, current selected bank, Session persistence and Studio handoff. |
| W `library/session-logic.ts`, `session-save-queue.ts`, `player-logic.ts`, `playback-stem-bank.ts` | Queue/cue/role state, exact current PCM bank and accepted playback geometry. |
| W `library/live-passage.ts`, `lead-clock-witness.ts`, `lead-groove.ts` | Source-bound role placement and live fit evidence; unverified is not a fit. |
| W `library/camelot-wheel.ts`, `discovery-drum-texture.ts`, `discovery-vocal-role.ts`, `discovery-vocal-pitch.ts` | Contextual ordering within existing key/tempo tiers; not guaranteed musical compatibility. |
| W `useStemTransport.ts`, `pcm16-wav-range-reader.ts`, `audio-context-resume.ts` | Shared source PCM clock, range validation, browser transport/start/recovery. |
| API `library/`, `waveyard/projects/[id]/source-intake/route.ts`, `sources/`, `assets/` | Owner-scoped library, source ingestion, asset range/metadata routes. |
| W `storage.ts`, `audio.ts`, `measure/pcm.ts` | Local storage, bounded source identity, PCM WAV/FFmpeg decode. |
| W `separation/modes.ts`, `mdx.ts`, `deep.ts`, `provision-runtime.ts`, `provision-store.ts` | Standard/Deep model paths, provisioning and runtime state. |
| W `worker-local/index.ts`, `broker.ts`, `runtime-policy.ts`, `separation.ts`, `recovery.ts` | Real processors, local dispatch, selected model execution, restart/recovery and complete bank publication. |
| W `worker-local/analysis.ts`, `stem-analysis.ts`, `sections.ts`, `section-beat-grid.ts`, `semantic-timing-job.ts` | Source/role analyses and checksum-bound structure/semantic timing evidence; separate from accepted plans. |
| W `conversion/jobs.ts`, `library/audio-backup.ts`, `audio-restore.ts` | Owner-scoped conversion, backup and exact original/selected role restoration. |

### Waveyard: arrangement, musical planning and export

| File or feature path | What to open it for |
| --- | --- |
| UI `StudioCore.tsx`, `studio/MashupStudio.tsx`, `NativeSourceAudition.tsx`, `NativeDirectionAudition.tsx` | Main editable Studio, full-length planning, current source/role routing and verified preview/Keep controls. |
| UI `studio/native-source-audition.ts`, `NativeRoutingPlayer.tsx`, `types.ts`, `remix-response.ts` | Client contracts, source/bank/fingerprint validation, audible routed preview and persisted response mapping. |
| API `waveyard/projects/[id]/mashup/route.ts`, `native-source-clock.ts`, `native-bank-identity.ts` | Native/generic plan/render/save orchestration, actual source-clock checks, selected complete bank identity. Locate action and helper before reading the large route. |
| W `studio/mashup.ts`, `mashup-sources.ts`, `mashup-bed.ts`, `mashup-mix-bus.ts` | Generic fit/placement, profile loading, explicit role composition and rendering level/pan/headroom. |
| W `studio/native-lead-role-clock.ts`, `native-lead-role-render.ts`, `local-tempo-map.ts` | Native role/entry/pass geometry, prepared waveform, persisted map/range and exact rendering reconstruction. |
| W `studio/native-whole-vocal-pocket.ts`, `native-local-vocal-fit.ts`, `native-local-vocal-phrase.ts`, `phrase-continuity/` | Source-local and held-out pocket/phrase evidence; do not equate physical pulse with verified semantic timing. |
| W `studio/native-role-harmony.ts`, `native-harmony-core.ts`, `full-length-vocal-harmony.ts` | Retained-role harmonic context and independently checked pitch/placement evidence. |
| W `studio/native-automatic-vocal-outro.ts`, `native-structural-vocal-outro.ts`, `protected-vocal-timing.ts` | Whole-first-performance and ending/quiet cut safeguards with optional local protected intervals. |
| W `studio/native-rhythm-bank-comparison.ts`, `measure/raw-bank-streaming.ts` | Complete-bank comparative metrics and explicit owner-only raw source reconstruction snapshot; both use shared raw power/window accounting. Descriptive, never role purity or automatic selection. |
| UI `studio/LocalVocalTranscript.tsx`, `LocalSemanticTiming.tsx` | Local source-bound optional timing support, local transcript text and explicit consent. |
| UI `studio/FittedVocalRefinement.tsx`, `VocalDraftPreference.tsx`, `checked-offset-audition.ts` | Checked reversible draft alternatives, explicit owner choice receipt, no implicit global learning or automatic edit. |
| API `remixes/[id]/clips/batch-edit/refine-fitted-vocal.ts`, `remixes/[id]/vocal-draft-preferences/route.ts` | Exact current draft evidence, signed preview/edit request and explicit recorded preference. |
| `waveyard/projects/[id]/native-audition-preferences/route.ts`, `mashup/native-drum-feedback.ts`, UI `NativeDrumAuditionFeedback.tsx` | Private owner feedback for an exact ordinary D-only rendered plan and ordered current source banks. No audio, lyrics or token persisted; explicit choice only after current playback starts. Independent paginated project history and erasure, source/job/project cascade. No automatic ranking, refusal, Keep, playback change or database-wide wipe expansion. |
| W `studio/draft-vocal-refinement.ts`, `draft-tempo-map-translation.ts` | Verified prepared-slice mapping and local draft boundaries, preserve source semantics. |
| UI `studio/ArrangementTimeline.tsx`, `MixerConsole.tsx`, `VersionHistory.tsx`; W `useArrangementPreview.ts` | Editing, automation/mix state, version restore, browser preview graph. |
| W `studio/session-peak-mix-contract.ts`, `session-peak-stereo-pan.ts`, `worker-local/session-peak-static-render.ts` | Explicit verified one-track handoff mix contract; shared static pan/level semantics, separate from legacy snapshots. |
| API `remixes/`, `exports/`; W `worker-local/export.ts`, `offline-stereo-peak-render.ts` | Saved clip maps/version lifecycle, export job and offline PCM/mix rendering. |

### Desktop and verification

| File | Responsibility |
| --- | --- |
| `desktop/main.mjs`, `database.mjs`, `data-paths.mjs`, `process-tree.mjs` | Electron lifecycle, embedded DB, isolated profile paths and process supervision. |
| `desktop/build.mjs`, `desktop/electron-builder.cjs`, `desktop/Start-Windows.ps1` | Package build/installer, Windows resource preflight and staging cleanup. |
| `desktop/waveyard-audio.mjs`, `desktop/native/waveyard-capture-host.cpp`, `desktop/ffmpeg-bundle.mjs` | Local capture, playback helpers and packaged decoder availability. |
| `scripts/waveyard-live-stems.mjs`, `waveyard-browser-acceptance-matrix.mjs` | Generated/controlled live player, queue/swap, Studio handoff and browser PCM recovery checks. |
| `scripts/waveyard-vocal-draft-preference-browser.mjs`, `waveyard-native-fault-acceptance.mjs` | Focused browser tests for explicit draft choices and native fault recovery. |
| API `waveyard/projects/[id]/mashup/route.test.ts`, `raw-bank-audit.test.ts` | Actual plan/render/save/reopen/export and source reconstruction authenticated route controls. |
| W `worker-local/pglite-migrations.test-helper.ts`; `scripts/waveyard-quality-*.ts` | Disposable canonical migration fixture and quality lab commands; keep generated/real/subjective scopes separate. |
| `.github/workflows/waveyard-*.yml`, `windows-*.yml` | Exact per-gate commands, prerequisites and artifact/evidence reporting. |

## Trace the data, not just the entry file

1. **Web/desktop:** React routes → typed API client or explicit JSON request → Express imported adapter → authenticated owner/project route → domain service → PostgreSQL/local asset storage. Desktop launches the same web/API and local DB; it is not a different Next.js application.
2. **Source ingest and analysis:** original bytes → owner/source checksum + canonical decoded geometry → separation job → complete role bank with exact stem IDs/checksums/frames → independent source/role/section/timing jobs → library summary and candidate evidence. A source replacement invalidates old evidence; roles are not interchangeable across jobs.
3. **Live Session:** current track + accepted cue + selected bank → shared PCM transport/monitor graph → explicit role review/save → session persistence. Queue, role swap, source clock, discovery and preview authority are separate. Browser recovery is verified against real source PCM, not DOM time alone.
4. **Studio:** exact source/profile/role request → ordinary/native planner → checked placement/tempo/pitch/gain/pass/ending maps → render/preview fingerprint → explicit Keep or draft edit → versioned clip geometry → cold reopen/restore → same source-bound range/offline export. User preference records and protected interval context do not silently retime a saved arrangement.
5. **Core execution:** feature route → authenticated identity, capability/runtime policy → execution session and worker assignment → controlled tool effect/results → durable events/artifacts → UI. **Arcade/Spaces** additionally enforce local process/browser sandbox and approval boundaries.
6. **Validation:** synthetic/generated controls verify contract and determinism; actual owner routes and source-specific full-song evidence verify real geometry; browser/Windows CI verifies the corresponding environments. Human listening feedback remains distinct; technical parity is not musical parity.

## Context maintenance

Read this map, then the relevant guide section, exact symbols and tests. Do not reread a 4,000-line route merely to find one action. Large historical docs, generated clients, dependency trees, artifacts, raw media and model files are not default context. Use the precise current chapter of [docs/HANDOFF.md](docs/HANDOFF.md), [docs/WAVEYARD-ACTUAL-COMPLETION-AUDIT.md](docs/WAVEYARD-ACTUAL-COMPLETION-AUDIT.md), [docs/WAVEYARD-INTELLIGENCE-NEXT.md](docs/WAVEYARD-INTELLIGENCE-NEXT.md) and [docs/WAVEYARD-NEXT.md](docs/WAVEYARD-NEXT.md) for priority/status, not this map. Update this map when moving an entry point, adding a persistent contract/domain or changing a data-flow boundary. Do not update the baseline hash merely for unrelated implementation changes.
