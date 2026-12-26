import type { ComplianceConfig } from '../../config';
import type { RobotsClient, RobotsResult } from './robots-client';

export interface RequestPolicyDecision {
  allowed: boolean;
  reason: 'allowed' | 'tracker' | 'robots';
  robots?: RobotsResult;
}

export interface RequestPolicy {
  evaluateRequest(url: URL): Promise<RequestPolicyDecision>;
}

const TRACKER_DOMAINS = [
  'google-analytics.com',
  'googletagmanager.com',
  'doubleclick.net',
  'facebook.net',
  'facebook.com',
  'hotjar.com',
  'segment.io',
  'segment.com',
  'mixpanel.com',
];

export class ComplianceRequestPolicy implements RequestPolicy {
  constructor(
    private readonly origin: string,
    private readonly compliance: ComplianceConfig,
    private readonly robotsClient: RobotsClient,
  ) {}

  async evaluateRequest(url: URL): Promise<RequestPolicyDecision> {
    const exception = this.compliance.domainExceptions.find((item) =>
      sameDomain(url.hostname, item.domain),
    );
    if (exception) {
      return { allowed: true, reason: 'allowed' };
    }

    if (this.isExternalTracker(url)) {
      return { allowed: false, reason: 'tracker' };
    }

    const robots = await this.robotsClient.isAllowed(url);
    if (!robots.allowed) {
      return { allowed: false, reason: 'robots', robots };
    }
    return { allowed: true, reason: 'allowed', robots };
  }

  private isExternalTracker(url: URL): boolean {
    if (!this.compliance.blockTrackers) {
      return false;
    }
    if (sameOrigin(url.origin, this.origin)) {
      return false;
    }
    return TRACKER_DOMAINS.some((domain) => sameDomain(url.hostname, domain));
  }
}

function sameDomain(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const candidate = domain.toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
  return host === candidate || host.endsWith(`.${candidate}`);
}

function sameOrigin(origin: string, targetOrigin: string): boolean {
  return origin === targetOrigin;
}
