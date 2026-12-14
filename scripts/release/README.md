# Release checks

Run `node --test scripts/release/guards.test.mjs scripts/release/candidate.test.mjs scripts/release/pipeline.test.mjs` from the repository root. The pipeline suite includes a simulated registry, clock and command recorder. The release job uses only Node built-ins and the pinned tools. It never loads code from the candidate.

The normal workflow checks the candidate on every change. Only the existing explicit main-branch workflow can submit the separately approved archive. A submission event is not proof of publication.

For a major preview, use `X.0.0-rc.N` with `publishConfig.tag` set to `next`. Keep all runtime dependencies on exact stable versions. After independent archive review, record the same `tag` in `reviewed.json`. Verify that npm serves the preview on `next` and the prior release remains on `latest`. Exercise downstream consumers before promotion.

For the final package remove the preview tag from both manifests, choose the stable version, then build, test and review the new bytes separately. The runner chooses the tag from the validated package. There is no tag input to the workflow.

1. `submission-attempted` records the reviewed identity before invoking npm once. If the command throws, submission is uncertain.
2. `submission-returned` means the command exited successfully. The registry may still serve stale responses.
3. `readback-pending` reports the endpoint, read count, transient status and delay. GET requests share a 450-second budget across metadata and archive reads. The verifier respects Retry-After and the remaining negative-cache lifetime when supplied. It stops immediately on invalid identity, digest or response, on a redirect, or on access refusal.
4. `verified` requires matching package metadata and both archive digests from the ordinary versioned URL. This check does not certify the latest tag or provenance.

If confirmation is pending or the submission outcome is uncertain, keep the same reviewed file and run only the read-only check:

```sh
node scripts/release/run.mjs verify /path/to/reviewed-package.tgz
```

Never resubmit to resolve a pending read. Investigate mismatches against the reviewed commit, metadata and archive before doing anything else. Keep stdout as line-delimited JSON events alongside the existing npm output.
