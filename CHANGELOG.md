# 5.1.0 — 2026-12-31

- Added `footprint-blueprint/testing/simulator` for offline service exercises. A registered example runs once per accepted request. Unknown choices and overlapping requests are refused. The host supplies the isolated callbacks.

# 5.0.0 — 2026-12-31

- Migration: Blueprint now requires Foottrace 4.6.3 and FootPrintJS 17.0.1. Align both pins across your application and rebuild the lockfile. Applications that require Foottrace 3 can stay on Blueprint 4.0.0.
- A refused question or answer can end an attempt with reason `refused`. Handle it separately from exhausted retries.
- If your application switches on every graph edge, handle the new `derived` class and `recorded-derivation` attribution. Keep incomplete evidence unknown.

# 4.0.0 — 2026-12-15

- Migration: Align the host and Blueprint on FootPrintJS 15.0.0 and Foottrace 3.3.1. Rebuild the lockfile and check that both use one copy of each package. Separate engines can cause a known timeout to appear as an unknown failure. Hosts on FootPrintJS 14 should stay on Blueprint 3.0.0.

# 3.0.0 — 2026-12-14

- Migration: Install footprintjs 14.11.0 and foottrace 3.3.1 together. Regenerate the host lockfile and confirm the engine and Blueprint share one physical reader. Upgrade readers before writing new captures.

# 2.3.0 — 2026-12-13

- Add opt-in receiving pool observations to distinguish recent customer arrivals from overdue dependency replies at the original queue decision. Missing activity leaves the existing queue evidence intact.

# 2.2.0 — 2026-12-13

- Record a worker queue decision at the receiving service with `beginServiceQueue` and read its measured wait with `readServiceQueue`. Missing or contradictory evidence leaves the reason unknown.

- Added the optional `readServiceTiming` diagnostics reader for host-verified service queue and processing times on one recorded read.

- Added optional service wait evidence to diagnostics. A host can verify the failed lookup and its two attempts before showing the decision and late reply separately.

# 2.1.0 — 2026-12-13

- Bound the optional action trace recorder wait to 250 ms by default. Hosts can set `traceRecorderTimeoutMs` from 0 through 2000 on the executor or platform. A slow recorder preserves the action outcome and reports a pending diagnostic. Native sink flushing keeps its own budget.

# 2.0.0 — 2026-11-26

- **Migration to 2.0.0.** Blueprint now pins footprintjs 14.3.0 and foottrace 2.3.2. Align both pins in consuming packages, regenerate the lockfile and verify that Blueprint and its engine resolve the same physical Foottrace installation.

# 1.1.0 — 2026-11-14

- Add optional deterministic `formatFailureExplanation()` and `createFailureExplanation()` APIs on the diagnostics entry: Problem, Recorded cause and Suggested next step with bounded static templates.
- Preserve canonical observations, evidence references and unknowns independently of supplementary configured wording. Ambiguous matches use defaults; unknown external effects retain reconciliation guidance and withhold configured advice. Templates execute no action and establish no new causal authority.
- Retain every original cause, consequence and diagnostic-failure code, summary and reference in mandatory `canonicalFindings`, including default and ambiguous presentations. The same whole-output budget and deep freeze cover these canonical buckets.

# 1.0.0 — 2026-11-12

- Migration: require FootPrint 12.0.0 and Foottrace 1.15.0 on Node 24.15–24.x.
- Accept the engine’s current `answered` attempt decision while reading retained `succeeded` records without rewriting their evidence. Consumers handling every decision reason must include `answered`.
- Preserve native partial-write associations for Foottrace cause/impact readers; a recorded predecessor is distinct from a proven computation.
- Retain the published 0.9.0 functionality and current source checks. Missing, incomplete or failed capture stays unknown; no capture defaults, provider policy or business acknowledgement changes.
- Validate source candidates against the current source manifest, separately from exact-byte publication approval.

# 0.9.0 — expected-execution evidence

- Add the explicit, optional `footprint-blueprint/diagnostics/coverage` import for declared expected work beside genuine retained commits.
- Reuse Foottrace requirement checks and gap reasons: observation proves execution evidence only; missing steps and unknown inventories remain unresolved.
- Keep descriptions outside evidence references, validate exact run and scope bindings, bound and detach input/output, and leave native graph records unchanged.
- No model, storage provider, retry or business action is added.

Prepared 2026-10-18. Publication, registry-byte verification and application deployment are separate release steps.

## 0.7.0 — local connected-record candidate (not published)

- Add `footprint-blueprint/records/object-store`: a provider-neutral native Foottrace sink, immutable per-run objects, immediate bounded writes, cancellation on drain timeout, and a bounded read-only reader. The native record remains the source for replay, incomplete runs, gaps and unread entries.
- Add optional per-action native record-sink factories through ActionExecutor and Platform. Storage outages remain diagnostic and cannot reverse acknowledged business work.
- Retain optional adapter-reported provider request references on bound physical observations. These opaque lookup aids do not prove provider-internal execution or an outage; native attempt identities and unknown-effect rules remain authoritative.
- Preserve the published FootprintJS10.1/Foottrace1.1 asynchronous durability contract: only acknowledged objects are known stored; an unacknowledged tail stays unknown after a hard kill. Add a real SIGKILL/fresh-reader regression and browser-only public import checks.

## 0.6.0 — local provider-evidence candidate (not published)

- Add the explicit `footprint-blueprint/diagnostics/runtime` request-local native boundary collector, without changing the pure diagnostics runtime export surface.
- Bind logical SDK calls and real transport observations from public FootprintJS call/onAttempt APIs, with safe normalization, bounded frozen snapshots and explicit omitted/late/in-flight coverage.
- Extend schema-1 recordings with optional physical evidence and coverage, preserving legacy inputs. Validate genuine record kinds, identities, sources and timing before diagnosis.
- Separate logical calls from physical reports and engine-observed interpretation from SDK retry policy. Preserve unknown write effects and never infer a provider outage, guaranteed cancellation or zero sends from absent evidence.

## 0.5.0 — local diagnostics candidate (not published)

- Add the pure, typed `footprint-blueprint/diagnostics` subpath with adapter-boundary normalization and deterministic stored-record diagnosis.
- Generalize logical boundary labels without rendering arbitrary names in findings; keep provider-specific classification in trusted adapter hooks.
- Preserve schema-version-1 input, strict native run/stage/physical attempt bindings, logical retry recovery, JSON pointer evidence, unknown write effects and isolated diagnostic failures.
- Export browser-compatible contracts and neutral `AUTH_REJECTION_RECORDED` findings; no cloud, model, React or application dependency is introduced.

## 0.4.1 — 2026-10-16 (prepared; publication pending)

- Pin FootprintJS 10.1.0 and retain the reviewed host-owned execution controls.
- Read actual runtime metadata from the public installed SDK package manifest; no private version export is required.
- Validate the release kit against installed engine/record versions and portable shared dependencies before building.
- Preserve authorization, provider adapters, execution evidence and acknowledged writes.

Publication and final stable-package validation are pending.

# Changelog

## 0.8.0 — local release candidate

- Add the optional `/diagnostics/cause` host service using public Foottrace1.4 cause/impact queries, bounded discovery and honest incomplete coverage.
- Add a bounded, versioned host factual/control observer and trusted action/platform capture opt-in. Keep messages, payloads and provider-internal conclusions outside its maps.
- Pin the record runtime to Foottrace1.4.0; no npm publication or cloud deployment is implied by this candidate.

## Private engine preparation — historical, unpublished

- Prepared a private engine candidate without changing default action behavior.
- Read trace runtime version from the engine export rather than a hardcoded application value.
- Add optional host-owned deadline, signal and correlation pass-through for Actions and Platform, with a closed payload-free boundary.
- Preserve existing authorization, evidence, adapter and acknowledged-write invariants.

This historical local candidate was not an npm publication.

## 0.4.0 — prepared single-package release

Prepared on 2026-10-12. This is a local release candidate; publication is pending.

- Consolidated Features, Tenancy, Adapters, Seed, Actions and Platform into one public `footprint-blueprint` package with one version and focused import paths.
- Added `footprint-blueprint/evidence` as a direct pure collector/validator entry, with `footprint-blueprint/actions/evidence` as an alias.
- Retained the root entry as a convenience export of the complete Platform; use module subpaths for focused loading and dynamic imports for loading on demand.
- Moved module source to `src/<module>` and module guides to `docs/<module>.md`. The inherited standalone-package changelogs remain under `docs/history`.
- Prepared a two-artifact kit with optional `smallbusiness-footprint@0.3.0`, reduced booking/publication examples, source provenance and verification records.
- Kept `footprintjs@10.0.0` separate and pinned. Source builds use Node 24.15–24.x and pnpm 12.11.2.

This packaging supersedes the earlier seven-package release kit. Replace former `@footprint/<module>` imports with `footprint-blueprint/<module>` when migrating a modern consumer. Existing legacy school and booking consumers remain on their separate compatibility path. Receipt schema 1 and host-owned transaction, authorization and privacy boundaries remain unchanged.

The inherited verification suites contain 440 Blueprint tests and 217 SMB tests. The generated release record identifies the actual validation results for this candidate, including focused loader checks and clean consumer installation.

## Earlier standalone-package preparation — historical

The previous local preparation used Actions / Platform 0.3.2, Features / Tenancy / Seed / Adapters 0.2.1, and SMB 0.2.4. That kit and its source commits remain historical references. See [module changelog history](docs/history/) for those package-specific versions.

## Shared evidence baseline: Actions / Platform 0.3.1

- Added immutable, bounded `ExecutionEvidence` receipts and the pure `@footprint/actions/evidence` collector (the historical import path) and validator.
- Added the optional handler `EvidenceReporter`, trusted projection callbacks and explicit observations, effect phases, run links and capture limitations.
- Preserved native FootPrint recordings alongside portable receipts. Capture failures cannot reverse an acknowledged operation.
- Contained rejected native promises returned accidentally by synchronous capture callbacks, including promises from another JavaScript realm.

## FootPrint.js 10 migration baseline: 0.2

- Pinned `footprintjs@10.0.0` and adopted ESM, Node 24.15–24.x, TypeScript 7 and pnpm 12.11.2.
- Required full tenant/campus/unit profile scope and monotonic binding revisions.
- Added immutable definitions, bounded derived configuration caches, dependency validation and strict action schemas.
- Required explicit trusted authorization and configured implementations for discovery and execution.
- Ran action authorization, validation, execution and acknowledgement through actual FootPrint stages.

This baseline changes the older 0.1 APIs. The school workspace remains on its separate compatibility path; the pure evidence helper is backported there without replacing SchoolFootprint's framework APIs.
