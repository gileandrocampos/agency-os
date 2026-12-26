import { describe, it, expect, vi } from 'vitest';
import type { Page } from 'playwright';
import { loadPage } from '../../crawler/page-loader';
import { NavigationBlockedError } from '../../crawler/page-loader';

function makeMockPage(): Partial<Page> & { goto: ReturnType<typeof vi.fn> } {
  return {
    goto: vi.fn().mockResolvedValue(null),
    waitForLoadState: vi.fn().mockResolvedValue(undefined),
  };
}

describe('loadPage', () => {
  it('chama page.goto com a URL fornecida', async () => {
    const page = makeMockPage();
    await loadPage(page as Page, 'https://example.com');
    expect(page.goto).toHaveBeenCalledWith('https://example.com', {
      waitUntil: 'commit',
      timeout: 30000,
    });
  });

  it('aguarda networkidle depois de navegar com commit', async () => {
    const page = makeMockPage();
    await loadPage(page as Page, 'https://site.com');
    expect(page.waitForLoadState).toHaveBeenCalledWith('networkidle', { timeout: 30000 });
  });

  it('chama page.goto com timeout de 30000ms', async () => {
    const page = makeMockPage();
    await loadPage(page as Page, 'https://site.com');
    const options = page.goto.mock.calls[0][1];
    expect(options.timeout).toBe(30000);
  });

  it('chama page.goto exatamente uma vez', async () => {
    const page = makeMockPage();
    await loadPage(page as Page, 'https://example.com');
    expect(page.goto).toHaveBeenCalledOnce();
  });

  it('propaga erro lançado por page.goto', async () => {
    const page = makeMockPage();
    page.goto.mockRejectedValue(new Error('timeout'));
    await expect(loadPage(page as Page, 'https://example.com')).rejects.toThrow('timeout');
  });

  it('executa delay antes de navegar quando callback é fornecido', async () => {
    const page = makeMockPage();
    const beforeNavigationDelay = vi.fn().mockResolvedValue(450);

    await loadPage(page as Page, 'https://example.com', beforeNavigationDelay);

    expect(beforeNavigationDelay).toHaveBeenCalledOnce();
    expect(page.goto).toHaveBeenCalledOnce();
  });

  it('não navega quando a política de compliance bloqueia a URL', async () => {
    const page = makeMockPage();
    const requestPolicy = {
      evaluateRequest: vi.fn().mockResolvedValue({
        allowed: false,
        reason: 'robots',
      }),
    };

    await expect(loadPage(
      page as Page,
      'https://example.com/private',
      undefined,
      requestPolicy,
    )).rejects.toBeInstanceOf(NavigationBlockedError);
    expect(page.goto).not.toHaveBeenCalled();
  });

  it('bloqueia 403 sem permitir retry automático', async () => {
    const page = makeMockPage();
    page.goto.mockResolvedValue({ status: () => 403 });

    await expect(loadPage(page as Page, 'https://example.com')).rejects.toThrow(
      'Navegação bloqueada: resposta HTTP 403',
    );
    expect(page.waitForLoadState).not.toHaveBeenCalled();
  });

  it('bloqueia 429 sem permitir retry automático', async () => {
    const page = makeMockPage();
    page.goto.mockResolvedValue({ status: () => 429 });

    await expect(loadPage(page as Page, 'https://example.com')).rejects.toThrow(
      'Navegação bloqueada: resposta HTTP 429',
    );
    expect(page.waitForLoadState).not.toHaveBeenCalled();
  });
});
