import type {
  Heading,
  Image,
  Link,
  NavigationData,
  ParsedSite,
  SiteMetadata,
} from '../parser';
import type { BrandingExtractionResult } from '../branding-extractor';
import type { ContactExtractionResult } from '../contact-extractor';

export type EmptySection = Record<string, never>;

export interface ManifestArtifacts {
  htmlFile: string;
  screenshots: {
    desktop: string;
    mobile: string;
  };
}

export interface ManifestSource {
  url: string;
  domain: string;
  timestamp: string;
  outputDir: string;
  artifacts: ManifestArtifacts;
  userAgent?: string | null;
}

export interface ComplianceDecision {
  url: string;
  at: string;
  allowed: boolean;
  source: 'robots' | 'origin-fallback' | 'exception';
  rule: string | null;
  status: number | null;
}

export interface ManifestComplianceAudit {
  userAgent: string;
  status: 'done' | 'blocked' | 'failed';
  decisions: ComplianceDecision[];
}

export interface ManifestSeoAnalysis {
  metadata: SiteMetadata;
  audit: EmptySection;
}

export interface ManifestUxAnalysis {
  audit: EmptySection;
}

export interface ManifestPerformanceAnalysis {
  audit: EmptySection;
}

export interface ManifestAnalysis {
  seo: ManifestSeoAnalysis;
  ux: ManifestUxAnalysis;
  performance: ManifestPerformanceAnalysis;
}

export interface ManifestGenerators {
  designSystem: EmptySection;
  wireframes: EmptySection;
}

export interface ManifestIntegrations {
  ai: EmptySection;
  googleMaps: EmptySection;
}

export interface ManifestPlatform {
  saas: EmptySection;
}

export interface ManifestContent {
  language: string | null;
  headings: Heading[];
  paragraphs: string[];
  links: Link[];
  navigation: NavigationData;
  images: Image[];
  contact: ContactExtractionResult;
}

export interface SiteManifest {
  schemaVersion: string;
  source: ManifestSource;
  compliance?: ManifestComplianceAudit;
  content: ManifestContent;
  branding: BrandingExtractionResult;
  analysis: ManifestAnalysis;
  generators: ManifestGenerators;
  integrations: ManifestIntegrations;
  platform: ManifestPlatform;
}

export interface ManifestBuilderInput {
  url: string;
  domain: string;
  timestamp: string;
  outputDir: string;
  compliance?: ManifestComplianceAudit;
  htmlFile: string;
  screenshotDesktop: string;
  screenshotMobile: string;
  parsedSite: ParsedSite;
  metadata: SiteMetadata;
  branding: BrandingExtractionResult;
  contacts: ContactExtractionResult;
}