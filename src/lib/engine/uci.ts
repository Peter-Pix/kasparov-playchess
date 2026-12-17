export interface UciInfo {
  depth: number;
  seldepth: number | null;
  multipv: number;
  score: { type: 'cp' | 'mate'; value: number } | null;
  pv: string[];
  nodes: number | null;
  nps: number | null;
}

export function parseInfoLine(line: string): UciInfo | null {
  if (!line.startsWith('info ')) return null;
  const tokens = line.trim().split(/\s+/);
  let depth = 0;
  let seldepth: number | null = null;
  let multipv = 1;
  let score: UciInfo['score'] = null;
  let nodes: number | null = null;
  let nps: number | null = null;
  let pv: string[] = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === 'depth') depth = Number(tokens[index + 1] ?? 0);
    else if (token === 'seldepth') seldepth = Number(tokens[index + 1] ?? 0);
    else if (token === 'multipv') multipv = Number(tokens[index + 1] ?? 1);
    else if (token === 'nodes') nodes = Number(tokens[index + 1] ?? 0);
    else if (token === 'nps') nps = Number(tokens[index + 1] ?? 0);
    else if (token === 'score') {
      const type = tokens[index + 1];
      const value = Number(tokens[index + 2] ?? 0);
      if (type === 'cp' || type === 'mate') score = { type, value };
      index += 2;
    } else if (token === 'pv') {
      pv = tokens.slice(index + 1);
      break;
    }
  }

  return { depth, seldepth, multipv, score, pv, nodes, nps };
}

export function parseBestMove(line: string): string | null {
  const match = line.trim().match(/^bestmove\s+(\S+)/);
  if (!match) return null;
  const move = match[1];
  if (move === '(none)' || move === '0000') return null;
  return move;
}

export function isUciOk(line: string): boolean {
  return line.trim() === 'uciok';
}

export function isReadyOk(line: string): boolean {
  return line.trim() === 'readyok';
}

export function extractMessage(data: unknown): string {
  if (typeof data === 'string') return data;
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (typeof record.data === 'string') return record.data;
    if (typeof record.line === 'string') return record.line;
  }
  return String(data ?? '');
}
