# Agent instructions

> **2026-12-28 accepted integration:** Start new isolated Waveyard agent tasks from the exact fetched tip of `waveyard/moses-archived-integration-20261228`. Its parent is the sanitized published `waveyard/current-20261228` checkpoint `477aea95`. Read [the current intelligence plan](docs/WAVEYARD-INTELLIGENCE-NEXT.md) and [archive integration ledger](docs/WAVEYARD-ARCHIVE-INTEGRATION.md). Never overwrite the integration, current, historical shared-handoff, or main refs.

Read [docs/HANDOFF.md](docs/HANDOFF.md) before doing anything: it has the
current status, ordered priorities, ground rules and the branch/PR ledger.
Also see [README.md](README.md) for layout and commands.

- `main` is canonical. Never delete branches or rewrite history.
- Keep PR descriptions truthful; keep diffs focused.
- Do not claim verification without a passing test or CI run.
- Update `docs/HANDOFF.md` in every PR that changes status or priorities.
- Arena is proprietary (see `LICENSE`); do not copy its code elsewhere.

## Waveyard: one starting branch for Codex and Replit

- Product integration still targets `main`; active cross-agent Waveyard work starts from **`origin/waveyard/moses-archived-integration-20261228`**. The older shared-handoff and current-20261228 refs are historical checkpoints, not alternate starting branches.
- Before editing, fetch `origin waveyard/moses-archived-integration-20261228`, run `git status --short --branch` and `git rev-parse HEAD FETCH_HEAD`, then work from that exact fetched checkpoint in a clean, independent task branch. Do not reset, rebase, or switch away from someone else's uncommitted work. Use a separate worktree or fresh import if needed.
- `agent-a-waveyard-donor-stem-integrity` is a compatibility ref; do not build new work there. `replit/waveyard-memory-ownership` is older divergent work, not an alternative base. Port a specific reviewed fix if needed rather than merging that entire branch.
- Start with [docs/WAVEYARD-NEXT.md](docs/WAVEYARD-NEXT.md). Finish each pass with the starting and resulting commit, files changed, exact test command and result, and one next action. Share scoped task-branch commits for review; do not write to the integration ref. Never include audio, captures, generated artifacts, or credentials.
