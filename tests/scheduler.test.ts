import { describe, expect, it } from 'vitest';
import {
  createSchedulerState,
  decideComment,
  rememberLine,
  type SchedulerContext,
} from '@/lib/personality/scheduler';
import type { GameEvent } from '@/lib/types';

function event(overrides: Partial<GameEvent> = {}): GameEvent {
  return {
    id: overrides.id ?? `e-${Math.random()}`,
    type: 'move',
    side: 'w',
    importance: 50,
    createdAt: Date.now(),
    ...overrides,
  };
}

function context(overrides: Partial<SchedulerContext> = {}): SchedulerContext {
  return {
    now: 1_000_000,
    tempo: 'normal',
    assistance: 'occasional',
    chatOpen: false,
    playerTalking: false,
    ...overrides,
  };
}

describe('comment scheduler', () => {
  it('does not comment on low-importance events', () => {
    const { decision } = decideComment(event({ importance: 20 }), context(), createSchedulerState(), () => 0);
    expect(decision.speak).toBe(false);
    expect(decision.reason).toBe('low-importance');
  });

  it('always comments on critical events when the cooldown allows it', () => {
    const { decision } = decideComment(event({ importance: 100, type: 'checkmate' }), context(), createSchedulerState(), () => 1);
    expect(decision.speak).toBe(true);
    expect(decision.urgent).toBe(true);
  });

  it('respects the short critical cooldown', () => {
    const state = { ...createSchedulerState(), lastCommentAt: 999_000 };
    const { decision } = decideComment(event({ importance: 100, type: 'checkmate' }), context(), state, () => 0);
    expect(decision.speak).toBe(false);
    expect(decision.reason).toBe('critical-cooldown');
  });

  it('needs more than one ordinary significant event after a comment', () => {
    const first = decideComment(event({ importance: 60 }), context(), createSchedulerState(), () => 0);
    expect(first.decision.speak).toBe(false);
    expect(first.decision.reason).toBe('needs-more-significance');
  });

  it('can comment on the second significant event', () => {
    const first = decideComment(event({ importance: 60, id: 'one' }), context(), createSchedulerState(), () => 0);
    const second = decideComment(event({ importance: 60, id: 'two' }), context({ now: 1_030_000 }), first.state, () => 0);
    expect(second.decision.speak).toBe(true);
  });

  it('stays silent while the chat is open', () => {
    const state = { ...createSchedulerState(), significantSinceComment: 5 };
    const { decision } = decideComment(event({ importance: 80 }), context({ chatOpen: true }), state, () => 0);
    expect(decision.speak).toBe(false);
    expect(decision.reason).toBe('chat-open');
  });

  it('remembers recent line ids without duplicates', () => {
    let state = createSchedulerState();
    state = rememberLine(state, 'a');
    state = rememberLine(state, 'b');
    state = rememberLine(state, 'a');
    expect(state.recentLineIds).toEqual(['b', 'a']);
  });
});
