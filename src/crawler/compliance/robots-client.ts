import type { ComplianceConfig } from '../../config';

export type RobotsReason =
  | 'allow'
  | 'disallow'
  | 'no-agent'
  | 'fallback'
  | '5xx'
  | 'unreachable'
  | 'blocked-robots';

export interface RobotsResult {
  allowed: boolean;
  rule: string | null;
  reason: RobotsReason;
}

export interface RobotsClient {
  isAllowed(url: URL): Promise<RobotsResult>;
  clearCache(): void;
}

export interface RobotsClientOptions {
  userAgent: string;
  cacheTtlMs?: number;
  maxBytes?: number;
  redirectLimit?: number;
  timeoutMs?: number;
}

interface RobotsCacheEntry {
  expiresAt: number;
  document: string | null;
  failure: RobotsResult | null;
}

interface RobotsDirective {
  type: 'allow' | 'disallow';
  pattern: string;
}

interface RobotsGroup {
  agents: string[];
  directives: RobotsDirective[];
}

type FetchImplementation = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
type LoadedRobotsDocument = { document: string | null; failure: RobotsResult | null };
type RobotsBodyResult =
  | { kind: 'document'; document: string }
  | { kind: 'too-large' }
  | { kind: 'unreachable' };
type RobotsFetchStep = { nextUrl: URL } | { loaded: LoadedRobotsDocument };

const DEFAULT_ROBOTS_TIMEOUT_MS = 10000;

export class DefaultRobotsClient implements RobotsClient {
  private readonly userAgent: string;
  private readonly cacheTtlMs: number;
  private readonly maxBytes: number;
  private readonly redirectLimit: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchImplementation;
  private readonly cache = new Map<string, RobotsCacheEntry>();
  private readonly inFlight = new Map<string, Promise<LoadedRobotsDocument>>();

  constructor(
    options: ComplianceConfig | RobotsClientOptions,
    fetchImpl: FetchImplementation = globalThis.fetch,
  ) {
    const compliance = 'robots' in options ? options : null;
    this.userAgent = options.userAgent;
    this.cacheTtlMs = compliance?.robots.cacheTtlMs ?? (options as RobotsClientOptions).cacheTtlMs ?? 86400000;
    this.maxBytes = compliance?.robots.maxBytes ?? (options as RobotsClientOptions).maxBytes ?? 512000;
    this.redirectLimit =
      compliance?.robots.redirectLimit ?? (options as RobotsClientOptions).redirectLimit ?? 5;
    this.timeoutMs = (options as RobotsClientOptions).timeoutMs ?? DEFAULT_ROBOTS_TIMEOUT_MS;
    this.fetchImpl = fetchImpl;
  }

  async isAllowed(url: URL): Promise<RobotsResult> {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { allowed: false, rule: null, reason: 'blocked-robots' };
    }

    const origin = url.origin;
    const entry = this.cache.get(origin);
    if (entry && entry.expiresAt > Date.now()) {
      return this.evaluateDocument(entry.document, entry.failure, url);
    }
    if (entry) {
      this.cache.delete(origin);
    }

    const loaded = await this.getOrLoadRobotsDocument(origin);
    if (this.cacheTtlMs > 0) {
      this.cache.set(origin, {
        expiresAt: Date.now() + this.cacheTtlMs,
        document: loaded.document,
        failure: loaded.failure,
      });
    }

    return this.evaluateDocument(loaded.document, loaded.failure, url);
  }

  clearCache(): void {
    this.cache.clear();
  }

  private async loadRobotsDocument(
    origin: string,
  ): Promise<LoadedRobotsDocument> {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(new Error('Robots request deadline exceeded'));
      }, this.timeoutMs);
    });

    try {
      return await Promise.race([this.fetchRobotsDocument(origin, controller.signal), deadline]);
    } catch {
      return { document: null, failure: { allowed: false, rule: null, reason: 'unreachable' } };
    } finally {
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
    }
  }

  private async getOrLoadRobotsDocument(origin: string): Promise<LoadedRobotsDocument> {
    const existing = this.inFlight.get(origin);
    if (existing) {
      return existing;
    }

    const loading = this.loadRobotsDocument(origin);
    this.inFlight.set(origin, loading);
    try {
      return await loading;
    } finally {
      if (this.inFlight.get(origin) === loading) {
        this.inFlight.delete(origin);
      }
    }
  }

  private async fetchRobotsDocument(
    origin: string,
    signal: AbortSignal,
  ): Promise<LoadedRobotsDocument> {
    let current = new URL('/robots.txt', origin);

    for (let redirectCount = 0; redirectCount <= this.redirectLimit; redirectCount += 1) {
      const step = await this.fetchRobotsResponse(current, signal);
      if ('loaded' in step) {
        return step.loaded;
      }
      if (redirectCount === this.redirectLimit) {
        break;
      }
      current = step.nextUrl;
    }

    return this.blockedRobotsResult();
  }

  private async fetchRobotsResponse(
    current: URL,
    signal: AbortSignal,
  ): Promise<RobotsFetchStep> {
    let response: Response;
    try {
      response = await this.fetchImpl(current, {
        headers: { 'User-Agent': this.userAgent },
        redirect: 'manual',
        signal,
      });
    } catch {
      return { loaded: this.failureResult('unreachable') };
    }

    const redirect = this.getRedirect(response, current);
    if (redirect === null) {
      return { loaded: this.blockedRobotsResult() };
    }
    if (redirect) {
      return { nextUrl: redirect };
    }
    return { loaded: await this.readRobotsBody(response, signal) };
  }

  private getRedirect(response: Response, current: URL): URL | null | undefined {
    if (response.status < 300 || response.status >= 400) {
      return undefined;
    }
    cancelResponseBody(response);
    const location = response.headers.get('location');
    if (!location) {
      return null;
    }
    try {
      return new URL(location, current);
    } catch {
      return null;
    }
  }

  private async readRobotsBody(
    response: Response,
    signal: AbortSignal,
  ): Promise<LoadedRobotsDocument> {
    if (response.status >= 500) {
      cancelResponseBody(response);
      return this.failureResult('5xx');
    }
    if (response.status >= 400) {
      cancelResponseBody(response);
      return { document: null, failure: { allowed: true, rule: null, reason: 'fallback' } };
    }
    if (this.isContentTooLarge(response)) {
      cancelResponseBody(response);
      return this.blockedRobotsResult();
    }

    const body = await readResponseBody(response, this.maxBytes, signal);
    if (body.kind === 'unreachable') {
      return this.failureResult('unreachable');
    }
    if (body.kind === 'too-large') {
      return this.blockedRobotsResult();
    }
    return { document: body.document, failure: null };
  }

  private isContentTooLarge(response: Response): boolean {
    const contentLength = response.headers.get('content-length');
    return contentLength !== null && Number(contentLength) > this.maxBytes;
  }

  private failureResult(reason: 'unreachable' | '5xx'): LoadedRobotsDocument {
    return { document: null, failure: { allowed: false, rule: null, reason } };
  }

  private blockedRobotsResult(): LoadedRobotsDocument {
    return { document: null, failure: { allowed: false, rule: null, reason: 'blocked-robots' } };
  }

  private evaluateDocument(
    document: string | null,
    failure: RobotsResult | null,
    url: URL,
  ): RobotsResult {
    if (failure) {
      return failure;
    }
    if (document === null) {
      return { allowed: true, rule: null, reason: 'fallback' };
    }

    const groups = parseRobotsGroups(document);
    const applicable = findApplicableGroups(groups, this.userAgent);
    if (applicable.length === 0) {
      return { allowed: true, rule: null, reason: 'no-agent' };
    }

    const directives = applicable.flatMap((group) => group.directives);
    const target = normalizeRobotsPath(`${url.pathname}${url.search}`);
    let selected: { type: 'allow' | 'disallow'; pattern: string } | null = null;
    let selectedSpecificity = -1;

    for (const directive of directives) {
      const pattern = normalizeRobotsPath(directive.pattern);
      if (!matchesNormalizedPattern(target, pattern)) {
        continue;
      }
      const specificity = patternSpecificity(pattern);
      if (
        specificity > selectedSpecificity ||
        (specificity === selectedSpecificity && directive.type === 'allow')
      ) {
        selected = directive;
        selectedSpecificity = specificity;
      }
    }

    if (!selected) {
      return { allowed: true, rule: null, reason: 'allow' };
    }
    if (selected.type === 'disallow') {
      return { allowed: false, rule: selected.pattern, reason: 'disallow' };
    }
    return { allowed: true, rule: selected.pattern, reason: 'allow' };
  }
}

export const RobotsClient = DefaultRobotsClient;

function parseRobotsGroups(document: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;

  for (const rawLine of document.split(/\r?\n/)) {
    const commentRemoved = rawLine.split('#', 1)[0]?.trim();
    if (!commentRemoved) {
      continue;
    }
    const separator = commentRemoved.indexOf(':');
    if (separator < 0) {
      continue;
    }
    const field = commentRemoved.slice(0, separator).trim().toLowerCase();
    const value = commentRemoved.slice(separator + 1).trim();

    if (field === 'user-agent') {
      if (current && current.directives.length > 0) {
        groups.push(current);
        current = null;
      }
      if (!current) {
        current = { agents: [], directives: [] };
      }
      if (value) {
        current.agents.push(value.toLowerCase());
      }
      continue;
    }
    if ((field === 'allow' || field === 'disallow') && current) {
      current.directives.push({ type: field, pattern: value });
    }
  }
  if (current) {
    groups.push(current);
  }
  return groups;
}

function findApplicableGroups(groups: RobotsGroup[], userAgent: string): RobotsGroup[] {
  const ua = userAgent.toLowerCase();
  const specific = groups.filter((group) =>
    group.agents.some((agent) => agent !== '*' && matchesAgent(ua, agent)),
  );
  if (specific.length > 0) {
    return specific;
  }
  return groups.filter((group) => group.agents.some((agent) => agent === '*'));
}

function matchesAgent(userAgent: string, agent: string): boolean {
  return userAgent === agent || userAgent.startsWith(`${agent}/`) || userAgent.includes(` ${agent}/`);
}

function matchesNormalizedPattern(target: string, pattern: string): boolean {
  if (pattern === '') {
    return false;
  }
  const hasEndAnchor = pattern.endsWith('$');
  const source = hasEndAnchor ? pattern.slice(0, -1) : pattern;
  let regex = '';
  for (const character of source) {
    regex += character === '*' ? '.*' : escapeRegex(character);
  }
  return new RegExp(`^${regex}${hasEndAnchor ? '$' : ''}`).test(target);
}

function patternSpecificity(pattern: string): number {
  const normalized = normalizeRobotsPath(pattern).replace(/\*/g, '').replace(/\$$/, '');
  let specificity = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    if (normalized[index] === '%' && /^[\da-f]{2}$/i.test(normalized.slice(index + 1, index + 3))) {
      index += 2;
    }
    specificity += 1;
  }
  return specificity;
}

function normalizeRobotsPath(value: string): string {
  let normalized = '';
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? '';
    if (character === '%' && /^[\da-f]{2}$/i.test(value.slice(index + 1, index + 3))) {
      const encoded = value.slice(index + 1, index + 3).toUpperCase();
      const decoded = String.fromCharCode(Number.parseInt(encoded, 16));
      normalized += /^[A-Za-z0-9\-._~]$/.test(decoded) ? decoded : `%${encoded}`;
      index += 2;
    } else {
      const codePoint = value.codePointAt(index) ?? 0;
      const codePointString = String.fromCodePoint(codePoint);
      normalized += codePoint > 0x7f ? encodeURIComponent(codePointString) : character;
      index += codePointString.length - 1;
    }
  }
  return normalized;
}

async function readResponseBody(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<RobotsBodyResult> {
  const reader = response.body?.getReader();
  if (!reader) {
    return { kind: 'document', document: '' };
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancelOnAbort = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancelOnAbort, { once: true });
  if (signal.aborted) {
    cancelOnAbort();
  }
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        return { kind: 'document', document: decodeChunks(chunks, size) };
      }
      size += value.byteLength;
      if (size > maxBytes) {
        cancelOnAbort();
        return { kind: 'too-large' };
      }
      chunks.push(value);
    }
  } catch {
    return { kind: 'unreachable' };
  } finally {
    signal.removeEventListener('abort', cancelOnAbort);
    reader.releaseLock();
  }
}

function cancelResponseBody(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

function decodeChunks(chunks: Uint8Array[], size: number): string {
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function escapeRegex(character: string): string {
  return /[.*+?^${}()|[\]\\]/.test(character) ? `\\${character}` : character;
}
