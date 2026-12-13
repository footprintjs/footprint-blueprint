/** A timer decision reported by the component which owned the wait. Times are integer epoch milliseconds. */
export interface ServiceWaitMatch {
  readonly runtimeStageId: string;
  readonly parentAttemptId: string;
  readonly operation: string;
  readonly source: string;
  readonly openedAt: number;
  readonly stoppedAt: number;
  readonly waitMs: number;
  readonly decision: 'deadline';
}

/** Private, serializable host evidence. The only public display projection is ServiceWalk. */
export interface ServiceWaitWitness extends ServiceWaitMatch {
  readonly version: 1;
  readonly runId: string;
  readonly commitIdx: number;
  readonly nativeTarget: string;
  readonly observedSeries: string;
  readonly callStartedAt: number;
  readonly callEndedAt: number;
  readonly startedAt: number;
  readonly timeoutAt: number;
  readonly retryAt: number;
  readonly repliedAt: number;
  readonly timeoutStatus: 504;
  readonly replyStatus: number;
  readonly timeoutOutcome: 'failed' | 'timeout';
}

/** Offsets from the first transport start. waitMs is the configured duration of the independent timer. */
export interface ServiceWalk {
  readonly version: 1;
  readonly waitMs: number;
  readonly stoppedMs: number;
  readonly timeoutMs: number;
  readonly retryMs: number;
  readonly replyMs: number;
  readonly links: readonly ['deadline-selected', 'stopped-on-deadline', 'retry-of', 'reply-to-retry'];
}
