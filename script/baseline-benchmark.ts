import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as path from 'node:path';
import { executeComparativeBenchmark } from '../src/application/baseline-benchmark';

export interface BenchmarkDataset {
  version: number;
  latencyMs: number;
  paths: string[];
}

export interface BenchmarkReport {
  version: 1;
  concurrency: 1;
  datasetVersion: number;
  latencyMs: number;
  runs: number;
  urls: number;
  totalMs: number;
  averageMsPerUrl: number;
  runsDetail: Array<{ totalMs: number; averageMsPerUrl: number }>;
}

export async function readBenchmarkDataset(filePath: string): Promise<BenchmarkDataset> {
  const raw = await fs.readFile(filePath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<BenchmarkDataset>;
  if (parsed.version !== 1 || !Number.isInteger(parsed.latencyMs) || !Array.isArray(parsed.paths)) {
    throw new Error('Dataset de benchmark inválido: versão, latência ou paths ausentes.');
  }
  if (parsed.latencyMs! < 0 || parsed.paths.length === 0) {
    throw new Error('Dataset de benchmark inválido: latência negativa ou lista vazia.');
  }
  if (!parsed.paths.every((item) => typeof item === 'string' && item.startsWith('/'))) {
    throw new Error('Dataset de benchmark inválido: paths devem começar com /.');
  }
  return { version: parsed.version, latencyMs: parsed.latencyMs!, paths: parsed.paths };
}

function parsePositiveInteger(input: string | undefined, fallback: number, name: string): number {
  if (input === undefined) return fallback;
  const value = Number(input);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} deve ser um inteiro maior ou igual a 1.`);
  }
  return value;
}

function parseLatency(input: string | undefined): number {
  if (input === undefined) return -1;
  const value = Number(input);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error('--latency-ms deve ser um inteiro maior ou igual a 0.');
  }
  return value;
}

export function parseBenchmarkArgs(argv: string[]): { latencyMs: number; runs: number; output: string } {
  const options = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    if (argv[index]?.startsWith('--')) options.set(argv[index], argv[index + 1]);
  }
  const latencyMs = parseLatency(options.get('--latency-ms'));
  const runs = parsePositiveInteger(options.get('--runs'), 3, '--runs');
  const output = options.get('--output') ?? 'output/baseline-benchmark.json';
  return { latencyMs, runs, output };
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Não foi possível iniciar o servidor local.');
      resolve(address.port);
    });
  });
}

async function runOnce(urls: string[]): Promise<{ totalMs: number; averageMsPerUrl: number }> {
  const started = performance.now();
  for (const url of urls) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Falha local em ${url}: HTTP ${response.status}`);
  }
  const totalMs = performance.now() - started;
  return { totalMs, averageMsPerUrl: totalMs / urls.length };
}

export function aggregateBenchmarkRuns(
  details: Array<{ totalMs: number; averageMsPerUrl: number }>,
  datasetVersion: number,
  latencyMs: number,
  urlCount: number,
): BenchmarkReport {
  if (details.length === 0) throw new Error('Nenhuma execução foi registrada no benchmark.');
  const totalMs = details.reduce((sum, item) => sum + item.totalMs, 0);
  const totalUrls = details.length * urlCount;
  return {
    version: 1,
    concurrency: 1,
    datasetVersion,
    latencyMs,
    runs: details.length,
    urls: urlCount,
    totalMs,
    averageMsPerUrl: totalMs / totalUrls,
    runsDetail: details,
  };
}

export function parseBenchmarkReport(raw: string): BenchmarkReport {
  const parsed = JSON.parse(raw) as Partial<BenchmarkReport>;
  if (parsed.version !== 1 || parsed.concurrency !== 1) {
    throw new Error('Relatório de benchmark inválido: versão ou concorrência incompatível.');
  }
  if (!Number.isInteger(parsed.datasetVersion) || !Number.isInteger(parsed.runs) ||
      !Number.isInteger(parsed.urls) || !Array.isArray(parsed.runsDetail)) {
    throw new Error('Relatório de benchmark inválido: metadados ausentes.');
  }
  return parsed as BenchmarkReport;
}

async function closeServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

export async function executeBaselineBenchmark(
  datasetPath: string,
  latencyOverride: number,
  runs: number,
): Promise<BenchmarkReport> {
  const dataset = await readBenchmarkDataset(datasetPath);
  const latencyMs = latencyOverride >= 0 ? latencyOverride : dataset.latencyMs;
  const server = http.createServer((request, response) => {
    setTimeout(() => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ path: request.url }));
    }, latencyMs);
  });
  const port = await listen(server);
  const details = [];
  try {
    for (let run = 0; run < runs; run += 1) {
      const urls = dataset.paths.map((item) => `http://127.0.0.1:${port}${item}`);
      details.push(await runOnce(urls));
    }
  } finally {
    await closeServer(server);
  }
  return aggregateBenchmarkRuns(details, dataset.version, latencyMs, dataset.paths.length);
}

async function main(): Promise<void> {
  const projectRoot = path.resolve(__dirname, '..');
  const options = parseBenchmarkArgs(process.argv.slice(2));
  const compare = process.argv.slice(2).includes('--compare');
  const concurrencyArg = process.argv.slice(2).find((item, index, argv) => item === '--concurrency' && argv[index + 1]);
  const concurrencyIndex = concurrencyArg ? process.argv.slice(2).indexOf('--concurrency') : -1;
  const concurrency = concurrencyIndex >= 0
    ? parsePositiveInteger(process.argv.slice(2)[concurrencyIndex + 1], 4, '--concurrency')
    : 4;
  const datasetPath = path.join(projectRoot, 'data', 'baseline-benchmark.dataset.json');
  const report = compare
    ? await executeComparativeBenchmark(datasetPath, options.latencyMs, options.runs, concurrency)
    : await executeBaselineBenchmark(datasetPath, options.latencyMs, options.runs);
  const defaultOutput = compare
    ? 'output/baseline-benchmark-comparison.json'
    : 'output/baseline-benchmark.json';
  const explicitlyProvidedOutput = process.argv.slice(2).includes('--output');
  const outputPath = path.resolve(projectRoot, explicitlyProvidedOutput ? options.output : defaultOutput);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, JSON.stringify(report, null, 2));
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    throw error instanceof Error ? error : new Error('Falha no benchmark baseline.');
  });
}
