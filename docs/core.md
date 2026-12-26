# Core

> **Resumo**
> Este documento consolida os módulos compartilhados e estáveis da base.
> Escopo: `config`, `logger`, `types`, `utils` e `filesystem`.
> O foco aqui é o contrato público e o comportamento observado no código atual.
> Não descreve módulos de crawl, parser ou fila.

## Contratos

- `src/config/index.ts` exporta `JsonFileConfigService`, `GLOBAL_CONFIG_SCHEMA` e tipos de configuração.
- `GlobalConfigService` define duas operações: `read()` e `write(config)`.
- `GLOBAL_CONFIG_SCHEMA` define defaults para `storage.logsDir`, `storage.outputDir`, `retry.maxAttempts` e `retry.backoffMs`.
- `GLOBAL_CONFIG_SCHEMA` define também `queue.concurrency.default` (`1`) e `queue.concurrency.max` (`4`) como números inteiros validados no intervalo entre 1 e 4.
- `src/logger/index.ts` expõe logs por contexto (`logStart`, `logQueue`, `logError`), scopes assíncronos e `setSilent` para compatibilidade.
- `LoggerScope` fornece `logFilePath` e `silent` por contexto assíncrono; `createLoggerScope` e `withLoggerScope` isolam logs e não dependem de flip global do silêncio.
- `src/types/index.ts` concentra tipos compartilhados do resultado do crawler (`CrawlerConfig`, `CrawlerResult`) e viewports padrão.
- `src/types/preparation.ts` define o contrato de preparação de página (`PreparationConfig`, `PreparationResult`, `PreparationStep`).
- `src/config/types.ts` define `ComplianceConfig`; o schema global impõe UA e contato identificáveis, robots, limites, bloqueio de trackers e resolução manual de CAPTCHA.
- `src/utils/url-validator.ts` expõe `validateUrl(input)` e `extractDomain(url)`.
- `src/utils/time.ts` expõe `generateTimestamp()` no formato `YYYY-MM-DD_HH-MM-SS`.
- `src/filesystem/index.ts` expõe `ensureDir(dirPath)` e `buildSessionDir(outputBase, domain, timestamp, suffix?)`.

## Fluxo

1. Configuração global é lida por `JsonFileConfigService.read()`.
2. Se `config.json` não existir, o serviço gera defaults via schema e persiste o arquivo.
3. Em `write()`, o patch recebido é mesclado de forma profunda com o estado atual, normalizado e validado.
4. `logger` mantém estado interno (`logFilePath`, `silent`) e grava linhas com timestamp no console e/ou arquivo.
5. `utils` e `filesystem` atuam como utilitários puros/sincronizados para URL, timestamp e caminhos de sessão.

## Decisões de design

- Schema de configuração aceita propriedades adicionais (`additionalProperties: true`) nos blocos principais.
- Normalização e validação são separadas (`normalizeWithSchema` e `validateWithSchema`).
- `logger` usa AsyncLocalStorage para estado por execução concorrente e mantém estado global apenas como fallback de compatibilidade.
- `logQueue` ignora modo silencioso para garantir visibilidade de processamento de fila.
- Tipos de preparação foram centralizados em `src/types/preparation.ts` para reuso entre implementação e testes.

## Casos de borda

- JSON inválido em `config.json` gera erro descritivo (`Arquivo de configuração inválido...`).
- Valores com tipo incorreto no config geram erro com caminho do campo (`$.retry.maxAttempts`, por exemplo).
- Chaves não previstas só são rejeitadas quando um nó do schema usar `additionalProperties: false`.
- `compliance` usa `additionalProperties: false`; `robots.enabled`, `blockTrackers` e `captcha.manualResolve` devem permanecer `true`, e `captcha.maxConcurrency` deve ser `1`.
- Os defaults de compliance são UA identificável, contato do repositório oficial, cache de robots por 24 horas, até 500 KiB, 5 redirects, 1000 ms de crawl delay, 20 páginas e passos de scroll e 30 segundos de scroll.
- `validateUrl` rejeita protocolos fora de `http`/`https` e strings que não formam URL válida.
- `extractDomain` remove apenas prefixo `www.`; outros subdomínios são preservados.
- `initLogger` apenas define o caminho do log; o diretório é criado antes via `ensureDir(config.logsDir)` no setup do crawler e o arquivo `execution.log` é criado no primeiro `appendFileSync`.
