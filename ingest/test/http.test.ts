import { describe, it, expect } from 'vitest';
import { createHttpClient, HttpError } from '../src/http.js';

type Step = { status: number; body?: string; headers?: Record<string, string> } | Error;

function setup(steps: Step[], overrides: { minIntervalMs?: number } = {}) {
  let t = 1_000_000;
  const sleeps: number[] = [];
  let fetchCalls = 0;
  const fetchImpl = (async () => {
    const step = steps[Math.min(fetchCalls, steps.length - 1)]!;
    fetchCalls++;
    if (step instanceof Error) throw step;
    return new Response(step.body ?? '', { status: step.status, headers: step.headers });
  }) as unknown as typeof fetch;
  const http = createHttpClient({
    minIntervalMs: overrides.minIntervalMs ?? 1500,
    maxRetries: 4,
    baseBackoffMs: 5000,
    fetchImpl,
    sleep: async (ms) => { sleeps.push(ms); t += ms; },
    now: () => t,
  });
  return { http, sleeps, calls: () => fetchCalls };
}

const url = 'https://store.steampowered.com/api/test';

describe('http client', () => {
  it('espacia peticiones al menos minIntervalMs', async () => {
    const { http, sleeps } = setup([{ status: 200, body: '{}' }]);
    await http.getJson(url);
    await http.getJson(url);
    await http.getJson(url);
    expect(sleeps).toEqual([1500, 1500]);
  });

  it('reintenta en 429 y devuelve el JSON al tercer intento', async () => {
    const { http, calls } = setup([
      { status: 429 },
      { status: 503 },
      { status: 200, body: '{"ok":true}' },
    ]);
    expect(await http.getJson(url)).toEqual({ ok: true });
    expect(calls()).toBe(3);
  });

  it('respeta Retry-After (segundos) en 429', async () => {
    const { http, sleeps } = setup([
      { status: 429, headers: { 'Retry-After': '20' } },
      { status: 200, body: '{}' },
    ]);
    await http.getJson(url);
    expect(sleeps).toContain(20000);
  });

  it('usa espera exponencial baseBackoffMs * 2^intento', async () => {
    const { http, sleeps } = setup([
      { status: 503 },
      { status: 503 },
      { status: 200, body: '{}' },
    ]);
    await http.getJson(url);
    expect(sleeps).toEqual([5000, 10000]);
  });

  it('lanza HttpError tras maxRetries', async () => {
    const { http, calls } = setup([{ status: 503 }]);
    const err = (await http.getJson(url).catch((e: unknown) => e)) as HttpError;
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(503);
    expect(calls()).toBe(5);
  });

  it('no reintenta en 404', async () => {
    const { http, calls } = setup([{ status: 404 }]);
    const err = (await http.getJson(url).catch((e: unknown) => e)) as HttpError;
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(404);
    expect(calls()).toBe(1);
  });

  it('reintenta un 200 con JSON inválido', async () => {
    const { http, calls } = setup([
      { status: 200, body: '<html>error</html>' },
      { status: 200, body: '{"ok":true}' },
    ]);
    expect(await http.getJson(url)).toEqual({ ok: true });
    expect(calls()).toBe(2);
  });

  it('lanza HttpError con mensaje de JSON inválido tras maxRetries', async () => {
    const { http, calls } = setup([{ status: 200, body: '<html>' }]);
    const err = (await http.getJson(url).catch((e: unknown) => e)) as HttpError;
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(200);
    expect(err.message).toContain('Invalid JSON');
    expect(calls()).toBe(5);
  });

  it('reintenta en errores de red y getText devuelve el texto', async () => {
    const { http, calls } = setup([new TypeError('fetch failed'), { status: 200, body: 'hola' }]);
    expect(await http.getText(url)).toBe('hola');
    expect(calls()).toBe(2);
  });
});

describe('key redaction', () => {
  const opts = { minIntervalMs: 0, maxRetries: 0, baseBackoffMs: 0, sleep: async () => {} };
  it('hides the key in HttpError for 503 and invalid JSON', async () => {
    const url = 'https://x/y?a=1&key=sekret&b=2';
    for (const body of [new Response('no', { status: 503 }), new Response('<html>', { status: 200 })]) {
      const http = createHttpClient({ ...opts, fetchImpl: (async () => body) as typeof fetch });
      const err = (await http.getJson(url).catch((e) => e)) as HttpError;
      expect(err).toBeInstanceOf(HttpError);
      expect(err.message).not.toContain('sekret');
      expect(err.url).not.toContain('sekret');
      expect(err.url).toBe('https://x/y?a=1&key=***&b=2');
    }
  });
  it('hides the key in network errors', async () => {
    const fetchImpl = (async () => {
      throw new Error('connect failed for https://x/?key=SECRET');
    }) as typeof fetch;
    const http = createHttpClient({ ...opts, maxRetries: 1, fetchImpl });
    const err = (await http.getJson('https://x/?key=SECRET').catch((e) => e)) as Error;
    expect(err.message).toContain('key=***');
    expect(err.message).not.toContain('SECRET');
    expect(err.cause).toBeUndefined();
  });
});
