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

export class DefaultRobotsClient implements RobotsClient {
  private readonly userAgent: string;
  private readonly cacheTtlMs: number;
  private readonly maxBytes: number;
  private readonly redirectLimit: number;
  private readonly fetchImpl: FetchImplementation;
  private readonly cache = new Map<string, RobotsCacheEntry>();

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

    const loaded = await this.loadRobotsDocument(origin);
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
  ): Promise<{ document: string | null; failure: RobotsResult | null }> {
    let current = new URL('/robots.txt', origin);

    for (let redirectCount = 0; redirectCount <= this.redirectLimit; redirectCount += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(current, {
          headers: { 'User-Agent': this.userAgent },
          redirect: 'manual',
        });
      } catch {
        return {
          document: null,
          failure: { allowed: false, rule: null, reason: 'unreachable' },
        };
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            document: null,
            failure: { allowed: false, rule: null, reason: 'blocked-robots' },
          };
        }
        if (redirectCount === this.redirectLimit) {
          return {
            document: null,
            failure: { allowed: false, rule: null, reason: 'blocked-robots' },
          };
        }
        try {
          current = new URL(location, current);
        } catch {
          return {
            document: null,
            failure: { allowed: false, rule: null, reason: 'blocked-robots' },
          };
        }
        continue;
      }

      if (response.status >= 500) {
        return {
          document: null,
          failure: { allowed: false, rule: null, reason: '5xx' },
        };
      }

      if (response.status >= 400) {
        return {
          document: null,
          failure: { allowed: true, rule: null, reason: 'fallback' },
        };
      }

      const contentLength = response.headers.get('content-length');
      if (contentLength !== null && Number(contentLength) > this.maxBytes) {
        return {
          document: null,
          failure: { allowed: false, rule: null, reason: 'blocked-robots' },
        };
      }

      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await response.arrayBuffer());
      } catch {
        return {
          document: null,
          failure: { allowed: false, rule: null, reason: 'unreachable' },
        };
      }
      if (bytes.byteLength > this.maxBytes) {
        return {
          document: null,
          failure: { allowed: false, rule: null, reason: 'blocked-robots' },
        };
      }

      return { document: new TextDecoder().decode(bytes), failure: null };
    }

    return {
      document: null,
      failure: { allowed: false, rule: null, reason: 'blocked-robots' },
    };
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
    const target = `${url.pathname}${url.search}`;
    let selected: { type: 'allow' | 'disallow'; pattern: string } | null = null;
    let selectedSpecificity = -1;

    for (const directive of directives) {
      if (!matchesPattern(target, directive.pattern)) {
        continue;
      }
      const specificity = patternSpecificity(directive.pattern);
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

function matchesPattern(target: string, pattern: string): boolean {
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
  return pattern.replace(/\*/g, '').replace(/\$$/, '').length;
}

function escapeRegex(character: string): string {
  return /[.*+?^${}()|[\]\\]/.test(character) ? `\\${character}` : character;
}
