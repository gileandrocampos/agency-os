> **Resumo**
> Este arquivo reúne as operações de CRUD da fila e o consumer de processamento concorrente.
> É o ponto de leitura para consultar a API pública, o claim atômico, regras de retry e o ciclo de execução dos jobs.
> Código: `src/queue/queue.ts` e `src/queue/consumer.ts`.

## Funções de CRUD (`queue.ts`)

### `enqueue(input): EnqueueResult`

Adiciona uma URL à fila. Se a URL já existir, retorna o job existente sem criar um duplicado.

**Parâmetros:**

| Campo           | Tipo     | Padrão | Descrição               |
|-----------------|----------|--------|-------------------------|
| `url`           | `string` | —      | URL a enfileirar        |
| `company_name`  | `string` | `null` | Nome da empresa         |
| `priority`      | `JobPriority` | `normal` | Prioridade do job     |
| `config`        | `CrawlJobConfig` | `null` | Config específica do job |
| `max_attempts`  | `number` | `1`    | Máximo de tentativas    |

**Retorno:**

```ts
type EnqueueResult =
  | { created: true; job: Job }
  | { created: false; reason: 'duplicate'; existingJob: Job };
```

---

### `list(filter?): Job[]`

Lista todos os jobs, com filtro opcional por status.

```ts
list()                        // todos
list({ status: 'pending' })  // só pendentes
```

---

### `claimNextPending(): Job | null`

Reserva o próximo job pendente em uma única instrução SQL atômica e o marca como `running`. O desempate preserva a ordenação por tentativas, prioridade, `updated_at` e `created_at`.

### `getNext(): Job | null`

Alias temporário de compatibilidade para `claimNextPending()`.

---

### `markDone(id: string): void`

Marca o job como `done`.

---

### `markFailed(id: string, errorMessage: string): void`

Incrementa `attempts`. Se `attempts < max_attempts`, o job volta para `pending` (retry automático). Caso contrário, muda para `failed` e persiste a mensagem de erro.

Lança `Error` se o `id` não existir.

### `markBlocked(id: string, errorMessage: string): void`

Marca o job como `blocked`, incrementa `attempts` e persiste a mensagem. Bloqueios de compliance (robots, 403, 429 ou CAPTCHA/challenge) não são enviados a retry automático.

---

### `recoverRunningJobs(): number`

Reencaminha para `pending` apenas jobs `running` sem renovação de lease nos últimos cinco minutos (útil em restart após crash). Retorna quantidade de jobs recuperados.

---

### `retryFailedByUrl(url: string): boolean`

Move um job `failed` para `pending`, reseta `attempts` e limpa `error`. Retorna `true` quando houve atualização.

---

### `countPending(): number`

Retorna o total de jobs com status `pending`.

---

### `findByUrl(url: string): Job | undefined`

Busca um job pela URL. Retorna `undefined` se não encontrado.

---

## Consumer (`consumer.ts`)

### `processQueue(executor?, options?): Promise<void>`

Por padrão usa o executor de crawler e processa a fila com concorrência 1. `options.concurrency` habilita um pool de workers, limitado pelo valor informado:

1. Recupera jobs `running` com lease expirado via `recoverRunningJobs()`.
2. Conta os pendentes com `countPending()`.
3. Cada worker chama atomicamente `claimNextPending()` até não haver jobs disponíveis.
4. Executa o job, renovando o lease, e chama `markDone()`, `markFailed()` ou `markBlocked()`.
   Se o crawler retornar `null` ou um erro com a marca explícita `complianceBlocked = true`, o consumer usa `blocked` sem consumir retry.
   O texto da mensagem não é usado para classificar bloqueios; erros comuns que mencionam 403, robots ou CAPTCHA continuam sujeitos ao retry normal.
5. Aguarda todos os workers terminarem antes de propagar uma falha de worker.
6. Exibe resumo final via `logQueue()`.

`executor` pode ser injetado via interface `QueueJobExecutor` ou função que recebe a URL. Jobs com retry podem ser executados novamente na mesma execução da fila.
