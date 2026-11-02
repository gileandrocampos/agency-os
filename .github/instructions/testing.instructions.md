---
description: Regras obrigatórias para testes unitários e de integração local.
applyTo: "src/__tests__/**"
---

- Mantenha correspondência de escopo: teste de um módulo por arquivo.
- Escreva `describe` e `it` em português, com frase verbal clara.
- Isole módulos externos com `vi.mock()` e limpe estado compartilhado com `vi.clearAllMocks()`.
- Prefira asserts específicos (`toHaveBeenCalledOnce`, `toHaveBeenCalledWith`, `toMatchObject`).
- Verifique ordem de chamadas quando a sequência impactar o contrato (ex.: fechamento de recursos).
- Em erros assíncronos, valide com `rejects.toThrow`; em síncronos, valide com `toThrow`.

Detalhes: docs/testing.md
