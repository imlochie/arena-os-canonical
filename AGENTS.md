# Agent instructions

Read [docs/HANDOFF.md](docs/HANDOFF.md) before doing anything: it has the
current status, ordered priorities, ground rules and the branch/PR ledger.
Also see [README.md](README.md) for layout and commands.

- `main` is canonical. Never delete branches or rewrite history.
- Keep PR descriptions truthful; keep diffs focused.
- Do not claim verification without a passing test or CI run.
- Update `docs/HANDOFF.md` in every PR that changes status or priorities.
- Arena is proprietary (see `LICENSE`); do not copy its code elsewhere.

## Waveyard: one starting branch for Codex and Replit

- Product integration still targets `main`; active cross-agent Waveyard work starts from **`origin/waveyard/shared-handoff`**. This is the shared checkpoint, not a second product integration branch.
- Before editing, fetch `origin waveyard/shared-handoff`, run `git status --short --branch` and `git rev-parse HEAD FETCH_HEAD`, then work from the fetched checkpoint in a clean workspace or a new task branch. Do not reset, rebase, or switch away from someone else's uncommitted work. Use a separate worktree or fresh import if needed.
- `agent-a-waveyard-donor-stem-integrity` is a compatibility ref; do not build new work there. `replit/waveyard-memory-ownership` is older divergent work, not an alternative base. Port a specific reviewed fix if needed rather than merging that entire branch.
- Start with [docs/WAVEYARD-NEXT.md](docs/WAVEYARD-NEXT.md). Finish each pass with the starting and resulting commit, files changed, exact test command and result, and one next action. Share scoped commits or a PR back to the shared branch; avoid parallel writes to the shared ref. Never include audio, captures, generated artifacts, or credentials.
