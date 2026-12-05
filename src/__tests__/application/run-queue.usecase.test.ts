import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../queue', () => ({
  processQueue: vi.fn(),
}));

vi.mock('../../crawler', () => ({
  buildBrowserSessionConfig: vi.fn().mockReturnValue({ headless: true, slowMoMs: 0, antiBot: {} }),
  runCrawler: vi.fn(),
  createBrowserRuntime: vi.fn(),
}));

vi.mock('../../config', () => ({
  JsonFileConfigService: class {
    read() {
      return Promise.resolve({
        queue: { concurrency: { default: 1, max: 4 } },
      });
    }
  },
}));

import { processQueue } from '../../queue';
import { buildBrowserSessionConfig, createBrowserRuntime, runCrawler } from '../../crawler';
import { runQueueUseCase } from '../../application/run-queue.usecase';

describe('runQueueUseCase', () => {
  const runtime = {
    runInIsolatedContext: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    runtime.close.mockResolvedValue(undefined);
    (createBrowserRuntime as ReturnType<typeof vi.fn>).mockResolvedValue(runtime);
  });

  it('delega para processQueue com um executor que reutiliza o runtime', async () => {
    (processQueue as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    await runQueueUseCase();

    expect(createBrowserRuntime).toHaveBeenCalledOnce();
    expect(buildBrowserSessionConfig).toHaveBeenCalledOnce();
    expect(createBrowserRuntime).toHaveBeenCalledWith({ headless: true, slowMoMs: 0, antiBot: {} });
    expect(processQueue).toHaveBeenCalledOnce();
    expect(processQueue).toHaveBeenCalledWith(
      expect.any(Function),
      { concurrency: 1 },
    );
    expect(runtime.close).toHaveBeenCalledOnce();
  });

  it('propaga erros lançados por processQueue', async () => {
    const err = new Error('falha na fila');
    (processQueue as ReturnType<typeof vi.fn>).mockRejectedValue(err);

    await expect(runQueueUseCase()).rejects.toThrow(err);
    expect(runtime.close).toHaveBeenCalledOnce();
  });
});
