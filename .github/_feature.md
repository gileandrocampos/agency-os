# Feature: Crawler Multi-browser

## Objetivo
Elevar throughput local com isolamento forte de sessão e previsibilidade operacional.
Preparar base para escala de produto (futuro SaaS/UI) sem quebrar contratos atuais.
Manter compatibilidade: default segue concorrência 1.

## Fora de escopo
Execução distribuída/multi-máquina e orquestração remota.

## Módulos e arquivos afetados
src/config/types.ts; src/config/schema.ts; src/crawler/browser.ts; src/crawler/index.ts; src/filesystem/index.ts; src/logger/index.ts; src/queue/storage.ts; src/queue/types.ts; src/queue/queue.ts; src/queue/consumer.ts; src/queue/index.ts; src/application/run-queue.usecase.ts; src/cli/index.ts; .github/instructions/queue.instructions.md; .github/instructions/shared.instructions.md; src/__tests__/config/json-file-config.service.test.ts; src/__tests__/crawler/browser.test.ts; src/__tests__/crawler/index.test.ts; src/__tests__/queue/queue.test.ts; src/__tests__/queue/consumer.test.ts.

## Contratos novos ou alterados
type QueueConcurrencyConfig = { default: number; max: number }.
interface GlobalConfig { queue: { concurrency: QueueConcurrencyConfig } }.
interface BrowserRuntime { runInIsolatedContext<T>(task: (page: Page) => Promise<T>): Promise<T>; close(): Promise<void> }.
function createBrowserRuntime(config?: BrowserSessionConfig): Promise<BrowserRuntime>.
function runCrawler(rawUrl: string, configService?: GlobalConfigService, runtime?: BrowserRuntime): Promise<CrawlerResult | null>.
function buildSessionDir(outputBase: string, domain: string, timestamp: string, suffix?: string): string.
function claimNextPending(): Job | null.
function processQueue(executor?: QueueJobExecutor | ((url: string) => Promise<unknown>), options?: { concurrency?: number }): Promise<void>.

## Regras de rollout
Nenhum caminho com concorrência efetiva > 1 fica acessível antes da conclusão da T4.

## Tarefas
- [x] T1 Baseline sequencial local (<=5 arquivos): benchmark com servidor HTTP local de fixtures + latência artificial configurável, dataset fixo versionado e saída JSON; sem sites reais. Aceite: reproduzível e estável com concorrência 1. Testes: parser/agregador do resultado JSON e leitura do dataset. Contexto mínimo: #package.json #src/cli/index.ts #src/application/run-queue.usecase.ts. Doc Resumo: docs/queue/README.md.
- Desvio T1: benchmark isolado em script e módulo de aplicação, sem alterar CLI ou use case de fila nesta etapa.
- [x] T2 Config de concorrência (<=5 arquivos): adicionar queue.concurrency.default/max no schema/tipos com default=1 e max inicial=4 (validado). Aceite: inválidos falham com erro descritivo; sem config mantém comportamento atual. Testes: json-file-config.service cobrindo default/faixa/rejeição. Contexto mínimo: #src/config/types.ts #src/config/schema.ts #src/config/json-file-config.service.ts. Doc Resumo: docs/core.md.
- Desvio T2: validação genérica de faixa/inteiro no schema processor e regra adicional de default <= max.
- [x] T3 BrowserRuntime resiliente (<=5 arquivos): browser reutilizável por execução da fila, contexto novo por job, relançar browser ao desconectar/cair; runtime criado uma vez por quem orquestra e fechado em finally por quem criou. Aceite: sem vazamento de sessão entre jobs, recovery de queda validado por teste, fechamento garantido em erro. Testes: browser/index e crawler/index para isolamento, recovery e ordem de close. Contexto mínimo: #src/crawler/browser.ts #src/crawler/index.ts #src/application/run-queue.usecase.ts. Doc Resumo: docs/crawler/README.md.
- Desvio T3: runtime lazy, cria o browser apenas no primeiro contexto isolado e fecha contextos a cada job.
- [x] T4 Hardening pré-paralelo (<=5 arquivos): logger com escopo (sem flip global de silent entre jobs) e buildSessionDir sempre único para mesmo domínio/timestamp em paralelo. Aceite: não há interferência de logs entre execuções; diretórios não colidem. Testes: logger/index + filesystem/index + crawler/index. Contexto mínimo: #src/logger/index.ts #src/filesystem/index.ts #src/crawler/index.ts. Doc Resumo: docs/core.md e docs/crawler/README.md.
- Desvio T4: scopes assíncronos no logger e remoção do setSilent da fila; nomes de sessão reservados em memória e por existência no filesystem.
- [x] T5 Claim atômico na fila (<=5 arquivos): implementar claim em uma única instrução SQL atômica compatível com driver síncrono atual; ajustar queue.ts, storage.ts, types.ts. Aceite: sem duplicidade de claim sob corrida; sem regressão de retry/status. Testes: queue/queue para disputa e consistência. Contexto mínimo: #src/queue/queue.ts #src/queue/storage.ts #src/queue/types.ts. Doc Resumo: docs/queue/README.md.
- Desvio T5: claim implementado como um único UPDATE ... RETURNING; getNext permanece como alias temporário de compatibilidade.
- [x] T6 Worker pool + wiring runtime + CLI (<=5 arquivos): habilitar processamento com N workers respeitando limite, plugar runtime único da execução e expor flag --concurrency na CLI (respeitando min=1 e max do config). Aceite: teste prova que nunca existem mais que N execuções simultâneas; semântica de done/failed/retry preservada. Testes: queue/consumer focado em limite de simultaneidade e encerramento. Contexto mínimo: #src/queue/consumer.ts #src/application/run-queue.usecase.ts #src/crawler/index.ts #src/cli/index.ts. Doc Resumo: docs/queue/README.md e docs/application.md.
- Desvio T6: worker pool usa claim atômico por worker e runtime Playwright permanece único e fechado pelo use case.
- [x] T7 Benchmark comparativo final (<=5 arquivos): executar paralelo vs baseline com o mesmo dataset local da T1 e publicar JSON comparativo. Aceite: relatório com tempo total, tempo médio por URL e ganho percentual; sem sites reais. Testes: validação de esquema do relatório comparativo. Contexto mínimo: #package.json #src/application/run-queue.usecase.ts #src/queue/consumer.ts. Doc Resumo: docs/queue/README.md.
- Desvio T7: comparação usa fetch HTTP local sobre o mesmo dataset da T1, sem orquestrar a fila de jobs, com 4 workers como padrão e JSON em output/baseline-benchmark-comparison.json.

## Docs a atualizar ao final
docs/queue/README.md; docs/crawler/README.md; docs/core.md; docs/application.md; docs/product.md (se citar execução sequencial); docs/roadmap.md (marcar Task 7).

## Instruções internas a atualizar
.github/instructions/queue.instructions.md (remover restrição de consumo sequencial por getNext após T6).
.github/instructions/shared.instructions.md (adicionar regra de logger com escopo e evitar dependência em estado global para concorrência).

## Riscos e decisões em aberto
Risco: contenção SQLite em alta carga; mitigar com claim curto e testes de corrida.
Risco: throughput maior elevar bloqueio anti-bot; manter limite conservador e métricas por domínio.
Risco: regressão de UX de logs em terminal com workers.
Decisão tomada: expor flag --concurrency na CLI.
Decisão tomada: max inicial de concorrência no schema = 4.
