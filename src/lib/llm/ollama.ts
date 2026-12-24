export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatOptions {
  messages: LlmMessage[];
  temperature?: number;
  numPredict?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function baseUrl(): string {
  return (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
}

function model(): string {
  const configured = process.env.OLLAMA_MODEL?.trim();
  if (configured && /^(?:ollama\/)?(?:kimi-k2\.7-code|deepseek-v4-pro)(?::(?:0813(?:-cloud)?|cloud|latest))?$/i.test(configured)) {
    const direct = new URL(baseUrl()).hostname === 'ollama.com';
    return direct ? 'deepseek-v4.1-flash:1214' : 'deepseek-v4.1-flash:1214-cloud';
  }
  return configured || 'deepseek-v4.1-flash:cloud';
}

export function llmConfigured(): boolean {
  return Boolean(baseUrl() && model());
}

export function llmModelName(): string {
  return model();
}

function headers(): HeadersInit {
  const result: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = process.env.OLLAMA_API_KEY;
  if (key) result.Authorization = `Bearer ${key}`;
  return result;
}

function makeSignal(external: AbortSignal | undefined, timeoutMs: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('LLM timeout')), timeoutMs);
  const onAbort = () => controller.abort(new Error('Request aborted'));
  if (external) {
    if (external.aborted) controller.abort(new Error('Request aborted'));
    else external.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    },
  };
}

async function errorFromResponse(response: Response): Promise<Error> {
  let detail = '';
  try {
    detail = (await response.text()).slice(0, 300);
  } catch {
    // ignore
  }
  return new Error(`Ollama ${response.status}: ${detail || response.statusText}`);
}

export async function completeChat(options: ChatOptions): Promise<string> {
  const { signal, cleanup } = makeSignal(options.signal, options.timeoutMs ?? 12000);
  try {
    const response = await fetch(`${baseUrl()}/api/chat`, {
      method: 'POST',
      headers: headers(),
      signal,
      cache: 'no-store',
      body: JSON.stringify({
        model: model(),
        messages: options.messages,
        stream: false,
        think: false,
        keep_alive: '10m',
        options: {
          temperature: options.temperature ?? 0.85,
          num_predict: options.numPredict ?? 80,
          top_p: 0.92,
        },
      }),
    });
    if (!response.ok) throw await errorFromResponse(response);
    const data = (await response.json()) as {
      message?: { content?: string; thinking?: string };
      error?: string;
    };
    if (data.error) throw new Error(data.error);
    const text = (data.message?.content ?? '').trim();
    if (!text) throw new Error('Ollama vrátil prázdnou odpověď.');
    return text;
  } finally {
    cleanup();
  }
}

export async function* streamChat(options: ChatOptions): AsyncGenerator<string, void, unknown> {
  const { signal, cleanup } = makeSignal(options.signal, options.timeoutMs ?? 25000);
  try {
    const response = await fetch(`${baseUrl()}/api/chat`, {
      method: 'POST',
      headers: headers(),
      signal,
      cache: 'no-store',
      body: JSON.stringify({
        model: model(),
        messages: options.messages,
        stream: true,
        think: false,
        keep_alive: '10m',
        options: {
          temperature: options.temperature ?? 0.82,
          num_predict: options.numPredict ?? 220,
          top_p: 0.92,
        },
      }),
    });
    if (!response.ok) throw await errorFromResponse(response);
    if (!response.body) throw new Error('Ollama neposlal stream.');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let emitted = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let parsed: { message?: { content?: string }; error?: string; done?: boolean };
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          continue;
        }
        if (parsed.error) throw new Error(parsed.error);
        const content = parsed.message?.content ?? '';
        if (content) {
          emitted = true;
          yield content;
        }
      }
    }

    if (!emitted) throw new Error('Ollama neposlal žádný text.');
  } finally {
    cleanup();
  }
}
