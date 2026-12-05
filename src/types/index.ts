import type { ParsedSite } from '../parser';
import type { SiteManifest } from '../manifest-builder';
import type { BrandingExtractionResult } from '../branding-extractor';
import type { ContactExtractionResult } from '../contact-extractor';

export type { ParsedSite };
export type { BrandingExtractionResult };
export type { ContactExtractionResult };

export interface CrawlerConfig {
  url: string;
  domain: string;
  timestamp: string;
  outputDir: string;
  logsDir: string;
  logFileName: string;
}

export interface CrawlerResult {
  url: string;
  outputDir: string;
  screenshotDesktop: string;
  screenshotMobile: string;
  htmlFile: string;
  siteJsonFile: string;
  siteManifest: SiteManifest;
  parsedSite: ParsedSite;
  branding: BrandingExtractionResult;
  contacts: ContactExtractionResult;
}

export interface ViewportConfig {
  width: number;
  height: number;
  name: string;
}

export const DESKTOP_VIEWPORT: ViewportConfig = {
  width: 1280,
  height: 720,
  name: 'desktop',
};

export const MOBILE_VIEWPORT: ViewportConfig = {
  width: 375,
  height: 812,
  name: 'mobile',
};
