# Compliance

> **Resumo**
> Este documento orienta o uso responsável do crawler em visitas identificáveis e com limites explícitos.
> Entradas: configuração de compliance, URL visitada e respostas HTTP do alvo.
> Saídas: auditoria no manifesto, decisões de robots e bloqueios sem retry automático.

## Comportamento

- O crawler envia uma UA identificável configurada e registra a decisão por URL.
- `robots.txt` é consultado por origem e cacheado até o TTL configurado.
- Navegações e subrecursos externos elegíveis seguem a mesma política; trackers analytics são bloqueados.
- Respostas 4xx de `robots.txt`, exceto respostas 5xx, usam fallback permitido; 5xx, rede indisponível, arquivo acima do limite ou redirect excessivo bloqueiam a origem.
- Exceções de domínio exigem domínio e motivo explícitos na configuração.
- Limites de páginas, scroll e tempo evitam sessões excessivas.
- Respostas 403 e 429 encerram a execução como `blocked`, sem retry.
- CAPTCHA aguarda resolução manual apenas em execução visível e com concorrência limitada.

## Prospecção responsável

- Use o crawler com um objetivo comercial específico e mensagens privadas poucas e relevantes.
- Consulte o conteúdo público sem reproduzir bases inteiras, textos ou ativos protegidos.
- Trocas de textos ou assets devem respeitar licença, autoria e pedido explícito do titular.
- Permita recusa e remoção de contatos ou dados pessoais compartilhados indevidamente.
- Links reais de smoke devem ser opt-in: copie `script/smoke-real.urls.example.txt` para `script/smoke-real.urls.txt` e execute `smoke:real`.

## Checklist

- [ ] Informar URL, finalidade e prazo da prospecção.
- [ ] Confirmar UA e contato identificáveis.
- [ ] Validar robots.txt e exceções de domínio com justificativa.
- [ ] Respeitar 403, 429, redirect, 5xx e CAPTCHA sem bypass.
- [ ] Confirmar licença antes de reutilizar textos ou assets.
- [ ] Oferecer opção clara de recusa.
