/** Pure diagnostic contracts. Logical labels are opaque and never rendered in findings. */
export type BoundaryErrorCategory = 'timeout' | 'rate-limited' | 'server' | 'network' | 'auth' | 'permanent' | 'unknown';
export type BoundaryOutcome = 'ok' | 'failed' | 'timeout' | 'aborted' | 'blocked';
/** Stored diagnostic vocabulary. Older records keep their original `succeeded` label. */
export const attemptDecisionReasons = ['answered', 'succeeded', 'paused', 'aborted', 'refused', 'exhausted', 'declined', 'no-time-left', 'retryable'] as const;
export type AttemptDecision = { readonly next: 'retry' | 'done' | 'stop'; readonly reason: typeof attemptDecisionReasons[number] };
/** A deliberately small projection; raw messages, causes, headers and provider payloads are excluded. */
export interface BoundaryErrorFields {
  readonly name?: string;
  readonly code?: string;
  readonly httpStatus?: number;
  readonly retryable?: boolean;
  readonly retryAfterMs?: number;
  readonly retryAfterSeconds?: number;
}
export interface BoundaryErrorOptions {
  /** Lower-case logical label, 1–48 characters. No provider-specific interpretation is built in. */
  readonly system: string;
  readonly operation: string;
  readonly effect: 'read' | 'write';
  /** Trusted adapter projection of metadata such as its provider's actual numeric HTTP status. */
  readonly httpStatus?: number;
  /** Trusted, synchronous adapter policy. The frozen fields contain no raw error object. */
  readonly classify?: (fields: Readonly<BoundaryErrorFields>) => BoundaryErrorCategory | undefined;
}
export type BoundaryNormalizationOptions = BoundaryErrorOptions;
export interface NormalizedBoundaryError {
  readonly category: BoundaryErrorCategory;
  /** An allowlisted neutral code; arbitrary upstream codes are never copied. */
  readonly code: string;
  readonly httpStatus?: number;
  readonly effect: 'none' | 'unknown';
}
export interface BoundaryEvidence {
  readonly id: string;
  readonly sequence: number;
  readonly runtimeStageId: string;
  readonly target: string;
  readonly operation: string;
  readonly outcome: BoundaryOutcome;
  readonly category: BoundaryErrorCategory | 'ok';
  readonly effect: 'none' | 'confirmed' | 'unknown';
  readonly code?: string;
  readonly httpStatus?: number;
  readonly causedBy?: string;
  /** Composite of genuine engine context: `${attempt.series}@${attempt.attempt}`. */
  readonly attemptId?: string;
  readonly decision?: AttemptDecision;
}
/** Structural slice of a genuine redacted FootprintJS snapshot; other JSON fields may exist. */
export interface FailureNativeAttempt extends AttemptDecision {
  readonly series: string;
  readonly attempt: number;
  readonly of?: number;
  readonly kind: 'stage' | 'call' | 'observed';
  readonly target?: string;
  readonly source?: string;
  readonly outcome: 'ok' | 'failed' | 'timeout' | 'aborted' | 'paused';
  readonly category?: BoundaryErrorCategory;
  readonly durationMs: number;
  readonly startedAt: number;
  readonly effect?: 'applied' | 'none' | 'unknown';
  readonly retryLoop?: { readonly id: string; readonly series: string; readonly attempt: number; readonly of: number; readonly phase: 'attempt' | 'reconcile' };
}
export interface FailureNativeNode {
  readonly runtimeStageId: string;
  readonly attempts?: readonly FailureNativeAttempt[];
  readonly attemptsDropped?: number;
  readonly attemptSummary?: { readonly count: number };
  readonly children?: readonly FailureNativeNode[];
  readonly next?: FailureNativeNode | null;
}
export interface FailureNativeSnapshot {
  readonly runId: string;
  readonly executionTree: FailureNativeNode;
  readonly commitLog: readonly unknown[];
  readonly subflowResults?: Readonly<Record<string, unknown>>;
}
export interface FailureRecording {
  readonly schemaVersion: 1;
  readonly storeId: string;
  /** The native engine run ID, never a substitute application or provider run ID. */
  readonly runId: string;
  readonly flowId: string;
  readonly nativeSnapshot: FailureNativeSnapshot | null;
  readonly boundaryEvidence: readonly BoundaryEvidence[];
  /** Optional production observer extension. Legacy schema1 records remain valid without these fields. */
  readonly physicalEvidence?: readonly PhysicalBoundaryEvidence[];
  readonly coverage?: BoundaryRecorderCoverage;
  readonly diagnostics: { readonly persistence: 'stored' | 'failed'; readonly observer: 'ok' | 'failed'; readonly code?: string };
}
/** A host-selected request lookup reference, not proof of provider-internal execution or delivery. */
export interface BoundaryRequestReference { readonly namespace: string; readonly id: string }
/** Adapter assertions tied to real native observed records; never independent proof of provider delivery. */
export interface PhysicalBoundaryEvidence {
  readonly attemptId: string;
  readonly parentAttemptId: string;
  readonly source: string;
  readonly phase: 'response-complete' | 'headers' | 'dispatch';
  readonly startedAt: number;
  readonly durationMs: number;
  readonly reportedAttempt?: number;
  readonly reportedMaximum?: number;
  readonly timeoutMs?: number;
  readonly timeLeftMs?: number;
  readonly nativeDecisionMeaning: 'engine-interpretation';
  readonly sdkRetryDecision: 'unknown';
  readonly requestReference?: BoundaryRequestReference;
}
export interface BoundaryRecorderCoverage {
  readonly logicalCalls: number;
  readonly physicalObservations: number;
  readonly inFlightCalls: number;
  readonly droppedEvents: number;
  readonly unboundObservations: number;
  readonly lateReports: number;
  /** Explicit host omission notices, not a known count of omitted wire attempts. Optional on earlier records. */
  readonly omittedObservations?: number;
  readonly physicalAttemptCounts: 'reported-only';
  readonly sdkRetryDecisions: 'unknown';
  readonly externalDelivery: 'unknown';
}
export interface FailureFinding {
  readonly code: string;
  readonly summary: string;
  readonly evidenceRefs: readonly string[];
}
export interface FailureDiagnosis {
  readonly status: 'ok' | 'recovered' | 'failed' | 'unknown';
  readonly summary: string;
  readonly causes: readonly FailureFinding[];
  readonly consequences: readonly FailureFinding[];
  readonly diagnosticFailures: readonly FailureFinding[];
  readonly recommendations: readonly string[];
  readonly unknowns: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly coverage: {
    readonly nativeRecording: 'present' | 'missing';
    readonly boundaryEvidence: 'recorded' | 'not-recorded';
    readonly nativeAttemptRecords: number | null;
    readonly logicalSDKCalls: number | null;
    readonly physicalTransportAttempts: number | null;
    readonly physicalAttemptCounts: 'reported-only' | 'not-recorded';
    readonly sdkRetryDecisions: 'unknown';
    readonly attemptBinding: 'complete' | 'partial';
    readonly attemptsTruncated: boolean;
    readonly logicalRetryLinks: 'recorded' | 'not-recorded';
    readonly upstreamRootCause: 'unknown';
    readonly authenticity: 'local-import-unverified';
    readonly externalEffect: 'unknown' | 'host-confirmed' | 'none-recorded';
    readonly circuit: 'adapter-recorded' | 'not-recorded';
  };
}
