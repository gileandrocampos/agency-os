# Roadmap

> **Resumo**
> Planejamento evolutivo por versao do produto, com entregas concluidas e proximas etapas.
> Entradas: estado atual dos modulos e prioridades de produto.
> Saidas: backlog versionado e direcao tecnica por ciclo.
> Dependencias: capacidades atuais de CLI, crawler, parser, queue e output.
> Codigo: `src/**`.

## v0.1.0 — Núcleo de crawl (atual)

- [x] CLI com validação de URL
- [x] Sessão Playwright headless (Chromium)
- [x] Carregamento de página com `networkidle`
- [x] Pipeline de preparação de página (PagePreparer)
  - [x] IdleWaiter: rede, DOM, fontes, imagens
  - [x] CookieHandler: dispensa banners de cookie
  - [x] OverlayHandler: fecha modais e pop-ups
  - [x] ScrollActivator: ativa lazy load por scroll
- [x] Captura de screenshot fullpage (desktop 1280×720 + mobile 375×812)
- [x] Extração de HTML renderizado
- [x] Logger com timestamps (console + arquivo)
- [x] Script `safe-queue` com gate de testes
- [x] Cobertura de testes ≥ 90%
- [x] Benchmark comparativo entre execução sequencial e concorrente usando dataset local versionado
- [x] Conformidade responsável de crawl: UA identificável, robots.txt, limites, bloqueio de trackers, auditoria e status `blocked`

---

## Próximas versões (planejado)

### v0.2.0 Parser
- [x] Gerar site.json
- [x] ManifestBuilder: consolidar parser + metadata em um contrato estável
- [x] SiteParser: extração de title, description, language, headings, paragraphs, links e images (cheerio)
- [x] MetadataExtractor: extração de metadados do `<head>` (title, description, keywords, author, viewport, charset, robots, canonical, Open Graph, Twitter Card)
- [ ] Extrair textos
- [x] Contatos
- [x] Menu
- [ ] Imagens
- [x] Cores (BrandingExtractor)
- [x] Fontes (BrandingExtractor)
- [x] BrandingExtractor: logo, favicon, framework CSS, biblioteca de ícones, tema, componentes e botões

### v0.3.0 — Auditoria técnica
- [ ] Análise de SEO (meta tags, headings, canonical, Open Graph)
- [ ] Auditoria de performance (recursos pesados, imagens sem dimensões)
- [ ] Relatório em JSON/HTML
- [ ] Lighthouse

### v0.4.0 — Geradores para criação da nova página.
- [ ] briefing.md
- [ ] wireframe.md
- [ ] design-system.md
- [ ] prompt.md

### v0.5.0 — Interface
- [ ] Dashboard com histórico
- [ ] Lista de análises
- [ ] Visualização das screenshots
- [ ] Download do pacote completo

### v1.0.0 - Assistente de Freelas
- [ ] Pipeline completa com um clique
- [ ] Templates de propostas comerciais
- [ ] Comparação Antes x Depois

### Backlog transversal de conformidade
- [ ] Avaliar retenção automática de `output/` e limpeza por prazo configurável
- [ ] Avaliar opt-out explícito para persistência de contatos pessoais
