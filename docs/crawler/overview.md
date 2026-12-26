> **Resumo**
> Este subarquivo concentra o núcleo de execução do crawler: criação da sessão Patchright, carregamento da página, captura de artefatos e HTML renderizado.
> É o ponto de leitura principal para a etapa inicial do pipeline antes do orquestrador e da infraestrutura de apoio.
> Código: `src/crawler/browser.ts`, `src/crawler/page-loader.ts`, `src/crawler/screenshot.ts`, `src/crawler/html-saver.ts`.

# Módulos do Crawler

Documentação dos módulos que compõem o núcleo de execução do crawler, exceto o `page-preparer` (documentado em [../page-preparation/README.md](../page-preparation/README.md)).

Inclui também a camada anti-bot baseada em `Patchright`, rotação de fingerprint por sessão, delay humanizado e detecção de challenge.
A política de compliance pode usar a UA configurável para todos os requests, validar robots.txt e abortar trackers externos ou navegações bloqueadas. A consulta de robots tem prazo máximo para fetch e leitura do corpo, limita bytes durante o consumo do fluxo e compartilha consultas simultâneas por origem. Regras são comparadas após normalização UTF-8 e de octetos percent-encoded não reservados.

---

## `browser.ts`

Arquivo: `src/crawler/browser.ts`

Cria e gerencia a sessão de browser (Patchright + contexto + página). Encapsula o ciclo de vida para que o orquestrador não precise conhecer detalhes de criação de contexto.

### Interface `BrowserSession`

| Propriedade | Tipo                  | Descrição                              |
|-------------|-----------------------|----------------------------------------|
| `page`      | `Page`                | Página Playwright pronta para uso      |
| `close`     | `() => Promise<void>` | Fecha context e browser na ordem correta |

**Ordem de fechamento:** `context.close()` → `browser.close()`. O context deve fechar primeiro para garantir que todos os handlers de rede sejam encerrados antes do processo do browser.

### Interface `BrowserRuntime`

| Propriedade | Tipo | Descrição |
|---|---|---|
| `runInIsolatedContext` | `<T>(task: (page: Page) => Promise<T>) => Promise<T>` | Cria contexto e página novos por execução, fecha o contexto no término e isola sessão/cookies |
| `close` | `() => Promise<void>` | Fecha o browser compartilhado, quando conectado |

O browser é criado sob demanda no primeiro contexto. Se desconectar, o runtime o fecha e relança antes do próximo contexto.

### `createBrowserSession(config, requestPolicy?): Promise<BrowserSession>`

Lança o Chromium com opções de `headless` e `slowMo`, cria contexto e página, e aplica fingerprint de sessão quando habilitado:

- `userAgent`
- `viewport`
- `locale`
- `Accept-Language` e outros headers
- `isMobile`, `hasTouch` e `deviceScaleFactor`
- A UA de compliance prevalece sobre o fingerprint configurado.
- Quando `requestPolicy` é informado, `context.route('**/*')` avalia requests HTTP(S) elegíveis e aborta trackers ou URLs negados por robots.

### `createBrowserRuntime(config?): Promise<BrowserRuntime>`

Cria um runtime reutilizável para vários jobs. Quem cria o runtime é responsável por chamá-lo em `close()` no bloco `finally`; `runCrawler` cria e fecha seu próprio runtime quando nenhum é fornecido.

---

## `page-loader.ts`

Arquivo: `src/crawler/page-loader.ts`

### `loadPage(page: Page, url: string, beforeNavigationDelay?, requestPolicy?): Promise<void>`

Navega para a URL usando `page.goto()` com:

| Opção        | Valor          | Motivo                                             |
|--------------|----------------|----------------------------------------------------|
| `waitUntil`  | `commit`       | Permite verificar a resposta HTTP antes de aguardar o carregamento |
| `timeout`    | `30000` ms     | Evita travar indefinidamente em sites lentos        |

Quando configurado, executa um delay humanizado antes de navegar.
Antes da navegação, `requestPolicy` pode bloquear a URL por robots ou exceção. Respostas `403` e `429` lançam `HttpResponseBlockedError`, que não é retentável.
Após verificar a resposta e rejeitar esses status bloqueados, aguarda `networkidle` por até `30000` ms.

---

## `screenshot.ts`

Arquivo: `src/crawler/screenshot.ts`

### `captureScreenshot(page, viewport, outputDir): Promise<string>`

Define o tamanho da viewport e captura um screenshot fullpage. Retorna o caminho absoluto do arquivo gerado.

| Parâmetro   | Tipo             | Descrição                              |
|-------------|------------------|----------------------------------------|
| `page`      | `Page`           | Página Playwright                      |
| `viewport`  | `ViewportConfig` | Dimensões e nome (desktop / mobile)    |
| `outputDir` | `string`         | Diretório de saída da sessão           |

**Nome do arquivo:** `screenshot-{viewport.name}.png` (ex: `screenshot-desktop.png`).

**Viewports definidos em `src/types/index.ts`:**

| Constante          | Largura | Altura |
|--------------------|---------|--------|
| `DESKTOP_VIEWPORT` | 1280    | 720    |
| `MOBILE_VIEWPORT`  | 375     | 812    |

---

## `html-saver.ts`

Arquivo: `src/crawler/html-saver.ts`

### `saveHtml(page: Page, outputDir: string): Promise<string>`

Obtém o HTML renderizado via `page.content()` e grava em `{outputDir}/page.html`. Retorna o caminho do arquivo.

> `page.content()` retorna o HTML pós-execução de JavaScript, refletindo o estado real do DOM após toda a preparação.
