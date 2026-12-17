import { Chess, type Move } from 'chess.js';
import { NextResponse } from 'next/server';
import type {
  KasparovApiRequest,
  KasparovCommentResponse,
  KasparovStreamEvent,
} from '@/lib/api';
import type { Color, EvalScore, GameEvent } from '@/lib/types';
import { buildFactSheet, fallbackChatAnswer } from '@/lib/chess/facts';
import { boardSquares, clamp, phaseOf } from '@/lib/chess/utils';
import { categoryForEvent, pickLineAvoiding } from '@/lib/personality/lines';
import {
  buildChatUserPrompt,
  buildCommentUserPrompt,
  buildSystemPrompt,
  classifyQuestion,
} from '@/lib/personality/prompt';
import {
  allowedFactsFromThreats,
  validateChat,
  validateComment,
} from '@/lib/personality/validator';
import { completeChat, llmConfigured, streamChat } from '@/lib/llm/ollama';
import type { AllowedFacts } from '@/lib/personality/validator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const limiter = new Map<string, { count: number; resetAt: number }>();

function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const current = limiter.get(key);
  if (!current || current.resetAt < now) {
    limiter.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

function clientKey(request: Request): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'local'
  );
}

function sanitizeEval(value: unknown): EvalScore | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const cp = Number(record.cp);
  const depth = Number(record.depth);
  const mateRaw = record.mate;
  const mate = mateRaw === null || mateRaw === undefined ? null : Number(mateRaw);
  if (!Number.isFinite(cp)) return null;
  return {
    cp: clamp(cp, -10000, 10000),
    mate: mate !== null && Number.isFinite(mate) ? clamp(mate, -60, 60) : null,
    depth: Number.isFinite(depth) ? clamp(depth, 0, 99) : 0,
    bestMoveSan: typeof record.bestMoveSan === 'string' ? record.bestMoveSan.slice(0, 12) : null,
    bestMoveUci: typeof record.bestMoveUci === 'string' ? record.bestMoveUci.slice(0, 6) : null,
    pv: Array.isArray(record.pv)
      ? record.pv.filter((item): item is string => typeof item === 'string').slice(0, 8)
      : [],
  };
}

function sanSquares(fen: string, san: string | null | undefined): string[] {
  if (!san) return [];
  try {
    const chess = new Chess(fen);
    const normalized = san.replace(/[+#]$/, '');
    const move = (chess.moves({ verbose: true }) as Move[]).find(
      (candidate) => candidate.san.replace(/[+#]$/, '') === normalized,
    );
    return move ? [move.from, move.to] : [];
  } catch {
    return [];
  }
}

function evalPawnsForPlayer(evalScore: EvalScore | null, playerColor: Color): number {
  if (!evalScore) return 0;
  if (evalScore.mate !== null) {
    const mate = playerColor === 'w' ? evalScore.mate : -evalScore.mate;
    return mate > 0 ? 9 : -9;
  }
  return (playerColor === 'w' ? evalScore.cp : -evalScore.cp) / 100;
}

function fallbackComment(body: KasparovApiRequest, fen: string, recentLines: string[]): string | null {
  if (body.event?.type === 'threat') {
    const realThreats = buildFactSheet({
      fen,
      playerColor: body.playerColor,
      moves: body.moves,
      evalScore: sanitizeEval(body.evalScore),
      bestMoveSan: body.bestMoveSan,
    }).threats;
    if (realThreats[0]) return realThreats[0].text;
  }
  const chess = new Chess(fen);
  const evalScore = sanitizeEval(body.evalScore);
  const playerColor = body.playerColor === 'b' ? 'b' : 'w';
  const event: GameEvent = {
    id: body.event?.id ?? 'comment',
    type: body.event?.type ?? 'move',
    side: body.event?.side ?? playerColor,
    importance: body.event?.importance ?? 40,
    createdAt: Date.now(),
    quality: body.event?.quality,
    fact: body.event?.fact,
  };
  const category = categoryForEvent(event, {
    playerEvalPawns: evalPawnsForPlayer(evalScore, playerColor),
    phase: phaseOf(chess),
  });
  return pickLineAvoiding(category, recentLines)?.text ?? null;
}

function commentAllowedFacts(
  body: KasparovApiRequest,
  fen: string,
  legalMoves: string[],
  checkmate: boolean,
  recentLines: string[] = [],
): AllowedFacts {
  const threats = buildFactSheet({
    fen,
    playerColor: body.playerColor,
    moves: body.moves,
    evalScore: sanitizeEval(body.evalScore),
    bestMoveSan: body.bestMoveSan,
  }).threats;
  const evalPawns = evalPawnsForPlayer(
    sanitizeEval(body.evalScore),
    body.playerColor === 'b' ? 'b' : 'w',
  );
  const extraSquares = [
    ...sanSquares(fen, body.bestMoveSan),
    ...(body.event?.threat?.squares ?? []),
  ];
  return allowedFactsFromThreats(
    threats,
    extraSquares,
    [...legalMoves, ...(body.moves ?? [])],
    checkmate,
    evalPawns,
    recentLines,
    body.moves ?? [],
  );
}

function chatAllowedFacts(
  body: KasparovApiRequest,
  fen: string,
  legalMoves: string[],
  checkmate: boolean,
  recentLines: string[] = [],
): AllowedFacts {
  const allowed = commentAllowedFacts(body, fen, legalMoves, checkmate, recentLines);
  return {
    ...allowed,
    squares: boardSquares(),
    moves: [...legalMoves, ...(body.moves ?? [])],
  };
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > 60_000) return jsonError('Příliš velký požadavek.', 413);

  const key = clientKey(request);
  if (!rateLimit(key, 60, 60_000)) {
    return jsonError('Příliš mnoho požadavků. Zkus to za chvíli.', 429);
  }

  let body: KasparovApiRequest;
  try {
    body = (await request.json()) as KasparovApiRequest;
  } catch {
    return jsonError('Neplatný JSON.', 400);
  }

  if (body.mode !== 'chat' && body.mode !== 'comment') return jsonError('Neplatný režim.', 400);
  if (typeof body.fen !== 'string' || body.fen.length > 100) return jsonError('Chybí FEN.', 400);

  let chess: Chess;
  try {
    chess = new Chess(body.fen);
  } catch {
    return jsonError('Neplatná pozice.', 400);
  }

  const fen = chess.fen();
  const playerColor: Color = body.playerColor === 'b' ? 'b' : 'w';
  const legalMoves = chess.moves();
  const legalMovesForPlayer = chess.turn() === playerColor ? legalMoves : [];
  const checkmate = chess.isCheckmate();
  const evalScore = sanitizeEval(body.evalScore);
  const history = Array.isArray(body.history)
    ? body.history
        .filter(
          (item): item is { role: 'user' | 'assistant'; content: string } =>
            Boolean(item) &&
            (item.role === 'user' || item.role === 'assistant') &&
            typeof item.content === 'string',
        )
        .slice(-10)
        .map((item) => ({ role: item.role, content: item.content.slice(0, 800) }))
    : [];
  const recentLines = Array.isArray(body.recentLines)
    ? body.recentLines
        .filter((line): line is string => typeof line === 'string')
        .map((line) => line.slice(0, 120))
        .slice(-50)
    : [];

  if (body.mode === 'comment') {
    const allowed = commentAllowedFacts(body, fen, legalMovesForPlayer, checkmate, recentLines);
    const facts = buildFactSheet({
      fen,
      playerColor,
      moves: body.moves,
      evalScore,
      bestMoveSan: body.bestMoveSan,
    });

    // Tactical warnings are never paraphrased by a language model. The
    // client gets the exact sentence derived from legal moves and attack maps.
    if (body.event?.type === 'threat') {
      if (facts.threats[0]) {
        return NextResponse.json<KasparovCommentResponse>({
          text: facts.threats[0].text,
          source: 'fallback',
        });
      }
      return NextResponse.json<KasparovCommentResponse>({
        text: fallbackComment(body, fen, recentLines) ?? '',
        source: 'fallback',
        reason: 'no-real-threat',
      });
    }

    if (!llmConfigured()) {
      return NextResponse.json<KasparovCommentResponse>({
        text: fallbackComment(body, fen, recentLines) ?? '',
        source: 'fallback',
        reason: 'llm-not-configured',
      });
    }

    const event: GameEvent = {
      id: body.event?.id ?? 'comment',
      type: body.event?.type ?? 'move',
      side: body.event?.side ?? playerColor,
      importance: body.event?.importance ?? 40,
      createdAt: Date.now(),
      quality: body.event?.quality,
      fact: body.event?.fact,
      threat: body.event?.threat,
    };

    try {
      const raw = await completeChat({
        messages: [
          { role: 'system', content: buildSystemPrompt('comment') },
          { role: 'user', content: buildCommentUserPrompt(event, facts, recentLines) },
        ],
        temperature: 0.95,
        numPredict: 60,
        timeoutMs: 5000,
      });
      if (raw.trim().toUpperCase() === 'MLC') {
        return NextResponse.json<KasparovCommentResponse>({
          text: '',
          source: 'silent',
          reason: 'llm-silence',
        });
      }
      const validated = validateComment(raw, allowed);
      if (validated.ok) {
        return NextResponse.json<KasparovCommentResponse>({ text: validated.text, source: 'llm' });
      }
      return NextResponse.json<KasparovCommentResponse>({
        text: fallbackComment(body, fen, recentLines) ?? '',
        source: 'fallback',
        reason: validated.reason,
      });
    } catch (error) {
      console.warn('Kašparov comment fallback:', error instanceof Error ? error.message : 'unknown');
      return NextResponse.json<KasparovCommentResponse>({
        text: fallbackComment(body, fen, recentLines) ?? '',
        source: 'fallback',
        reason: 'llm-error',
      });
    }
  }

  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '';
  if (!message) return jsonError('Chybí zpráva.', 400);

  const allowed = chatAllowedFacts(body, fen, legalMovesForPlayer, checkmate, recentLines);
  const facts = buildFactSheet({
    fen,
    playerColor,
    moves: body.moves,
    evalScore,
    bestMoveSan: body.bestMoveSan,
  });
  const fallback = fallbackChatAnswerFor(facts, message);
  const questionType = classifyQuestion(message);
  const stream = body.stream !== false;

  if (facts.turn !== facts.playerColor && (questionType === 'hint' || questionType === 'threat')) {
    if (!stream) return NextResponse.json({ text: fallback, source: 'fallback' });
    return new Response(
      encodeEvents([
        { type: 'meta', source: 'fallback' },
        { type: 'replace', text: fallback, reason: 'opponent-turn' },
        { type: 'done', source: 'fallback' },
      ]),
      { headers: streamHeaders() },
    );
  }

  if (!llmConfigured()) {
    if (!stream) return NextResponse.json({ text: fallback, source: 'fallback' });
    return new Response(
      encodeEvents([
        { type: 'meta', source: 'fallback' },
        { type: 'replace', text: fallback, reason: 'llm-not-configured' },
        { type: 'done', source: 'fallback' },
      ]),
      { headers: streamHeaders() },
    );
  }

  if (!stream) {
    try {
      const raw = await completeChat({
        messages: [
          { role: 'system', content: buildSystemPrompt('chat') },
          { role: 'user', content: buildChatUserPrompt(message, facts, history) },
        ],
        temperature: 0.8,
        numPredict: 260,
        timeoutMs: 16000,
        signal: request.signal,
      });
      const validated = validateChat(raw, allowed);
      if (validated.ok) return NextResponse.json({ text: validated.text, source: 'llm' });
      return NextResponse.json({ text: fallback, source: 'fallback', reason: validated.reason });
    } catch (error) {
      console.warn('Kašparov chat fallback:', error instanceof Error ? error.message : 'unknown');
      return NextResponse.json({ text: fallback, source: 'fallback', reason: 'llm-error' });
    }
  }

  const encoder = new TextEncoder();
  const abort = new AbortController();
  request.signal.addEventListener('abort', () => abort.abort(), { once: true });

  const bodyStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: KasparovStreamEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      let full = '';
      let source: 'llm' | 'fallback' = 'llm';
      send({ type: 'meta', source: 'llm' });

      try {
        const messages = [
          { role: 'system' as const, content: buildSystemPrompt('chat') },
          { role: 'user' as const, content: buildChatUserPrompt(message, facts, history) },
        ];
        for await (const chunk of streamChat({
          messages,
          temperature: 0.8,
          numPredict: 260,
          timeoutMs: 24000,
          signal: abort.signal,
        })) {
          full += chunk;
          send({ type: 'delta', text: chunk });
        }

        const validated = validateChat(full, allowed);
        if (!validated.ok) {
          source = 'fallback';
          send({ type: 'replace', text: fallback, reason: validated.reason ?? 'invalid' });
        }
      } catch (error) {
        source = 'fallback';
        const reason = error instanceof Error ? error.message.slice(0, 120) : 'unknown';
        console.warn('Kašparov stream fallback:', reason);
        send({ type: 'replace', text: fallback, reason: 'llm-error' });
      } finally {
        send({ type: 'done', source });
        controller.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(bodyStream, { headers: streamHeaders() });
}

function fallbackChatAnswerFor(facts: ReturnType<typeof buildFactSheet>, question: string): string {
  // Imported lazily to keep the top-level route focused.
  return fallbackChatAnswer(facts, question);
}

function encodeEvents(events: KasparovStreamEvent[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      controller.close();
    },
  });
}

function streamHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',
  };
}
