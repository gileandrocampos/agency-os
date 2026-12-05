import { describe, it, expect, beforeEach, vi } from 'vitest';

const { testDb } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Database = require('better-sqlite3');
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id            TEXT PRIMARY KEY,
      url           TEXT NOT NULL UNIQUE,
      company_name  TEXT,
      priority      TEXT NOT NULL DEFAULT 'normal',
      config_json   TEXT,
      status        TEXT NOT NULL DEFAULT 'pending',
      attempts      INTEGER DEFAULT 0,
      max_attempts  INTEGER DEFAULT 1,
      error         TEXT,
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL
    )
  `);
  return { testDb: db };
});

vi.mock('../../queue/storage', () => ({ db: testDb }));

import {
  enqueue,
  list,
  getNext,
  claimNextPending,
  markDone,
  markFailed,
  markBlocked,
  recoverRunningJobs,
  retryFailedByUrl,
  countPending,
  findByUrl,
} from '../../queue/queue';

describe('enqueue', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('cria um novo job e retorna created: true', () => {
    const result = enqueue({ url: 'https://example.com' });

    expect(result.created).toBe(true);
    if (!result.created) return;
    expect(result.job.url).toBe('https://example.com');
    expect(result.job.status).toBe('pending');
    expect(result.job.priority).toBe('normal');
    expect(result.job.config).toBeNull();
    expect(result.job.attempts).toBe(0);
    expect(result.job.max_attempts).toBe(1);
    expect(result.job.company_name).toBeNull();
    expect(result.job.error).toBeNull();
  });

  it('persiste company_name, max_attempts, prioridade e config informados', () => {
    const result = enqueue({
      url: 'https://example.com',
      company_name: 'Acme',
      max_attempts: 3,
      priority: 'high',
      config: { timeoutMs: 10_000 },
    });

    expect(result.created).toBe(true);
    if (!result.created) return;
    expect(result.job.company_name).toBe('Acme');
    expect(result.job.max_attempts).toBe(3);
    expect(result.job.priority).toBe('high');
    expect(result.job.config).toEqual({ timeoutMs: 10_000 });
  });

  it('retorna created: false com o job existente em caso de URL duplicada', () => {
    enqueue({ url: 'https://example.com' });
    const result = enqueue({ url: 'https://example.com' });

    expect(result.created).toBe(false);
    if (result.created) return;
    expect(result.reason).toBe('duplicate');
    expect(result.existingJob.url).toBe('https://example.com');
  });
});

describe('list', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('retorna todos os jobs quando sem filtro', () => {
    enqueue({ url: 'https://a.com' });
    enqueue({ url: 'https://b.com' });

    const jobs = list();
    expect(jobs).toHaveLength(2);
  });

  it('filtra jobs por status', () => {
    enqueue({ url: 'https://a.com' });
    const jobB = enqueue({ url: 'https://b.com' });
    if (!jobB.created) return;
    markDone(jobB.job.id);

    const pending = list({ status: 'pending' });
    const done = list({ status: 'done' });

    expect(pending).toHaveLength(1);
    expect(pending[0].url).toBe('https://a.com');
    expect(done).toHaveLength(1);
    expect(done[0].url).toBe('https://b.com');
  });

  it('retorna lista vazia quando nenhum job existe', () => {
    expect(list()).toHaveLength(0);
  });
});

describe('getNext', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('retorna null quando não há jobs pendentes', () => {
    expect(getNext()).toBeNull();
  });

  it('retorna o job mais antigo e muda status para running', () => {
    enqueue({ url: 'https://first.com' });
    enqueue({ url: 'https://second.com' });

    const job = getNext();
    expect(job).not.toBeNull();
    expect(job!.url).toBe('https://first.com');
    expect(job!.status).toBe('running');
  });

  it('prioriza jobs high antes dos demais', () => {
    enqueue({ url: 'https://low.com', priority: 'low' });
    enqueue({ url: 'https://high.com', priority: 'high' });

    const job = getNext();
    expect(job).not.toBeNull();
    expect(job!.url).toBe('https://high.com');
  });

  it('não retorna o mesmo job duas vezes consecutivas', () => {
    enqueue({ url: 'https://only.com' });
    getNext();

    expect(getNext()).toBeNull();
  });

  it('prioriza outros pendentes antes de reprocessar um retry recente', () => {
    const first = enqueue({ url: 'https://first.com', max_attempts: 3 });
    enqueue({ url: 'https://second.com' });
    if (!first.created) return;

    const running = getNext();
    if (!running) return;
    markFailed(running.id, 'timeout');

    const next = getNext();
    expect(next).not.toBeNull();
    expect(next!.url).toBe('https://second.com');
  });
});

describe('claimNextPending', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('não duplica o claim de dois jobs distintos sob disputa sequencial', () => {
    enqueue({ url: 'https://first.com' });
    enqueue({ url: 'https://second.com' });

    const firstClaim = claimNextPending();
    const secondClaim = claimNextPending();

    expect(firstClaim).not.toBeNull();
    expect(secondClaim).not.toBeNull();
    expect(firstClaim!.id).not.toBe(secondClaim!.id);
    expect(claimNextPending()).toBeNull();
    expect(findByUrl(firstClaim!.url)!.status).toBe('running');
    expect(findByUrl(secondClaim!.url)!.status).toBe('running');
  });

  it('retorna null quando não existe job pendente', () => {
    expect(claimNextPending()).toBeNull();
  });
});

describe('markDone', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('atualiza o status para done', () => {
    const result = enqueue({ url: 'https://example.com' });
    if (!result.created) return;

    markDone(result.job.id);

    const job = findByUrl('https://example.com');
    expect(job!.status).toBe('done');
  });
});

describe('markFailed', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('muda para failed quando esgotadas todas as tentativas', () => {
    const result = enqueue({ url: 'https://example.com', max_attempts: 1 });
    if (!result.created) return;

    markFailed(result.job.id, 'timeout');

    const job = findByUrl('https://example.com');
    expect(job!.status).toBe('failed');
    expect(job!.attempts).toBe(1);
    expect(job!.error).toBe('timeout');
  });

  it('volta para pending e incrementa tentativas quando ainda há retries', () => {
    const result = enqueue({ url: 'https://example.com', max_attempts: 3 });
    if (!result.created) return;

    markFailed(result.job.id, 'timeout');

    const job = findByUrl('https://example.com');
    expect(job!.status).toBe('pending');
    expect(job!.attempts).toBe(1);
  });

  it('lança erro quando o id não existe', () => {
    expect(() => markFailed('id-inexistente', 'erro')).toThrow('id-inexistente');
  });
});

describe('recoverRunningJobs', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('reencaminha jobs running com lease expirado para pending', () => {
    const result = enqueue({ url: 'https://running.com' });
    if (!result.created) return;

    testDb.prepare("UPDATE jobs SET status = 'running', updated_at = ? WHERE id = ?")
      .run('2000-01-01T00:00:00.000Z', result.job.id);

    const recovered = recoverRunningJobs();
    const job = findByUrl('https://running.com');

    expect(recovered).toBe(1);
    expect(job!.status).toBe('pending');
  });

  it('mantém jobs running com lease ativo', () => {
    const result = enqueue({ url: 'https://active.com' });
    if (!result.created) return;

    testDb.prepare("UPDATE jobs SET status = 'running', updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), result.job.id);

    const recovered = recoverRunningJobs();
    const job = findByUrl('https://active.com');

    expect(recovered).toBe(0);
    expect(job!.status).toBe('running');
  });
});

describe('markBlocked', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('marca o job como blocked sem permitir retry automático', () => {
    const result = enqueue({ url: 'https://blocked.com', max_attempts: 3 });
    if (!result.created) return;

    markBlocked(result.job.id, 'Navegação bloqueada: resposta HTTP 429');
    const job = findByUrl('https://blocked.com');

    expect(job!.status).toBe('blocked');
    expect(job!.attempts).toBe(1);
    expect(job!.error).toBe('Navegação bloqueada: resposta HTTP 429');
  });
});

describe('retryFailedByUrl', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('reencaminha job failed para pending e reseta tentativas', () => {
    const result = enqueue({ url: 'https://retry.com', max_attempts: 1 });
    if (!result.created) return;

    markFailed(result.job.id, 'timeout');
    const changed = retryFailedByUrl('https://retry.com');
    const job = findByUrl('https://retry.com');

    expect(changed).toBe(true);
    expect(job!.status).toBe('pending');
    expect(job!.attempts).toBe(0);
    expect(job!.error).toBeNull();
  });

  it('retorna false quando a URL não está em failed', () => {
    enqueue({ url: 'https://done.com' });

    expect(retryFailedByUrl('https://done.com')).toBe(false);
  });
});

describe('countPending', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('retorna o total de jobs pendentes', () => {
    enqueue({ url: 'https://a.com' });
    enqueue({ url: 'https://b.com' });

    expect(countPending()).toBe(2);
  });

  it('não conta jobs com outros status', () => {
    const result = enqueue({ url: 'https://a.com' });
    if (!result.created) return;
    markDone(result.job.id);

    expect(countPending()).toBe(0);
  });
});

describe('findByUrl', () => {
  beforeEach(() => {
    testDb.prepare('DELETE FROM jobs').run();
  });

  it('retorna o job correspondente à URL', () => {
    enqueue({ url: 'https://example.com' });

    const job = findByUrl('https://example.com');
    expect(job).toBeDefined();
    expect(job!.url).toBe('https://example.com');
  });

  it('retorna undefined quando URL não existe', () => {
    expect(findByUrl('https://nao-existe.com')).toBeUndefined();
  });
});
