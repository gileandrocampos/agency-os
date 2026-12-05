import {
  claimNextPending,
  markDone,
  markFailed,
  markBlocked,
  countPending,
  recoverRunningJobs,
  refreshRunningJobLease,
  RUNNING_JOB_LEASE_MS,
} from './queue';
import { runCrawler } from '../crawler';
import { logQueue } from '../logger';
import type { Job } from './types';

export interface QueueJobExecutor {
  execute(job: Job): Promise<unknown>;
}

class CrawlerQueueExecutor implements QueueJobExecutor {
  async execute(job: Job): Promise<unknown> {
    return runCrawler(job.url);
  }
}

function formatResult(index: number, total: number, job: Job, status: 'done' | 'failed' | 'blocked', durationMs: number, reason?: string): string {
  const icon = status === 'done' ? '✅' : status === 'blocked' ? '⛔' : '❌';
  const seconds = (durationMs / 1000).toFixed(1);
  const suffix = reason ? ` (${reason})` : '';
  return `[${index}/${total}] ${job.url} ... ${icon} ${status}${suffix} (${seconds}s)`;
}

function formatRetry(attempt: number, maxAttempts: number, job: Job, durationMs: number, reason: string): string {
  const seconds = (durationMs / 1000).toFixed(1);
  return `[retry ${attempt}/${maxAttempts}] ${job.url} ... ⚠ retry agendado (${reason}) (${seconds}s)`;
}

type JobOutcome = 'done' | 'retry' | 'failed' | 'blocked';

function isComplianceBlock(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const markedError = error as Error & { complianceBlocked?: boolean };
  if (markedError.complianceBlocked) return true;
  return /robots|403|429|captcha|challenge|bloquead/i.test(error.message);
}

async function processJob(
  executor: QueueJobExecutor | ((url: string) => Promise<unknown>),
  job: Job,
): Promise<{ outcome: JobOutcome; durationMs: number; reason?: string }> {
  const start = Date.now();
  const heartbeat = setInterval(() => refreshRunningJobLease(job.id), RUNNING_JOB_LEASE_MS / 3);

  try {
    if (typeof executor === 'function') {
      const result = await executor(job.url);
      if (result === null) {
        markBlocked(job.id, 'Crawl bloqueado pela política de compliance');
        return { outcome: 'blocked', durationMs: Date.now() - start, reason: 'compliance bloqueou a execução' };
      }
    } else {
      const result = await executor.execute(job);
      if (result === null) {
        markBlocked(job.id, 'Crawl bloqueado pela política de compliance');
        return { outcome: 'blocked', durationMs: Date.now() - start, reason: 'compliance bloqueou a execução' };
      }
    }
    markDone(job.id);
    return { outcome: 'done', durationMs: Date.now() - start };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isComplianceBlock(error)) {
      markBlocked(job.id, message);
      return { outcome: 'blocked', durationMs: Date.now() - start, reason: message };
    }
    markFailed(job.id, message);

    const attempt = job.attempts + 1;
    if (attempt < job.max_attempts) {
      logQueue(formatRetry(attempt, job.max_attempts, job, Date.now() - start, message));
      return { outcome: 'retry', durationMs: Date.now() - start };
    }

    return { outcome: 'failed', durationMs: Date.now() - start, reason: message };
  } finally {
    clearInterval(heartbeat);
  }
}

export async function processQueue(
  executor: QueueJobExecutor | ((url: string) => Promise<unknown>) = new CrawlerQueueExecutor(),
  options: { concurrency?: number } = {},
): Promise<void> {
  const recoveredJobs = recoverRunningJobs();
  if (recoveredJobs > 0) {
    logQueue(`${recoveredJobs} job(s) em running foram reencaminhados para pending.`);
  }

  const total = countPending();
  if (total === 0) {
    logQueue('Nenhum job pendente na fila.');
    return;
  }

  const requestedConcurrency = options.concurrency ?? 1;
  const concurrency = Number.isFinite(requestedConcurrency)
    ? Math.max(1, Math.floor(requestedConcurrency))
    : 1;
  let attempts = 0;
  let completed = 0;
  let succeeded = 0;
  let failed = 0;
  const start = Date.now();

  async function worker(): Promise<void> {
    while (true) {
      const job = claimNextPending();
      if (!job) return;

      attempts++;
      const result = await processJob(executor, job);

      if (result.outcome === 'retry') continue;

      completed++;
      if (result.outcome === 'done') {
        succeeded++;
        logQueue(formatResult(completed, total, job, 'done', result.durationMs));
      } else if (result.outcome === 'blocked') {
        failed++;
        logQueue(formatResult(completed, total, job, 'blocked', result.durationMs, result.reason));
      } else {
        failed++;
        logQueue(formatResult(completed, total, job, 'failed', result.durationMs, result.reason));
      }
    }
  }

  const workerResults = await Promise.allSettled(
    Array.from({ length: concurrency }, () => worker()),
  );
  const failedWorker = workerResults.find((result) => result.status === 'rejected');
  if (failedWorker?.status === 'rejected') throw failedWorker.reason;

  const totalSeconds = ((Date.now() - start) / 1000).toFixed(1);
  logQueue(`\nFila processada: ${completed} job(s) em ${totalSeconds}s — ${succeeded} sucesso(s), ${failed} falha(s), ${attempts} tentativa(s).`);
}