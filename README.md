# Kašparov — Playchess

Funkční webová šachová aplikace: hraješ proti Stockfishi, ale soupeř má vlastní osobnost, tempo a komunikační logiku. Kašparov nekomentuje každý tah. Někdy mlčí. Když mluví, opírá se o skutečnou pozici.

**Live:** [kasparov-playchess.vercel.app](https://kasparov-playchess.vercel.app) · **Stack:** Next.js 16 + React 19 + Stockfish 19 WASM + Ollama

![Kašparov — nastavení partie](public/screenshots/kasparov.jpg)

## Co je hotové

- **Legální šachová partie** přes `chess.js` (šach, mat, pat, rošáda, en passant, proměna, remízy).
- **Stockfish 19 WASM** jako skutečný engine pro tahy, hodnocení a nápovědu. Žádné simulované tahy.
- **Kašparovova osobnost** — Buddy / Rival / Coach tón, kurátorovaná knihovna hlášek a LLM pro situační reakce.
- **Komunikační scheduler** — zdrženlivý režim, cooldowny, rychlost hráče, klouzavý průměr času na tah, mlčení jako plnohodnotná odpověď.
- **Speech memory proti opakování** — 50 posledních hlášek, přesné repetice blokované, těsné parafráze po omezenou dobu, staré hlášky vypadnou až po 50 nových. LLM dostává seznam nedávných hlášek a validátor jeho výstup proti němu kontroluje.
- **Plochý plovoucí ostrůvek** — krátký klik dá kontextový komentář, podržení 520 ms otevře chat. Gesto se zruší při posunu prstem.
- **Glass chat** — streamované odpovědi, historie, rychlé dotazy, mobilní bottom sheet nad klávesnicí.
- **Šachová pravda první** — varování před hrozbami se počítají z legalních tahů a attack map. LLM je nikdy neparafrázuje.
- **Adaptivní obtížnost** — rating se mění mezi partiemi podle výsledku, hrubek a ztráty centipawnů. Během partie se nemění.
- **Lokální perzistence** — rozehraná partie, nastavení, historie chatů a statistiky v `localStorage`.
- **Historie partií** — dohrané partie se ukládají do archivu v `localStorage`; přehled výsledků, data, počtu tahů a stavu analýzy.
- **Analýza partie** — Stockfish projde každou pozici, označí hrubky, chyby a nepřesnosti, spočítá přesnost a průměrnou ztrátu.
- **Krokový replay** — šachovnice po tazích, graf hodnocení, klíčové momenty, nejlepší tahy a vysvětlení u každého tahu.
- **Responzivní UI** — mobil, tablet, desktop; tmavý charcoal, teplá ivory, dřevěná šachovnice, tlumený akcent.

## Spuštění

```bash
cd ~/projects/kasparov-playchess
npm install
npm run dev
```

Otevři <http://localhost:3187>.

Produkční build:

```bash
npm run build
npm start
```

Deploy na Vercel (spolehlivá cesta přes prebuilt, když je fronta remote buildů zaseknutá):

```bash
npm run deploy
```

Testy:

```bash
npm test
npm run typecheck
```

## LLM konfigurace

Serverová route `/api/kasparov` volá Ollama. Klíč nikdy neopouští server.

```bash
cp .env.example .env.local
```

Výchozí lokální varianta (Ollama běží na `127.0.0.1:11434`):

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=deepseek-v4.1-flash:cloud
```

Pro Ollama Cloud:

```env
OLLAMA_BASE_URL=https://ollama.com
OLLAMA_API_KEY=...
OLLAMA_MODEL=deepseek-v4.1-flash:cloud
```

Bez dostupného LLM aplikace nezamrzne: komentáře přejdou na kurátorovanou knihovnu, chat na deterministické odpovědi z faktů a UI to označí jako `lokální odpověď`.

## Architektura

| Vrstva | Soubor | Odpovědnost |
| --- | --- | --- |
| Pravidla | `src/lib/chess/utils.ts` | legalita, FEN, materiál, fáze, výsledek |
| Hrozby | `src/lib/chess/threats.ts` | skutečné hrozby z legalních tahů a attack map |
| Fakta | `src/lib/chess/facts.ts` | strukturovaný kontext pro AI i fallback |
| Engine | `src/lib/engine/stockfish.ts` | UCI worker, tahy, hodnocení, nápověda |
| Události | `src/lib/chess/events.ts` | capture, šach, kvalita tahu, mat, hrozba |
| Scheduler | `src/lib/personality/scheduler.ts` | zda a kdy mluvit, tempo hráče, cooldowny |
| Speech memory | `src/lib/personality/speech-memory.ts` | 50-slotový buffer, exact/near duplicate, časová okna |
| Osobnost | `src/lib/personality/lines.ts` | kurátorované hlášky a kategorie |
| Validátor | `src/lib/personality/validator.ts` | délka, počet vět, vymyšlené tahy/pole/hrozby |
| LLM | `src/app/api/kasparov/route.ts` | serverový prompt, streaming, fallback |
| Stav hry | `src/hooks/useKasparovGame.ts` | partie, AI tahy, chat, ostrůvek, perzistence |
| Archiv | `src/lib/archive.ts`, `src/hooks/useGameArchive.ts` | ukládání dohraných partií a analýz |
| Analýza | `src/lib/analysis.ts` | průchod pozic, kvalita tahů, přesnost, vysvětlení |
| UI | `src/components/*` | šachovnice, ostrůvek, chat, dialogy, responzivita |

### Tok jednoho tahu

1. Hráč klikne nebo přetáhne figuru. `chess.js` rozhodne, zda je tah legalní.
2. Po tahu hráče se spustí Stockfish na tahu AI. Výsledek nese i hodnocení pozice.
3. Až AI odpoví, porovná se hodnocení před/po a určí se kvalita hráčova i AI tahu.
4. Po tahu AI se spočítají skutečné hrozby (braní, vidličky, mat) a případně se zobrazí varování.
5. Scheduler rozhodne, zda má Kašparov mluvit. Většina událostí skončí mlčením.
6. Speech memory zkontroluje přesnou i těsnou parafrázi. Když je celá kategorie vyčerpaná, Kašparov radši mlčí, než aby opakoval.
7. Chat posílá FEN a historii na server; server znovu postaví fakta, zavolá LLM a výstup validuje. Nevalidní odpověď se nahradí deterministickým fallbackem.

## Akceptační kritéria

| # | Kritérium | Kde je řešeno |
| --- | --- | --- |
| 1 | Kompletní legální partie proti AI | `useKasparovGame`, `chess.js`, Stockfish |
| 2 | AI hraje podle skutečného enginu | `StockfishEngine` |
| 3 | Žádné vymyšlené hrozby/tahy | `threats.ts`, `validator.ts`, serverová fakta |
| 4 | Nemusí komentovat každý tah | `scheduler.ts` |
| 5 | Přizpůsobení tempu hráče | `TempoTracker`, `decideComment` |
| 6 | Přirozené mlčení | výchozí zdrženlivý režim, cooldowny |
| 7 | Krátký klik = kontextová reakce | `KasparovIsland`, `/api/kasparov` |
| 8 | Dlouhé podržení = chat | 520 ms pointer hold |
| 9 | Gesta se neruší | `KasparovIsland` stavový automat |
| 10 | Chat čitelný na mobilu | glass panel, `visualViewport` |
| 11 | Krátké komentáře bez překryvu | validátor délek, komentář v toku pod šachovnicí |
| 12 | Upozornění na skutečnou hrozbu | `findThreats` + deterministické věty |
| 13 | Konzistentní osobnost | prompt + knihovna + validátor |
| 14 | Vysvětlení tahu/pozice | chat, nápověda, fact sheet |
| 15 | Mobil, tablet, desktop | responzivní CSS a board sizing |
| 16 | Obnovení rozehrané partie | `localStorage` + validace FEN |
| 17 | Historie dohraných partií | `archive.ts`, `GameArchivePanel` |
| 18 | Analýza a vysvětlení tahů | `analysis.ts`, Stockfish, `GameArchivePanel` |
| 19 | Graf a krokový replay | `EvalGraph`, `ReplayMoveList`, `ChessBoardPanel` |

## Omezení

- Stockfish WASM je single-threaded build, aby fungoval bez COOP/COEP hlaviček. Síla je dostatečná, ale ne maximální.
- Perzistence je lokální v prohlížeči. Žádný účet, žádný serverový profil.
- LLM odpovědi jsou validované, ale pořád jde o jazyk. Kritické šachové informace proto vznikají deterministicky, ne v LLM.
- Aplikace není PWA a nemá notifikace; to není součást zadání.

## Third-party

Viz `THIRD_PARTY_NOTICES.md`. Stockfish.js je GPLv3.

## Licence

Kód tohoto projektu je MIT © 2026 Petr Piskáček — viz [`LICENSE`](LICENSE).
Stockfish.js, který je součástí enginu, běží pod GPLv3; rozsah a podmínky jsou
rozepsané v `THIRD_PARTY_NOTICES.md`.
