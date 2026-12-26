import { Page } from 'playwright';
import type { RequestPolicy } from './compliance/request-policy';

export class NavigationBlockedError extends Error {
  readonly complianceBlocked = true;
  constructor(reason: string) {
    super(`Navegação bloqueada pela política de compliance: ${reason}`);
  }
}

export class HttpResponseBlockedError extends Error {
  readonly complianceBlocked = true;
  constructor(readonly status: number) {
    super(`Navegação bloqueada: resposta HTTP ${status}`);
  }
}

export async function loadPage(
  page: Page,
  url: string,
  beforeNavigationDelay?: () => Promise<number>,
  requestPolicy?: RequestPolicy,
): Promise<void> {
  if (requestPolicy !== undefined) {
    const decision = await requestPolicy.evaluateRequest(new URL(url));
    if (!decision.allowed) {
      throw new NavigationBlockedError(decision.reason);
    }
  }

  if (beforeNavigationDelay !== undefined) {
    await beforeNavigationDelay();
  }

  const response = await page.goto(url, {
    waitUntil: 'commit',
    timeout: 30000,
  });

  const status = response && typeof response.status === 'function'
    ? response.status()
    : null;
  if (status === 403 || status === 429) {
    throw new HttpResponseBlockedError(status);
  }

  await page.waitForLoadState('networkidle', { timeout: 30000 });
}
