import * as crypto from 'node:crypto';
import type { Page } from 'playwright';
import { CrawlerConfig, CrawlerResult, DESKTOP_VIEWPORT, MOBILE_VIEWPORT } from '../types';
import {
  initLogger,
  logStart,
  logUrl,
  logDir,
  logBrowser,
  logPage,
  logPrepare,
  logScreenshot,
  logSave,
  logSuccess,
  logError,
  createLoggerScope,
  withLoggerScope,
} from '../logger';
import { validateUrl, extractDomain } from '../utils/url-validator';
import { generateTimestamp } from '../utils/time';
import { ensureDir, buildSessionDir, recordDomainAttempt, recordDomainBlock } from '../filesystem';
import { GlobalConfig, GlobalConfigService, JsonFileConfigService } from '../config';
import { createBrowserRuntime, BrowserRuntime } from './browser';
import { loadPage } from './page-loader';
import { captureScreenshot } from './screenshot';
import { saveHtml } from './html-saver';
import { PagePreparationService } from './page-preparer';
import { DEFAULT_PREPARATION_CONFIG } from '../types/preparation';
import { withRetry } from './retry';
import { extractMetadata, parseSite } from '../parser';
import { extractBranding } from '../branding-extractor';
import { extractContacts } from '../contact-extractor';
import { buildSiteManifest, saveSiteManifest } from '../manifest-builder';
import type { ComplianceDecision } from '../manifest-builder';
import { detectChallenge } from './anti-bot/challenge-detector';
import { createHumanizedDelay } from './anti-bot/humanized-delay';
import { BrowserFingerprintProfile } from './anti-bot/fingerprint-rotator';
import type { BrowserSessionConfig } from './browser';
import { DefaultRobotsClient } from './compliance/robots-client';
import { ComplianceRequestPolicy, RequestPolicy } from './compliance/request-policy';

interface AntiBotRuntimeConfig {
  enabled: boolean;
  rotateFingerprint: boolean;
  fingerprints: BrowserFingerprintProfile[];
  humanizedDelay: {
    enabled: boolean;
    minMs: number;
    maxMs: number;
  };
  challengeDetection: {
    enabled: boolean;
    patterns: string[];
  };
  blockMetrics: {
    enabled: boolean;
    fileName: string;
  };
}

interface CrawlerExecutionOptions {
  headless: boolean;
  slowMoMs: number;
  compliance?: {
    userAgent: string;
    maxPages: number;
    maxScrollSteps: number;
    maxScrollTimeMs: number;
  };
  antiBot: AntiBotRuntimeConfig;
}

interface SessionArtifacts {
  desktopPath: string;
  mobilePath: string;
  htmlPath: string;
  html: string;
}

function buildConfig(url: URL, globalConfig: GlobalConfig): CrawlerConfig {
  const domain = extractDomain(url);
  const timestamp = generateTimestamp();
  const outputDir = buildSessionDir(globalConfig.storage.outputDir, domain, timestamp);

  return {
    url: url.toString(),
    domain,
    timestamp,
    outputDir,
    logsDir: globalConfig.storage.logsDir,
    logFileName: `execution-${crypto.randomUUID()}.log`,
  };
}

function setupSession(config: CrawlerConfig): void {
  ensureDir(config.logsDir);
  initLogger(config.logsDir, config.logFileName);
  ensureDir(config.outputDir);
}

async function maybeDetectChallenge(
  page: Page,
  config: CrawlerConfig,
  executionOptions: CrawlerExecutionOptions,
): Promise<boolean> {
  const challenge = await detectChallenge(page, executionOptions.antiBot.challengeDetection);
  if (challenge === null) {
    return false;
  }
  const detail = `Bloqueio anti-bot detectado em ${config.domain} (${config.timestamp}) - tipo: ${challenge.type}; padrão: ${challenge.matchedPattern}; origem: ${challenge.source}`;
  logError(detail);
  if (executionOptions.antiBot.blockMetrics.enabled) {
    safeRecordDomainBlock(config, challenge.type, executionOptions);
  }
  if (!executionOptions.headless) {
    await waitForManualChallengeResolution(page, executionOptions);
  }
  return true;
}

async function waitForManualChallengeResolution(
  page: Page,
  executionOptions: CrawlerExecutionOptions,
): Promise<void> {
  logError('Bloqueio anti-bot aguardando resolução manual no modo visível');
  while (await detectChallenge(page, executionOptions.antiBot.challengeDetection) !== null) {
    if (typeof page.waitForTimeout === 'function') {
      await page.waitForTimeout(1000);
    } else {
      return;
    }
  }
}

async function captureArtifacts(page: Page, config: CrawlerConfig): Promise<SessionArtifacts> {
  logScreenshot('Capturando Desktop');
  const desktopPath = await captureScreenshot(page, DESKTOP_VIEWPORT, config.outputDir);
  logScreenshot('Capturando Mobile');
  const mobilePath = await captureScreenshot(page, MOBILE_VIEWPORT, config.outputDir);
  const html = await page.content();
  logSave('Salvando HTML');
  const htmlPath = await saveHtml(html, config.outputDir);
  return { desktopPath, mobilePath, htmlPath, html };
}

async function buildAndPersistManifest(
  page: Page,
  config: CrawlerConfig,
  artifacts: SessionArtifacts,
  executionOptions: CrawlerExecutionOptions,
  decisions: ComplianceDecision[],
) {
  const branding = await extractBranding(page);
  const metadata = extractMetadata(artifacts.html);
  const parsedSite = parseSite(artifacts.html, config.url);
  const contacts = extractContacts({ html: artifacts.html, baseUrl: config.url });
  const siteManifest = buildSiteManifest({
    url: config.url,
    domain: config.domain,
    timestamp: config.timestamp,
    outputDir: config.outputDir,
    htmlFile: artifacts.htmlPath,
    screenshotDesktop: artifacts.desktopPath,
    screenshotMobile: artifacts.mobilePath,
    parsedSite,
    metadata,
    branding,
    contacts,
    compliance: {
      userAgent: executionOptions.compliance?.userAgent ?? '',
      status: 'done',
      decisions: decisions.length > 0 ? decisions : [{
        url: config.url,
        at: new Date().toISOString(),
        allowed: true,
        source: 'origin-fallback',
        rule: null,
        status: null,
      }],
    },
  });
  const siteJsonFile = await saveSiteManifest(siteManifest, config.outputDir);
  return { siteManifest, siteJsonFile, parsedSite, branding, contacts };
}

async function executeCrawl(
  config: CrawlerConfig,
  executionOptions: CrawlerExecutionOptions,
  runtime: BrowserRuntime,
  requestPolicy?: RequestPolicy,
): Promise<CrawlerResult | null> {
  if (executionOptions.antiBot.blockMetrics.enabled) {
    safeRecordDomainAttempt(config, executionOptions);
  }

  const decisions: ComplianceDecision[] = [];

  const delayBeforeAction = createHumanizedDelay(executionOptions.antiBot.humanizedDelay);
  const preparationConfig = executionOptions.compliance
    ? {
      ...DEFAULT_PREPARATION_CONFIG,
      maxScrollSteps: executionOptions.compliance.maxScrollSteps,
      maxScrollTimeMs: executionOptions.compliance.maxScrollTimeMs,
    }
    : undefined;
  const preparer = new PagePreparationService(preparationConfig, undefined, delayBeforeAction);

  if (requestPolicy !== undefined) {
    const navigationDecision = await requestPolicy.evaluateRequest(new URL(config.url));
    decisions.push({
      url: config.url,
      at: new Date().toISOString(),
      allowed: navigationDecision.allowed,
      source: navigationDecision.reason === 'robots'
        ? 'robots'
        : navigationDecision.reason === 'tracker'
          ? 'exception'
          : 'origin-fallback',
      rule: navigationDecision.robots?.rule ?? null,
      status: null,
    });
    if (!navigationDecision.allowed) {
      logError(`Navegação bloqueada pela política de compliance: ${navigationDecision.reason}`);
      return null;
    }
  }

  return runtime.runInIsolatedContext(async (page: Page) => {
    logPage(`Carregando página: ${config.url}`);
    if (requestPolicy !== undefined) {
      await loadPage(page, config.url, delayBeforeAction, requestPolicy);
    } else {
      await loadPage(page, config.url, delayBeforeAction);
    }

    const isBlocked = await maybeDetectChallenge(page, config, executionOptions);
    if (isBlocked) {
      return null;
    }

    logPrepare('Preparando página');
    const prepResult = await preparer.prepare(page);
    prepResult.warnings.forEach((w) => logError(`Aviso preparação: ${w}`));
    logSuccess(`Página preparada em ${prepResult.totalDurationMs}ms`);

    const artifacts = await captureArtifacts(page, config);
    const { siteManifest, siteJsonFile, parsedSite, branding, contacts } = await buildAndPersistManifest(
      page,
      config,
      artifacts,
      executionOptions,
      decisions,
    );

    return {
      url: config.url,
      outputDir: config.outputDir,
      screenshotDesktop: artifacts.desktopPath,
      screenshotMobile: artifacts.mobilePath,
      htmlFile: artifacts.htmlPath,
      siteJsonFile,
      siteManifest,
      parsedSite,
      branding,
      contacts,
    };
  }, requestPolicy);
}

export async function runCrawler(
  rawUrl: string,
  configService: GlobalConfigService = new JsonFileConfigService(),
  runtime?: BrowserRuntime,
): Promise<CrawlerResult | null> {
  const url = validateUrl(rawUrl);
  const globalConfig = await configService.read();
  const config = buildConfig(url, globalConfig);
  const executionOptions = buildExecutionOptions(globalConfig);
  const loggerScope = createLoggerScope(config.logsDir, false, config.logFileName);

  return withLoggerScope(loggerScope, () => executeCrawlerSession(
    rawUrl,
    config,
    executionOptions,
    globalConfig,
    runtime,
  ));
}

async function executeCrawlerSession(
  rawUrl: string,
  config: CrawlerConfig,
  executionOptions: CrawlerExecutionOptions,
  globalConfig: GlobalConfig,
  runtime?: BrowserRuntime,
): Promise<CrawlerResult | null> {
  setupSession(config);

  logStart('Iniciando análise');
  logUrl(`Validando URL: ${rawUrl}`);
  logDir('Criando diretórios');

  const retryOptions = {
    maxAttempts: globalConfig.retry.maxAttempts,
    backoffMs: globalConfig.retry.backoffMs,
  };
  const compliance = globalConfig.compliance;
  const requestPolicy = compliance
    ? new ComplianceRequestPolicy(
      new URL(config.url).origin,
      compliance,
      new DefaultRobotsClient(compliance),
    )
    : undefined;

  const ownedRuntime = runtime ?? await createBrowserRuntime(buildBrowserSessionConfig(globalConfig));

  try {
    const result = await withRetry(() => executeCrawl(config, executionOptions, ownedRuntime, requestPolicy), retryOptions);

    if (result === null) {
      logSuccess('Processo concluído sem extração: domínio bloqueado por compliance ou challenge');
      return null;
    }

    logSuccess('Processo concluído');
    return result;
  } finally {
    if (runtime === undefined) {
      await ownedRuntime.close();
    }
  }
}

function buildExecutionOptions(globalConfig: GlobalConfig): CrawlerExecutionOptions {
  const antiBot = globalConfig.browser.antiBot;
  const isEnabled = antiBot.enabled;
  const browserConfig = buildBrowserSessionConfig(globalConfig);
  const compliance = globalConfig.compliance;

  return {
    ...browserConfig,
    compliance: compliance
      ? {
        userAgent: compliance.userAgent,
        maxPages: compliance.maxPages,
        maxScrollSteps: compliance.maxScrollSteps,
        maxScrollTimeMs: compliance.maxScrollTimeMs,
      }
      : undefined,
    antiBot: {
      ...browserConfig.antiBot,
      humanizedDelay: {
        enabled: antiBot.humanizedDelay.enabled && isEnabled,
        minMs: antiBot.humanizedDelay.minMs,
        maxMs: antiBot.humanizedDelay.maxMs,
      },
      challengeDetection: {
        enabled: antiBot.challengeDetection.enabled && isEnabled,
        patterns: antiBot.challengeDetection.patterns,
      },
      blockMetrics: {
        enabled: antiBot.blockMetrics.enabled && isEnabled,
        fileName: antiBot.blockMetrics.fileName,
      },
    },
  };
}

export function buildBrowserSessionConfig(globalConfig: GlobalConfig): BrowserSessionConfig {
  const antiBot = globalConfig.browser.antiBot;
  return {
    headless: globalConfig.browser.headless,
    slowMoMs: globalConfig.browser.slowMoMs,
    userAgent: globalConfig.compliance?.userAgent,
    antiBot: {
      enabled: antiBot.enabled && antiBot.stealth,
      rotateFingerprint: antiBot.rotateFingerprint,
      fingerprints: mapFingerprints(antiBot.fingerprints),
    },
  };
}

function mapFingerprints(
  profiles: ReadonlyArray<{
    name: string;
    userAgent: string;
    viewportWidth: number;
    viewportHeight: number;
    platform: string;
    locale: string;
    acceptLanguage: string;
    isMobile: boolean;
    hasTouch: boolean;
    deviceScaleFactor: number;
  }>,
): BrowserFingerprintProfile[] {
  return profiles.map((profile) => ({
    name: profile.name,
    userAgent: profile.userAgent,
    viewportWidth: profile.viewportWidth,
    viewportHeight: profile.viewportHeight,
    platform: profile.platform,
    locale: profile.locale,
    acceptLanguage: profile.acceptLanguage,
    isMobile: profile.isMobile,
    hasTouch: profile.hasTouch,
    deviceScaleFactor: profile.deviceScaleFactor,
  }));
}

function safeRecordDomainAttempt(
  config: CrawlerConfig,
  executionOptions: CrawlerExecutionOptions,
): void {
  try {
    recordDomainAttempt(config.logsDir, config.domain, config.timestamp, executionOptions.antiBot.blockMetrics.fileName);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    logError(`Aviso métrica anti-bot (attempt): ${detail}`);
  }
}

function safeRecordDomainBlock(
  config: CrawlerConfig,
  challengeType: string,
  executionOptions: CrawlerExecutionOptions,
): void {
  try {
    recordDomainBlock(
      config.logsDir,
      config.domain,
      config.timestamp,
      challengeType,
      executionOptions.antiBot.blockMetrics.fileName,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    logError(`Aviso métrica anti-bot (block): ${detail}`);
  }
}

export { createBrowserRuntime } from './browser';
export type { BrowserRuntime, BrowserSessionConfig } from './browser';
