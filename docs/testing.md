# Testing

> **Resumo**
> Este documento concentra as práticas de teste usadas no repositório.
> Base: `vitest.config.ts`, scripts do `package.json` e regras de `testing.instructions.md`.
> Escopo principal dos testes: `src/__tests__/**/*.test.ts`.
> Objetivo operacional: manter cobertura mínima de 90%.

## Contratos

- Runner: `vitest` com `environment: node` e `globals: true`.
- Inclusão de testes: `src/__tests__/**/*.test.ts`.
- Cobertura: provider `v8`, relatórios `text`, `json`, `html`.
- Thresholds mínimos: `lines`, `functions`, `branches`, `statements` em 90%.
- Scripts oficiais:
  - `npm test` -> `vitest run`
  - `npm run test:coverage` -> `vitest run --coverage`
  - `npm run safe-queue` -> `npm test && npm run queue -- queue:run`

## Fluxo

1. Testes são escritos por módulo, em arquivos de escopo correspondente.
2. Cada suite usa `describe`/`it` em português, com frases verbais claras.
3. Dependências externas/estado global são isolados com `vi.mock`, `vi.hoisted`, spies e hooks (`beforeEach`/`afterEach`).
4. Para validação de erro:
  - assíncrono: `rejects.toThrow`
  - síncrono: `toThrow`
5. O comando `safe-queue` só executa fila após a suíte passar.

## Decisões de design

- Regras de estilo de teste foram extraídas para `testing.instructions.md` para manter consistência.
- Asserts específicos são preferidos (`toHaveBeenCalledWith`, `toMatchObject`, etc.).
- Em testes com import dinâmico, `vi.resetModules()` evita acoplamento de cache.
- Em mocks com estado compartilhado, `vi.clearAllMocks()` é usado no `beforeEach`.
- `process.argv` deve ser restaurado quando alterado por testes de CLI.

## Casos de borda

- Testes de fila cobrem duplicidade de URL, prioridade, retries e recuperação de jobs `running`.
- Testes utilitários cobrem entradas inválidas (ex.: protocolo não suportado em URL).
- Spies não restaurados podem vazar estado entre casos; por regra, restaurar em `afterEach`.
- A configuração exclui alguns arquivos da cobertura (`src/cli/index.ts`, por exemplo); qualquer nova exclusão deve vir acompanhada de justificativa e revisão explícita do impacto por módulo no relatório de cobertura.

## Mocks

### Módulos externos (playwright, fs, etc.)

```ts
vi.mock('fs');
```

Para referências dentro do `vi.mock()`, usar `vi.hoisted()`:

```ts
const { mockClose } = vi.hoisted(() => ({ mockClose: vi.fn().mockResolvedValue(undefined) }));
vi.mock('playwright', () => ({ chromium: { launch: vi.fn().mockResolvedValue({ close: mockClose }) } }));
```

### Módulos internos (orquestradores)

```ts
vi.mock('../../crawler/browser', () => ({
  createBrowserSession: vi.fn().mockResolvedValue(mockSession),
}));
```

### Métodos individuais (`fs`, `console`, etc.)

```ts
beforeEach(() => { writeMock = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {}); });
afterEach(() => { writeMock.mockRestore(); });
```

### Factory para objetos complexos (ex: `Page`)

```ts
function makeMockPage(): Partial<Page> & { goto: ReturnType<typeof vi.fn> } {
  return { goto: vi.fn().mockResolvedValue(null) };
}
```

## Asserts

```ts
// ✔ preferir
expect(mock).toHaveBeenCalledOnce();
expect(mock).toHaveBeenCalledWith('/caminho', { recursive: true });
expect(result).toMatchObject({ url: 'https://example.com/' });

// ❌ evitar
expect(mock).toHaveBeenCalled();
expect(result).toBeTruthy();
```

## Ordem de chamadas

```ts
it('chama context.close antes de browser.close', async () => {
  const callOrder: string[] = [];
  mockContext.close.mockImplementation(async () => { callOrder.push('context'); });
  mockBrowser.close.mockImplementation(async () => { callOrder.push('browser'); });
  await session.close();
  expect(callOrder).toEqual(['context', 'browser']);
});
```

## Erros propagados

```ts
// assíncrono
mockDep.mockRejectedValue(new Error('mensagem'));
await expect(minhaFuncao()).rejects.toThrow('mensagem');

// síncrono
expect(() => minhaFuncao()).toThrow('mensagem');
```

## Cobertura mínima por categoria

### Funções puras (utils)
- Happy path, tipo e formato do retorno, entradas inválidas, erro lançado

### Módulos com efeitos colaterais (crawler, filesystem, logger)
- Chama dependência correta (`toHaveBeenCalledWith`), chama uma vez (`toHaveBeenCalledOnce`), retorno esperado, propagação de erros, ordem de chamadas

### Orquestradores (`crawler/index.ts`)
- Shape do resultado (`toMatchObject`), todos os sub-módulos chamados, argumentos corretos, encerramento de recursos

### CLI / Entry points
- Erro de validação de argumento do Commander (ex.: sem argumento) → `process.exit(1)`
- Com URL válida → ação correta; falha no handler → `logError` + `process.exitCode = 1`

### Tasks (`page-preparer`)
- `WaitDomTask`, `WaitFontsTask` e `WaitImagesTask` retornam `Promise<void>`, chamam `page.evaluate` e propagam erro prefixado (`NomeTask failed: ...`)

### Steps (`page-preparer`)
- Retornam `PreparationStepResult` correto em sucesso e em falha
- Validar as chamadas de `page.evaluate` conforme o step; não exigir uma única chamada para steps como `ScrollActivator`
- Para steps com `clickFirstMatch`: `vi.mock('../../../crawler/page-preparer/click-first-match', ...)`

### `PagePreparationService`
- Mockar steps como constructors com `function () {}` (não arrow) no `mockImplementation`
- Injetar steps controláveis via segundo parâmetro do construtor
