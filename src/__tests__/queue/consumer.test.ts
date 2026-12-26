import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../queue/queue', () => ({
  claimNextPending: vi.fn(),
  markDone: vi.fn(),
  markFailed: vi.fn(),
  markBlocked: vi.fn(),
  recoverRunningJobs: vi.fn(),
  refreshRunningJobLease: vi.fn(),
  RUNNING_JOB_LEASE_MS: 300_000,
  countPending: vi.fn(),
}));

vi.mock('../../logger', () => ({
  setSilent: vi.fn(),
  logQueue: vi.fn(),
}));

import {
  claimNextPending,
  markDone,
  markFailed,
  markBlocked,
  recoverRunningJobs,
  countPending,
  refreshRunningJobLease,
  RUNNING_JOB_LEASE_MS,
} from '../../queue/queue';
import { setSilent, logQueue } from '../../logger';
import { processQueue } from '../../queue/consumer';
import type { Job, QueueJobExecutor } from '../../queue';

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job-1',
    url: 'https://example.com',
    company_name: null,
    priority: 'normal',
    config: null,
    status: 'pending',
    attempts: 0,
    max_attempts: 1,
    error: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('processQueue', () => {
  const runCrawl = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('encerra imediatamente quando não há jobs pendentes', async () => {
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(0);

    await processQueue(runCrawl);

    expect(logQueue).toHaveBeenCalledWith(expect.stringContaining('Nenhum job pendente'));
    expect(claimNextPending).not.toHaveBeenCalled();
  });

  it('não altera o modo silencioso global durante o processamento', async () => {
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(makeJob()).mockReturnValue(null);
    runCrawl.mockResolvedValue(undefined);

    await processQueue(runCrawl);

    expect(setSilent).not.toHaveBeenCalled();
  });

  it('chama markDone e loga sucesso quando o crawl é bem-sucedido', async () => {
    const job = makeJob();
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(job).mockReturnValue(null);
    runCrawl.mockResolvedValue(undefined);

    await processQueue(runCrawl);

    expect(markDone).toHaveBeenCalledWith(job.id);
    expect(logQueue).toHaveBeenCalledWith(expect.stringContaining('done'));
  });

  it('chama markFailed e loga falha quando o crawl lança erro', async () => {
    const job = makeJob();
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(job).mockReturnValue(null);
    runCrawl.mockRejectedValue(new Error('timeout'));

    await processQueue(runCrawl);

    expect(markFailed).toHaveBeenCalledWith(job.id, 'timeout');
    expect(logQueue).toHaveBeenCalledWith(expect.stringContaining('failed'));
  });

  it('marca como blocked sem retry quando o crawl retorna bloqueio de compliance', async () => {
    const job = makeJob({ max_attempts: 3 });
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(job).mockReturnValue(null);
    runCrawl.mockResolvedValue(null);

    await processQueue(runCrawl);

    expect(markBlocked).toHaveBeenCalledWith(job.id, 'Crawl bloqueado pela política de compliance');
    expect(markFailed).not.toHaveBeenCalled();
    expect(logQueue).toHaveBeenCalledWith(expect.stringContaining('blocked'));
  });

  it('marca erro explícito de compliance como blocked sem agendar retry', async () => {
    const job = makeJob({ max_attempts: 3 });
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(job).mockReturnValue(null);
    const blockedError = Object.assign(
      new Error('Navegação bloqueada: resposta HTTP 403'),
      { complianceBlocked: true },
    );
    runCrawl.mockRejectedValue(blockedError);

    await processQueue(runCrawl);

    expect(markBlocked).toHaveBeenCalledWith(job.id, 'Navegação bloqueada: resposta HTTP 403');
    expect(markFailed).not.toHaveBeenCalled();
  });

  it('não classifica por substring como bloqueio de compliance', async () => {
    const job = makeJob({ max_attempts: 3 });
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(job).mockReturnValue(null);
    runCrawl.mockRejectedValue(new Error('timeout ao processar página com 403 no conteúdo'));

    await processQueue(runCrawl);

    expect(markFailed).toHaveBeenCalledWith(job.id, 'timeout ao processar página com 403 no conteúdo');
    expect(markBlocked).not.toHaveBeenCalled();
  });

  it('loga retry separadamente e conta apenas o resultado terminal no progresso', async () => {
    const job = makeJob({ max_attempts: 2 });
    const retriedJob = makeJob({ attempts: 1, max_attempts: 2 });
    const execute = vi.fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout final'));
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(job)
      .mockReturnValueOnce(retriedJob)
      .mockReturnValue(null);

    await processQueue({ execute });

    expect(execute).toHaveBeenNthCalledWith(1, job);
    expect(execute).toHaveBeenNthCalledWith(2, retriedJob);
    expect(logQueue).toHaveBeenCalledWith(expect.stringContaining('[retry 1/2]'));
    expect(logQueue).toHaveBeenCalledWith(expect.stringContaining('[1/1]'));
    expect(logQueue).not.toHaveBeenCalledWith(expect.stringContaining('[2/1]'));
    const summaryCall = (logQueue as ReturnType<typeof vi.fn>).mock.calls.find(
      (call) => String(call[0]).includes('Fila processada'),
    );
    expect(summaryCall?.[0]).toContain('1 falha');
    expect(summaryCall?.[0]).toContain('2 tentativa(s)');
  });

  it('renova o lease enquanto um job está sendo processado', async () => {
    const job = makeJob();
    let finishCrawl!: () => void;
    const crawl = new Promise<void>((resolve) => {
      finishCrawl = resolve;
    });
    runCrawl.mockReturnValue(crawl);
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(job).mockReturnValue(null);
    vi.useFakeTimers();

    const processing = processQueue(runCrawl);
    await vi.advanceTimersByTimeAsync(RUNNING_JOB_LEASE_MS / 3);

    expect(refreshRunningJobLease).toHaveBeenCalledWith(job.id);
    finishCrawl();
    await processing;
  });

  it('processa múltiplos jobs em sequência e exibe o resumo correto', async () => {
    const job1 = makeJob({ id: 'job-1', url: 'https://a.com' });
    const job2 = makeJob({ id: 'job-2', url: 'https://b.com' });
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(2);
    (claimNextPending as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(job1)
      .mockReturnValueOnce(job2)
      .mockReturnValue(null);
    runCrawl
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('erro'));

    await processQueue(runCrawl);

    expect(markDone).toHaveBeenCalledWith(job1.id);
    expect(markFailed).toHaveBeenCalledWith(job2.id, 'erro');
    const summaryCall = (logQueue as ReturnType<typeof vi.fn>).mock.calls.find(
      (args) => String(args[0]).includes('Fila processada'),
    );
    expect(summaryCall).toBeDefined();
    if (!summaryCall) return;
    expect(summaryCall[0]).toContain('1 sucesso');
    expect(summaryCall[0]).toContain('1 falha');
  });

  it('não usa o modo silencioso quando um job lança exceção inesperada', async () => {
    const job = makeJob();
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(job).mockReturnValue(null);
    runCrawl.mockRejectedValue(new Error('crash'));

    await processQueue(runCrawl);

    expect(setSilent).not.toHaveBeenCalled();
  });

  it('loga recuperação de jobs running antes de iniciar o loop', async () => {
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(2);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(0);

    await processQueue(runCrawl);

    expect(logQueue).toHaveBeenCalledWith('2 job(s) em running foram reencaminhados para pending.');
  });

  it('permite injetar executor customizado', async () => {
    const job = makeJob();
    const execute = vi.fn().mockResolvedValue(undefined);
    const executor: QueueJobExecutor = { execute };

    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(1);
    (claimNextPending as ReturnType<typeof vi.fn>).mockReturnValueOnce(job).mockReturnValue(null);

    await processQueue(executor);

    expect(execute).toHaveBeenCalledWith(job);
  });

  it('nunca excede o limite de execuções simultâneas', async () => {
    const jobs = [
      makeJob({ id: 'job-1', url: 'https://a.com' }),
      makeJob({ id: 'job-2', url: 'https://b.com' }),
      makeJob({ id: 'job-3', url: 'https://c.com' }),
    ];
    let active = 0;
    let peak = 0;

    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(3);
    (claimNextPending as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(jobs[0])
      .mockReturnValueOnce(jobs[1])
      .mockReturnValueOnce(jobs[2])
      .mockReturnValue(null);
    runCrawl.mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
    });

    await processQueue(runCrawl, { concurrency: 2 });

    expect(peak).toBe(2);
    expect(markDone).toHaveBeenCalledTimes(3);
  });

  it('aguarda os outros workers antes de propagar uma falha de claim', async () => {
    const job = makeJob();
    let finishJob!: () => void;
    const inFlightJob = new Promise<void>((resolve) => {
      finishJob = resolve;
    });
    const execute = vi.fn().mockReturnValue(inFlightJob);
    (recoverRunningJobs as ReturnType<typeof vi.fn>).mockReturnValue(0);
    (countPending as ReturnType<typeof vi.fn>).mockReturnValue(2);
    (claimNextPending as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(job)
      .mockImplementationOnce(() => { throw new Error('falha no claim'); });
    let settled = false;

    const processing = processQueue({ execute }, { concurrency: 2 });
    void processing.finally(() => { settled = true; }).catch(() => undefined);
    await Promise.resolve();

    expect(settled).toBe(false);
    finishJob();
    await expect(processing).rejects.toThrow('falha no claim');
    expect(markDone).toHaveBeenCalledWith(job.id);
  });
});
