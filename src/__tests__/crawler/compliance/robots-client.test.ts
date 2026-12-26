import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DefaultRobotsClient } from '../../../crawler/compliance/robots-client';

interface ResponseFixture {
  status: number;
  body: string;
}

function readResponseFixtures(): Record<'robots404' | 'robots500', ResponseFixture> {
  const fixturePath = path.join(__dirname, '../../fixtures/compliance/responses.json');
  return JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as Record<
    'robots404' | 'robots500',
    ResponseFixture
  >;
}

describe('DefaultRobotsClient', () => {
  let server: http.Server;
  let origin: string;
  let requests: string[];
  let robotsBody: string;
  let robotsStatus: number;
  let robotsHeaders: http.OutgoingHttpHeaders;

  beforeEach(async () => {
    requests = [];
    robotsBody = '';
    robotsStatus = 200;
    robotsHeaders = {};
    server = http.createServer((request, response) => {
      requests.push(request.url ?? '');
      if (request.url === '/robots.txt') {
        response.writeHead(robotsStatus, robotsHeaders);
        response.end(robotsBody);
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<html></html>');
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  function createClient(
    overrides: Partial<{
      cacheTtlMs: number;
      maxBytes: number;
      redirectLimit: number;
      timeoutMs: number;
    }> = {},
  ) {
    return new DefaultRobotsClient({
      userAgent: 'AgencyOS/1.0',
      cacheTtlMs: overrides.cacheTtlMs ?? 86400000,
      maxBytes: overrides.maxBytes ?? 512000,
      redirectLimit: overrides.redirectLimit ?? 5,
      timeoutMs: overrides.timeoutMs ?? 10000,
    });
  }

  it('bloqueia a regra disallow mais específica', async () => {
    const fixturePath = path.join(__dirname, '../../fixtures/compliance/robots.txt');
    robotsBody = fs.readFileSync(fixturePath, 'utf8');
    const client = createClient();

    const blocked = await client.isAllowed(new URL(`${origin}/private/conta`));
    const allowed = await client.isAllowed(new URL(`${origin}/private/ajuda/faq`));

    expect(blocked).toMatchObject({ allowed: false, rule: '/private', reason: 'disallow' });
    expect(allowed).toMatchObject({ allowed: true, rule: '/private/ajuda', reason: 'allow' });
  });

  it('interpreta wildcard e fim de linha em regras', async () => {
    robotsBody = 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /temporario/*\n';
    const client = createClient();

    await expect(client.isAllowed(new URL(`${origin}/docs/manual.pdf`))).resolves.toMatchObject({
      allowed: false,
      rule: '/*.pdf$',
    });
    await expect(client.isAllowed(new URL(`${origin}/temporario/arq.txt`))).resolves.toMatchObject({
      allowed: false,
      rule: '/temporario/*',
    });
  });

  it('normaliza caracteres UTF-8 e octetos não reservados antes de comparar regras', async () => {
    robotsBody = 'User-agent: *\nDisallow: /%70rivate/\nDisallow: /café\nDisallow: /reserved%2F\n';
    const client = createClient();

    await expect(client.isAllowed(new URL(`${origin}/private/public`))).resolves.toMatchObject({
      allowed: false,
      rule: '/%70rivate/',
    });
    await expect(client.isAllowed(new URL(`${origin}/caf%C3%A9`))).resolves.toMatchObject({
      allowed: false,
      rule: '/café',
    });
    await expect(client.isAllowed(new URL(`${origin}/reserved/`))).resolves.toMatchObject({
      allowed: true,
      reason: 'allow',
    });
  });

  it('prefere Allow no empate de especificidade', async () => {
    robotsBody = 'User-agent: *\nDisallow: /mesma\nAllow: /mesma\n';
    const client = createClient();

    await expect(client.isAllowed(new URL(`${origin}/mesma`))).resolves.toMatchObject({
      allowed: true,
      rule: '/mesma',
      reason: 'allow',
    });
  });

  it('libera respostas 4xx como fallback', async () => {
    const fixtures = readResponseFixtures();
    robotsStatus = fixtures.robots404.status;
    robotsBody = fixtures.robots404.body;
    const client = createClient();

    await expect(client.isAllowed(new URL(`${origin}/qualquer`))).resolves.toEqual({
      allowed: true,
      rule: null,
      reason: 'fallback',
    });
  });

  it('bloqueia respostas 5xx', async () => {
    const fixtures = readResponseFixtures();
    robotsStatus = fixtures.robots500.status;
    robotsBody = fixtures.robots500.body;
    const client = createClient();

    await expect(client.isAllowed(new URL(`${origin}/qualquer`))).resolves.toEqual({
      allowed: false,
      rule: null,
      reason: '5xx',
    });
  });

  it('bloqueia robots.txt maior que o limite de bytes', async () => {
    const fixturePath = path.join(__dirname, '../../fixtures/compliance/robots-oversized.txt');
    robotsBody = fs.readFileSync(fixturePath, 'utf8');
    const client = createClient({ maxBytes: 512000 });

    await expect(client.isAllowed(new URL(`${origin}/qualquer`))).resolves.toEqual({
      allowed: false,
      rule: null,
      reason: 'blocked-robots',
    });
  });

  it('cancela o fluxo quando o limite de bytes é excedido', async () => {
    let cancelled = false;
    const response = new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new Uint8Array(8));
        },
        cancel() {
          cancelled = true;
        },
      }),
    );
    const client = new DefaultRobotsClient(
      { userAgent: 'AgencyOS/1.0', maxBytes: 10 },
      async () => response,
    );

    await expect(client.isAllowed(new URL(`${origin}/qualquer`))).resolves.toMatchObject({
      allowed: false,
      reason: 'blocked-robots',
    });
    expect(cancelled).toBe(true);
  });

  it('aborta o fetch quando o prazo máximo é excedido', async () => {
    const signals: AbortSignal[] = [];
    const fetchImpl = async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      if (init?.signal) {
        signals.push(init.signal);
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
      return new Response('User-agent: *\n');
    };
    const client = new DefaultRobotsClient(
      { userAgent: 'AgencyOS/1.0', timeoutMs: 10 },
      fetchImpl,
    );

    await expect(client.isAllowed(new URL(`${origin}/qualquer`))).resolves.toMatchObject({
      allowed: false,
      reason: 'unreachable',
    });
    expect(signals[0]?.aborted).toBe(true);
  });

  it('limita fetch e leitura do corpo ao mesmo prazo', async () => {
    let cancelled = false;
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('User-agent: *\n'));
        },
        cancel() {
          cancelled = true;
        },
      }),
    );
    const fetchImpl = async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return response;
    };
    const client = new DefaultRobotsClient(
      { userAgent: 'AgencyOS/1.0', timeoutMs: 30 },
      fetchImpl,
    );

    await expect(client.isAllowed(new URL(`${origin}/qualquer`))).resolves.toEqual({
      allowed: false,
      rule: null,
      reason: 'unreachable',
    });
    expect(cancelled).toBe(true);
  });

  it('compartilha uma busca simultânea por robots.txt na mesma origem', async () => {
    const client = createClient();

    await Promise.all([
      client.isAllowed(new URL(`${origin}/primeiro`)),
      client.isAllowed(new URL(`${origin}/segundo`)),
      client.isAllowed(new URL(`${origin}/terceiro`)),
    ]);

    expect(requests.filter((path) => path === '/robots.txt')).toHaveLength(1);
  });

  it('segue redirecionamentos até o limite', async () => {
    server.close();
    const redirected = http.createServer((request, response) => {
      if (request.url === '/robots.txt') {
        response.writeHead(302, { location: '/redirected-robots.txt' });
        response.end();
        return;
      }
      if (request.url === '/redirected-robots.txt') {
        response.writeHead(200, { 'content-type': 'text/plain' });
        response.end('User-agent: *\nDisallow: /secret\n');
        return;
      }
      response.writeHead(404);
      response.end();
    });
    await new Promise<void>((resolve) => redirected.listen(0, '127.0.0.1', resolve));
    server = redirected;
    const address = redirected.address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
    const client = createClient();

    await expect(client.isAllowed(new URL(`${origin}/secret`))).resolves.toMatchObject({
      allowed: false,
      reason: 'disallow',
    });
  });

  it('mantém cache por origem até o TTL expirar', async () => {
    robotsBody = 'User-agent: *\nDisallow: /private\n';
    const client = createClient({ cacheTtlMs: 50 });

    await client.isAllowed(new URL(`${origin}/private`));
    await client.isAllowed(new URL(`${origin}/private/outro`));

    expect(requests.filter((path) => path === '/robots.txt')).toHaveLength(1);
  });

  it('usa regra no-agent quando o user-agent não possui grupo aplicável', async () => {
    robotsBody = 'User-agent: Googlebot\nDisallow: /\n';
    const client = createClient();

    await expect(client.isAllowed(new URL(`${origin}/qualquer`))).resolves.toEqual({
      allowed: true,
      rule: null,
      reason: 'no-agent',
    });
  });

  it('limpa o cache quando solicitado', async () => {
    robotsBody = 'User-agent: *\nDisallow: /private\n';
    const client = createClient();

    await client.isAllowed(new URL(`${origin}/private`));
    client.clearCache();
    await client.isAllowed(new URL(`${origin}/private`));

    expect(requests.filter((path) => path === '/robots.txt')).toHaveLength(2);
  });
});
