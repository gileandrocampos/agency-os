import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { crawlSiteUseCase } from '../src/application/crawl-site.usecase';

function parseUrls(args: string[]): string[] {
  return args.filter((arg) => arg !== '--allow-real' && !arg.startsWith('-'));
}

async function readUrlList(filePath: string): Promise<string[]> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function main(): Promise<void> {
  const allowed = process.env.AGENCY_OS_SMOKE_REAL === '1'
    || process.argv.includes('--allow-real');
  if (!allowed) {
    throw new Error(
      'Smoke real desabilitado. Use AGENCY_OS_SMOKE_REAL=1 ou --allow-real explicitamente.',
    );
  }

  const projectRoot = path.resolve(__dirname, '..');
  const args = process.argv.slice(2);
  const urls = parseUrls(args);
  const listedUrls = urls.length === 0
    ? await readUrlList(path.join(projectRoot, 'script', 'smoke-real.urls.txt'))
    : urls;

  if (listedUrls.length === 0) {
    throw new Error(
      'Informe URLs no argumento ou crie script/smoke-real.urls.txt a partir do arquivo example.',
    );
  }

  for (const url of listedUrls) {
    await crawlSiteUseCase({ url });
  }
}

void main().catch((error: unknown) => {
  throw error instanceof Error ? error : new Error('Falha no smoke real.');
});
