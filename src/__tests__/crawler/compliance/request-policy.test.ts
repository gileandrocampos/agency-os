import { describe, it, expect, vi } from 'vitest';
import { ComplianceRequestPolicy } from '../../../crawler/compliance/request-policy';
import type { ComplianceConfig } from '../../../config';
import type { RobotsClient } from '../../../crawler/compliance/robots-client';

function makeCompliance(overrides: Partial<ComplianceConfig> = {}): ComplianceConfig {
  return {
    userAgent: 'AgencyOS/1.0',
    contactUrl: 'https://github.com/gileandrocampos/agency-os',
    robots: {
      enabled: true,
      cacheTtlMs: 86400000,
      maxBytes: 512000,
      redirectLimit: 5,
    },
    crawlDelayMs: 1000,
    maxPages: 20,
    maxScrollSteps: 20,
    maxScrollTimeMs: 30000,
    blockTrackers: true,
    captcha: { manualResolve: true, maxConcurrency: 1 },
    domainExceptions: [],
    ...overrides,
  };
}

describe('ComplianceRequestPolicy', () => {
  it('bloqueia tracker analytics externo', async () => {
    const robotsClient: RobotsClient = {
      isAllowed: vi.fn().mockResolvedValue({ allowed: true, rule: null, reason: 'allow' }),
      clearCache: vi.fn(),
    };
    const policy = new ComplianceRequestPolicy(
      'https://example.com',
      makeCompliance(),
      robotsClient,
    );

    const decision = await policy.evaluateRequest(new URL('https://www.google-analytics.com/collect'));

    expect(decision).toMatchObject({ allowed: false, reason: 'tracker' });
  });

  it('permite recurso externo não tracker segundo robots', async () => {
    const robotsClient: RobotsClient = {
      isAllowed: vi.fn().mockResolvedValue({ allowed: true, rule: null, reason: 'allow' }),
      clearCache: vi.fn(),
    };
    const policy = new ComplianceRequestPolicy(
      'https://example.com',
      makeCompliance(),
      robotsClient,
    );

    const decision = await policy.evaluateRequest(new URL('https://cdn.example.net/app.css'));

    expect(decision.allowed).toBe(true);
    expect(robotsClient.isAllowed).toHaveBeenCalledOnce();
  });

  it('permite domínio com exceção configurada', async () => {
    const robotsClient: RobotsClient = {
      isAllowed: vi.fn().mockResolvedValue({ allowed: false, rule: '/', reason: 'disallow' }),
      clearCache: vi.fn(),
    };
    const policy = new ComplianceRequestPolicy(
      'https://example.com',
      makeCompliance({
        domainExceptions: [{ domain: 'partner.example', reason: 'conteúdo autorizado' }],
      }),
      robotsClient,
    );

    const decision = await policy.evaluateRequest(new URL('https://partner.example/recurso'));

    expect(decision).toEqual({ allowed: true, reason: 'allowed' });
    expect(robotsClient.isAllowed).not.toHaveBeenCalled();
  });

  it('bloqueia recurso quando robots disallow', async () => {
    const robotsClient: RobotsClient = {
      isAllowed: vi.fn().mockResolvedValue({ allowed: false, rule: '/private', reason: 'disallow' }),
      clearCache: vi.fn(),
    };
    const policy = new ComplianceRequestPolicy(
      'https://example.com',
      makeCompliance(),
      robotsClient,
    );

    const decision = await policy.evaluateRequest(new URL('https://example.com/private/recurso'));

    expect(decision).toMatchObject({ allowed: false, reason: 'robots' });
  });
});
