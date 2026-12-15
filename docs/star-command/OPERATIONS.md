# Star Command operating model — pilot

Status: configuration foundation; no agent runtime or dashboard connected yet.

## Departments
- Data: authoritative sources, release status, schema, source dates, data validation. Deliver documented fixtures and contracts.
- Engineering: calculation correctness, raid and Max Battle behavior, search exports, integration. Preserve native baseline and test assumptions.
- UI/UX: interactions, accessibility, responsive layouts, existing styling, design consistency. Coordinate with Engineering against agreed contracts.
- QA: independent review, regression coverage, evidence and discrepancies. Review material data/calculation changes before requesting merge.
- Coordinator: optional temporary role when multiple departments have real dependencies; track critical path and integration. Star Command handles simple assignments directly.

## Intake and task state
Proposed → Ready → In progress → Review → Done. Blocked is explicit; record reason, owner and unblock criterion. Use a single task record (GitHub Issues when enabled) with linked parent and child IDs, scoped files, acceptance criteria, dependencies, risk, and evidence. Ideas are captured without automatically running every worker. Prioritize bug/regression fixes, dependencies and owner priorities; use effort and value as tie-breakers.

## Dispatch
Simple/reversible: one worker. Independent investigations or separate files: up to three parallel workers. Shared writes or dependent changes: sequential handoffs. For each actual worker record run/thread reference, scope, status, results, and observed cost/usage if available; otherwise mark unknown. Do not create permanent idle worker sessions. Persistent department knowledge lives in this document and repository documentation.
Use normal-speed subscription-authenticated tools if authorized; no API credentials or credit purchases. Avoid repeat scans, long duplicated context and unbounded review loops. Stop and report blocked work after repeated failures rather than invent results.

## Pilot acceptance
1. Inspect repository and current capabilities before choosing a small reversible change; establish reproducible baseline checks.
2. Run one single-worker task, two independent investigations and one cross-department specification in an environment with actual subagents; record actual run evidence and review.
3. Evaluate native visibility, mobile oversight, effort and usage; consider an external orchestrator only if the pilot demonstrates a gap.
4. No production merge or live deployment before owner approval.

## Candidate backlog (not approved implementation specifications)
- SC-01 Baseline inventory and test commands: Ready; Data/Engineering/QA.
- SC-02 Search string export: Proposed; verify existing implementation and supported syntax.
- SC-03 Max Battle rankings: Proposed; verify existing support, battle mechanics, sources and acceptance cases.
- SC-04 Raid filtering enhancements: Proposed; first inventory already-present filters and identify actual gaps.
- SC-05 Agent dashboard and mobile oversight: Proposed; requires real runtime events, not simulated status.
