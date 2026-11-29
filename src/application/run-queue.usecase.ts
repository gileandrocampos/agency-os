import { processQueue } from '../queue';
import { createBrowserRuntime, runCrawler } from '../crawler';

export async function runQueueUseCase(): Promise<void> {
  const runtime = await createBrowserRuntime();

  try {
    await processQueue((url: string) => runCrawler(url, undefined, runtime));
  } finally {
    await runtime.close();
  }
}