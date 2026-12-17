'use client';

import { useEffect, useRef, useState } from 'react';
import type { ChatMessage, Color } from '@/lib/types';
import { ChatIcon, CloseIcon, SendIcon } from '@/components/Icons';

interface ChatPanelProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  onSend: (text: string) => Promise<void>;
  streaming: boolean;
  source: 'llm' | 'fallback' | null;
  playerColor: Color;
}

const QUICK_PROMPTS = [
  'Co mi hrozí?',
  'Vysvětli pozici',
  'Jak bych měl táhnout?',
  'Nauč mě taktiku',
];

export function ChatPanel({
  open,
  onClose,
  messages,
  onSend,
  streaming,
  source,
  playerColor,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 260);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const offset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      document.documentElement.style.setProperty('--kb', `${offset}px`);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      document.documentElement.style.removeProperty('--kb');
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [open, messages, streaming]);

  if (!open) return null;

  const submit = async (text: string) => {
    const clean = text.trim();
    if (!clean || streaming) return;
    setDraft('');
    await onSend(clean);
  };

  const hasConversation = messages.some((message) => message.role !== 'system');

  return (
    <aside className="chat-panel" aria-label="Chat s Kašparovem" onKeyDown={(event) => {
      if (event.key === 'Escape') onClose();
    }}>
      <header className="chat-head">
        <div className="chat-identity">
          <span className="chat-orb">K</span>
          <div>
            <div className="chat-title">Kašparov</div>
            <div className="chat-status">
              <span className={`chat-dot ${source === 'fallback' ? 'offline' : ''}`} />
              {source === 'fallback' ? 'lokální logika' : 'šachový rival'}
            </div>
          </div>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Zavřít chat">
          <CloseIcon />
        </button>
      </header>

      <div className="chat-scroll" ref={scrollRef}>
        {!hasConversation ? (
          <div className="chat-empty">
            <div className="chat-empty-orb"><ChatIcon /></div>
            <h3>Máš dotaz?</h3>
            <p>
              Zeptej se na pozici, hrozby nebo poslední tah. Odpovím krátce a k věci.
            </p>
            <div className="quick-prompts">
              {QUICK_PROMPTS.map((prompt) => (
                <button key={prompt} type="button" onClick={() => void submit(prompt)}>
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((message) => {
          if (message.role === 'system') {
            return (
              <div className="chat-divider" key={message.id}>
                <span>{message.text}</span>
              </div>
            );
          }
          return (
            <div
              key={message.id}
              className={`chat-message ${message.role} ${message.kind === 'comment' ? 'is-comment' : ''}`}
            >
              {message.role === 'assistant' ? <span className="message-avatar">K</span> : null}
              <div className="message-body">
                <div className="message-text">
                  {message.text}
                  {message.pending ? <span className="stream-cursor" aria-hidden /> : null}
                </div>
                {message.source === 'fallback' ? (
                  <span className="message-source">lokální odpověď</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="chat-compose">
        {hasConversation ? (
          <div className="compose-prompts">
            {QUICK_PROMPTS.slice(0, 3).map((prompt) => (
              <button key={prompt} type="button" disabled={streaming} onClick={() => void submit(prompt)}>
                {prompt}
              </button>
            ))}
          </div>
        ) : null}
        <div className="compose-row">
          <input
            ref={inputRef}
            value={draft}
            maxLength={500}
            placeholder="Napiš Kašparovovi…"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void submit(draft);
              }
            }}
            aria-label="Zpráva pro Kašparova"
          />
          <button
            type="button"
            className="send-button"
            disabled={!draft.trim() || streaming}
            onClick={() => void submit(draft)}
            aria-label="Odeslat zprávu"
          >
            <SendIcon />
          </button>
        </div>
        <div className="compose-note">
          <span>Hraješ {playerColor === 'w' ? 'bílými' : 'černými'}.</span>
          <span>Enter odešle · Esc zavře</span>
        </div>
      </div>
    </aside>
  );
}
