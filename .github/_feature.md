# Feature: Task 8 — Conformidade de crawl (MVP enxuto)

## Objetivo
Fazer o crawler usar identidade identificável, respeitar robots.txt, limites de navegação e bloquear trackers em uma visita isolada.
Registrar UA, decisões de robots, horário e status por URL no `site.json`, sem stealth, proxy ou retry automático de 403/429/captcha.
Preservar a Task 7: runtime compartilhado, claim concorrente, timeout e retry só transitório já cobertos na main.

## Fora de escopo
- Execução distribuída, parecer jurídico, stealth, proxy e resolução automática de captcha.
- Retenção automática de `output/`; opt-out de persistência de contatos pessoais fica no roadmap.
- Crawl em massa: cada execução continua limitada a uma sessão de páginas principais.

## Módulos e arquivos afetados
- `src/config/schema.ts`, `src/config/types.ts`: bloco `compliance` e defaults.
- `src/crawler/compliance/*`, `src/crawler/index.ts`, `src/crawler/browser.ts`: parser, cache, UA e interceptação.
- `src/crawler/page-loader.ts`, `src/crawler/page-preparer/*`: navegação e limites de scroll.
- `src/types/index.ts`, `src/manifest-builder/types.ts`, `src/manifest-builder/manifest-builder.ts`: auditoria.
- `src/queue/types.ts`, `src/queue/queue.ts`, `src/queue/consumer.ts`: status bloqueado sem retry.
- `src/__tests__/crawler/compliance/*`, `src/__tests__/crawler/index.test.ts`, `src/__tests__/queue/*`: fixtures locais.
- `script/smoke-real.ts`, `package.json`, `.gitignore`: smoke manual opt-in.
- `docs/compliance.md`, `docs/README.md`, `docs/roadmap.md`: documentação e backlog.

## Contratos novos ou alterados
```ts
interface ComplianceConfig {
  userAgent: string; contactUrl: string;
  robots: { enabled: true; cacheTtlMs: 86400000; maxBytes: 512000; redirectLimit: 5 };
  crawlDelayMs: number; maxPages: number;
  maxScrollSteps: number; maxScrollTimeMs: number;
  blockTrackers: true; captcha: { manualResolve: true; maxConcurrency: 1 };
  domainExceptions: Array<{ domain: string; reason: string }>;
}
type JobStatus = 'pending' | 'running' | 'done' | 'failed' | 'blocked';
interface ComplianceDecision { url: string; at: string; allowed: boolean; source: 'robots'|'origin-fallback'|'exception'; rule: string|null; status: number|null }
interface RobotsResult { allowed: boolean; rule: string|null; reason: 'allow'|'disallow'|'no-agent'|'fallback'|'5xx'|'unreachable'|'blocked-robots' }
interface RobotsClient { isAllowed(url: URL): Promise<RobotsResult>; clearCache?(): void }
```

## Tarefas
- [x] T1 — Configuração e validação: adicionar compliance schema/tipos, contato obrigatório identificável, allowlist com motivo e defaults estritos. Aceite: config inválida falha; defaults 24h/500KiB/redirect 5/página/scroll. Testes: json-file-config.service. Contexto mínimo: #file docs/core.md resumo + `.github/instructions/shared.instructions.md`.
- Decisão T1: contato padrão aponta ao repositório oficial e proteções estritas só podem permanecer ativadas.
- [x] T2 — Parser/cache robots: criar `src/crawler/compliance/robots-client.ts` com Allow/Disallow, `*`, `$`, maior especificidade, bytes, redirect e fallback. Aceite: 4xx liberam; 5xx/erro bloqueiam; cache por origem ≤24h. Testes: servidor HTTP local de fixture. Contexto mínimo: #file docs/crawler/README.md resumo + orchestration somente se necessário.
- Decisão T2: 4xx usa fallback permitido, 5xx/redes/bytes/redirect excessivo bloqueiam; empate Allow/Disallow favorece Allow.
- [x] T3 — Integrar navegação e subrecursos: aplicar robots antes de navegações/requests elegíveis e UA configurável; bloquear trackers analytics externos. Aceite: URL bloqueada vira resultado sem extração/retry; regras aplicadas a subrecursos. Testes: crawler/browser/page-loader. Contexto mínimo: #file docs/crawler/README.md resumo + overview somente se necessário.
- Decisão T3: a UA de compliance prevalece sobre fingerprints; bloqueios de navegação e trackers usam abort no contexto Playwright sem extração ou retry.
- [x] T4 — Limites e respostas: limitar páginas/steps/tempo de scroll; tratar 403/429/captcha sem retry. Aceite: captcha pausa em modo visível com concorrência 1 até resolução manual; 403/429 encerram e marcam bloqueado. Testes: crawler/page-preparer. Contexto mínimo: #file docs/page-preparation/README.md resumo + docs/crawler/README.md resumo.
- Decisão T4: o scroll usa maxScrollTimeMs; 403/429 lançam erro não retentável e captcha visível aguarda resolução manual.
- [x] T5 — Auditoria e fila: adicionar decisões/horários/status ao ManifestBuilder e status `blocked` à fila/consumer. Aceite: `site.json` registra UA e URL auditada; robots/403/429/captcha não entram em retry. Testes: manifest-builder/index/queue/consumer. Contexto mínimo: #file docs/manifest-builder.md resumo + docs/queue/README.md resumo.
- Decisão T5: bloqueios por compliance marcam o job como `blocked` sem consumir retries; o manifesto inclui auditoria opcional com UA e decisões.
- [x] T6 — Fixtures, smoke e docs: criar fixtures robots/403/429/redirect/500/>500KiB, `smoke:real` e lista git-ignored; criar compliance README/roadmap. Aceite: testes locais sem rede; smoke usa sites reais opt-in; docs ligam checklist/pitch/prospecção.
- Decisão T6: fixtures locais cobrem responses, robots e redirect; smoke real exige opt-in explícito e URLs externas ficam fora do Git. Contexto mínimo: #file docs/README.md resumo + docs/workflow.md resumo.

## DoD → teste
| Critério | Prova |
|---|---|
| Implementação responsável + logs/erros | testes compliance/crawler passando; escrita apenas em `src/logger/**` |
| Robots RFC 9309 essencial + cache | fixtures: disallow, allow, wildcard, 404, 500, bytes, redirects |
| Bloqueios sem retry | testes 403/429/robots/captcha e status da fila |
| Auditoria no site.json | testes ManifestBuilder e resultado crawler bloqueado |
| Cobertura, safe-queue e docs | `npm run test:coverage`; `npm run safe-queue`; `npm run check:context` |
| Branch pronta para PR | CHANGELOG, docs compliance/README/roadmap atualizados |

## Docs a atualizar
- Criar `docs/compliance.md`: comportamento, pitch privado, troca de textos/assets, licença de fontes e prospecção poucas mensagens/opção de recusa.
- Adicionar Compliance no índice de `docs/README.md`.
- Registrar retenção automática de output e opt-out de contatos pessoais no backlog de `docs/roadmap.md`.
- Atualizar Core, Crawler, Queue e ManifestBuilder nos contratos diretamente alterados.

## Riscos e decisões em aberto
- Decisões tomadas: captcha pausa em modo visível com concorrência 1; aplicar robots a navegações principais e subrecursos.
- Task 7 já cobre runtime compartilhado, claim por worker, timeout e retry transitório; não duplicar.
- Risco: tracker bloqueado pode impedir recursos legítimos; manter lista estrita e teste por fixture.
- Risco: Crawl-delay por agente/origem varia; validar cabeçalhos case-insensitive e aplicar por origem ao agente configurado.
