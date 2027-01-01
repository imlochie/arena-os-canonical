# Agent instructions

> **2026-12-28 authoritative development:** Fetch the exact current tip of `origin/waveyard/moses-native-vocal-intensity-20261228` for every new Waveyard task. The [actual completion audit](docs/WAVEYARD-ACTUAL-COMPLETION-AUDIT.md) and [intelligence plan](docs/WAVEYARD-INTELLIGENCE-NEXT.md) supersede historical assignments. Only the coordinating agent advances this development ref with reviewed, verified, non-forced commits. Keep main and all historical refs intact.

Read [docs/HANDOFF.md](docs/HANDOFF.md) before doing anything: it has the
current status, ordered priorities, ground rules and the branch/PR ledger.
Also see [README.md](README.md) for layout and commands.
Use [CONTEXT.md](CONTEXT.md) for targeted repository navigation and
[AGENT-GUIDE.md](AGENT-GUIDE.md) for the vendor-neutral coding and verification workflow.

- `main` is canonical. Never delete branches or rewrite history.
- Keep PR descriptions truthful; keep diffs focused.
- Do not claim verification without a passing test or CI run.
- Update `docs/HANDOFF.md` in every PR that changes status or priorities.
- Arena is proprietary (see `LICENSE`); do not copy its code elsewhere.

## Waveyard: one starting branch for Codex and Replit

- Product integration still targets `main`; active cross-agent Waveyard work starts from **`origin/waveyard/moses-native-vocal-intensity-20261228`**. The older shared-handoff and current-20261228 refs are historical checkpoints, not alternate starting branches.
- Before editing, fetch `origin waveyard/moses-native-vocal-intensity-20261228`, run `git status --short --branch` and `git rev-parse HEAD FETCH_HEAD`, then work from that exact fetched checkpoint in a clean, independent task branch. Do not reset, rebase, or switch away from someone else's uncommitted work. Use a separate worktree or fresh import if needed.
- `agent-a-waveyard-donor-stem-integrity` is a compatibility ref; do not build new work there. `replit/waveyard-memory-ownership` is older divergent work, not an alternative base. Port a specific reviewed fix if needed rather than merging that entire branch.
- Start with [docs/WAVEYARD-NEXT.md](docs/WAVEYARD-NEXT.md). Finish each pass with the starting and resulting commit, files changed, exact test command and result, and one next action. Share scoped local commits or reviewed patches with the coordinator; do not create remote milestone branches. The coordinator fast-forwards the one active ref only after checking its expected parent, and does not deploy or merge main. Never include audio, captures, generated artifacts, or credentials.
