'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import type {
  Assistance,
  ChatMessage,
  Color,
  EvalScore,
  GameEvent,
  GameResult,
  HintState,
  MoveRecord,
  MoveQuality,
  Settings,
  Stats,
  StyleProfile,
  ThreatFact,
} from '@/lib/types';
import { StockfishEngine } from '@/lib/engine/stockfish';
import {
  buildIdleTapEvent,
  buildLongThinkEvent,
  buildMoveEvents,
  buildQualityEvent,
  buildThreatEvents,
} from '@/lib/chess/events';
import { findThreats } from '@/lib/chess/threats';
import {
  evalDescription,
  evalToWhite,
  material,
  opposite,
  pieceLabel,
  phaseOf,
  resultForPlayer,
  resultFromChess,
  moveRecordFromMove,
  uciMoveToSan,
} from '@/lib/chess/utils';
import { buildFactSheet, fallbackChatAnswer } from '@/lib/chess/facts';
import {
  adaptiveStrength,
  difficultyLabel,
  ratingFromMoveLosses,
  strengthForSettings,
  updateAdaptiveRating,
} from '@/lib/difficulty';
import {
  categoryForEvent,
  pickLine,
  pickFreshLine,
  type LineCategory,
  type LineSelectionContext,
  type PlayerStyle,
} from '@/lib/personality/lines';
import {
  createSchedulerState,
  decideComment,
  rememberLine,
  TempoTracker,
  type CommentSchedulerState,
} from '@/lib/personality/scheduler';
import { SpeechMemory } from '@/lib/personality/speech-memory';
import {
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  DEFAULT_STYLE,
  loadState,
  saveState,
} from '@/lib/storage';
import type { KasparovApiRequest, KasparovStreamEvent } from '@/lib/api';

export type GameStatus = 'setup' | 'playing' | 'over';
export type EngineStatus = 'loading' | 'ready' | 'error';
export type IslandState = 'idle' | 'thinking' | 'wants' | 'speaking' | 'chat';

export interface FloatingComment {
  id: string;
  text: string;
  tone: 'banter' | 'warning' | 'coach';
}

export interface PromotionState {
  from: string;
  to: string;
  color: Color;
}

export interface KasparovGame {
  hydrated: boolean;
  status: GameStatus;
  fen: string;
  turn: Color;
  playerColor: Color;
  moves: MoveRecord[];
  lastMove: MoveRecord | null;
  selected: string | null;
  legalTargets: string[];
  evalScore: EvalScore | null;
  threats: ThreatFact[];
  engineStatus: EngineStatus;
  engineError: string | null;
  isAiThinking: boolean;
  islandState: IslandState;
  comment: FloatingComment | null;
  threatHighlight: string | null;
  hint: HintState | null;
  hintLoading: boolean;
  chat: ChatMessage[];
  chatOpen: boolean;
  chatStreaming: boolean;
  chatSource: 'llm' | 'fallback' | null;
  result: GameResult | null;
  settings: Settings;
  stats: Stats;
  style: StyleProfile;
  difficultyText: string;
  materialForPlayer: number;
  capturedByPlayer: string[];
  capturedByAi: string[];
  inCheck: boolean;
  checkSquare: string | null;
  pendingPromotion: PromotionState | null;
  startGame: (options?: { settings?: Partial<Settings>; color?: Color }) => void;
  newGame: () => void;
  resign: () => void;
  selectSquare: (square: string) => void;
  tryMove: (from: string, to: string, promotion?: string) => boolean;
  onPieceDrop: (args: { sourceSquare: string; targetSquare: string | null }) => boolean;
  canDragPiece: (args: { piece: { pieceType: string }; square: string | null }) => boolean;
  choosePromotion: (piece: string) => void;
  cancelPromotion: () => void;
  openChat: () => void;
  closeChat: () => void;
  sendChat: (text: string) => Promise<void>;
  tapIsland: () => void;
  requestHint: () => Promise<void>;
  setAssistance: (assistance: Assistance) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  retryEngine: () => void;
  dismissComment: () => void;
  clearHint: () => void;
}

const INITIAL_FEN = new Chess().fen();
const MAX_CHAT = 80;
const ANALYSIS_DEPTH = 11;

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withPromotion(uci: string): { from: string; to: string; promotion?: string } {
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : undefined,
  };
}

function resultLine(result: GameResult, memory?: SpeechMemory, movesCount = 0): string {
  const context: LineSelectionContext = {
    tempo: 'normal',
    playerStyle: 'neutral',
    chatty: false,
  };
  const freshFrom = (category: LineCategory): string | null => {
    if (!memory) return null;
    return pickFreshLine(category, Math.random, memory, context)?.entry.text ?? null;
  };

  if (result.outcome === 'draw') {
    return freshFrom('draw') ?? pickLine('draw').text;
  }
  if (result.outcome === 'win') {
    if (result.reason === 'checkmate') return freshFrom('mateWin') ?? pickLine('mateWin').text;
    if (result.reason === 'resignation') {
      const custom = 'Soupeř to vzdal. Dobrá partie.';
      return !memory || memory.check(custom).ok ? custom : `Soupeř to vzdal po ${movesCount} tazích.`;
    }
    const custom = 'Vyhrál jsi. Dobrá hra.';
    return !memory || memory.check(custom).ok ? custom : `Vyhrál jsi po ${movesCount} tazích.`;
  }
  if (result.reason === 'checkmate') return freshFrom('mateLoss') ?? pickLine('mateLoss').text;
  if (result.reason === 'resignation') {
    const custom = 'Vzdal jsi to. Dobrá partie.';
    return !memory || memory.check(custom).ok ? custom : `Vzdal jsi to po ${movesCount} tazích.`;
  }
  const custom = 'Tentokrát jsem byl lepší.';
  return !memory || memory.check(custom).ok ? custom : `Konec po ${movesCount} tazích. Byl jsem lepší.`;
}

export function useKasparovGame(): KasparovGame {
  const [hydrated, setHydrated] = useState(false);
  const [status, setStatus] = useState<GameStatus>('setup');
  const [fen, setFen] = useState(INITIAL_FEN);
  const [moves, setMoves] = useState<MoveRecord[]>([]);
  const [playerColor, setPlayerColor] = useState<Color>('w');
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<Stats>(DEFAULT_STATS);
  const [style, setStyle] = useState<StyleProfile>(DEFAULT_STYLE);
  const [selected, setSelected] = useState<string | null>(null);
  const [legalTargets, setLegalTargets] = useState<string[]>([]);
  const [evalScore, setEvalScore] = useState<EvalScore | null>(null);
  const [threats, setThreats] = useState<ThreatFact[]>([]);
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('loading');
  const [engineError, setEngineError] = useState<string | null>(null);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [islandState, setIslandState] = useState<IslandState>('idle');
  const [comment, setComment] = useState<FloatingComment | null>(null);
  const [threatHighlight, setThreatHighlight] = useState<string | null>(null);
  const [hint, setHint] = useState<HintState | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatStreaming, setChatStreaming] = useState(false);
  const [chatSource, setChatSource] = useState<'llm' | 'fallback' | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PromotionState | null>(null);
  const [engineGeneration, setEngineGeneration] = useState(0);

  const mountedRef = useRef(true);
  const chessRef = useRef(new Chess());
  const fenRef = useRef(INITIAL_FEN);
  const statusRef = useRef<GameStatus>('setup');
  const playerColorRef = useRef<Color>('w');
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const statsRef = useRef<Stats>(DEFAULT_STATS);
  const styleRef = useRef<StyleProfile>(DEFAULT_STYLE);
  const movesRef = useRef<MoveRecord[]>([]);
  const evalRef = useRef<EvalScore | null>(null);
  const threatsRef = useRef<ThreatFact[]>([]);
  const bestMoveRef = useRef<string | null>(null);
  const chatRef = useRef<ChatMessage[]>([]);
  const chatOpenRef = useRef(false);
  const chatStreamingRef = useRef(false);
  const isAiThinkingRef = useRef(false);
  const gameIdRef = useRef(0);
  const finalizedRef = useRef<number | null>(null);
  const aiRequestedRef = useRef('');
  const analysisVersionRef = useRef(0);
  const needsRestoreAnalysisRef = useRef(false);
  const turnStartedAtRef = useRef<number | null>(null);
  const thinkFlagsRef = useRef({ long: false, veryLong: false });
  const tempoRef = useRef(new TempoTracker());
  const schedulerRef = useRef<CommentSchedulerState>(createSchedulerState());
  const speechMemoryRef = useRef(new SpeechMemory());
  const processedEventIdsRef = useRef<Set<string>>(new Set());
  const playerLossesRef = useRef<number[]>([]);
  const pendingPlayerRef = useRef<{ move: MoveRecord; evalBefore: EvalScore | null } | null>(null);
  const pendingAiRef = useRef<{ move: MoveRecord; evalBefore: EvalScore | null } | null>(null);
  const lastThreatWarnedRef = useRef<{ key: string; at: number } | null>(null);
  const tapThrottleRef = useRef(0);
  const llmCommentTimesRef = useRef<number[]>([]);
  const speakingLockRef = useRef(false);
  const commentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const islandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const threatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const playEngineRef = useRef<StockfishEngine | null>(null);
  const analysisEngineRef = useRef<StockfishEngine | null>(null);

  const setStatusBoth = useCallback((next: GameStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const setPlayerColorBoth = useCallback((next: Color) => {
    playerColorRef.current = next;
    setPlayerColor(next);
  }, []);

  const setSettingsBoth = useCallback((next: Settings) => {
    settingsRef.current = next;
    setSettings(next);
  }, []);

  const setStatsBoth = useCallback((next: Stats) => {
    statsRef.current = next;
    setStats(next);
  }, []);

  const setStyleBoth = useCallback((next: StyleProfile) => {
    styleRef.current = next;
    setStyle(next);
  }, []);

  const setMovesBoth = useCallback((next: MoveRecord[]) => {
    movesRef.current = next;
    setMoves(next);
  }, []);

  const markMoveQuality = useCallback(
    (move: MoveRecord, quality: MoveQuality, evalAfter?: number) => {
      const next = movesRef.current.map((candidate) =>
        candidate.uci === move.uci && candidate.at === move.at
          ? { ...candidate, quality, evalAfter: evalAfter ?? candidate.evalAfter }
          : candidate,
      );
      setMovesBoth(next);
    },
    [setMovesBoth],
  );

  const setEvalBoth = useCallback((next: EvalScore | null) => {
    evalRef.current = next;
    setEvalScore(next);
  }, []);

  const setThreatsBoth = useCallback((next: ThreatFact[]) => {
    threatsRef.current = next;
    setThreats(next);
  }, []);

  const setChatBoth = useCallback((next: ChatMessage[]) => {
    const trimmed = next.slice(-MAX_CHAT);
    chatRef.current = trimmed;
    setChat(trimmed);
  }, []);

  const setChatOpenBoth = useCallback((next: boolean) => {
    chatOpenRef.current = next;
    setChatOpen(next);
  }, []);

  const setIsAiThinkingBoth = useCallback((next: boolean) => {
    isAiThinkingRef.current = next;
    setIsAiThinking(next);
  }, []);

  const appendChat = useCallback(
    (message: Omit<ChatMessage, 'id' | 'at'> & { id?: string }) => {
      const entry: ChatMessage = {
        id: message.id ?? uid('msg'),
        at: Date.now(),
        ...message,
      };
      if (!entry.text.trim() && entry.role !== 'system' && !entry.pending) return entry;
      setChatBoth([...chatRef.current, entry]);
      return entry;
    },
    [setChatBoth],
  );

  const updateAssistant = useCallback(
    (id: string, patch: Partial<ChatMessage>) => {
      setChatBoth(chatRef.current.map((message) => (message.id === id ? { ...message, ...patch } : message)));
    },
    [setChatBoth],
  );

  const setIsland = useCallback((next: IslandState) => {
    setIslandState(next);
  }, []);

  const speak = useCallback(
    (
      text: string,
      options: {
        source?: ChatMessage['source'];
        tone?: FloatingComment['tone'];
        kind?: ChatMessage['kind'];
        category?: string;
        force?: boolean;
      } = {},
    ) => {
      const clean = text.trim();
      if (!clean) return false;
      const now = Date.now();
      const memoryCheck = speechMemoryRef.current.check(clean, { now, category: options.category });
      if (!options.force && !memoryCheck.ok) return false;
      const last = [...chatRef.current].reverse().find((message) => message.role === 'assistant');
      if (last && last.text === clean && now - last.at < 5000) return false;

      const entry = appendChat({
        role: 'assistant',
        text: clean,
        kind: options.kind ?? 'comment',
        source: options.source,
      });
      speechMemoryRef.current.remember(clean, {
        category: options.category,
        kind:
          options.tone === 'warning'
            ? 'warning'
            : options.source === 'llm'
              ? 'llm'
              : options.kind === 'system'
                ? 'system'
                : 'curated',
        at: now,
      });

      if (!chatOpenRef.current) {
        if (commentTimerRef.current) clearTimeout(commentTimerRef.current);
        setComment({ id: entry.id, text: clean, tone: options.tone ?? 'banter' });
        commentTimerRef.current = setTimeout(() => setComment(null), 4800);
      }

      if (islandTimerRef.current) clearTimeout(islandTimerRef.current);
      setIsland('speaking');
      islandTimerRef.current = setTimeout(() => {
        if (chatOpenRef.current) setIsland('chat');
        else if (isAiThinkingRef.current) setIsland('thinking');
        else setIsland('idle');
      }, 1500);
      return true;
    },
    [appendChat, setIsland],
  );

  const setThreatHighlightFor = useCallback((square: string | null) => {
    setThreatHighlight(square);
    if (threatTimerRef.current) clearTimeout(threatTimerRef.current);
    if (square) {
      threatTimerRef.current = setTimeout(() => setThreatHighlight(null), 7000);
    }
  }, []);

  const canUseLlmComment = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    const now = Date.now();
    const recent = llmCommentTimesRef.current.filter((time) => now - time < 10 * 60_000);
    llmCommentTimesRef.current = recent;
    if (recent.length >= 8) return false;
    if (recent.length && now - recent[recent.length - 1] < 35_000) return false;
    return true;
  }, []);

  const requestComment = useCallback(
    async (
      event: GameEvent,
      curated: string | null,
      options: { tone?: FloatingComment['tone']; category?: LineCategory; urgent?: boolean } = {},
    ) => {
      const commentGameId = gameIdRef.current;

      const freshCurated = (): string | null => {
        if (curated && speechMemoryRef.current.check(curated, { category: options.category }).ok) {
          return curated;
        }
        if (!options.category) return null;
        const elapsed = turnStartedAtRef.current ? Date.now() - turnStartedAtRef.current : 8000;
        const context: LineSelectionContext = {
          tempo: tempoRef.current.classify(elapsed),
          playerStyle: inferPlayerStyle(chatRef.current),
          chatty: chatRef.current.some(
            (message) => message.role === 'user' && Date.now() - message.at < 90_000,
          ),
        };
        const picked = pickFreshLine(
          options.category,
          Math.random,
          speechMemoryRef.current,
          context,
        );
        return picked?.entry.text ?? null;
      };

      const sayFallback = (fallback: string) => {
        const spoken = speak(fallback, {
          source: 'curated',
          tone: options.tone ?? 'banter',
          category: options.category,
        });
        if (!spoken) setIsland('idle');
      };

      if (speakingLockRef.current) {
        const fallback = freshCurated();
        if (fallback) sayFallback(fallback);
        else setIsland('idle');
        return;
      }
      speakingLockRef.current = true;
      setIsland('wants');
      llmCommentTimesRef.current.push(Date.now());
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const body: KasparovApiRequest = {
          mode: 'comment',
          fen: fenRef.current,
          playerColor: playerColorRef.current,
          moves: movesRef.current.map((move) => move.san),
          evalScore: evalRef.current,
          bestMoveSan: bestMoveRef.current,
          recentLines: speechMemoryRef.current.recentTexts(40),
          event: {
            id: event.id,
            type: event.type,
            side: event.side,
            importance: event.importance,
            fact: event.fact,
            quality: event.quality,
            threat: event.threat,
          },
        };
        const response = await fetch('/api/kasparov', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { text?: string; source?: string };
        if (
          !mountedRef.current ||
          commentGameId !== gameIdRef.current ||
          statusRef.current === 'setup'
        ) {
          return;
        }
        if (data.source === 'silent') {
          setIsland('idle');
          return;
        }
        if (data.text?.trim()) {
          const text = data.text.trim();
          const check = speechMemoryRef.current.check(text, {
            category: options.category,
          });
          if (data.source === 'llm' && !check.ok) {
            const fallback = freshCurated();
            if (fallback) sayFallback(fallback);
            else setIsland('idle');
            return;
          }
          const spoken = speak(text, {
            source: data.source === 'llm' ? 'llm' : 'curated',
            tone: options.tone ?? 'banter',
            category: options.category,
          });
          if (!spoken) setIsland('idle');
        } else {
          const fallback = freshCurated();
          if (fallback) sayFallback(fallback);
          else setIsland('idle');
        }
      } catch {
        const fallback = freshCurated();
        if (fallback) sayFallback(fallback);
        else setIsland('idle');
      } finally {
        clearTimeout(timeout);
        speakingLockRef.current = false;
      }
    },
    [speak, setIsland],
  );

  const processEvents = useCallback(
    (events: GameEvent[]) => {
      if (!events.length) return;
      const sorted = [...events].sort((a, b) => b.importance - a.importance);
      for (const event of sorted) {
        if (processedEventIdsRef.current.has(event.id)) continue;
        processedEventIdsRef.current.add(event.id);
        if (processedEventIdsRef.current.size > 200) {
          processedEventIdsRef.current = new Set(Array.from(processedEventIdsRef.current).slice(-120));
        }

        if (event.type === 'threat') {
          if (!event.threat || settingsRef.current.assistance === 'none') continue;
          const last = lastThreatWarnedRef.current;
          const now = Date.now();
          if (last && last.key === event.threat.key && now - last.at < 45000) continue;
        }

        const elapsed = turnStartedAtRef.current ? Date.now() - turnStartedAtRef.current : 8000;
        const context = {
          now: Date.now(),
          tempo: tempoRef.current.classify(elapsed),
          assistance: settingsRef.current.assistance,
          chatOpen: chatOpenRef.current,
          playerTalking: chatRef.current.some(
            (message) => message.role === 'user' && Date.now() - message.at < 90_000,
          ),
        };
        const { decision, state } = decideComment(event, context, schedulerRef.current);
        schedulerRef.current = state;
        if (!decision.speak) continue;

        if (event.type === 'threat' && event.threat) {
          lastThreatWarnedRef.current = { key: event.threat.key, at: Date.now() };
          if (settingsRef.current.assistance === 'coach') {
            setThreatHighlightFor(event.threat.target?.square ?? event.threat.squares[0] ?? null);
          }
          speak(event.fact ?? event.threat.text, {
            source: 'curated',
            tone: 'warning',
            category: 'threat',
          });
          continue;
        }

        const playerEvalPawns = evalRef.current
          ? (playerColorRef.current === 'w' ? 1 : -1) *
            (evalRef.current.mate !== null
              ? evalRef.current.mate > 0
                ? 9
                : -9
              : evalRef.current.cp / 100)
          : 0;
        const category: LineCategory = categoryForEvent(event, {
          playerEvalPawns,
          phase: phaseOf(new Chess(fenRef.current)),
        });

        const tone: FloatingComment['tone'] =
          event.type === 'player_blunder' || event.type === 'ai_blunder'
            ? 'banter'
            : event.type === 'player_mistake'
              ? 'coach'
              : 'banter';

        const lineContext: LineSelectionContext = {
          tempo: context.tempo,
          playerStyle: inferPlayerStyle(chatRef.current),
          chatty: context.playerTalking,
        };
        const picked = pickFreshLine(
          category,
          Math.random,
          speechMemoryRef.current,
          lineContext,
        );

        if (!picked) {
          if (event.importance >= 62 && canUseLlmComment()) {
            void requestComment(event, null, { tone, category });
          }
          continue;
        }
        schedulerRef.current = rememberLine(schedulerRef.current, picked.entry.id);

        if (event.importance >= 62 && canUseLlmComment()) {
          void requestComment(event, picked.entry.text, { tone, category });
        } else {
          speak(picked.entry.text, { source: 'curated', tone, category });
        }
      }
    },
    [canUseLlmComment, requestComment, setThreatHighlightFor, speak],
  );

  const analyzePosition = useCallback(
    async (targetFen: string, gameId: number) => {
      const version = ++analysisVersionRef.current;
      const engine = analysisEngineRef.current;
      if (!engine) return;
      try {
        const search = await engine.search({
          fen: targetFen,
          depth: ANALYSIS_DEPTH,
          skill: 20,
          timeoutMs: 12000,
        });
        if (
          !mountedRef.current ||
          version !== analysisVersionRef.current ||
          gameId !== gameIdRef.current ||
          targetFen !== fenRef.current
        ) {
          return;
        }
        const turn = new Chess(targetFen).turn() as Color;
        const white = evalToWhite(search.score, turn);
        const nextEval: EvalScore = {
          cp: white.cp,
          mate: white.mate,
          depth: search.depth,
          bestMoveSan: search.bestMoveSan,
          bestMoveUci: search.bestMoveUci,
          pv: search.pv,
        };
        setEvalBoth(nextEval);
        bestMoveRef.current = search.bestMoveSan;

        const pendingAi = pendingAiRef.current;
        pendingAiRef.current = null;
        if (pendingAi && (pendingAi.evalBefore?.depth ?? 0) >= 8 && nextEval.depth >= 8) {
          const qualityEvent = buildQualityEvent(
            pendingAi.move,
            pendingAi.evalBefore,
            nextEval,
            playerColorRef.current,
          );
          if (qualityEvent?.quality) {
            markMoveQuality(pendingAi.move, qualityEvent.quality, nextEval.cp / 100);
            processEvents([qualityEvent]);
          }
        }
      } catch (error) {
        if (mountedRef.current) {
          console.warn('Analýza selhala:', error instanceof Error ? error.message : error);
        }
      }
    },
    [markMoveQuality, processEvents, setEvalBoth],
  );

  const finishGame = useCallback(
    (finalResult: GameResult, events: GameEvent[] = []) => {
      const gameId = gameIdRef.current;
      if (finalizedRef.current === gameId) return;
      finalizedRef.current = gameId;
      setStatusBoth('over');
      setResult(finalResult);
      setIsAiThinkingBoth(false);
      setSelected(null);
      setLegalTargets([]);
      setPendingPromotion(null);
      setHint(null);
      setThreatsBoth([]);
      aiRequestedRef.current = '';

      const nonEnding = events.filter(
        (event) => event.type !== 'checkmate' && event.type !== 'draw' && event.type !== 'resign',
      );
      processEvents(nonEnding);

      const playerMoves = movesRef.current.filter((move) => move.color === playerColorRef.current);
      const blunders = playerMoves.filter((move) => move.quality === 'blunder').length;
      const averageLoss = ratingFromMoveLosses(playerLossesRef.current);
      const currentStyle = styleRef.current;
      const currentStats = statsRef.current;
      const nextRating =
        settingsRef.current.difficultyMode === 'adaptive'
          ? updateAdaptiveRating(
              currentStyle.adaptiveRating,
              finalResult.outcome,
              averageLoss,
              blunders,
              playerMoves.length,
            )
          : currentStyle.adaptiveRating;

      const winStreak = finalResult.outcome === 'win' ? currentStats.winStreak + 1 : finalResult.outcome === 'loss' ? 0 : currentStats.winStreak;
      const nextStats: Stats = {
        ...currentStats,
        games: currentStats.games + 1,
        wins: currentStats.wins + (finalResult.outcome === 'win' ? 1 : 0),
        losses: currentStats.losses + (finalResult.outcome === 'loss' ? 1 : 0),
        draws: currentStats.draws + (finalResult.outcome === 'draw' ? 1 : 0),
        blunders: currentStats.blunders + blunders,
        moves: currentStats.moves + playerMoves.length,
        totalThinkMs:
          currentStats.totalThinkMs +
          playerMoves.reduce((sum, move) => sum + (move.thinkingMs ?? 0), 0),
        winStreak,
        bestWinStreak: Math.max(currentStats.bestWinStreak, winStreak),
      };
      const nextStyle: StyleProfile = {
        ...currentStyle,
        moveSamples: tempoRef.current.snapshot(),
        blunders: currentStyle.blunders + blunders,
        moves: currentStyle.moves + playerMoves.length,
        recentResults: [...currentStyle.recentResults, finalResult.outcome].slice(-20),
        adaptiveRating: nextRating,
      };
      setStatsBoth(nextStats);
      setStyleBoth(nextStyle);
      setSettingsBoth({ ...settingsRef.current, adaptiveRating: nextRating });

      const line = resultLine(finalResult, speechMemoryRef.current, movesRef.current.length);
      setTimeout(() => {
        if (!mountedRef.current || gameId !== gameIdRef.current) return;
        speak(line, {
          source: 'curated',
          kind: 'comment',
          category: 'result',
          force: true,
        });
      }, 450);
    },
    [processEvents, setSettingsBoth, setStatsBoth, setStyleBoth, setStatusBoth, setThreatsBoth, speak, setIsAiThinkingBoth],
  );

  const makeAiMove = useCallback(
    async (targetFen: string, requestKey: string) => {
      const engine = playEngineRef.current;
      if (!engine) return;
      const gameId = gameIdRef.current;
      const aiColor = opposite(playerColorRef.current);
      setIsAiThinkingBoth(true);
      setIsland('thinking');

      try {
        const strength = strengthForSettings(settingsRef.current, styleRef.current);
        const movetime = Math.round(strength.movetime * (0.82 + Math.random() * 0.36));
        const searchPromise = engine.search({
          fen: targetFen,
          movetime,
          skill: strength.skill,
          elo: strength.elo ?? undefined,
          timeoutMs: 10000,
        });
        await delay(520 + Math.random() * 280);
        const search = await searchPromise;

        if (
          !mountedRef.current ||
          aiRequestedRef.current !== requestKey ||
          gameId !== gameIdRef.current ||
          fenRef.current !== targetFen ||
          statusRef.current !== 'playing'
        ) {
          return;
        }
        if (!search.bestMoveUci) throw new Error('Engine nevrátil tah.');

        const chess = chessRef.current;
        const aiEvalBefore = evalToWhite(search.score, aiColor);
        const aiEvalBeforeObj: EvalScore = {
          cp: aiEvalBefore.cp,
          mate: aiEvalBefore.mate,
          depth: search.depth,
          bestMoveSan: null,
          pv: search.pv,
        };

        const pendingPlayer = pendingPlayerRef.current;
        if (pendingPlayer) {
          pendingPlayerRef.current = null;
          const evalReliable =
            (pendingPlayer.evalBefore?.depth ?? 0) >= 6 && aiEvalBeforeObj.depth >= 6;
          const quality = evalReliable
            ? buildQualityEvent(
                pendingPlayer.move,
                pendingPlayer.evalBefore,
                aiEvalBeforeObj,
                playerColorRef.current,
              )
            : null;
          if (quality?.quality) {
            markMoveQuality(pendingPlayer.move, quality.quality, aiEvalBeforeObj.cp / 100);
          }
          const basics = buildMoveEvents(pendingPlayer.move, targetFen, playerColorRef.current, null);
          processEvents([...basics, ...(quality ? [quality] : [])]);
          if (pendingPlayer.evalBefore) {
            const before = pendingPlayer.evalBefore.mate !== null ? 90 : pendingPlayer.evalBefore.cp / 100;
            const after = aiEvalBeforeObj.mate !== null ? 90 : aiEvalBeforeObj.cp / 100;
            const playerDelta = (after - before) * (playerColorRef.current === 'w' ? 1 : -1);
            playerLossesRef.current.push(Math.max(0, -playerDelta));
          }
        }

        let move;
        try {
          move = chess.move(withPromotion(search.bestMoveUci));
        } catch {
          throw new Error('Engine vrátil neplatný tah.');
        }
        if (!move) throw new Error('Tah se nepodařilo zapsat.');

        const record = moveRecordFromMove(move, Date.now());
        setMovesBoth([...movesRef.current, record]);
        const nextFen = chess.fen();
        fenRef.current = nextFen;
        setFen(nextFen);
        setIsAiThinkingBoth(false);
        setIsland('idle');
        needsRestoreAnalysisRef.current = false;

        const nextEval: EvalScore = {
          cp: aiEvalBefore.cp,
          mate: aiEvalBefore.mate,
          depth: search.depth,
          bestMoveSan: null,
          pv: search.pv,
        };
        setEvalBoth(nextEval);

        const chessResult = resultFromChess(chess);
        const playerResult = chessResult ? resultForPlayer(chessResult, playerColorRef.current) : null;
        const events = buildMoveEvents(record, nextFen, playerColorRef.current, playerResult);
        if (playerResult) {
          finishGame(playerResult, events);
          return;
        }

        processEvents(events);
        turnStartedAtRef.current = Date.now();
        thinkFlagsRef.current = { long: false, veryLong: false };
        pendingAiRef.current = { move: record, evalBefore: aiEvalBeforeObj };
        void analyzePosition(nextFen, gameId);

        const realThreats = findThreats(nextFen);
        setThreatsBoth(realThreats);
        const threatEvents = buildThreatEvents(realThreats, settingsRef.current.assistance, playerColorRef.current);
        if (threatEvents.length) {
          setTimeout(() => {
            if (
              mountedRef.current &&
              gameId === gameIdRef.current &&
              fenRef.current === nextFen &&
              statusRef.current === 'playing'
            ) {
              processEvents(threatEvents);
            }
          }, 650);
        }
      } catch (error) {
        if (!mountedRef.current) return;
        setIsAiThinkingBoth(false);
        setIsland('idle');
        setEngineStatus('error');
        setEngineError(error instanceof Error ? error.message : 'Engine selhal.');
      }
    },
    [
      analyzePosition,
      finishGame,
      markMoveQuality,
      processEvents,
      setEngineStatus,
      setEvalBoth,
      setIsAiThinkingBoth,
      setMovesBoth,
      setThreatsBoth,
    ],
  );

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    const play = new StockfishEngine();
    const analysis = new StockfishEngine();
    playEngineRef.current = play;
    analysisEngineRef.current = analysis;
    setEngineStatus('loading');
    setEngineError(null);

    void Promise.all([play.init(), analysis.init()])
      .then(() => {
        if (!cancelled && mountedRef.current) setEngineStatus('ready');
      })
      .catch((error: unknown) => {
        if (cancelled || !mountedRef.current) return;
        setEngineStatus('error');
        setEngineError(error instanceof Error ? error.message : 'Stockfish se nepodařilo načíst.');
      });

    return () => {
      cancelled = true;
      mountedRef.current = false;
      play.dispose();
      analysis.dispose();
      if (playEngineRef.current === play) playEngineRef.current = null;
      if (analysisEngineRef.current === analysis) analysisEngineRef.current = null;
    };
  }, [engineGeneration]);

  useEffect(() => {
    const saved = loadState();
    if (saved) {
      try {
        chessRef.current = new Chess(saved.fen);
      } catch {
        chessRef.current = new Chess();
      }
      fenRef.current = saved.fen;
      playerColorRef.current = saved.playerColor;
      settingsRef.current = saved.settings;
      statsRef.current = saved.stats;
      styleRef.current = saved.style;
      movesRef.current = saved.moves;
      evalRef.current = saved.evalScore;
      chatRef.current = saved.chat;
      bestMoveRef.current = saved.evalScore?.bestMoveSan ?? null;
      tempoRef.current = new TempoTracker(saved.style.moveSamples);
      schedulerRef.current = createSchedulerState();
      speechMemoryRef.current = new SpeechMemory(saved.speechMemory ?? []);
      thinkFlagsRef.current = { long: false, veryLong: false };
      turnStartedAtRef.current = null;
      gameIdRef.current += 1;
      let restoredResult = saved.result;
      if (saved.phase !== 'setup' && !restoredResult) {
        try {
          const outcome = resultFromChess(new Chess(saved.fen));
          restoredResult = outcome ? resultForPlayer(outcome, saved.playerColor) : null;
        } catch {
          restoredResult = null;
        }
      }
      const restoredStatus: GameStatus = restoredResult ? 'over' : saved.phase;
      statusRef.current = restoredStatus;
      needsRestoreAnalysisRef.current = restoredStatus === 'playing';
      finalizedRef.current = restoredStatus === 'over' ? gameIdRef.current : null;

      setFen(saved.fen);
      setStatus(restoredStatus);
      setPlayerColor(saved.playerColor);
      setSettings(saved.settings);
      setStats(saved.stats);
      setStyle(saved.style);
      setMoves(saved.moves);
      setEvalScore(saved.evalScore);
      setChat(saved.chat);
      setResult(restoredResult);
      setThreats([]);
    }
    setHydrated(true);
    if (saved) scrollToTopInstant();
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      saveState({
        version: 1,
        phase: status,
        fen,
        moves,
        playerColor,
        settings,
        result,
        chat: chat
          .filter((message) => message.role === 'system' || message.text.trim())
          .map(({ pending: _pending, ...message }) => message),
        stats,
        style,
        evalScore,
        speechMemory: speechMemoryRef.current.snapshot(),
        savedAt: Date.now(),
      });
    }, 280);
    return () => clearTimeout(timer);
  }, [hydrated, status, fen, moves, playerColor, settings, result, chat, stats, style, evalScore]);

  const turn = useMemo(() => {
    try {
      return new Chess(fen).turn() as Color;
    } catch {
      return 'w' as Color;
    }
  }, [fen]);

  const inCheck = useMemo(() => {
    try {
      return new Chess(fen).inCheck();
    } catch {
      return false;
    }
  }, [fen]);

  const checkSquare = useMemo(() => {
    if (!inCheck) return null;
    try {
      const chess = new Chess(fen);
      const king = chess.board().flat().find((piece) => piece?.type === 'k' && piece.color === chess.turn());
      if (!king) return null;
      const squares = chess.findPiece(king);
      return squares[0] ?? null;
    } catch {
      return null;
    }
  }, [fen, inCheck]);

  useEffect(() => {
    if (status === 'playing' && turn === playerColor && !isAiThinking) {
      if (turnStartedAtRef.current === null) {
        turnStartedAtRef.current = Date.now();
        thinkFlagsRef.current = { long: false, veryLong: false };
      }
    } else if (turn !== playerColor) {
      turnStartedAtRef.current = null;
    }
  }, [fen, status, turn, playerColor, isAiThinking]);

  useEffect(() => {
    if (!hydrated || status !== 'playing' || isAiThinking) return;
    if (turn !== opposite(playerColor)) return;
    if (engineStatus !== 'ready') return;
    const key = `${gameIdRef.current}:${fen}`;
    if (aiRequestedRef.current === key) return;
    aiRequestedRef.current = key;
    void makeAiMove(fen, key);
  }, [hydrated, status, isAiThinking, turn, playerColor, engineStatus, fen, makeAiMove]);

  useEffect(() => {
    if (!hydrated || status !== 'playing' || turn !== playerColor || isAiThinking) return;
    const interval = setInterval(() => {
      const started = turnStartedAtRef.current;
      if (!started) return;
      const elapsed = Date.now() - started;
      const mean = tempoRef.current.mean();
      if (!thinkFlagsRef.current.long && elapsed > Math.max(mean * 2.2, 12000)) {
        thinkFlagsRef.current.long = true;
        processEvents([buildLongThinkEvent(elapsed, playerColor, 'long')]);
      }
      if (!thinkFlagsRef.current.veryLong && elapsed > Math.max(mean * 4.2, 30000)) {
        thinkFlagsRef.current.veryLong = true;
        processEvents([buildLongThinkEvent(elapsed, playerColor, 'very-long')]);
      }
    }, 1600);
    return () => clearInterval(interval);
  }, [hydrated, status, turn, playerColor, isAiThinking, processEvents, fen]);

  useEffect(() => {
    if (
      !hydrated ||
      status !== 'playing' ||
      turn !== playerColor ||
      isAiThinking ||
      engineStatus !== 'ready' ||
      !needsRestoreAnalysisRef.current
    ) {
      return;
    }
    needsRestoreAnalysisRef.current = false;
    const realThreats = findThreats(fen);
    setThreatsBoth(realThreats);
    const threatEvents = buildThreatEvents(
      realThreats,
      settingsRef.current.assistance,
      playerColorRef.current,
    );
    void analyzePosition(fen, gameIdRef.current);
    if (threatEvents.length) {
      const timer = setTimeout(() => {
        if (mountedRef.current && statusRef.current === 'playing' && fenRef.current === fen) {
          processEvents(threatEvents);
        }
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [
    analyzePosition,
    engineStatus,
    fen,
    hydrated,
    isAiThinking,
    playerColor,
    processEvents,
    setThreatsBoth,
    status,
    turn,
  ]);

  useEffect(() => {
    return () => {
      if (commentTimerRef.current) clearTimeout(commentTimerRef.current);
      if (islandTimerRef.current) clearTimeout(islandTimerRef.current);
      if (threatTimerRef.current) clearTimeout(threatTimerRef.current);
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      chatAbortRef.current?.abort();
    };
  }, []);

  const startGame = useCallback(
    (options: { settings?: Partial<Settings>; color?: Color } = {}) => {
      const nextSettings: Settings = { ...settingsRef.current, ...options.settings };
      const color =
        options.color ??
        (nextSettings.randomColor
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : nextSettings.playerColor);

      setSettingsBoth(nextSettings);
      setPlayerColorBoth(color);
      gameIdRef.current += 1;
      finalizedRef.current = null;
      aiRequestedRef.current = '';
      analysisVersionRef.current += 1;
      pendingPlayerRef.current = null;
      pendingAiRef.current = null;
      needsRestoreAnalysisRef.current = false;
      playerLossesRef.current = [];
      processedEventIdsRef.current = new Set();
      schedulerRef.current = createSchedulerState();
      lastThreatWarnedRef.current = null;
      speakingLockRef.current = false;
      thinkFlagsRef.current = { long: false, veryLong: false };
      turnStartedAtRef.current = color === 'w' ? Date.now() : null;

      const chess = new Chess();
      chessRef.current = chess;
      fenRef.current = chess.fen();
      setFen(chess.fen());
      setStatusBoth('playing');
      setMovesBoth([]);
      setResult(null);
      setEvalBoth(null);
      setThreatsBoth([]);
      bestMoveRef.current = null;
      setSelected(null);
      setLegalTargets([]);
      setPendingPromotion(null);
      setHint(null);
      setHintLoading(false);
      setThreatHighlight(null);
      setIsAiThinkingBoth(false);
      setIsland('idle');
      setComment(null);
      setChatSource(null);
      chatAbortRef.current?.abort();
      chatStreamingRef.current = false;
      setChatStreaming(false);
      scrollToTopInstant();
      const startGameId = gameIdRef.current;

      const dividerText = `Nová partie. Hraješ ${color === 'w' ? 'bílými' : 'černými'}.`;
      appendChat({ role: 'system', text: dividerText, kind: 'system' });
      setTimeout(() => {
        if (
          !mountedRef.current ||
          statusRef.current !== 'playing' ||
          gameIdRef.current !== startGameId
        ) {
          return;
        }
        const picked = pickFreshLine('start', Math.random, speechMemoryRef.current, {
          tempo: 'normal',
          playerStyle: inferPlayerStyle(chatRef.current),
          chatty: false,
        });
        if (picked) {
          speak(picked.entry.text, { source: 'curated', category: 'start' });
        }
      }, 700);
    },
    [
      appendChat,
      setEvalBoth,
      setIsAiThinkingBoth,
      setIsland,
      setMovesBoth,
      setPlayerColorBoth,
      setSettingsBoth,
      setStatusBoth,
      setThreatsBoth,
      speak,
    ],
  );

  const newGame = useCallback(() => {
    startGame();
  }, [startGame]);

  const resign = useCallback(() => {
    if (statusRef.current !== 'playing') return;
    const finalResult: GameResult = {
      outcome: 'loss',
      reason: 'resignation',
      winner: opposite(playerColorRef.current),
    };
    finishGame(finalResult, []);
  }, [finishGame]);

  const tryMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      if (
        statusRef.current !== 'playing' ||
        isAiThinkingRef.current ||
        turn !== playerColorRef.current ||
        engineStatus !== 'ready'
      ) {
        return false;
      }
      const chess = chessRef.current;
      const legal = chess
        .moves({ square: from as Square, verbose: true })
        .filter((move) => move.to === to);
      if (!legal.length) return false;
      const needsPromotion = legal.some((move) => Boolean(move.promotion));
      if (needsPromotion && !promotion) {
        setPendingPromotion({ from, to, color: playerColorRef.current });
        return false;
      }

      let move;
      try {
        move = chess.move({ from, to, promotion });
      } catch {
        return false;
      }
      if (!move) return false;

      const thinkingMs = turnStartedAtRef.current ? Date.now() - turnStartedAtRef.current : 0;
      const record = moveRecordFromMove(move, Date.now(), thinkingMs);
      tempoRef.current.push(Math.max(120, thinkingMs));
      setMovesBoth([...movesRef.current, record]);
      const nextFen = chess.fen();
      fenRef.current = nextFen;
      setFen(nextFen);
      setSelected(null);
      setLegalTargets([]);
      setPendingPromotion(null);
      setHint(null);
      setThreatHighlight(null);
      setComment(null);
      pendingPlayerRef.current = { move: record, evalBefore: evalRef.current };
      turnStartedAtRef.current = null;

      const chessResult = resultFromChess(chess);
      const playerResult = chessResult ? resultForPlayer(chessResult, playerColorRef.current) : null;
      if (playerResult) {
        finishGame(playerResult, buildMoveEvents(record, nextFen, playerColorRef.current, playerResult));
        return true;
      }

      setIsland('idle');
      return true;
    },
    [engineStatus, finishGame, setMovesBoth, setIsland, turn],
  );

  const onPieceDrop = useCallback(
    (args: { sourceSquare: string; targetSquare: string | null }): boolean => {
      if (!args.targetSquare) return false;
      return tryMove(args.sourceSquare, args.targetSquare);
    },
    [tryMove],
  );

  const canDragPiece = useCallback(
    (args: { piece: { pieceType: string }; square: string | null }): boolean => {
      if (!args.square) return false;
      if (statusRef.current !== 'playing' || isAiThinkingRef.current || engineStatus !== 'ready') return false;
      if (turn !== playerColorRef.current) return false;
      const piece = chessRef.current.get(args.square as Square);
      return piece?.color === playerColorRef.current;
    },
    [engineStatus, turn],
  );

  const selectSquare = useCallback(
    (square: string) => {
      if (
        statusRef.current !== 'playing' ||
        isAiThinkingRef.current ||
        engineStatus !== 'ready' ||
        turn !== playerColorRef.current
      ) {
        return;
      }
      const chess = chessRef.current;
      const piece = chess.get(square as Square);
      if (selected) {
        if (square === selected) {
          setSelected(null);
          setLegalTargets([]);
          return;
        }
        if (legalTargets.includes(square)) {
          tryMove(selected, square);
          return;
        }
        if (piece && piece.color === playerColorRef.current) {
          setSelected(square);
          setLegalTargets(
            chess.moves({ square: square as Square, verbose: true }).map((move) => move.to),
          );
          return;
        }
        setSelected(null);
        setLegalTargets([]);
        return;
      }
      if (piece && piece.color === playerColorRef.current) {
        setSelected(square);
        setLegalTargets(
          chess.moves({ square: square as Square, verbose: true }).map((move) => move.to),
        );
      }
    },
    [engineStatus, legalTargets, selected, tryMove, turn],
  );

  const choosePromotion = useCallback(
    (piece: string) => {
      if (!pendingPromotion) return;
      const { from, to } = pendingPromotion;
      setPendingPromotion(null);
      tryMove(from, to, piece);
    },
    [pendingPromotion, tryMove],
  );

  const cancelPromotion = useCallback(() => setPendingPromotion(null), []);

  const openChat = useCallback(() => {
    setChatOpenBoth(true);
    setComment(null);
    setIsland('chat');
  }, [setChatOpenBoth, setIsland]);

  const closeChat = useCallback(() => {
    setChatOpenBoth(false);
    setIsland(isAiThinkingRef.current ? 'thinking' : 'idle');
  }, [setChatOpenBoth, setIsland]);

  const sendChat = useCallback(
    async (text: string) => {
      const message = text.trim().slice(0, 500);
      if (!message || chatStreamingRef.current) return;
      chatStreamingRef.current = true;
      setChatStreaming(true);
      setComment(null);
      const history = chatRef.current
        .filter((entry) => entry.role !== 'system' && entry.text.trim())
        .slice(-8)
        .map((entry) => ({
          role: entry.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: entry.text,
        }));
      appendChat({ role: 'user', text: message, kind: 'chat' });
      const assistant = appendChat({
        role: 'assistant',
        text: '',
        kind: 'chat',
        pending: true,
      });
      const assistantId = assistant.id;

      const controller = new AbortController();
      chatAbortRef.current = controller;
      let source: 'llm' | 'fallback' = 'llm';
      let replaced = false;

      try {
        const body: KasparovApiRequest = {
          mode: 'chat',
          fen: fenRef.current,
          playerColor: playerColorRef.current,
          moves: movesRef.current.map((move) => move.san),
          message,
          history,
          evalScore: evalRef.current,
          bestMoveSan: bestMoveRef.current,
          stream: true,
        };
        const response = await fetch('/api/kasparov', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        if (!response.body) throw new Error('Chybí stream.');
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            let event: KasparovStreamEvent;
            try {
              event = JSON.parse(trimmed) as KasparovStreamEvent;
            } catch {
              continue;
            }
            if (event.type === 'meta') {
              source = event.source;
              setChatSource(event.source);
            } else if (event.type === 'delta') {
              accumulated += event.text;
              updateAssistant(assistantId, { text: accumulated, pending: true });
            } else if (event.type === 'replace') {
              accumulated = event.text;
              replaced = true;
              source = 'fallback';
              setChatSource('fallback');
              updateAssistant(assistantId, { text: event.text, source: 'fallback', pending: false });
            } else if (event.type === 'done') {
              source = event.source;
              setChatSource(event.source);
            }
          }
        }

        if (!accumulated.trim()) throw new Error('Prázdná odpověď.');
        updateAssistant(assistantId, {
          text: accumulated.trim(),
          pending: false,
          source: replaced ? 'fallback' : source === 'fallback' ? 'fallback' : 'llm',
        });
      } catch (error) {
        const facts = buildFactSheet({
          fen: fenRef.current,
          playerColor: playerColorRef.current,
          moves: movesRef.current.map((move) => move.san),
          evalScore: evalRef.current,
          bestMoveSan: bestMoveRef.current,
        });
        const fallback = fallbackChatAnswer(facts, message);
        setChatSource('fallback');
        updateAssistant(assistantId, {
          text: fallback,
          pending: false,
          source: 'fallback',
        });
        console.warn('Chat fallback:', error instanceof Error ? error.message : error);
      } finally {
        chatStreamingRef.current = false;
        setChatStreaming(false);
        if (chatAbortRef.current === controller) chatAbortRef.current = null;
      }
    },
    [appendChat, setChatSource, setChatStreaming, updateAssistant],
  );

  const tapIsland = useCallback(() => {
    if (chatOpenRef.current) {
      closeChat();
      return;
    }
    if (statusRef.current === 'setup') return;
    const now = Date.now();
    if (now - tapThrottleRef.current < 2200) return;
    tapThrottleRef.current = now;

    if (statusRef.current === 'over' && result) {
      speak(resultLine(result, speechMemoryRef.current, movesRef.current.length), {
        source: 'curated',
        category: 'result',
        force: true,
      });
      return;
    }
    if (isAiThinkingRef.current) {
      const picked = pickFreshLine('thinkingLong', Math.random, speechMemoryRef.current, {
        tempo: 'normal',
        playerStyle: inferPlayerStyle(chatRef.current),
        chatty: false,
      });
      if (picked) {
        speak(picked.entry.text, { source: 'curated', category: 'thinkingLong' });
      }
      return;
    }
    const event = buildIdleTapEvent(playerColorRef.current);
    const picked = pickFreshLine('idle', Math.random, speechMemoryRef.current, {
      tempo: tempoRef.current.classify(8000),
      playerStyle: inferPlayerStyle(chatRef.current),
      chatty: false,
    });
    void requestComment(event, picked?.entry.text ?? null, {
      tone: 'banter',
      category: 'idle',
    });
  }, [closeChat, requestComment, result, speak]);

  const clearHint = useCallback(() => {
    setHint(null);
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
  }, []);

  const requestHint = useCallback(async () => {
    if (
      statusRef.current !== 'playing' ||
      turn !== playerColorRef.current ||
      isAiThinkingRef.current ||
      settingsRef.current.assistance === 'none'
    ) {
      return;
    }
    const engine = analysisEngineRef.current;
    if (!engine || hintLoading) return;
    setHintLoading(true);
    try {
      const search = await engine.search({
        fen: fenRef.current,
        depth: 13,
        skill: 20,
        timeoutMs: 12000,
      });
      const san = search.bestMoveSan ?? uciToMoveToSan(fenRef.current, search.bestMoveUci);
      if (!san) throw new Error('Žádný tah.');
      const [from, to] = sanToSquares(fenRef.current, san) ?? [];
      if (!from || !to) throw new Error('Tah nemá pole.');
      const text = `Zkus ${san}. ${evalDescription(evalRef.current, playerColorRef.current)}`;
      setHint({ san, from, to, text });
      bestMoveRef.current = san;
      appendChat({
        role: 'assistant',
        text,
        kind: 'comment',
        source: 'curated',
      });
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      hintTimerRef.current = setTimeout(() => setHint(null), 12000);
    } catch (error) {
      const text = 'Teď nic rozumného nevidím. Zkus to za chvíli.';
      setHint(null);
      appendChat({ role: 'assistant', text, kind: 'comment', source: 'curated' });
      console.warn('Hint failed:', error instanceof Error ? error.message : error);
    } finally {
      setHintLoading(false);
    }
  }, [appendChat, hintLoading, turn]);

  const setAssistance = useCallback(
    (assistance: Assistance) => {
      const next = { ...settingsRef.current, assistance };
      setSettingsBoth(next);
      if (assistance === 'none') {
        setThreatsBoth([]);
        setThreatHighlight(null);
      }
    },
    [setSettingsBoth, setThreatHighlight, setThreatsBoth],
  );

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      setSettingsBoth({ ...settingsRef.current, ...patch });
    },
    [setSettingsBoth],
  );

  const retryEngine = useCallback(() => {
    setEngineError(null);
    setEngineStatus('loading');
    setEngineGeneration((value) => value + 1);
  }, []);

  const dismissComment = useCallback(() => {
    setComment(null);
    if (commentTimerRef.current) clearTimeout(commentTimerRef.current);
  }, []);

  const lastMove = moves.length ? moves[moves.length - 1] : null;
  const materialState = useMemo(() => material(fen), [fen]);
  const capturedByPlayer = useMemo(
    () => moves.filter((move) => move.color === playerColor && move.captured).map((move) => move.captured as string),
    [moves, playerColor],
  );
  const capturedByAi = useMemo(
    () => moves.filter((move) => move.color !== playerColor && move.captured).map((move) => move.captured as string),
    [moves, playerColor],
  );
  const materialForPlayer = playerColor === 'w' ? materialState.diff : -materialState.diff;

  return {
    hydrated,
    status,
    fen,
    turn,
    playerColor,
    moves,
    lastMove,
    selected,
    legalTargets,
    evalScore,
    threats,
    engineStatus,
    engineError,
    isAiThinking,
    islandState,
    comment,
    threatHighlight,
    hint,
    hintLoading,
    chat,
    chatOpen,
    chatStreaming,
    chatSource,
    result,
    settings,
    stats,
    style,
    difficultyText: difficultyLabel(settings, style),
    materialForPlayer,
    capturedByPlayer,
    capturedByAi,
    inCheck,
    checkSquare,
    pendingPromotion,
    startGame,
    newGame,
    resign,
    selectSquare,
    tryMove,
    onPieceDrop,
    canDragPiece,
    choosePromotion,
    cancelPromotion,
    openChat,
    closeChat,
    sendChat,
    tapIsland,
    requestHint,
    setAssistance,
    updateSettings,
    retryEngine,
    dismissComment,
    clearHint,
  };
}

function sanToSquares(fen: string, san: string): [string, string] | null {
  try {
    const chess = new Chess(fen);
    const normalized = san.replace(/[+#]$/, '');
    const move = chess
      .moves({ verbose: true })
      .find((candidate) => candidate.san.replace(/[+#]$/, '') === normalized);
    return move ? [move.from, move.to] : null;
  } catch {
    return null;
  }
}

function uciToMoveToSan(fen: string, uci: string | null): string | null {
  if (!uci) return null;
  return uciMoveToSan(fen, uci);
}

function scrollToTopInstant(): void {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;
  const previous = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo(0, 0);
  root.style.scrollBehavior = previous;
}

function inferPlayerStyle(messages: ChatMessage[]): PlayerStyle {
  const recent = messages.filter((message) => message.role === 'user').slice(-4);
  if (!recent.length) return 'neutral';
  const text = recent.map((message) => message.text).join(' ');
  if (/prosím|prosim|děkuji|dekuji|dobrý den|dobry den|dobré ráno|dobre rano/i.test(text)) {
    return 'formal';
  }
  if (/kurva|vole|hovno|posral|fakt|jako|brácho|bracho|kámo|kamo/i.test(text)) {
    return 'playful';
  }
  if (recent.every((message) => message.text.length < 28)) return 'terse';
  return 'neutral';
}

// Kept for the setup panel copy.
export function pieceName(type: string): string {
  return pieceLabel(type);
}

export function engineStrengthLabel(rating: number): string {
  return adaptiveStrength(rating).label;
}
