---
description: Regras do pipeline de crawl e preparação de página.
applyTo: "src/crawler/**"
---

- Mantenha `src/crawler/index.ts` como único orquestrador da ordem do pipeline.
- Preserve a ordem do pipeline no orquestrador: Browser -> PageLoader -> PagePreparer -> Screenshot -> HtmlSaver -> Parser.
- Não faça módulos internos do crawler chamarem uns aos outros fora do orquestrador.
- Garanta fechamento de sessão Playwright em todos os caminhos, inclusive erro (`try/finally`).
- Em `page-preparer`, steps não propagam exceção: retorne `PreparationStepResult` com `success: false`.
- Registre novos steps no pipeline do `PagePreparationService`; não deixe step órfão.
- Em tasks internas, relance falhas com prefixo de contexto (`<TaskName> failed: ...`).
- Em `screenshot` e `html-saver`, implemente apenas I/O; decisão de quando executar fica no orquestrador.
- Código dentro de `page.evaluate()` roda no browser e não tem acesso ao escopo Node.js.
- Em `page.evaluate()`, evite arrow function atribuída a `const` quando houver risco de helper de build no contexto do browser.

Detalhes: docs/crawler/README.md
