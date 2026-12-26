> **Resumo**
> Este arquivo documenta o fluxo central do crawler, incluindo a função pública de execução, a estrutura do resultado e o contrato do `site.json`.
> É o ponto de leitura para entender a ordem de execução e os artefatos gerados pela sessão.
> Código: `src/crawler/index.ts`; artefatos em `output/<domain>_<timestamp>/`.

## `index.ts` (orquestrador)

Arquivo: `src/crawler/index.ts`

Ponto central que combina todas as camadas em um fluxo coeso.

### `runCrawler(rawUrl: string, configService?, runtime?): Promise<CrawlerResult | null>`

Função pública exportada. Pode receber configuração injetada e um `BrowserRuntime` compartilhado pela fila.

**Fluxo interno:**

```
1. buildConfig(rawUrl)       — valida URL, extrai domínio, gera timestamp, monta paths
2. setupSession(config)      — cria diretórios, inicializa logger em arquivo exclusivo da sessão
3. logStart / logUrl / logDir
4. executeCrawl(config)
     a. runtime.runInIsolatedContext()
     b. aplica ComplianceRequestPolicy/robots e UA configurável antes da navegação
     c. loadPage(page, config.url)
     d. detectChallenge(page)
        - se detectar, registra métricas de bloqueio e encerra com `null`
     e. PagePreparationService.prepare(page), respeitando limites de páginas e scroll da compliance
     f. captura screenshots, salva HTML e mantém artefatos
     g. context.close() ao sair do contexto isolado
     h. browser é relançado se desconectar e fechado pela entidade que criou o runtime
5. logSuccess
6. return CrawlerResult (ou `null` se challenge for detectado)
```

### Fluxo Anti-Bot

Configuração em `config.json` (`browser.antiBot`):

- `enabled`: ativa a camada anti-bot
- `stealth`: controla a aplicação de fingerprint
- `rotateFingerprint`: seleciona um fingerprint por sessão
- `fingerprints`: perfis de navegador com user agent, viewport, plataforma e locale
- `humanizedDelay`: intervalo aleatório antes da navegação e de ações de preparação
- `challengeDetection`: padrões usados para identificar bloqueios ou CAPTCHA
- `blockMetrics`: persistência de tentativas e bloqueios por domínio

A detecção de challenges no HTML exige marcadores fortes da página de bloqueio.
Menções comuns ao provedor, scripts do CDN e widgets CAPTCHA embutidos em páginas
navegáveis não são tratados como bloqueio.

As métricas por domínio são persistidas em `logs/block-metrics.json` (ou no arquivo configurado), com tentativas, bloqueios, timestamps e tipo do challenge.
Os logs de execução são gravados em arquivos exclusivos por sessão dentro de `logs/`; as métricas por domínio permanecem agregadas no diretório global de logs.

### `CrawlerResult`

| Propriedade         | Tipo     | Descrição                          |
|---------------------|----------|------------------------------------|
| `url`               | `string` | URL crawleada (normalizada)        |
| `outputDir`         | `string` | Caminho da pasta de saída          |
| `screenshotDesktop` | `string` | Caminho do screenshot desktop      |
| `screenshotMobile`  | `string` | Caminho do screenshot mobile       |
| `htmlFile`          | `string` | Caminho do arquivo page.html       |
| `siteJsonFile`      | `string`        | Caminho do arquivo site.json       |
| `siteManifest`      | `SiteManifest`  | Manifesto consolidado do site       |

### `site.json`

Arquivo: `output/<domain>_<timestamp>/site.json`

Estrutura base:

```json
{
     "schemaVersion": "1.0.0",
     "source": { "url": "...", "domain": "...", "timestamp": "...", "outputDir": "...", "userAgent": "...", "artifacts": {} },
     "compliance": { "userAgent": "...", "status": "done", "decisions": [] },
     "content": { "language": null, "headings": [], "paragraphs": [], "links": [], "navigation": {}, "images": [] },
     "analysis": { "seo": { "metadata": {}, "audit": {} }, "ux": { "audit": {} }, "performance": { "audit": {} } },
     "generators": { "designSystem": {}, "wireframes": {} },
     "integrations": { "ai": {}, "googleMaps": {} },
     "platform": { "saas": {} }
}
```

O ManifestBuilder valida o contrato, consolida os dados sem duplicação e reserva espaços vazios para módulos futuros.
