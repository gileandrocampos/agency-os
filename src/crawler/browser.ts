import { chromium } from 'patchright';
import type { Page } from 'playwright';
import { BrowserFingerprintProfile, selectSessionFingerprint } from './anti-bot/fingerprint-rotator';

export interface BrowserSession {
  page: Page;
  close: () => Promise<void>;
}

export interface BrowserSessionConfig {
  headless: boolean;
  slowMoMs: number;
  antiBot: {
    enabled: boolean;
    rotateFingerprint: boolean;
    fingerprints: BrowserFingerprintProfile[];
  };
}

const DEFAULT_BROWSER_CONFIG: BrowserSessionConfig = {
  headless: false,
  slowMoMs: 500,
  antiBot: {
    enabled: true,
    rotateFingerprint: true,
    fingerprints: [],
  },
};

export async function createBrowserSession(config: BrowserSessionConfig = DEFAULT_BROWSER_CONFIG): Promise<BrowserSession> {
  const browser = await chromium.launch({
    headless: config.headless,
    slowMo: config.slowMoMs,
  });

  try {
    const contextOptions = buildContextOptions(config);
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();
    assertBrowserPageContract(page);

    return {
      page,
      close: async () => {
        try {
          await context.close();
        } finally {
          await browser.close();
        }
      },
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

function assertBrowserPageContract(page: unknown): asserts page is Page {
  if (typeof page !== 'object' || page === null) {
    throw new Error('Sessão inválida: página do browser não foi criada corretamente');
  }

  const candidate = page as Record<string, unknown>;
  const requiredMethods = [
    'goto',
    'title',
    'url',
    'content',
    'evaluate',
    'locator',
    'waitForLoadState',
    'setViewportSize',
    'screenshot',
  ] as const;

  const hasAllMethods = requiredMethods.every((methodName) => typeof candidate[methodName] === 'function');

  if (!hasAllMethods) {
    throw new Error('Sessão inválida: contrato da página não é compatível com o crawler');
  }
}

function buildContextOptions(config: BrowserSessionConfig): Record<string, unknown> {
  const fingerprint = selectSessionFingerprint({
    enabled: config.antiBot.enabled,
    rotate: config.antiBot.rotateFingerprint,
    profiles: config.antiBot.fingerprints,
  });

  if (fingerprint === null) {
    return {};
  }

  return {
    userAgent: fingerprint.userAgent,
    locale: fingerprint.locale,
    viewport: fingerprint.viewport,
    isMobile: fingerprint.isMobile,
    hasTouch: fingerprint.hasTouch,
    deviceScaleFactor: fingerprint.deviceScaleFactor,
    extraHTTPHeaders: fingerprint.extraHeaders,
  };
}

export interface BrowserRuntime {
  runInIsolatedContext<T>(task: (page: Page) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function createBrowserRuntime(
  config: BrowserSessionConfig = DEFAULT_BROWSER_CONFIG,
): Promise<BrowserRuntime> {
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let browserPromise: Promise<Awaited<ReturnType<typeof chromium.launch>>> | null = null;

  async function ensureBrowser(): Promise<Awaited<ReturnType<typeof chromium.launch>>> {
    if (browser !== null && isBrowserConnected(browser)) {
      return browser;
    }
    if (browserPromise !== null) return browserPromise;

    const previousBrowser = browser;
    browser = null;
    const launchPromise = (async () => {
      if (previousBrowser !== null) {
        await closeBrowserSafely(previousBrowser);
      }
      const launchedBrowser = await chromium.launch({
        headless: config.headless,
        slowMo: config.slowMoMs,
      });
      browser = launchedBrowser;
      return launchedBrowser;
    })();
    browserPromise = launchPromise;

    try {
      return await launchPromise;
    } finally {
      if (browserPromise === launchPromise) {
        browserPromise = null;
      }
    }
  }

  async function runInIsolatedContext<T>(task: (page: Page) => Promise<T>): Promise<T> {
    const activeBrowser = await ensureBrowser();
    let context: Awaited<ReturnType<typeof activeBrowser.newContext>> | null = null;

    try {
      context = await activeBrowser.newContext(buildContextOptions(config));
      const page = await context.newPage();
      assertBrowserPageContract(page);
      return await task(page);
    } catch (error) {
      if (browser === activeBrowser && !isBrowserConnected(activeBrowser)) {
        browser = null;
      }
      throw error;
    } finally {
      if (context !== null) {
        await context.close();
      }
    }
  }

  async function close(): Promise<void> {
    let activeBrowser = browser;
    if (browserPromise !== null) {
      try {
        activeBrowser = await browserPromise;
      } catch {
        activeBrowser = browser;
      }
    }
    if (activeBrowser !== null && browser === activeBrowser) {
      browser = null;
      await closeBrowserSafely(activeBrowser);
    }
  }

  return { runInIsolatedContext, close };
}

function isBrowserConnected(browser: Awaited<ReturnType<typeof chromium.launch>>): boolean {
  const candidate = browser as unknown as { isConnected?: () => boolean };
  return candidate.isConnected === undefined || candidate.isConnected();
}

async function closeBrowserSafely(browser: Awaited<ReturnType<typeof chromium.launch>>): Promise<void> {
  try {
    await browser.close();
  } catch {
    // Browser already disconnected: no retry should block runtime cleanup.
  }
}
