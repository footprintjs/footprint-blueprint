import type { QueueDecision } from '../serviceQueue/index.js';
import type { BoundaryRequestReference } from '../types.js';

export interface CapacityPolicy {
  readonly operation: string;
  readonly workerLimit: number;
  readonly windowMs: number;
  readonly minimumCustomers: number;
  readonly limitMs: number;
}

export interface CustomerBurst {
  readonly previousCustomers: number;
  readonly currentCustomers: number;
  readonly windowMs: number;
  readonly minimumCustomers: number;
}
export interface SlowReplies {
  readonly pending: number;
  readonly longestMs: number;
  readonly limitMs: number;
}

/** The receiver attests these facts at a specific enqueue. Keep the dispatch reference private. */
export interface ServiceCapacityReceipt {
  readonly version: 1;
  readonly operation: string;
  readonly workerLimit: number;
  readonly requestReference: BoundaryRequestReference;
  readonly burst?: CustomerBurst;
  readonly slow?: SlowReplies;
}

export interface ServiceCapacity {
  readonly signal: 'customer-burst' | 'slow-downstream' | 'both';
  readonly burst?: CustomerBurst;
  readonly slow?: SlowReplies;
}

export interface CapacityTicket {
  /** Inspect once, synchronously at an actual busy enqueue, before admission. */
  atQueue(decision: QueueDecision): ServiceCapacityReceipt | undefined;
  admit(): void;
  /** Start an awaited dependency call while holding a slot. End at settlement in finally. */
  waitForReply(): (() => void) | undefined;
  finish(): void;
}
export interface ServiceCapacityMonitor {
  /** One ticket per arrival. Pass an opaque short-lived key stable across a customer's retries. */
  arrive(customerKey?: string): CapacityTicket;
  /** Retire the monitor if coverage or pool identity changes. */
  close(): void;
}
