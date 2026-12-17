import type { Assistance, GameEvent } from '@/lib/types';

export type TempoClass = 'fast' | 'normal' | 'slow' | 'very-slow' | 'stalled';

export class TempoTracker {
  private samples: number[] = [];

  constructor(samples: number[] = []) {
    this.samples = samples.filter((value) => Number.isFinite(value) && value > 0).slice(-12);
  }

  push(ms: number): void {
    if (!Number.isFinite(ms) || ms <= 0) return;
    this.samples.push(ms);
    if (this.samples.length > 12) this.samples.shift();
  }

  get count(): number {
    return this.samples.length;
  }

  mean(): number {
    if (!this.samples.length) return 8000;
    return this.samples.reduce((sum, value) => sum + value, 0) / this.samples.length;
  }

  stddev(): number {
    if (this.samples.length < 2) return 0;
    const mean = this.mean();
    const variance =
      this.samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / this.samples.length;
    return Math.sqrt(variance);
  }

  classify(elapsedMs: number): TempoClass {
    const mean = this.mean();
    const sd = this.stddev();
    if (this.samples.length >= 4 && elapsedMs > mean + Math.max(sd * 1.6, mean * 1.2)) {
      if (elapsedMs > Math.max(mean * 4.5, 45000)) return 'stalled';
      if (elapsedMs > Math.max(mean * 2.6, 22000)) return 'very-slow';
      return 'slow';
    }
    if (this.samples.length >= 4 && elapsedMs < mean * 0.6 && elapsedMs < 8000) return 'fast';
    if (elapsedMs < 6000) return 'fast';
    if (elapsedMs < Math.max(mean * 1.4, 12000)) return 'normal';
    if (elapsedMs < Math.max(mean * 2.6, 25000)) return 'slow';
    if (elapsedMs < Math.max(mean * 4.5, 45000)) return 'very-slow';
    return 'stalled';
  }

  snapshot(): number[] {
    return [...this.samples];
  }
}

export interface CommentSchedulerState {
  lastCommentAt: number | null;
  commentTimes: number[];
  recentEventIds: string[];
  recentLineIds: string[];
  consecutiveComments: number;
  significantSinceComment: number;
}

export function createSchedulerState(): CommentSchedulerState {
  return {
    lastCommentAt: null,
    commentTimes: [],
    recentEventIds: [],
    recentLineIds: [],
    consecutiveComments: 0,
    significantSinceComment: 0,
  };
}

export interface SchedulerContext {
  now: number;
  tempo: TempoClass;
  assistance: Assistance;
  chatOpen: boolean;
  playerTalking: boolean;
}

export interface SpeakDecision {
  speak: boolean;
  reason: string;
  urgent: boolean;
}

function prune(state: CommentSchedulerState, now: number): CommentSchedulerState {
  const next: CommentSchedulerState = {
    ...state,
    commentTimes: state.commentTimes.filter((time) => now - time < 60000),
    recentEventIds: state.recentEventIds.slice(-40),
    recentLineIds: state.recentLineIds.slice(-40),
  };
  if (next.lastCommentAt !== null && now - next.lastCommentAt > 45000) {
    next.consecutiveComments = 0;
  }
  return next;
}

export function decideComment(
  event: GameEvent,
  context: SchedulerContext,
  previous: CommentSchedulerState,
  rng: () => number = Math.random,
): { decision: SpeakDecision; state: CommentSchedulerState } {
  let state = prune(previous, context.now);

  if (state.recentEventIds.includes(event.id)) {
    return { decision: { speak: false, reason: 'duplicate-event', urgent: false }, state };
  }

  state = {
    ...state,
    recentEventIds: [...state.recentEventIds, event.id],
    significantSinceComment:
      event.importance >= 40 ? state.significantSinceComment + 1 : state.significantSinceComment,
  };

  const sinceLast = state.lastCommentAt === null ? Number.POSITIVE_INFINITY : context.now - state.lastCommentAt;
  const critical = event.importance >= 92;
  const sinceLastCommentSeconds = sinceLast / 1000;

  if (critical) {
    if (sinceLast < 6000) {
      return { decision: { speak: false, reason: 'critical-cooldown', urgent: true }, state };
    }
    state = noteComment(state, context.now);
    return { decision: { speak: true, reason: 'critical', urgent: true }, state };
  }

  if (event.importance < 38) {
    return { decision: { speak: false, reason: 'low-importance', urgent: false }, state };
  }

  if (context.chatOpen) {
    return { decision: { speak: false, reason: 'chat-open', urgent: false }, state };
  }

  if (state.commentTimes.length >= 3) {
    return { decision: { speak: false, reason: 'minute-budget', urgent: false }, state };
  }

  const cooldown = state.consecutiveComments >= 2 ? 42 : 17;
  if (sinceLastCommentSeconds < cooldown) {
    return { decision: { speak: false, reason: 'cooldown', urgent: false }, state };
  }

  // Default mode is restrained: ordinary events need at least one other
  // significant event since the last comment. Player-initiated and
  // thinking events are allowed to stand alone.
  const standalone = event.type === 'long_think' || event.type === 'idle_tap';
  if (!standalone && event.importance < 70 && state.significantSinceComment < 2) {
    return { decision: { speak: false, reason: 'needs-more-significance', urgent: false }, state };
  }

  let probability = 0.3 + event.importance / 200;
  if (context.tempo === 'fast') probability -= 0.18;
  if (context.tempo === 'slow') probability += 0.06;
  if (context.tempo === 'very-slow' || context.tempo === 'stalled') probability += 0.1;
  if (context.playerTalking) probability += 0.12;
  probability -= state.consecutiveComments * 0.16;
  probability = Math.max(0.08, Math.min(0.92, probability));

  if (rng() > probability) {
    return { decision: { speak: false, reason: `probability:${probability.toFixed(2)}`, urgent: false }, state };
  }

  state = noteComment(state, context.now);
  return { decision: { speak: true, reason: `probability:${probability.toFixed(2)}`, urgent: false }, state };
}

function noteComment(state: CommentSchedulerState, now: number): CommentSchedulerState {
  return {
    ...state,
    lastCommentAt: now,
    commentTimes: [...state.commentTimes, now],
    consecutiveComments: state.consecutiveComments + 1,
    significantSinceComment: 0,
  };
}

export function rememberLine(
  state: CommentSchedulerState,
  lineId: string,
): CommentSchedulerState {
  return {
    ...state,
    recentLineIds: [...state.recentLineIds.filter((id) => id !== lineId), lineId].slice(-30),
  };
}

export function noteSilence(state: CommentSchedulerState): CommentSchedulerState {
  return state;
}
