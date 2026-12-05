import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JsonFileConfigService } from '../../config';

describe('JsonFileConfigService', () => {
  let tempDir: string;
  let configFilePath: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agency-os-config-'));
    configFilePath = path.join(tempDir, 'config.json');
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('cria arquivo com defaults quando configuração não existe', async () => {
    const service = new JsonFileConfigService(configFilePath);

    const config = await service.read();

    expect(config.storage.logsDir).toBe('logs');
    expect(config.storage.outputDir).toBe('output');
    const persisted = JSON.parse(await fs.readFile(configFilePath, 'utf-8')) as { storage?: { logsDir?: string } };
    expect(persisted.storage?.logsDir).toBe('logs');
  });

  it('aplica defaults para campos ausentes ao carregar', async () => {
    await fs.writeFile(configFilePath, JSON.stringify({ storage: { logsDir: '/custom-logs' } }), 'utf-8');
    const service = new JsonFileConfigService(configFilePath);

    const config = await service.read();

    expect(config.storage.logsDir).toBe('/custom-logs');
    expect(config.storage.outputDir).toBe('output');
  });

  it('preserva chaves extras para futuras configurações', async () => {
    await fs.writeFile(
      configFilePath,
      JSON.stringify({
        storage: { logsDir: '/logs', outputDir: '/output' },
        browser: { headless: true },
        integrations: { openai: { key: 'abc' } },
      }),
      'utf-8',
    );
    const service = new JsonFileConfigService(configFilePath);

    const config = await service.read();

    expect(config.browser.headless).toBe(true);
    expect(config.integrations.openai).toMatchObject({ key: 'abc' });
  });

  it('lança erro quando o arquivo possui JSON inválido', async () => {
    await fs.writeFile(configFilePath, '{invalid-json', 'utf-8');
    const service = new JsonFileConfigService(configFilePath);

    await expect(service.read()).rejects.toThrow(/JSON malformado/);
  });

  it('faz merge de escrita parcial mantendo estrutura válida', async () => {
    const service = new JsonFileConfigService(configFilePath);

    const saved = await service.write({
      storage: {
        logsDir: '/novo-logs',
      },
      browser: {
        headless: true,
      },
    });

    expect(saved.storage.logsDir).toBe('/novo-logs');
    expect(saved.storage.outputDir).toBe('output');
    expect(saved.browser.headless).toBe(true);
  });

  it('lança erro quando tipo no schema é inválido', async () => {
    await fs.writeFile(
      configFilePath,
      JSON.stringify({ storage: { logsDir: 123, outputDir: '/output' } }),
      'utf-8',
    );
    const service = new JsonFileConfigService(configFilePath);

    await expect(service.read()).rejects.toThrow(/Configuração inválida/);
  });

  it('aplica defaults de concorrência da fila', async () => {
    await fs.writeFile(configFilePath, JSON.stringify({}), 'utf-8');
    const service = new JsonFileConfigService(configFilePath);

    const config = await service.read();

    expect(config.queue.concurrency).toEqual({ default: 1, max: 4 });
  });

  it('aplica defaults estritos de compliance', async () => {
    await fs.writeFile(configFilePath, JSON.stringify({}), 'utf-8');
    const service = new JsonFileConfigService(configFilePath);

    const config = await service.read();

    expect(config.compliance.robots).toEqual({
      enabled: true,
      cacheTtlMs: 86400000,
      maxBytes: 512000,
      redirectLimit: 5,
    });
    expect(config.compliance.blockTrackers).toBe(true);
    expect(config.compliance.captcha).toEqual({ manualResolve: true, maxConcurrency: 1 });
    expect(config.compliance.maxPages).toBe(20);
    expect(config.compliance.maxScrollSteps).toBe(20);
    expect(config.compliance.maxScrollTimeMs).toBe(30000);
  });

  it('rejeita contato de compliance inválido', async () => {
    await fs.writeFile(
      configFilePath,
      JSON.stringify({ compliance: { contactUrl: 'ftp://contato.invalido' } }),
      'utf-8',
    );
    const service = new JsonFileConfigService(configFilePath);

    await expect(service.read()).rejects.toThrow(/contactUrl deve ser uma URL HTTP/);
  });

  it('rejeita configuração de compliance que desativa proteções estritas', async () => {
    await fs.writeFile(
      configFilePath,
      JSON.stringify({
        compliance: {
          robots: { enabled: false },
          blockTrackers: false,
          captcha: { manualResolve: false, maxConcurrency: 2 },
        },
      }),
      'utf-8',
    );
    const service = new JsonFileConfigService(configFilePath);

    await expect(service.read()).rejects.toThrow(/robots.enabled deve ser true/);
  });

  it('rejeita exceção de domínio sem motivo', async () => {
    await fs.writeFile(
      configFilePath,
      JSON.stringify({ compliance: { domainExceptions: [{ domain: 'example.com', reason: '' }] } }),
      'utf-8',
    );
    const service = new JsonFileConfigService(configFilePath);

    await expect(service.read()).rejects.toThrow(/reason deve ser informada/);
  });

  it('aceita concorrência dentro da faixa configurada', async () => {
    await fs.writeFile(
      configFilePath,
      JSON.stringify({ queue: { concurrency: { default: 2, max: 3 } } }),
      'utf-8',
    );
    const service = new JsonFileConfigService(configFilePath);

    const config = await service.read();

    expect(config.queue.concurrency).toEqual({ default: 2, max: 3 });
  });

  it.each([
    [{ default: 0, max: 4 }, /deve ser pelo menos 1/],
    [{ default: 1, max: 5 }, /deve ser no máximo 4/],
    [{ default: 1.5, max: 4 }, /número inteiro/],
    [{ default: 3, max: 2 }, /default não pode ser maior que max/],
  ])('rejeita concorrência inválida %j', async (concurrency, expected) => {
    await fs.writeFile(configFilePath, JSON.stringify({ queue: { concurrency } }), 'utf-8');
    const service = new JsonFileConfigService(configFilePath);

    await expect(service.read()).rejects.toThrow(expected);
  });
});
