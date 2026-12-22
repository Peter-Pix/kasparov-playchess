'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type {
  ArchivedGame,
  GameAnalysis,
  HintState,
  MoveQuality,
} from '@/lib/types';
import { analyzeGame, AnalysisCancelledError, ANALYSIS_DEPTH, evalAtPly, fenAtPly } from '@/lib/analysis';
import { StockfishEngine } from '@/lib/engine/stockfish';
import { resultLabelCs, resultReasonCs, qualityLabelCs, formatEval } from '@/lib/chess/utils';
import { ChessBoardPanel } from '@/components/ChessBoardPanel';
import { EvalBar } from '@/components/EvalBar';
import { EvalGraph } from '@/components/EvalGraph';
import { ReplayMoveList } from '@/components/ReplayMoveList';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  PauseIcon,
  PlayIcon,
} from '@/components/Icons';

interface GameArchivePanelProps {
  open: boolean;
  games: ArchivedGame[];
  initialGameId?: string | null;
  onClose: () => void;
  onSaveAnalysis: (id: string, analysis: GameAnalysis) => void;
}

function dateLabel(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('cs-CZ', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

function checkSquareFor(fen: string): string | null {
  try {
    const chess = new Chess(fen);
    if (!chess.inCheck()) return null;
    const king = chess.board().flat().find((piece) => piece?.type === 'k' && piece.color === chess.turn());
    if (!king) return null;
    return chess.findPiece(king)[0] ?? null;
  } catch {
    return null;
  }
}

function qualityClass(quality: MoveQuality | undefined): string {
  return quality ? `q-${quality}` : '';
}

function movesLabel(count: number): string {
  if (count === 1) return '1 tah';
  if (count > 1 && count < 5) return `${count} tahy`;
  return `${count} tahů`;
}

export function GameArchivePanel({
  open,
  games,
  initialGameId,
  onClose,
  onSaveAnalysis,
}: GameArchivePanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedPly, setSelectedPly] = useState(0);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const engineRef = useRef<StockfishEngine | null>(null);
  const cancelRef = useRef(false);
  const mountedRef = useRef(true);
  const initialAppliedRef = useRef<string | null>(null);

  const selectedGame = useMemo(
    () => games.find((game) => game.id === selectedId) ?? null,
    [games, selectedId],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelRef.current = true;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  const cancelAnalysis = useCallback(() => {
    cancelRef.current = true;
    engineRef.current?.dispose();
    engineRef.current = null;
    if (mountedRef.current) setRunning(false);
  }, []);

  useEffect(() => {
    if (!open) {
      setPlaying(false);
      initialAppliedRef.current = null;
      cancelAnalysis();
      return;
    }
    if (
      initialGameId &&
      initialAppliedRef.current !== initialGameId &&
      games.some((game) => game.id === initialGameId)
    ) {
      initialAppliedRef.current = initialGameId;
      setSelectedId(initialGameId);
      return;
    }
    setSelectedId((current) =>
      current && games.some((game) => game.id === current) ? current : games[0]?.id ?? null,
    );
  }, [open, initialGameId, games, cancelAnalysis]);

  useEffect(() => {
    setAnalysis(selectedGame?.analysis ?? null);
    setSelectedPly(0);
    setPlaying(false);
    setError(null);
    cancelAnalysis();
  }, [selectedGame?.id, cancelAnalysis]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /input|textarea|select/i.test(target.tagName)) return;
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (!selectedGame) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setPlaying(false);
        setSelectedPly((ply) => Math.max(0, ply - 1));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setPlaying(false);
        setSelectedPly((ply) => Math.min(selectedGame.moves.length, ply + 1));
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, selectedGame, onClose]);

  useEffect(() => {
    if (!playing || !selectedGame) return;
    if (selectedPly >= selectedGame.moves.length) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      setSelectedPly((ply) => Math.min(selectedGame.moves.length, ply + 1));
    }, 1050);
    return () => clearTimeout(timer);
  }, [playing, selectedPly, selectedGame]);

  const runAnalysis = useCallback(async () => {
    if (!selectedGame || running) return;
    cancelRef.current = false;
    setRunning(true);
    setError(null);
    setPlaying(false);
    setProgress({ done: 0, total: selectedGame.moves.length + 1 });
    const engine = new StockfishEngine();
    engineRef.current = engine;
    try {
      await engine.init();
      const result = await analyzeGame(selectedGame, engine, {
        depth: ANALYSIS_DEPTH,
        timeoutMs: 4500,
        onProgress: (done, total) => {
          if (mountedRef.current && !cancelRef.current) setProgress({ done, total });
        },
        shouldStop: () => cancelRef.current,
      });
      if (!mountedRef.current || cancelRef.current) return;
      setAnalysis(result);
      onSaveAnalysis(selectedGame.id, result);
      setSelectedPly(0);
    } catch (caught) {
      if (caught instanceof AnalysisCancelledError || cancelRef.current) return;
      if (mountedRef.current) {
        setError(caught instanceof Error ? caught.message : 'Analýza selhala.');
      }
    } finally {
      if (engineRef.current === engine) engineRef.current = null;
      engine.dispose();
      if (mountedRef.current) setRunning(false);
    }
  }, [onSaveAnalysis, running, selectedGame]);

  if (!open) return null;

  const moves = selectedGame?.moves ?? [];
  const maxPly = moves.length;
  const safePly = Math.max(0, Math.min(maxPly, selectedPly));
  const currentMove = safePly > 0 ? moves[safePly - 1] : null;
  const currentAnalysis = analysis?.moves[safePly - 1] ?? null;
  const currentFen = selectedGame ? fenAtPly(selectedGame, safePly) : new Chess().fen();
  const currentEval = analysis ? evalAtPly(analysis, safePly) : null;
  const nextAnalysis = analysis?.moves[safePly] ?? null;
  const bestHint: HintState | null =
    nextAnalysis?.bestMoveUci && nextAnalysis.bestMoveSan
      ? {
          san: nextAnalysis.bestMoveSan,
          from: nextAnalysis.bestMoveUci.slice(0, 2),
          to: nextAnalysis.bestMoveUci.slice(2, 4),
          text: `Stockfish: ${nextAnalysis.bestMoveSan}`,
        }
      : null;
  const explanation =
    safePly === 0
      ? 'Výchozí pozice. Použij šipky nebo tlačítka a projdi partii tah po tahu.'
      : currentAnalysis?.explanation ??
        `${currentMove?.san ?? ''}. Spusť analýzu a u každého tahu se ukáže, co engine viděl a kde se partie zlomila.`;

  return (
    <div
      className="archive-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="archive-panel" role="dialog" aria-modal="true" aria-label="Historie partií a analýza">
        <header className="archive-head">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-dot" />
              ARCHIV
            </div>
            <h2>Historie partií</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Zavřít historii">
            <CloseIcon />
          </button>
        </header>

        <div className="archive-layout">
          <aside className="archive-list" aria-label="Seznam partií">
            <div className="archive-list-head">
              <span>
                {games.length === 0
                  ? '0 partií'
                  : games.length === 1
                    ? '1 partie'
                    : `${games.length} ${games.length < 5 ? 'partie' : 'partií'}`}
              </span>
              <span>v tomto prohlížeči</span>
            </div>
            {games.length ? (
              games.map((game) => (
                <button
                  type="button"
                  key={game.id}
                  className={`archive-item ${game.id === selectedId ? 'active' : ''}`}
                  onClick={() => setSelectedId(game.id)}
                >
                  <span className={`archive-result ${game.result.outcome}`}>
                    {game.result.outcome === 'win' ? 'V' : game.result.outcome === 'loss' ? 'P' : 'R'}
                  </span>
                  <span className="archive-item-main">
                    <strong>{resultLabelCs(game.result)}</strong>
                    <small>
                      {dateLabel(game.finishedAt)} · {movesLabel(game.moves.length)}
                    </small>
                  </span>
                  <span className={`archive-analysis-dot ${game.analysis ? 'done' : ''}`} title={game.analysis ? 'Analyzováno' : 'Neanalyzováno'} />
                </button>
              ))
            ) : (
              <div className="archive-empty">
                <strong>Zatím žádná partie.</strong>
                <span>Po první dohrané partii se tu objeví její záznam.</span>
              </div>
            )}
          </aside>

          <section className="archive-detail" aria-label="Detail partie">
            {!selectedGame ? (
              <div className="archive-empty-detail">
                <div className="archive-empty-icon">♜</div>
                <h3>Vyber partii</h3>
                <p>Z archivu se dá projít každý tah, podívat se na graf hodnocení a spustit analýzu.</p>
              </div>
            ) : (
              <>
                <div className="archive-game-head">
                  <div>
                    <div className="rail-eyebrow">PARTIE</div>
                    <h3>{resultLabelCs(selectedGame.result)}</h3>
                    <p>
                      {resultReasonCs(selectedGame.result)} · {dateLabel(selectedGame.finishedAt)} ·{' '}
                      {movesLabel(selectedGame.moves.length)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={analysis ? 'secondary-button' : 'primary-button'}
                    onClick={() => void runAnalysis()}
                    disabled={running}
                  >
                    {running ? 'Analyzuji…' : analysis ? 'Přeanalyzovat' : 'Analyzovat partii'}
                  </button>
                </div>

                {running ? (
                  <div className="analysis-progress" aria-live="polite">
                    <div className="analysis-progress-row">
                      <span>Analyzuji tah {progress.done} / {progress.total}</span>
                      <button type="button" className="text-button" onClick={cancelAnalysis}>
                        Přerušit
                      </button>
                    </div>
                    <progress value={progress.done} max={Math.max(1, progress.total)} />
                  </div>
                ) : null}

                {error ? (
                  <div className="analysis-error" role="alert">
                    <strong>Analýza selhala.</strong> {error}
                  </div>
                ) : null}

                {analysis ? (
                  <div className="analysis-summary">
                    <div className="analysis-verdict">
                      <div className="rail-eyebrow">VERDIKT</div>
                      <p>{analysis.summary.verdict}</p>
                      {!analysis.complete ? (
                        <span className="analysis-partial">Částečná analýza: některé pozice engine nestihl.</span>
                      ) : null}
                    </div>
                    <div className="analysis-metrics">
                      <div>
                        <span>Přesnost</span>
                        <strong>{analysis.summary.player.accuracy.toFixed(1)} %</strong>
                      </div>
                      <div>
                        <span>Ø ztráta</span>
                        <strong>{analysis.summary.player.acpl.toFixed(2)}</strong>
                      </div>
                      <div>
                        <span>Hrubky</span>
                        <strong>{analysis.summary.player.blunders}</strong>
                      </div>
                      <div>
                        <span>Chyby</span>
                        <strong>{analysis.summary.player.mistakes}</strong>
                      </div>
                      <div>
                        <span>Nejlepší</span>
                        <strong>{analysis.summary.player.bestMoves}</strong>
                      </div>
                      <div>
                        <span>Kašparov</span>
                        <strong>{analysis.summary.opponent.accuracy.toFixed(1)} %</strong>
                      </div>
                    </div>
                  </div>
                ) : !running ? (
                  <div className="analysis-cta">
                    <div>
                      <strong>Chceš vědět, kde se to zlomilo?</strong>
                      <span>Stockfish projde každý tah, označí hrubky a ukáže přesnější varianty.</span>
                    </div>
                    <button type="button" className="primary-button" onClick={() => void runAnalysis()}>
                      Spustit analýzu
                    </button>
                  </div>
                ) : null}

                {analysis ? (
                  <EvalGraph
                    analysis={analysis}
                    playerColor={selectedGame.playerColor}
                    selectedPly={safePly}
                    onSelectPly={(ply) => {
                      setPlaying(false);
                      setSelectedPly(ply);
                    }}
                  />
                ) : null}

                <div className="archive-replay">
                  <div className="archive-board-column">
                    <div className={`replay-position-label ${currentMove ? qualityClass(currentAnalysis?.quality) : ''}`}>
                      <span>{safePly === 0 ? 'Výchozí pozice' : `Tah ${safePly} / ${maxPly}`}</span>
                      <strong>{currentMove?.mate ? 'Mat' : formatEval(currentEval, selectedGame.playerColor)}</strong>
                    </div>
                    <div className="board-stage replay-board-stage">
                      <EvalBar evalScore={currentEval} playerColor={selectedGame.playerColor} />
                      <ChessBoardPanel
                        fen={currentFen}
                        orientation={selectedGame.playerColor === 'w' ? 'white' : 'black'}
                        playerColor={selectedGame.playerColor}
                        selected={null}
                        legalTargets={[]}
                        lastMove={currentMove}
                        checkSquare={checkSquareFor(currentFen)}
                        threatHighlight={null}
                        hint={bestHint}
                        interactive={false}
                        canDragPiece={() => false}
                        onPieceDrop={() => false}
                        onSquareClick={() => undefined}
                      />
                    </div>
                    <div className="replay-controls">
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => {
                          setPlaying(false);
                          setSelectedPly(0);
                        }}
                        disabled={safePly === 0}
                        aria-label="Na začátek"
                        title="Na začátek"
                      >
                        <ChevronLeftIcon />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => {
                          setPlaying(false);
                          setSelectedPly((ply) => Math.max(0, ply - 1));
                        }}
                        disabled={safePly === 0}
                        aria-label="Předchozí tah"
                        title="Předchozí tah"
                      >
                        <ChevronLeftIcon />
                      </button>
                      <button
                        type="button"
                        className="replay-play"
                        onClick={() => {
                          if (safePly >= maxPly) setSelectedPly(0);
                          setPlaying((value) => !value);
                        }}
                        disabled={!maxPly}
                        aria-label={playing ? 'Pozastavit přehrávání' : 'Přehrát partii'}
                      >
                        {playing ? <PauseIcon /> : <PlayIcon />}
                        {playing ? 'Pauza' : 'Přehrát'}
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => {
                          setPlaying(false);
                          setSelectedPly((ply) => Math.min(maxPly, ply + 1));
                        }}
                        disabled={safePly >= maxPly}
                        aria-label="Další tah"
                        title="Další tah"
                      >
                        <ChevronRightIcon />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => {
                          setPlaying(false);
                          setSelectedPly(maxPly);
                        }}
                        disabled={safePly >= maxPly}
                        aria-label="Na konec"
                        title="Na konec"
                      >
                        <ChevronRightIcon />
                      </button>
                    </div>
                  </div>

                  <div className="archive-replay-side">
                    <div className={`replay-explanation ${qualityClass(currentAnalysis?.quality)}`}>
                      <div className="replay-explanation-head">
                        <span>
                          {currentMove
                            ? `${currentMove.color === selectedGame.playerColor ? 'TY' : 'KAŠPAROV'} · ${currentMove.san}`
                            : 'START'}
                        </span>
                        {currentAnalysis?.quality ? (
                          <em className={`quality-badge ${qualityClass(currentAnalysis.quality)}`}>
                            {qualityLabelCs(currentAnalysis.quality)}
                          </em>
                        ) : null}
                      </div>
                      <p>{explanation}</p>
                      {currentAnalysis && currentAnalysis.bestMoveSan && !currentAnalysis.isBest ? (
                        <div className="replay-best">
                          <span>Stockfish navrhoval</span>
                          <strong>{currentAnalysis.bestMoveSan}</strong>
                        </div>
                      ) : null}
                    </div>

                    {analysis && analysis.summary.keyMoments.length ? (
                      <div className="key-moments">
                        <div className="rail-eyebrow">KLÍČOVÉ MOMENTY</div>
                        <div className="key-moment-list">
                          {analysis.summary.keyMoments.map((ply) => {
                            const entry = analysis.moves[ply];
                            if (!entry) return null;
                            return (
                              <button
                                type="button"
                                key={ply}
                                className="key-moment"
                                onClick={() => {
                                  setPlaying(false);
                                  setSelectedPly(ply + 1);
                                }}
                              >
                                <span>{entry.move.san}</span>
                                <small>
                                  {entry.evalAfter?.mate !== null && entry.evalAfter?.mate !== undefined
                                    ? 'mat'
                                    : `−${entry.lossPawns.toFixed(1)}`}
                                </small>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    <ReplayMoveList
                      moves={moves}
                      analysis={analysis}
                      selectedPly={safePly}
                      onSelectPly={(ply) => {
                        setPlaying(false);
                        setSelectedPly(ply);
                      }}
                    />
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
