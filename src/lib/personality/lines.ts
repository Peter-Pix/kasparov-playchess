import type { GameEvent, GamePhase, ThreatFact } from '@/lib/types';
import { SpeechMemory, isNearDuplicate } from '@/lib/personality/speech-memory';

export type LineCategory =
  | 'start'
  | 'resume'
  | 'playerStrong'
  | 'playerGood'
  | 'playerMistake'
  | 'playerBlunder'
  | 'aiStrong'
  | 'aiMistake'
  | 'aiBlunder'
  | 'winning'
  | 'losing'
  | 'equal'
  | 'check'
  | 'capture'
  | 'castle'
  | 'promotion'
  | 'mateWin'
  | 'mateLoss'
  | 'draw'
  | 'thinkingLong'
  | 'thinkingVeryLong'
  | 'idle'
  | 'hint'
  | 'chatTease';

type LineEntry = { id: string; text: string };

export type PlayerStyle = 'terse' | 'neutral' | 'playful' | 'formal';

export interface LineSelectionContext {
  tempo: 'fast' | 'normal' | 'slow' | 'very-slow' | 'stalled';
  playerStyle: PlayerStyle;
  chatty: boolean;
}

function lines(category: LineCategory, texts: string[]): LineEntry[] {
  return texts.map((text, index) => ({ id: `${category}:${index}`, text }));
}

export const LINE_LIBRARY: Record<LineCategory, LineEntry[]> = {
  start: lines('start', [
    'Tak jo. Ukaž, co umíš.',
    'Nová partie. Zkus mě překvapit.',
    'Sedni si. Jdeme na to.',
    'Doufám, že jsi se zahřál.',
    'Dneska to nebude zadarmo.',
    'Tak co, věříš si?',
    'Hraj. Já se nudím.',
    'Začínáme. Bez výmluv.',
  ]),
  resume: lines('resume', [
    'Tak kde jsme to skončili?',
    'Vracíme se do hry.',
    'Pamatuju si, jak to vypadalo.',
    'Tak pokračuj. Já jsem připravený.',
  ]),
  playerStrong: lines('playerStrong', [
    'Tohle bolelo. V dobrým.',
    'Pěkně. Začínám tě respektovat.',
    'Tak tohle jsem nečekal.',
    'No vida. Ty máš i mozkový buňky.',
    'Dobrý. To mi zkazilo plán.',
    'Ty se fakt snažíš. To se mi líbí.',
    'Tohle si budu pamatovat.',
    'Hezky. Přestávám se smát.',
  ]),
  playerGood: lines('playerGood', [
    'Dobrý tah.',
    'Tohle mi není úplně příjemný.',
    'Vidím, že přemýšlíš.',
    'Okay. To mělo hlavu a patu.',
    'Lepší, než jsem čekal.',
    'Pokračuj v tom.',
  ]),
  playerMistake: lines('playerMistake', [
    'To nebyl tvůj nejlepší nápad.',
    'Hm. Tohle mi hodně hraje do karet.',
    'Tady jsi mi to usnadnil.',
    'Zajímavý. Proti mně, nebo proti sobě?',
    'Tvoje figura právě podala výpověď.',
    'Tohle bych radši zapřel. Za tebe.',
    'Ty jsi tam chtěl jít? Vážně?',
    'Trochu ti to uteklo.',
  ]),
  playerBlunder: lines('playerBlunder', [
    'Tohle si zaslouží policejní vyšetřování.',
    'Kamaráde, tohle nebyl plán.',
    'Tohle si zapíšu do sbírky.',
    'Tvoje dáma právě podala výpověď.',
    'No. To bylo rychlé.',
    'Tohle nebudu komentovat. Ale musím.',
    'To bylo jako otevřít dveře lupiči.',
    'Tady končí legrace.',
  ]),
  aiStrong: lines('aiStrong', [
    'Tohle jsem měl spočítané.',
    'Všechno jde podle plánu. Mého plánu.',
    'Máš ještě nějaký překvapení?',
    'Začíná mi být líto tvých figur.',
    'Tady se mi to začíná líbit.',
    'Tohle bude bolet.',
    'Vidíš to? Já taky.',
  ]),
  aiMistake: lines('aiMistake', [
    'To jsem trochu posral.',
    'Tuhle chvíli zapomeneme.',
    'To byl strategický omyl. Velmi strategický.',
    'Nic jsem neviděl. Hraj dál.',
    'Okay. To jsem si neohlídal.',
    'Někdo tady začal přemýšlet.',
    'Už se nesměju.',
    'Tohle si nepřiznám nahlas.',
  ]),
  aiBlunder: lines('aiBlunder', [
    'Tohle jsem fakt posral.',
    'Zapomeň na poslední tah. Prosím.',
    'To bylo štědré. A nechtěně.',
    'Dobře. Přestávám si hrát.',
    'Tohle se mi vůbec nelíbí.',
    'Máš mě. Teď mě dobij.',
    'To bylo trapné. I na mě.',
  ]),
  winning: lines('winning', [
    'Všechno jde podle plánu. Mého plánu.',
    'Máš ještě nějaký překvapení?',
    'Začíná mi být líto tvých figur.',
    'Tohle už je jen formalita.',
    'Mám navrch. A vím o tom.',
    'Ještě chvíli a bude hotovo.',
  ]),
  losing: lines('losing', [
    'Tohle se mi vůbec nelíbí.',
    'Dobře. Přestávám si hrát.',
    'Někdo tady začal přemýšlet.',
    'Už se nesměju.',
    'Tohle jsem nečekal.',
    'Ještě to není konec. Ale blíží se.',
    'Máš navrch. Užívej si to.',
  ]),
  equal: lines('equal', [
    'Zatím se držíme.',
    'Vyrovnané. Jak nudné.',
    'Nikdo nic nedá zadarmo.',
    'Tohle bude dlouhé.',
    'Pozice je jako boty. Těsná.',
    'Zatím nikdo nechyboval. Zvláštní.',
  ]),
  check: lines('check', [
    'Šach. Nezapomeň na krále.',
    'Král by se měl pohnout.',
    'Tady to začíná být nepříjemné.',
    'Šach. Tohle chce klidnou hlavu.',
    'Království je v ohrožení.',
  ]),
  capture: lines('capture', [
    'Materiál se přesouvá. Ke mně.',
    'Tohle si nechám.',
    'Děkuju za dárek.',
    'Braní je braní.',
    'Tvoje figura šla na výlet. Naposledy.',
  ]),
  castle: lines('castle', [
    'Rošáda. Klasika.',
    'Král se uklidil. Rozumné.',
    'Bezpečí především.',
    'Dobře, teď se něco stane.',
  ]),
  promotion: lines('promotion', [
    'Nová dáma? To je drzé.',
    'Pěšec povýšil. To se nevidí každý den.',
    'Tohle může změnit všechno.',
    'Proměna. Teď se bojím.',
  ]),
  mateWin: lines('mateWin', [
    'Mat. A bez diskuse.',
    'Hotovo. Dobrá hra.',
    'Takhle se to dělá.',
    'Konec. Můžeš to zkusit znovu.',
    'Mat. Nic osobního.',
  ]),
  mateLoss: lines('mateLoss', [
    'Mat. Tentokrát jsem byl lepší.',
    'Konec. Ale bylo to blízko.',
    'Mat. Neber to osobně.',
    'Tohle si chceš zahrát znovu.',
    'Mat. Dobrá partie.',
  ]),
  draw: lines('draw', [
    'Remíza. Nikdo nevyhrál.',
    'Dělba bodů. Jak neuspokojivé.',
    'Remíza. To si dáme znovu.',
    'Nikdo nepovolil. Dobrý boj.',
  ]),
  thinkingLong: lines('thinkingLong', [
    'Plánuješ něco velkého?',
    'Královská rodina čeká.',
    'Je to jen pěšec, ne hypotéka.',
    'Tady ses zasekl.',
    'Něco ti tam nesedí, co?',
    'Dlouhé přemýšlení. Mám se bát?',
    'Tak co, kde je problém?',
  ]),
  thinkingVeryLong: lines('thinkingVeryLong', [
    'Ještě chvíli a usnu.',
    'Mám ti dát nápovědu?',
    'Tohle už není přemýšlení, to je meditace.',
    'Vím, že je to těžké. Ale taky vím, že to jde.',
    'Chceš to probrat? Otevři chat.',
  ]),
  idle: lines('idle', [
    'Tohle začíná být zajímavý.',
    'Tak co, věříš si?',
    'Mám z toho špatný pocit.',
    'Zkus mě překvapit.',
    'Hrajeme šachy, ne na schovávanou.',
    'Tady se něco chystá.',
    'Klid před bouří. Nebo nuda.',
  ]),
  hint: lines('hint', [
    'Zkus se podívat na šachy a braní.',
    'Máš tam jednu figuru, která visí.',
    'Nejlepší tah bývá ten, který dělá dvě věci naráz.',
    'Podívej se, co soupeř neuhlídá.',
    'Nespěchej. Najdi všechny hrozby.',
  ]),
  chatTease: lines('chatTease', [
    'Tak co chceš vědět?',
    'Ptej se. Ale ne moc.',
    'Máš dotaz? Poslouchám.',
    'Mluv. Jsem zvědavý.',
  ]),
};

function pick<T>(items: T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

export function pickLine(
  category: LineCategory,
  rng: () => number = Math.random,
  recent: string[] = [],
): { id: string; text: string } {
  const pool = LINE_LIBRARY[category];
  const fresh = pool.filter((entry) => !recent.includes(entry.id));
  return pick(fresh.length ? fresh : pool, rng);
}

function lineRoughness(text: string): number {
  return /posral|prdel|vole|kurva|hovno|kravina|kokot/i.test(text) ? 1 : 0;
}

export function pickFreshLine(
  category: LineCategory,
  rng: () => number,
  memory: SpeechMemory,
  context: LineSelectionContext,
  now = Date.now(),
): { entry: LineEntry; score: number; similarity: number } | null {
  const pool = LINE_LIBRARY[category];
  const categoryCount = memory.categoryCount(category, 8, now);
  const candidates: Array<{ entry: LineEntry; score: number; similarity: number }> = [];

  for (const entry of pool) {
    const check = memory.check(entry.text, { now, category });
    if (!check.ok) continue;

    let score = 1 - check.similarity * 0.65;
    score += rng() * 0.22;

    if (context.tempo === 'fast') {
      if (entry.text.length > 50) score -= 0.42;
      if (entry.text.length <= 32) score += 0.17;
    } else if (context.tempo === 'slow' || context.tempo === 'very-slow' || context.tempo === 'stalled') {
      if (entry.text.length >= 32) score += 0.1;
    }

    if (context.playerStyle === 'terse' && entry.text.length > 42) score -= 0.24;
    if (context.playerStyle === 'formal' && lineRoughness(entry.text)) score -= 0.8;
    if (context.playerStyle === 'playful' && /[!?]/.test(entry.text)) score += 0.07;
    if (context.chatty && entry.text.length >= 28) score += 0.05;

    score -= Math.min(0.35, categoryCount * 0.07);
    if (score > 0.04) candidates.push({ entry, score, similarity: check.similarity });
  }

  if (!candidates.length) return null;
  const total = candidates.reduce((sum, candidate) => sum + candidate.score, 0);
  let roll = rng() * total;
  for (const candidate of candidates) {
    roll -= candidate.score;
    if (roll <= 0) return candidate;
  }
  return candidates[candidates.length - 1];
}

/**
 * Server-side fallback without timestamps: avoid exact and high-similarity
 * variants of the recent lines the client sent.
 */
export function pickLineAvoiding(
  category: LineCategory,
  recentTexts: string[],
  rng: () => number = Math.random,
): LineEntry | null {
  const pool = LINE_LIBRARY[category];
  const fresh = pool.filter((entry) => !isNearDuplicate(entry.text, recentTexts, 0.8));
  if (!fresh.length) return null;
  return pick(fresh, rng);
}

export function categoryForEvent(
  event: GameEvent,
  context: { playerEvalPawns: number; phase: GamePhase },
): LineCategory {
  switch (event.type) {
    case 'game_start':
      return 'start';
    case 'player_strong':
      return event.quality === 'brilliant' ? 'playerStrong' : 'playerGood';
    case 'player_mistake':
      return 'playerMistake';
    case 'player_blunder':
      return 'playerBlunder';
    case 'ai_strong':
      return 'aiStrong';
    case 'ai_mistake':
      return 'aiMistake';
    case 'ai_blunder':
      return 'aiBlunder';
    case 'check':
      return 'check';
    case 'capture':
      return 'capture';
    case 'castle':
      return 'castle';
    case 'promotion':
      return 'promotion';
    case 'checkmate':
      return event.side === 'w' && event.fact?.includes('Dal') ? 'mateWin' : 'mateLoss';
    case 'draw':
      return 'draw';
    case 'resign':
      return 'mateWin';
    case 'long_think':
      return event.importance >= 60 ? 'thinkingVeryLong' : 'thinkingLong';
    case 'idle_tap':
      return 'idle';
    case 'threat':
      return 'hint';
    default:
      if (context.playerEvalPawns >= 1.2) return 'winning';
      if (context.playerEvalPawns <= -1.2) return 'losing';
      return 'equal';
  }
}

export function threatLine(threat: ThreatFact): string {
  return threat.text;
}
