# Changelog

Todas as mudanças notáveis neste projeto serão documentadas aqui.

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.0.0/).

---

## [0.2.0] — Em progresso

### Added
- `Compliance`: fixtures locais de robots/status/redirect/bytes, smoke real opt-in e documentação operacional de uso responsável
- `Queue`: hardening para próxima etapa de multi-browser com prioridade por job (`low/normal/high`), config específica por job, recuperação automática de jobs `running` após restart, executor injetável no consumer (`QueueJobExecutor`) e reprocessamento manual via `queue:retry`
- `Config`: módulo global com `config.json`, schema validável, defaults automáticos e serviço de leitura/escrita via DI para consumo desacoplado pelos módulos
- `ManifestBuilder`: consolidação de `parseSite()` + `extractMetadata()` em um `site.json` validado e extensível
- `SiteParser`: extração de title, description, language, headings, paragraphs, links e images via cheerio
- `MetadataExtractor`: extração de metadados do `<head>` (title, description, keywords, author, viewport, charset, robots, canonical, Open Graph, Twitter Card)
- `Navigation Extractor`: extração de menu principal, links de footer e classificação de links internos/externos em formato serializável
- `BrandingExtractor`: extração tipada de logo, favicon, paleta de cores, fontes, biblioteca de ícones, framework CSS, tema, espaçamentos, border radius, componentes e padrões de botões
- `ContactExtractor`: extração tipada e deduplicada de telefones, WhatsApp, e-mails, endereço, redes sociais, Google Maps, horários, formulários, CTAs de contato e múltiplas unidades
- `Crawler Anti-Bot`: integração com Patchright como driver, rotação configurável de fingerprint (UA + viewport + platform), delay humanizado reutilizável em navegação/cliques/scroll, detecção de challenge/CAPTCHA sem derrubar execução e persistência de métricas por domínio em JSON (`logs/block-metrics.json`)

---

## [0.1.0] — 2026-06-29

### Added
- CLI com validação de URL
- Sessão Playwright headless (Chromium)
- Carregamento de página com `networkidle`
- Pipeline de preparação de página (`PagePreparer`):
  - `IdleWaiter`: aguarda rede, DOM, fontes e imagens
  - `CookieHandler`: dispensa banners de cookie
  - `OverlayHandler`: fecha modais e pop-ups
  - `ScrollActivator`: ativa lazy load por scroll
- Captura de screenshot fullpage (desktop 1280×720 + mobile 375×812)
- Extração de HTML renderizado (`page.html`)
- Logger com timestamps (console + arquivo)
- Script `safe-crawl` com gate de testes
- Cobertura de testes ≥ 90%
