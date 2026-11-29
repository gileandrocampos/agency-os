> **Resumo**
> Este módulo orquestra sessões de crawl isoladas, valida URLs, cria pastas de saída únicas e produz artefatos de renderização e análise.
> Entradas: URL do site, configurações globais e runtime opcional de browser.
> Saídas: screenshots, `page.html`, `site.json` e logs em `output/<domain>_<timestamp>/`.
> Dependências: `src/crawler/**`, `src/config/`, `src/filesystem/**`, `src/logger/**`, `src/utils/**`, `src/types/**`.
> Código: `src/crawler/**`, `src/filesystem/**`, `src/logger/**`, `src/config/`, `src/types/**`, `src/utils/**`.

# Crawler

## Índice

| Arquivo | O que contém | Quando ler |
|----------|--------------|------------|
| [overview.md](./overview.md) | Sessão Playwright, carregamento, screenshot e HTML renderizado | Para entender a preparação imediata da página e a captura de artefatos |
| [orchestration.md](./orchestration.md) | Orquestração do fluxo principal, `CrawlerResult` e contrato de `site.json` | Para entender a execução completa e o resultado final |
| [supporting.md](./supporting.md) | Filesystem, logger, validadores, config e tipos compartilhados | Para verificar a infraestrutura de sessão e os contratos da aplicação |
