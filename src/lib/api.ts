import type {
  Color,
  EvalScore,
  GameEventType,
  MoveQuality,
  ThreatFact,
} from '@/lib/types';

export interface KasparovHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface KasparovCommentEvent {
  id?: string;
  type: GameEventType;
  side: Color;
  importance: number;
  fact?: string;
  quality?: MoveQuality;
  threat?: ThreatFact;
}

export interface KasparovApiRequest {
  mode: 'chat' | 'comment';
  fen: string;
  playerColor: Color;
  moves?: string[];
  message?: string;
  history?: KasparovHistoryMessage[];
  evalScore?: EvalScore | null;
  bestMoveSan?: string | null;
  recentLines?: string[];
  event?: KasparovCommentEvent;
  stream?: boolean;
}

export interface KasparovCommentResponse {
  text: string;
  source: 'llm' | 'fallback' | 'silent';
  reason?: string;
}

export type KasparovStreamEvent =
  | { type: 'meta'; source: 'llm' | 'fallback' }
  | { type: 'delta'; text: string }
  | { type: 'replace'; text: string; reason: string }
  | { type: 'done'; source: 'llm' | 'fallback' };
