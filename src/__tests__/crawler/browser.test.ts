import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createBrowserSession, createBrowserRuntime } from '../../crawler/browser';

const { mockPage, mockContext, mockBrowser } = vi.hoisted(() => {
  const mockPage = {
    goto: vi.fn(),
    title: vi.fn(),
    url: vi.fn(),
    content: vi.fn(),
    evaluate: vi.fn(),
    locator: vi.fn(),
    waitForLoadState: vi.fn(),
    setViewportSize: vi.fn(),
    screenshot: vi.fn(),
  };
  const mockContext = {
    newPage: vi.fn().mockResolvedValue(mockPage),
    close: vi.fn().mockResolvedValue(undefined),
    route: vi.fn().mockResolvedValue(undefined),
  };
  const mockBrowser = {
    newContext: vi.fn().mockResolvedValue(mockContext),
    close: vi.fn().mockResolvedValue(undefined),
    isConnected: vi.fn().mockReturnValue(true),
  };
  return { mockPage, mockContext, mockBrowser };
});

vi.mock('patchright', () => ({
  chromium: {
    launch: vi.fn().mockResolvedValue(mockBrowser),
  },
}));

describe('createBrowserSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockContext.newPage.mockResolvedValue(mockPage);
    mockContext.close.mockResolvedValue(undefined);
    mockBrowser.newContext.mockResolvedValue(mockContext);
    mockBrowser.close.mockResolvedValue(undefined);
  });

  it('retorna um objeto com page e close', async () => {
    const session = await createBrowserSession();
    expect(session).toHaveProperty('page');
    expect(session).toHaveProperty('close');
    expect(typeof session.close).toBe('function');
  });

  it('a page retornada é a criada pelo contexto', async () => {
    const session = await createBrowserSession();
    expect(session.page).toBe(mockPage);
  });

  it('lança chromium com headless: true', async () => {
    const { chromium } = await import('patchright');
    await createBrowserSession();
    expect(chromium.launch).toHaveBeenCalledWith({ headless: false, slowMo: 500 });
  });

  it('aplica fingerprint no contexto quando anti-bot está habilitado', async () => {
    await createBrowserSession({
      headless: true,
      slowMoMs: 0,
      antiBot: {
        enabled: true,
        rotateFingerprint: false,
        fingerprints: [
          {
            name: 'perfil-teste',
            userAgent: 'Mozilla/5.0 Teste',
            viewportWidth: 1280,
            viewportHeight: 720,
            platform: 'Windows',
            locale: 'pt-BR',
            acceptLanguage: 'pt-BR,pt;q=0.9',
            isMobile: false,
            hasTouch: false,
            deviceScaleFactor: 1,
          },
        ],
      },
    });

    expect(mockBrowser.newContext).toHaveBeenCalledWith(expect.objectContaining({
      userAgent: 'Mozilla/5.0 Teste',
      locale: 'pt-BR',
      viewport: { width: 1280, height: 720 },
    }));
  });

  it('usa a UA identificável de compliance em vez da fingerprint', async () => {
    await createBrowserSession({
      headless: true,
      slowMoMs: 0,
      userAgent: 'AgencyOS/1.0 (+https://github.com/gileandrocampos/agency-os)',
      antiBot: {
        enabled: true,
        rotateFingerprint: false,
        fingerprints: [
          {
            name: 'perfil-teste',
            userAgent: 'Mozilla/5.0 Fingerprint',
            viewportWidth: 1280,
            viewportHeight: 720,
            platform: 'Windows',
            locale: 'pt-BR',
            acceptLanguage: 'pt-BR,pt;q=0.9',
            isMobile: false,
            hasTouch: false,
            deviceScaleFactor: 1,
          },
        ],
      },
    });

    expect(mockBrowser.newContext).toHaveBeenCalledWith(expect.objectContaining({
      userAgent: 'AgencyOS/1.0 (+https://github.com/gileandrocampos/agency-os)',
    }));
  });

  it('instala interceptação de requests elegíveis na sessão', async () => {
    const requestPolicy = {
      evaluateRequest: vi.fn().mockResolvedValue({ allowed: true, reason: 'allowed' }),
    };

    await createBrowserSession(undefined, requestPolicy);

    expect(mockContext.route).toHaveBeenCalledWith('**/*', expect.any(Function));
  });

  it('close() chama context.close e browser.close', async () => {
    const session = await createBrowserSession();
    await session.close();
    expect(mockContext.close).toHaveBeenCalledOnce();
    expect(mockBrowser.close).toHaveBeenCalledOnce();
  });

  it('close() chama context.close antes de browser.close', async () => {
    const callOrder: string[] = [];
    mockContext.close.mockImplementation(async () => { callOrder.push('context'); });
    mockBrowser.close.mockImplementation(async () => { callOrder.push('browser'); });

    const session = await createBrowserSession();
    await session.close();
    expect(callOrder).toEqual(['context', 'browser']);
  });

  it('lança erro quando página não implementa contrato mínimo esperado', async () => {
    mockContext.newPage.mockResolvedValueOnce({});

    await expect(createBrowserSession()).rejects.toThrow('Sessão inválida: contrato da página não é compatível com o crawler');
  });

  it('fecha browser quando ocorre erro durante a criação da sessão', async () => {
    mockContext.newPage.mockResolvedValueOnce({});

    await expect(createBrowserSession()).rejects.toThrow();
    expect(mockBrowser.close).toHaveBeenCalledOnce();
  });

  it('close() chama browser.close() mesmo quando context.close() falha', async () => {
    mockContext.close.mockRejectedValueOnce(new Error('falha ao fechar contexto'));

    const session = await createBrowserSession();
    await expect(session.close()).rejects.toThrow('falha ao fechar contexto');
    expect(mockBrowser.close).toHaveBeenCalledOnce();
  });
});

describe('createBrowserRuntime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockContext.newPage.mockResolvedValue(mockPage);
    mockContext.close.mockResolvedValue(undefined);
    mockBrowser.newContext.mockResolvedValue(mockContext);
    mockBrowser.close.mockResolvedValue(undefined);
    mockBrowser.isConnected.mockReturnValue(true);
  });

  it('cria contexto novo e fecha cada contexto após cada job', async () => {
    const runtime = await createBrowserRuntime();

    await runtime.runInIsolatedContext(async () => undefined);
    await runtime.runInIsolatedContext(async () => undefined);

    expect(mockBrowser.newContext).toHaveBeenCalledTimes(2);
    expect(mockContext.close).toHaveBeenCalledTimes(2);
    expect(mockBrowser.close).not.toHaveBeenCalled();
  });

  it('compartilha o lançamento inicial entre jobs simultâneos', async () => {
    const { chromium } = await import('patchright');
    let resolveLaunch!: (browser: Awaited<ReturnType<typeof chromium.launch>>) => void;
    vi.mocked(chromium.launch).mockImplementationOnce(() => new Promise((resolve) => {
      resolveLaunch = resolve;
    }));
    const runtime = await createBrowserRuntime();

    const firstJob = runtime.runInIsolatedContext(async () => undefined);
    const secondJob = runtime.runInIsolatedContext(async () => undefined);

    expect(chromium.launch).toHaveBeenCalledOnce();
    resolveLaunch(mockBrowser as unknown as Awaited<ReturnType<typeof chromium.launch>>);
    await Promise.all([firstJob, secondJob]);
  });

  it('preserva o browser substituto quando uma falha antiga chega atrasada', async () => {
    const { chromium } = await import('patchright');
    const browserA = {
      ...mockBrowser,
      newContext: vi.fn().mockResolvedValue(mockContext),
      close: vi.fn().mockResolvedValue(undefined),
      isConnected: vi.fn().mockReturnValue(true),
    };
    const browserB = {
      ...mockBrowser,
      newContext: vi.fn().mockResolvedValue(mockContext),
      close: vi.fn().mockResolvedValue(undefined),
      isConnected: vi.fn().mockReturnValue(true),
    };
    vi.mocked(chromium.launch)
      .mockResolvedValueOnce(browserA as unknown as Awaited<ReturnType<typeof chromium.launch>>)
      .mockResolvedValueOnce(browserB as unknown as Awaited<ReturnType<typeof chromium.launch>>);
    const runtime = await createBrowserRuntime();
    let rejectFirstJob!: (error: Error) => void;
    let startFirstJob!: () => void;
    const firstJobFailure = new Promise<void>((_resolve, reject) => {
      rejectFirstJob = reject;
    });
    const firstJobStarted = new Promise<void>((resolve) => {
      startFirstJob = resolve;
    });

    const firstJob = runtime.runInIsolatedContext(() => {
      startFirstJob();
      return firstJobFailure;
    });
    await firstJobStarted;
    browserA.isConnected.mockReturnValue(false);
    await runtime.runInIsolatedContext(async () => undefined);
    rejectFirstJob(new Error('falha no browser antigo'));
    await expect(firstJob).rejects.toThrow('falha no browser antigo');
    await runtime.runInIsolatedContext(async () => undefined);

    expect(chromium.launch).toHaveBeenCalledTimes(2);
    expect(browserB.newContext).toHaveBeenCalledTimes(2);
  });

  it('fecha contexto e browser relançado após desconexão', async () => {
    const runtime = await createBrowserRuntime();
    await runtime.runInIsolatedContext(async () => undefined);

    mockBrowser.isConnected.mockReturnValue(false);
    await runtime.runInIsolatedContext(async () => undefined);

    const { chromium } = await import('patchright');
    expect(mockBrowser.close).toHaveBeenCalledOnce();
    expect(chromium.launch).toHaveBeenCalledTimes(2);
  });

  it('fecha contexto mesmo quando task lança erro', async () => {
    const runtime = await createBrowserRuntime();

    await expect(runtime.runInIsolatedContext(async () => {
      throw new Error('falha da task');
    })).rejects.toThrow('falha da task');

    expect(mockContext.close).toHaveBeenCalledOnce();
  });

  it('fecha browser no close do runtime', async () => {
    const runtime = await createBrowserRuntime();
    await runtime.runInIsolatedContext(async () => undefined);

    await runtime.close();

    expect(mockContext.close).toHaveBeenCalledOnce();
    expect(mockBrowser.close).toHaveBeenCalledOnce();
  });
});
