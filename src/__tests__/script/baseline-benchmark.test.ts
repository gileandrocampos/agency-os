import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  aggregateBenchmarkRuns,
  aggregateBenchmarkComparison,
  executeBaselineBenchmark,
  executeComparativeBenchmark,
  parseBenchmarkArgs,
  parseBenchmarkReport,
  parseBenchmarkComparisonReport,
  readBenchmarkDataset,
} from '../../application/baseline-benchmark';

const datasetPath = path.resolve(process.cwd(), 'data', 'baseline-benchmark.dataset.json');

describe('benchmark baseline', () => {
  it('lê o dataset local versionado', async () => {
    const dataset = await readBenchmarkDataset(datasetPath);

    expect(dataset).toMatchObject({ version: 1, latencyMs: 25 });
    expect(dataset.paths).toHaveLength(5);
  });

  it('valida argumentos e mantém concorrência sequencial', () => {
    expect(parseBenchmarkArgs(['--latency-ms', '0', '--runs', '2', '--output', 'out.json']))
      .toEqual({ latencyMs: 0, runs: 2, output: 'out.json' });
    expect(() => parseBenchmarkArgs(['--runs', '0'])).toThrow('--runs deve ser um inteiro');
    expect(parseBenchmarkArgs(['--compare', '--runs', '5', '--latency-ms', '0', '--output', 'report.json']))
      .toEqual({ latencyMs: 0, runs: 5, output: 'report.json' });
    expect(() => parseBenchmarkArgs(['--runs'])).toThrow('Valor ausente para --runs');
    expect(() => parseBenchmarkArgs(['--output', '--compare'])).toThrow('Valor ausente para --output');
  });

  it('gera e parseia um relatório agregado a partir do servidor local', async () => {
    const report = await executeBaselineBenchmark(datasetPath, 1, 2);
    const parsed = parseBenchmarkReport(JSON.stringify(report));

    expect(parsed).toMatchObject({
      version: 1,
      concurrency: 1,
      datasetVersion: 1,
      latencyMs: 1,
      runs: 2,
      urls: 5,
    });
    expect(parsed.runsDetail).toHaveLength(2);
    expect(parsed.totalMs).toBeGreaterThanOrEqual(0);
    expect(parsed.averageMsPerUrl).toBeGreaterThanOrEqual(0);
  });

  it('rejeita relatório de concorrência incompatível', () => {
    expect(() => parseBenchmarkReport(JSON.stringify({ version: 1, concurrency: 2 })))
      .toThrow('versão ou concorrência incompatível');
  });

  it('agrega tempo médio por URL', () => {
    const report = aggregateBenchmarkRuns([
      { totalMs: 100, averageMsPerUrl: 20 },
      { totalMs: 80, averageMsPerUrl: 16 },
    ], 1, 25, 5);

    expect(report.averageMsPerUrl).toBe(18);
  });

  it('gera e valida relatório comparativo', () => {
    const report = aggregateBenchmarkComparison(
      [{ totalMs: 100, averageMsPerUrl: 20 }],
      [{ totalMs: 40, averageMsPerUrl: 8 }],
      1,
      25,
      5,
      4,
    );
    const parsed = parseBenchmarkComparisonReport(JSON.stringify(report));

    expect(parsed.baseline).toMatchObject({ concurrency: 1, totalMs: 100 });
    expect(parsed.parallel).toMatchObject({ concurrency: 4, totalMs: 40, gainPercent: 60 });
  });

  it('executa baseline e paralelo contra o mesmo servidor local', async () => {
    const report = await executeComparativeBenchmark(datasetPath, 1, 2, 2);

    expect(report).toMatchObject({ version: 1, datasetVersion: 1, runs: 2, urls: 5 });
    expect(report.baseline.runsDetail).toHaveLength(2);
    expect(report.parallel.runsDetail).toHaveLength(2);
    expect(report.parallel.concurrency).toBe(2);
  });

  it('rejeita relatório comparativo sem concorrência paralela válida', () => {
    expect(() => parseBenchmarkComparisonReport(JSON.stringify({
      version: 1,
      baseline: { concurrency: 1, runsDetail: [] },
      parallel: { concurrency: 0, runsDetail: [] },
    }))).toThrow('concorrência paralela');
  });
});
