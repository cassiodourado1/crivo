# Estado final do M1

> Registro de 16–17/11/2026. Código no `main` em `c54dba3` (merge dos PRs #3 e #4; conteúdo
> idêntico ao commit `3b308a9`). **O M1 não tem aceite do supervisor e a validação externa
> está incompleta.** Nada abaixo deve ser lido como conformidade WCAG de qualquer site.

## Implementado e verificado localmente

- Contrato `findings.json` 0.2.0 e migração 0.1.0 → 0.2.0 (`validador migrar`).
- 13 checkIds do catálogo M1 v3: `axe-wcag`, `axe-best-practice`; 10 regras próprias
  avaliativas (`content-page-title`, `content-page-language`, `content-link-accessible-name`,
  `content-image-alternative` conclusivas; `content-link-purpose`, `content-heading-structure`,
  `content-landmarks`, `content-zoom`, `media-captions`, `media-autoplay-audio` de revisão
  humana); 1 informativa (`content-new-window`).
- Descoberta de páginas (`--paginas`) e estados `loaded`, `menu-open`, `modal-open` e
  `form-empty-validated`, com contexto descartável por unidade interativa.
- Verificação no commit `3b308a9`: `pnpm build` e `pnpm lint` sem erros; `pnpm test` com
  17 arquivos e 245 testes aprovados; CLI contra o fixture com os três exemplos de
  `docs/exemplos/` validados no contrato 0.2.0.

## Validação externa — incompleta

| Site | Situação |
|---|---|
| faifaculdade.com.br | Executada (`--paginas 6`, ~15 min): 6 páginas, estados `loaded` e `menu-open` (celular, 4 páginas), 164 unidades, cobertura conclusiva 37/64. 39 unidades `not-verified`, todas por tempo de carregamento acima de 30 s. **Achados sem revisão manual: nenhum foi classificado como verdadeiro ou falso positivo.** |
| irece.ba.gov.br | Interrompida manualmente durante a execução; resultado **inválido** (143 de 158 unidades não executadas pela interrupção). |
| joaodourado.ba.gov.br | Não executada. |
| distribuidorafocco.com.br | Não executada. |

Validação feita durante o M2 (17/11/2026, `docs/validacao-externa-m2.md`) não quita esta dívida:
joaodourado.ba.gov.br ficou bloqueada e faifaculdade.com.br parcial.

Os `findings.json` dessas execuções ficam fora do repositório (pastas `auditoria-externa-*`,
ignoradas pelo git).

## Pendências do M1

1. **Validação externa** nos quatro sites indicados, com tabela de falsos positivos e
   suspeitas a partir de revisão manual. Exigida pelo aceite do M1.
2. **Tempo de execução por site** (10–20 min): cada regra recarrega a página e cada unidade
   interativa usa contexto próprio. Foi o motivo da interrupção da validação externa.
3. **Aceite do supervisor.**
4. Riscos registrados, sem correção: `findings.json` grande (~2 MB por site), mensagens do
   axe em inglês, requisições GET e WebSocket não bloqueadas durante interações
   (`docs/limitacoes-e-riscos.md`, seção 7).
5. `content-image-of-text`: adiada por decisão do catálogo v3 (não bloqueia o M1).
