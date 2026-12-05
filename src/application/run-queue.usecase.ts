import { processQueue } from '../queue';
import { buildBrowserSessionConfig, createBrowserRuntime, runCrawler } from '../crawler';
import { JsonFileConfigService } from '../config';
import type { GlobalConfigService } from '../config';

export async function runQueueUseCase(
  concurrency?: number,
  configService: GlobalConfigService = new JsonFileConfigService(),
): Promise<void> {
  const config = await configService.read();
  const effectiveConcurrency = concurrency ?? config.queue.concurrency.default;

  if (!Number.isInteger(effectiveConcurrency) || effectiveConcurrency < 1) {
    throw new Error('A concorrência deve ser um inteiro maior ou igual a 1.');
  }

  if (effectiveConcurrency > config.queue.concurrency.max) {
    throw new Error(`A concorrência deve ser menor ou igual ao máximo configurado (${config.queue.concurrency.max}).`);
  }

  const runtime = await createBrowserRuntime(buildBrowserSessionConfig(config));

  try {
    await processQueue(
      (url: string) => runCrawler(url, configService, runtime),
      { concurrency: effectiveConcurrency },
    );
  } finally {
    await runtime.close();
  }
}