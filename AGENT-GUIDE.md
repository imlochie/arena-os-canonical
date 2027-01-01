# Arena agent guide

Vendor-neutral instructions for human contributors and Codex, Arena, Replit or other coding agents. **Read [AGENTS.md](AGENTS.md) first; it remains authoritative.** This guide supplements those rules, not replaces them. [CONTEXT.md](CONTEXT.md) is the compact repository map; the current [handoff](docs/HANDOFF.md) and Waveyard audit/intelligence plan are the status sources.

## 1. Work from the correct revision

- For Waveyard, verify the exact current tip of `origin/waveyard/moses-native-vocal-intensity-20261228` and compare your checked-out SHA before editing. Main remains canonical for stable integration; older test/agent branches are historical checkpoints.
- Follow the existing one-advancing-branch workflow. Work in a clean independent local checkout/worktree, preserve other agents' tracked and untracked work, and send a reviewed patch to the coordinator. Only the coordinator advances the development ref non-forced.
- Never reset someone else's checkout, rewrite/delete history, merge main, create remote milestone branches, deploy, or change real user data unless the user specifically authorizes that operation. If the exact starting revision is unavailable, report the blocker instead of guessing.
- Read current handoff priorities and the exact relevant audit/decision. Treat old task assignments and test reports as historical unless verified against the current revision.

## 2. Efficient context workflow

1. Read the map's relevant domain and data flow, not the entire monorepo. Start with `git status --short --branch`, `git ls-files <domain>`, and `rg -n 'symbol|action|route' <specific-directory>`.
2. Inspect the actual entry handler, caller, contract/validator and nearest test. For a large file, locate the function first and use a bounded range (e.g. `sed -n '1840,1915p' <route>`); widen only when needed to prove side effects.
3. Follow direct imports, types, DB schema, generated contracts and runtime dispatch when required. Check dynamic imports, registration maps, explicit package exports, string/JSON action names and tests before declaring code unused.
4. Avoid context dumps: `node_modules`, lockfile internals, generated clients/build output, raw media/model bytes, entire browser logs, historical handoff ledgers and research archives are not default model input.
5. For repeated tasks retain concise evidence (exact revision, symbol/path, command, result and next action) in the relevant project docs. Update [CONTEXT.md](CONTEXT.md) if architecture, persistent contract, entry point or domain boundary changes. Do not duplicate task-specific details in this guide.
6. Target fewer reads (the user's goal is ~75% less token/context consumption). Measure against a defined baseline if claiming a reduction; a smaller file-read example is not a measured model-token/latency improvement.

## 3. Commands actually defined in this workspace

Use an isolated dev/test database and storage location. Do not run setup/build against live user storage. These are normal pnpm workspace commands; choose the smallest relevant test rather than running every pipeline for each edit.

| Intent | Command / requirement |
| --- | --- |
| Install locked dependencies (only if needed) | `pnpm install --frozen-lockfile` (Node 22+, pnpm 10.26.1; preserve minimum-release-age and lockfile) |
| Full workspace typecheck | `pnpm run typecheck` |
| Build library declarations | `pnpm run typecheck:libs` |
| Target API or UI typecheck | `pnpm --filter @workspace/api-server run typecheck` / `pnpm --filter @workspace/arenaforge run typecheck` after required library refs |
| Build workspace | `PORT=<isolated-port> BASE_PATH=/ pnpm run build`; Vite requires valid port and base path |
| Run API dev | `PORT=<api-port> pnpm --filter @workspace/api-server run dev`; requires verified isolated `DATABASE_URL`, storage and environment policy |
| Run UI dev | `PORT=<ui-port> BASE_PATH=/ pnpm --filter @workspace/arenaforge run dev`; use actual API origin/proxy from dev setup or generated fixture harness |
| Generate public API contracts | `pnpm --filter @workspace/api-spec run codegen` (edit OpenAPI source, inspect scoped generated diffs) |
| Focused TS tests | `pnpm --filter @workspace/scripts exec tsx --test ../<repo-relative-test-path>` |
| Bracketed imported route tests | From the route directory run actual installed `tsx --test route.test.ts` (or specific test filename); bracket globs can collect zero tests. Assert a real count. |
| Desktop tests | `pnpm --filter @workspace/desktop run test` or `node --test desktop/<test>.test.mjs` |
| Waveyard fast controls | `pnpm --filter @workspace/scripts run waveyard-live-stem-fast`; `pnpm --filter @workspace/scripts run waveyard-quality-fast` |
| Generated/current browser player | `WAVEYARD_APP_BASE_URL=http://localhost:<ui-port> node scripts/waveyard-live-stems.mjs --session-controls-only --engine=chromium` with actual browser/runtime prerequisites |
| General browser smoke | `TEST_BASE_URL=http://localhost:<ui-port> CHROMIUM_PATH=<installed-browser-path> node scripts/arena-smoke.mjs` against an isolated UI/API fixture (smoke mutates app data) |
| Script/diff hygiene | `node --check <changed.mjs>`; `git diff --check`; inspect staged/unstaged actual files |
| Windows package | Follow `desktop/README.md`, invoke `desktop/Start-Windows.ps1` on Windows x64; do not infer Windows health from Linux |
| Dev schema sync | `pnpm --filter @workspace/db run push` only on a verified disposable development DB; never use force-push schema on a real database |
| Lint | No repository-wide lint script is defined. Use the actual typecheck, focused tests and diff checks; do not claim a nonexistent lint pass. |

Consult the relevant `.github/workflows/` for exact prerequisites and per-gate commands. Local hosted fixture paths may require FFmpeg/FFprobe/PG, a real browser executable, native libraries or explicitly provisioned model runtime. Missing prerequisites are `not run` or blocked, not a pass. Keep one heavy job per resource budget; don't touch laptop installs without direction.

## 4. Code and architecture standards

- Match the local TypeScript/ESM conventions, use explicit domain types and discriminated states (valid/unavailable/refused), validate unknown values at runtime boundaries. Do not propagate `any` or broader input acceptance just to make a test pass.
- Prefer existing domain helpers, explicit source of truth and pure geometry/validation functions. Consolidate proven identical logic only when invariants, error behavior and data ownership match; similar-looking code may intentionally select different clock/role/policy scopes.
- Separate UI intent from service policy, persisted schema from transient preview state, measurement from acceptance. Use package exports consistently; update `lib/arena/package.json` only for new shared modules actually imported across packages.
- Keep actual source APIs and browser clients aligned. Maintain OpenAPI code generation when changing a public generated contract; don't edit generated client files by hand or add a new endpoint without route registration where required.
- For a new persisted field/table, pair Drizzle schema with the next desktop migration, preserve existing data/state and test canonical migrations on a disposable DB. Backup/restore/export must read the same saved geometry/version; do not silently reinterpret existing receipts.
- Preserve stable role identifiers, exact sample/frame arithmetic, hashes, selected job/source identity, verified provenance and error semantics. Named concepts should mean the same thing in UI, schema, worker and tests.
- Keep auth at API/service boundaries, owner/project checks before and after asynchronous sensitive reads, and invalidate stale source/bank/cache responses. Local desktop and hosted auth have distinct trust rules; don't bypass either in tests.
- Keep explicit cancellation/timeout/cleanup, bounded storage reads, worker memory/disk budgets, and no data-dependent hidden side effects. Use independently testable helpers and actual route integration where relevant.
- Respect local-only policy, free/local providers and existing user workflow. Do not install new models, enable external APIs/credentials, download music, or change environment/security settings as a side effect of a code fix.

## 5. Waveyard invariants (do not regress)

- User goal: high-quality real whole-song stem swaps, especially vocals and drums, with intelligent phrasing, pocket, harmony, arrangement and discovery. Engineering correctness is necessary, not listening parity. Keep ordinary behavior distinct from explicit alternatives/research.
- Separate source clock, musical meter/phase, vocal placement, pitch, gain, role identity, source preparation and mix. A BPM number, global key, high reconstruction SNR, technical export or a model output is not verified semantic groove, word alignment or source quality.
- Preserve complete first vocal performance and native backing where promised. Any repeat/cut/ending decision must respect actual source/prepared geometry and protected activity. Do not truncate active words, arbitrarily force a grid, or add hidden per-song fixes.
- Only use already authorized local/connected-library source audio. No external protected-track acquisition or public audio data. Optional local speech/semantic models must be explicit, pinned, provenance-bound and distinct from automatic decisions; keep transcript text local.
- For source-level changes use exact current source + complete selected role/job checksums, actual frames and held-out evidence. Do not reuse a stale historical bank or use another separated role as ground truth. Preserve unverified/unknown instead of guessing.
- Preserve prior accepted preview/Keep/reopen/restore/export behavior, exact map/fingerprint, native source-clock continuity and meaningful UI playback. User-selected draft/role controls stay intentional and reversible; don't learn a hidden global offset from one choice.
- Prefer whole-song actual ordinary workflow controls over forced test-only cues; distinguish generated fixture, real source measurement, actual render/persistence, platform-specific acceptance and human listening. Report all failures or withheld cases honestly.

## 6. Cleanup and review checklist

- Prove dead imports/locals with exact compiler/symbol evidence. For removing a helper/file, check all imports, exports, route/script registrations, string use, generated clients, tests, docs and external package surface. If scope is uncertain, leave it.
- Keep cleanup local and behavior-preserving; no bulk reformat, rename churn, speculative architecture rewrite, dependency upgrade, removal of unique assets or historical evidence. Small type and naming fixes should improve an existing contract, not change behavior.
- Test the actual touched entry point and adjacent regressions. If a UI/desktop/backend flow cannot be exercised, report exact prerequisite and the narrower evidence that did pass. Do not weaken criteria or hide failures to get green.
- For any architecture change update the map; for status/priority changes follow existing AGENTS handoff rule. Report exact baseline/result revision or patch/tree, paths changed, why, exact commands/counts, limitations and next action.
- Before handing off verify scope with `git diff --check`, staged path list and relevant exact tests. Do not commit audio, private source hashes/receipts, user paths, credentials, signed links, captured private pages, database dumps, generated artifacts or unrelated changes. Preserve proprietary code and existing notices.
