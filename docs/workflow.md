# Workflow

> **Resumo**
> Este documento define o fluxo obrigatório de entrega de feature e a Definition of Done do projeto.
> Entradas: qualquer tarefa de implementação, correção ou refatoração.
> Saídas: branch pronta para PR, validações executadas e checklist de conclusão atendido.
> Leitura obrigatória antes de abrir PR ou concluir feature.

## Fluxo de desenvolvimento obrigatório

```
Nova ideia -> Branch -> Implementar -> Testes -> Documentacao -> Safe-Queue -> PR -> Merge -> Excluir branch
```

- **Antes de qualquer código:** entender objetivo e escopo. Perguntar se a tarefa for ambígua.
- **Branch:** criar automaticamente via `git checkout -b <tipo>/<descricao-kebab-case>`, a partir da `main` atualizada. Não esperar o usuário pedir.
- **Implementação:** restrita ao escopo definido. Mudanças fora do escopo -> sinalizar, não fazer.
- **Testes:** toda `feat`, `fix` ou `refactor` exige testes cobrindo happy path, bordas e erros.
- **Safe-queue:** executar antes do merge. Nenhum merge sem safe-queue aprovado.
- **Merge:** via Pull Request para `main`. Nunca push direto. Branches `spike/*` exigem revisão humana explícita.
- **Pular etapa:** se o usuário pedir, obedecer mas alertar o risco.

Tipos de branch: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `spike` (nunca merge sem revisão humana), `hotfix`.
Formato: `<tipo>/<descricao-kebab-case>`, minúsculo, sem acentos/underscores, 2-5 palavras.

## Definition of Done

Uma feature está concluída quando:

- [ ] Implementação finalizada com responsabilidade única
- [ ] Testes unitários criados e passando
- [ ] Cobertura >= 90%
- [ ] Safe-queue executado com sucesso
- [ ] Logs implementados
- [ ] Tratamento de erros implementado
- [ ] Documentação atualizada
- [ ] CHANGELOG atualizado
- [ ] Branch pronta para merge via PR
