'use client';

import { useEffect, useState } from 'react';
import type { KasparovGame } from '@/hooks/useKasparovGame';
import { ChatPanel } from '@/components/ChatPanel';
import { ChessBoardPanel } from '@/components/ChessBoardPanel';
import { Dialog } from '@/components/Dialog';
import { EvalBar } from '@/components/EvalBar';
import { FloatingComment } from '@/components/FloatingComment';
import { KasparovIsland } from '@/components/KasparovIsland';
import { MoveHistory } from '@/components/MoveHistory';
import { PlayerStrip } from '@/components/PlayerStrip';
import { PromotionDialog } from '@/components/PromotionDialog';
import { ResultCard } from '@/components/ResultCard';
import { SettingsSheet } from '@/components/SettingsSheet';
import {
  FlagIcon,
  HistoryIcon,
  LightbulbIcon,
  PlusIcon,
  RefreshIcon,
  SettingsIcon,
} from '@/components/Icons';
import { resultLabelCs, resultReasonCs } from '@/lib/chess/utils';

interface GameScreenProps {
  game: KasparovGame;
  onSetup: () => void;
  onHistory: () => void;
  onAnalyze?: () => void;
}

export function GameScreen({ game, onSetup, onHistory, onAnalyze }: GameScreenProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirm, setConfirm] = useState<'new' | 'resign' | 'setup' | null>(null);
  const [resultDismissed, setResultDismissed] = useState(false);

  useEffect(() => {
    setResultDismissed(false);
  }, [game.result]);

  const lastQuote = [...game.chat]
    .reverse()
    .find((message) => message.role === 'assistant' && message.kind === 'comment' && message.text.trim());

  const statusText =
    game.engineStatus === 'error'
      ? 'Engine offline'
      : game.engineStatus === 'loading'
        ? 'Načítám Stockfish'
        : game.status === 'over'
          ? 'Konec partie'
          : game.isAiThinking
            ? 'Kašparov přemýšlí'
            : game.turn === game.playerColor
              ? 'Na tahu jsi ty'
              : 'Kašparov na tahu';

  const requestNewGame = () => {
    if (game.status === 'playing' && game.moves.length > 0) setConfirm('new');
    else game.newGame();
  };

  const requestSetup = () => {
    if (game.status === 'playing' && game.moves.length > 0) setConfirm('setup');
    else onSetup();
  };

  const interactive =
    game.status === 'playing' &&
    game.turn === game.playerColor &&
    !game.isAiThinking &&
    game.engineStatus === 'ready';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand brand-small">
          <span className="brand-mark">K</span>
          <span className="brand-word">KAŠPAROV</span>
          <span className="brand-sub">PLAYCHESS</span>
        </div>

        <div className={`top-status ${game.engineStatus}`} aria-live="polite">
          <span className={`status-dot ${game.engineStatus === 'error' ? 'error' : game.isAiThinking ? 'thinking' : ''}`} />
          <span>{statusText}</span>
        </div>

        <div className="top-actions">
          <button
            type="button"
            className="icon-button"
            onClick={onHistory}
            aria-label="Historie partií"
            title="Historie partií"
          >
            <HistoryIcon />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Nastavení"
            title="Nastavení"
          >
            <SettingsIcon />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={requestNewGame}
            aria-label="Nová partie"
            title="Nová partie"
          >
            <PlusIcon />
          </button>
        </div>
      </header>

      {game.engineStatus === 'error' ? (
        <div className="engine-banner" role="alert">
          <span>
            <strong>Stockfish se nepodařilo načíst.</strong>{' '}
            {game.engineError ?? 'Bez enginu nelze hrát.'}
          </span>
          <button type="button" className="banner-button" onClick={game.retryEngine}>
            <RefreshIcon />
            Zkusit znovu
          </button>
        </div>
      ) : null}

      <main className="game-layout">
        <aside className="left-rail">
          <div className="rail-card opponent-card">
            <div className="rail-eyebrow">SOUPEŘ</div>
            <div className="opponent-orb">
              <span>K</span>
              <i className={game.isAiThinking ? 'active' : ''} />
            </div>
            <h3>Kašparov</h3>
            <p className="rail-sub">Stockfish 19 + osobnost</p>
            <div className="rail-stat-row">
              <span>Síla</span>
              <strong>{game.difficultyText}</strong>
            </div>
            <div className="rail-stat-row">
              <span>Nápověda</span>
              <strong>
                {game.settings.assistance === 'none'
                  ? 'žádná'
                  : game.settings.assistance === 'coach'
                    ? 'trenér'
                    : 'občasná'}
              </strong>
            </div>
          </div>

          {lastQuote ? (
            <blockquote className="rail-quote" key={lastQuote.id}>
              <span className="quote-mark">„</span>
              {lastQuote.text}
              <cite>Kašparov</cite>
            </blockquote>
          ) : null}

          <div className="rail-card stats-mini">
            <div className="rail-eyebrow">TVŮJ ZÁZNAM</div>
            <div className="mini-stats-grid">
              <div><strong>{game.stats.games}</strong><span>partií</span></div>
              <div><strong>{game.stats.wins}</strong><span>výher</span></div>
              <div><strong>{game.stats.losses}</strong><span>proher</span></div>
            </div>
            <div className="rail-divider" />
            <div className="rail-stat-row">
              <span>Průměr na tah</span>
              <strong>
                {game.stats.moves
                  ? `${Math.round(game.stats.totalThinkMs / game.stats.moves / 1000)} s`
                  : '—'}
              </strong>
            </div>
          </div>
        </aside>

        <section className="board-column" aria-label="Šachovnice">
          <PlayerStrip
            name="Kašparov"
            subtitle="Stockfish"
            color={game.playerColor === 'w' ? 'b' : 'w'}
            isTurn={game.status === 'playing' && game.turn !== game.playerColor}
            isThinking={game.isAiThinking}
            captured={game.capturedByAi}
            materialAdvantage={Math.max(0, -game.materialForPlayer)}
            kind="kasparov"
            difficulty={`Stockfish · ${game.difficultyText}`}
          />

          <div className="board-stage">
            <EvalBar evalScore={game.evalScore} playerColor={game.playerColor} />
            <ChessBoardPanel
              fen={game.fen}
              orientation={game.playerColor === 'w' ? 'white' : 'black'}
              playerColor={game.playerColor}
              selected={game.selected}
              legalTargets={game.legalTargets}
              lastMove={game.lastMove}
              checkSquare={game.checkSquare}
              threatHighlight={game.threatHighlight}
              hint={game.hint}
              interactive={interactive}
              canDragPiece={game.canDragPiece}
              onPieceDrop={game.onPieceDrop}
              onSquareClick={game.selectSquare}
            />
          </div>

          <PlayerStrip
            name="Ty"
            subtitle="Člověk"
            color={game.playerColor}
            isTurn={game.status === 'playing' && game.turn === game.playerColor}
            captured={game.capturedByPlayer}
            materialAdvantage={Math.max(0, game.materialForPlayer)}
            kind="player"
          />

          {game.hintLoading || game.hint ? (
            <div className="hint-banner">
              <LightbulbIcon />
              <span>{game.hintLoading ? 'Hledám nejlepší tah…' : game.hint?.text}</span>
              {game.hint ? (
                <button type="button" onClick={game.clearHint} aria-label="Zavřít nápovědu">
                  ×
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="board-controls">
            <div className="board-status">
              <span className={`status-dot ${game.engineStatus === 'error' ? 'error' : game.isAiThinking ? 'thinking' : ''}`} />
              <span>{statusText}</span>
              {game.evalScore ? (
                <span className="eval-inline">
                  {game.evalScore.mate !== null
                    ? 'mat'
                    : `${game.evalScore.cp > 0 ? '+' : ''}${(game.evalScore.cp / 100).toFixed(1)}`}
                </span>
              ) : null}
            </div>
            <div className="control-buttons">
              {game.settings.assistance !== 'none' ? (
                <button
                  type="button"
                  className="control-button"
                  onClick={() => void game.requestHint()}
                  disabled={!interactive || game.hintLoading}
                >
                  <LightbulbIcon />
                  <span>Nápověda</span>
                </button>
              ) : null}
              <button
                type="button"
                className="control-button"
                onClick={() => setConfirm('resign')}
                disabled={game.status !== 'playing'}
              >
                <FlagIcon />
                <span>Vzdát</span>
              </button>
              <button type="button" className="control-button" onClick={requestNewGame}>
                <PlusIcon />
                <span>Nová</span>
              </button>
            </div>
          </div>

          <KasparovIsland
            state={game.islandState}
            onTap={game.tapIsland}
            onOpenChat={game.openChat}
          />

          {!game.chatOpen ? (
            <FloatingComment comment={game.comment} onDismiss={game.dismissComment} />
          ) : null}

          <details className="mobile-panel">
            <summary>
              <span>Tahy a ovládání</span>
              <span>{game.moves.length} tahů</span>
            </summary>
            <MoveHistory moves={game.moves} compact />
            <div className="mobile-gestures">
              <p><strong>Klik na ostrůvek</strong> — krátký komentář.</p>
              <p><strong>Podržení</strong> — chat s Kašparovem.</p>
            </div>
          </details>
        </section>

        <aside className="right-rail">
          <div className="rail-card moves-card">
            <div className="rail-card-head">
              <div>
                <div className="rail-eyebrow">PARTIE</div>
                <h3>Průběh</h3>
              </div>
              <span className="moves-count">{game.moves.length} tahů</span>
            </div>
            <MoveHistory moves={game.moves} />
          </div>

          <div className="rail-card gesture-card">
            <div className="rail-eyebrow">OVLÁDÁNÍ</div>
            <div className="gesture-row">
              <span className="gesture-key">Klik</span>
              <p>Krátký komentář k pozici.</p>
            </div>
            <div className="gesture-row">
              <span className="gesture-key">Podrž</span>
              <p>Otevře chat. 520 ms.</p>
            </div>
            <div className="gesture-row">
              <span className="gesture-key">Bublina</span>
              <p>Chat kdykoliv, i na desktopu.</p>
            </div>
          </div>
        </aside>
      </main>

      {game.status === 'over' && game.result && !resultDismissed ? (
        <ResultCard
          result={game.result}
          moves={game.moves}
          onRematch={game.newGame}
          onSetup={onSetup}
          onDismiss={() => setResultDismissed(true)}
          onAnalyze={onAnalyze ?? onHistory}
        />
      ) : null}

      {game.status === 'over' && game.result && resultDismissed ? (
        <div className="result-strip">
          <span>
            {resultLabelCs(game.result)} · {resultReasonCs(game.result)}
          </span>
          <button type="button" onClick={game.newGame}>Odveta</button>
          <button type="button" onClick={() => setResultDismissed(false)}>Detail</button>
        </div>
      ) : null}

      <ChatPanel
        open={game.chatOpen}
        onClose={game.closeChat}
        messages={game.chat}
        onSend={game.sendChat}
        streaming={game.chatStreaming}
        source={game.chatSource}
        playerColor={game.playerColor}
      />

      <PromotionDialog
        pending={game.pendingPromotion}
        onChoose={game.choosePromotion}
        onCancel={game.cancelPromotion}
      />

      <SettingsSheet
        open={settingsOpen}
        game={game}
        onClose={() => setSettingsOpen(false)}
        onNewGame={() => {
          setSettingsOpen(false);
          requestNewGame();
        }}
        onSetup={() => {
          setSettingsOpen(false);
          requestSetup();
        }}
      />

      <Dialog
        open={confirm === 'new'}
        title="Nová partie?"
        onClose={() => setConfirm(null)}
        actions={
          <>
            <button type="button" className="secondary-button" onClick={() => setConfirm(null)}>
              Pokračovat
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setConfirm(null);
                game.newGame();
              }}
            >
              Začít znovu
            </button>
          </>
        }
      >
        <p className="dialog-copy">
          Rozehraná partie se ukončí. Kašparov si tě bude pamatovat, ale tahle hra zmizí.
        </p>
      </Dialog>

      <Dialog
        open={confirm === 'setup'}
        title="Změnit nastavení?"
        onClose={() => setConfirm(null)}
        actions={
          <>
            <button type="button" className="secondary-button" onClick={() => setConfirm(null)}>
              Pokračovat
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setConfirm(null);
                onSetup();
              }}
            >
              Změnit nastavení
            </button>
          </>
        }
      >
        <p className="dialog-copy">
          Rozehraná partie se ukončí. Nastavení se použije až pro novou hru.
        </p>
      </Dialog>

      <Dialog
        open={confirm === 'resign'}
        title="Vzdát partii?"
        onClose={() => setConfirm(null)}
        actions={
          <>
            <button type="button" className="secondary-button" onClick={() => setConfirm(null)}>
              Hrát dál
            </button>
            <button
              type="button"
              className="danger-button"
              onClick={() => {
                setConfirm(null);
                game.resign();
              }}
            >
              Vzdát
            </button>
          </>
        }
      >
        <p className="dialog-copy">Kašparov si připsal výhru. Můžeš to zkusit znovu.</p>
      </Dialog>
    </div>
  );
}
