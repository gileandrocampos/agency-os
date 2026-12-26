import { JsonValue } from './types';

export type ConfigSchemaType = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null';

export interface ConfigSchemaNode {
  type: ConfigSchemaType;
  defaultValue?: JsonValue;
  properties?: Record<string, ConfigSchemaNode>;
  items?: ConfigSchemaNode;
  additionalProperties?: boolean;
  minimum?: number;
  maximum?: number;
  integer?: boolean;
  validate?: (value: JsonValue) => string | null;
}

const DEFAULT_FINGERPRINTS: JsonValue[] = [
  {
    name: 'chrome-win11-desktop',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
    viewportWidth: 1366,
    viewportHeight: 768,
    platform: 'Windows',
    locale: 'pt-BR',
    acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  },
  {
    name: 'chrome-macos-desktop',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
    viewportWidth: 1440,
    viewportHeight: 900,
    platform: 'macOS',
    locale: 'pt-BR',
    acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 2,
  },
  {
    name: 'chrome-linux-desktop',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
    viewportWidth: 1536,
    viewportHeight: 864,
    platform: 'Linux',
    locale: 'pt-BR',
    acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  },
  {
    name: 'safari-iphone15',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    viewportWidth: 393,
    viewportHeight: 852,
    platform: 'iOS',
    locale: 'pt-BR',
    acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  },
  {
    name: 'chrome-android-pixel7',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Mobile Safari/537.36',
    viewportWidth: 412,
    viewportHeight: 915,
    platform: 'Android',
    locale: 'pt-BR',
    acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.625,
  },
  {
    name: 'chrome-win10-wide',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    viewportWidth: 1920,
    viewportHeight: 1080,
    platform: 'Windows',
    locale: 'pt-BR',
    acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  },
];

const DEFAULT_CHALLENGE_PATTERNS: JsonValue[] = [
  'cloudflare',
  'datadome',
  'just a moment',
  'attention required',
  'verify you are human',
  'captcha',
];

export const GLOBAL_CONFIG_SCHEMA: ConfigSchemaNode = {
  type: 'object',
  additionalProperties: true,
  properties: {
    storage: {
      type: 'object',
      additionalProperties: true,
      properties: {
        logsDir: { type: 'string', defaultValue: 'logs' },
        outputDir: { type: 'string', defaultValue: 'output' },
      },
    },
    browser: {
      type: 'object',
      additionalProperties: true,
      properties: {
        headless: { type: 'boolean', defaultValue: false },
        slowMoMs: { type: 'number', defaultValue: 500 },
        antiBot: {
          type: 'object',
          additionalProperties: true,
          properties: {
            enabled: { type: 'boolean', defaultValue: true },
            stealth: { type: 'boolean', defaultValue: true },
            rotateFingerprint: { type: 'boolean', defaultValue: true },
            fingerprints: {
              type: 'array',
              defaultValue: DEFAULT_FINGERPRINTS,
              items: {
                type: 'object',
                additionalProperties: true,
                properties: {
                  name: { type: 'string' },
                  userAgent: { type: 'string' },
                  viewportWidth: { type: 'number' },
                  viewportHeight: { type: 'number' },
                  platform: { type: 'string' },
                  locale: { type: 'string' },
                  acceptLanguage: { type: 'string' },
                  isMobile: { type: 'boolean' },
                  hasTouch: { type: 'boolean' },
                  deviceScaleFactor: { type: 'number' },
                },
              },
            },
            humanizedDelay: {
              type: 'object',
              additionalProperties: true,
              properties: {
                enabled: { type: 'boolean', defaultValue: true },
                minMs: { type: 'number', defaultValue: 300 },
                maxMs: { type: 'number', defaultValue: 1200 },
              },
            },
            challengeDetection: {
              type: 'object',
              additionalProperties: true,
              properties: {
                enabled: { type: 'boolean', defaultValue: true },
                patterns: {
                  type: 'array',
                  defaultValue: DEFAULT_CHALLENGE_PATTERNS,
                  items: { type: 'string' },
                },
              },
            },
            blockMetrics: {
              type: 'object',
              additionalProperties: true,
              properties: {
                enabled: { type: 'boolean', defaultValue: true },
                fileName: { type: 'string', defaultValue: 'block-metrics.json' },
              },
            },
          },
        },
      },
    },
    network: {
      type: 'object',
      additionalProperties: true,
      defaultValue: {},
    },
    locale: {
      type: 'object',
      additionalProperties: true,
      defaultValue: {},
    },
    logging: {
      type: 'object',
      additionalProperties: true,
      defaultValue: {},
    },
    terminal: {
      type: 'object',
      additionalProperties: true,
      defaultValue: {},
    },
    integrations: {
      type: 'object',
      additionalProperties: true,
      defaultValue: {},
    },
    retry: {
      type: 'object',
      additionalProperties: true,
      properties: {
        maxAttempts: { type: 'number', defaultValue: 3 },
        backoffMs: { type: 'number', defaultValue: 1000 },
      },
    },
    compliance: {
      type: 'object',
      additionalProperties: false,
      validate: (value) => {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          return null;
        }
        if (typeof value.userAgent !== 'string' || value.userAgent.trim() === '') {
          return 'userAgent deve identificar o crawler';
        }
        if (typeof value.contactUrl !== 'string') {
          return 'contactUrl deve ser uma URL HTTP(S) identificável';
        }
        try {
          const contactUrl = new URL(value.contactUrl);
          if (contactUrl.protocol !== 'http:' && contactUrl.protocol !== 'https:') {
            return 'contactUrl deve ser uma URL HTTP(S) identificável';
          }
        } catch {
          return 'contactUrl deve ser uma URL HTTP(S) identificável';
        }
        if (value.robots === null || typeof value.robots !== 'object' || Array.isArray(value.robots)) {
          return null;
        }
        if (value.robots.enabled !== true) {
          return 'robots.enabled deve ser true';
        }
        if (value.blockTrackers !== true) {
          return 'blockTrackers deve ser true';
        }
        if (value.captcha === null || typeof value.captcha !== 'object' || Array.isArray(value.captcha)) {
          return null;
        }
        if (value.captcha.manualResolve !== true) {
          return 'captcha.manualResolve deve ser true';
        }
        if (value.captcha.maxConcurrency !== 1) {
          return 'captcha.maxConcurrency deve ser 1';
        }
        return null;
      },
      properties: {
        userAgent: {
          type: 'string',
          defaultValue: 'AgencyOS/1.0 (+https://github.com/gileandrocampos/agency-os)',
        },
        contactUrl: {
          type: 'string',
          defaultValue: 'https://github.com/gileandrocampos/agency-os',
        },
        robots: {
          type: 'object',
          additionalProperties: false,
          properties: {
            enabled: { type: 'boolean', defaultValue: true },
            cacheTtlMs: { type: 'number', defaultValue: 86400000, minimum: 0, integer: true },
            maxBytes: { type: 'number', defaultValue: 512000, minimum: 1, integer: true },
            redirectLimit: { type: 'number', defaultValue: 5, minimum: 0, integer: true },
          },
        },
        crawlDelayMs: { type: 'number', defaultValue: 1000, minimum: 0, integer: true },
        maxPages: { type: 'number', defaultValue: 20, minimum: 1, integer: true },
        maxScrollSteps: { type: 'number', defaultValue: 20, minimum: 1, integer: true },
        maxScrollTimeMs: { type: 'number', defaultValue: 30000, minimum: 1, integer: true },
        blockTrackers: { type: 'boolean', defaultValue: true },
        captcha: {
          type: 'object',
          additionalProperties: false,
          properties: {
            manualResolve: { type: 'boolean', defaultValue: true },
            maxConcurrency: { type: 'number', defaultValue: 1, minimum: 1, maximum: 1, integer: true },
          },
        },
        domainExceptions: {
          type: 'array',
          defaultValue: [],
          items: {
            type: 'object',
            additionalProperties: false,
            validate: (value) => {
              if (typeof value !== 'object' || value === null || Array.isArray(value)) {
                return null;
              }
              if (typeof value.domain !== 'string' || value.domain.trim() === '') {
                return 'domain deve ser informado';
              }
              if (typeof value.reason !== 'string' || value.reason.trim() === '') {
                return 'reason deve ser informada';
              }
              return null;
            },
            properties: {
              domain: { type: 'string' },
              reason: { type: 'string' },
            },
          },
        },
      },
    },
    queue: {
      type: 'object',
      additionalProperties: true,
      validate: (value) => {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          return null;
        }
        const concurrency = value.concurrency;
        if (typeof concurrency !== 'object' || concurrency === null || Array.isArray(concurrency)) {
          return null;
        }
        const defaultValue = concurrency.default;
        const maxValue = concurrency.max;
        if (
          typeof defaultValue === 'number' &&
          typeof maxValue === 'number' &&
          defaultValue > maxValue
        ) {
          return 'default não pode ser maior que max';
        }
        return null;
      },
      properties: {
        concurrency: {
          type: 'object',
          additionalProperties: true,
          properties: {
            default: { type: 'number', defaultValue: 1, minimum: 1, maximum: 4, integer: true },
            max: { type: 'number', defaultValue: 4, minimum: 1, maximum: 4, integer: true },
          },
        },
      },
    },
  },
};
