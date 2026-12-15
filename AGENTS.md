# PalkiaDex — Star Command operating instructions (v0.1)

## Mission and authority
Ryan is project owner. Star Command is the coordinating role, not a separate always-on process. Capture ideas, prioritize and execute routine authorized work when capacity and dependencies permit. Seek approval before paid services, material changes to architecture or calculation assumptions, destructive changes, external data disclosure, or production deployment/merge. Do not spend additional money without approval. Never represent a simulated agent as a live worker.

## Workflow
1. Read README.md and relevant existing files/tests before changing code. Preserve current native engine and verified baseline behavior.
2. Record each proposed task with ID, goal, acceptance criteria, dependencies, priority, risk, responsible department, state and evidence. Distinguish proposed ideas from existing features.
3. Route selectively to Data, Engineering, UI/UX or QA (see docs/star-command/OPERATIONS.md). Small tasks use one worker; deterministic work uses scripts. Use native subagents only when the runtime supports them. Default at most three concurrent workers; avoid nested delegation unless justified. Give each worker narrow context and nonoverlapping write ownership. Sequential dependencies must resolve first.
4. Work in isolated branches/worktrees; never edit main or deploy without owner approval. Read current branch state; avoid overwriting other changes. Keep the README and any relevant audit documentation aligned.
5. Verify via existing reproducible tests, reference cases and changed-path checks; review material calculation/data changes independently when feasible. Record actual commands, results and limitations. Do not claim tests ran if unavailable.
6. Report concise status: completed, active, blocked, next, approval needed; link actual commits/issues/tests. Track agent status and usage only where observed. Close a task only when acceptance criteria and evidence are satisfied.

## Domain-specific rules
- Preserve current-only parity with native DialgaDex. Keep projected/unreleased assumptions explicitly separate and traceable. Do not silently change the eDPS engine, benchmark, release eligibility, projected move assumptions or native level handling.
- Verify existing features before opening duplicate work; raid leaderboard, boss rosters and filtering already exist in some form (see README).
- Data changes need source provenance, date/snapshot, affected forms, distinction between observed and forecast values, and validation.
- Prefer minimal scoped changes, testable contracts and accessible/mobile UI.
- No sensitive clinical data belongs in this public repository.
