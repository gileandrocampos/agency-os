import { Page } from 'playwright';
import type { RequestPolicy } from './compliance/request-policy';

export class NavigationBlockedError extends Error {
  constructor(reason: string) {
    super(`Navegação bloqueada pela política de compliance: ${reason}`);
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

  await page.goto(url, {
    waitUntil: 'networkidle',
    timeout: 30000,
  });
}
