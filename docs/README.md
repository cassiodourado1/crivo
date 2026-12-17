# Índice da documentação

Atualizado em 17/12/2026. Os documentos marcados como **gerados** são produzidos pelo código
(`pnpm docs:gerar`) e não devem ser editados à mão.

Para uma visão geral e os comandos principais, comece pelo [README](../README.md).

## Uso e operação (atuais)

| Documento                                                    | Para quê                                                                     |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| [guia-de-uso.md](guia-de-uso.md)                             | Passo a passo no Mac: lote, auditoria, relatório e reunião com cliente       |
| [correcao-com-ia.md](correcao-com-ia.md)                     | Botão "Preparar correção com IA": como usar, privacidade e limitações        |
| [como-a-auditoria-funciona.md](como-a-auditoria-funciona.md) | Escolha de páginas, estados interativos, viewports, saída e códigos de saída |
| [contrato-findings.md](contrato-findings.md)                 | Contrato do `findings.json` 0.4.0, cobertura e migração de versões antigas   |
| [seguranca-e-rede.md](seguranca-e-rede.md)                   | Política de rede, interações permitidas e o que o Crivo não faz              |
| [estado.md](estado.md)                                       | **Estado atual**: verificações, marcos, pendências e limitações              |
| [operacao-m7.md](operacao-m7.md)                             | Operação do servidor: variáveis, uso, backup, isolamento de rede             |
| [protocolo-pilotos.md](protocolo-pilotos.md)                 | Protocolo para validar a ferramenta em sites reais (ainda não executado)     |
| [licencas.md](licencas.md)                                   | Licenças das dependências de produção, por pacote                            |
| [limitacoes-e-riscos.md](limitacoes-e-riscos.md)             | Decisões de classificação, limitações e riscos dos marcos M0 a M7            |
| [confiabilidade-prontidao.md](confiabilidade-prontidao.md)   | Política de prontidão de página (SPA) e validação externa                    |

## Gerados pelo código

| Documento                                          | Origem                                    |
| -------------------------------------------------- | ----------------------------------------- |
| [catalogo.md](catalogo.md)                         | Regras de produção                        |
| [catalogo-educacao.md](catalogo-educacao.md)       | Regras do pacote educacional              |
| [catalogo-diagnostico.md](catalogo-diagnostico.md) | Verificações do diagnóstico ampliado (M8) |
| [mapeamento-wcag.md](mapeamento-wcag.md)           | Critérios WCAG 2.2 → regras               |
| [mapeamento-nbr.md](mapeamento-nbr.md)             | ABNT NBR 17225:2025 → regras              |
| [mapeamento-emag.md](mapeamento-emag.md)           | eMAG 3.1 → regras do pacote educacional   |
| [findings.schema.json](findings.schema.json)       | JSON Schema do `findings.json`            |

Exemplos de `findings.json` estão em [exemplos/](exemplos/), com nota em [exemplos/LEIA-ME.md](exemplos/LEIA-ME.md).

## Entregas por marco (registro histórico)

Cada documento descreve o que foi feito naquele marco, na data indicada. Não é atualizado para
refletir mudanças posteriores; o estado atual está em [estado.md](estado.md).

[entrega-m2-e3.md](entrega-m2-e3.md) · [entrega-m3.md](entrega-m3.md) · [entrega-m4.md](entrega-m4.md) ·
[entrega-m5.md](entrega-m5.md) · [entrega-m6.md](entrega-m6.md) · [entrega-m7.md](entrega-m7.md) ·
[entrega-m8.md](entrega-m8.md)

Validações externas: [validacao-externa-m2.md](validacao-externa-m2.md) e
[validacao-externa-m6.md](validacao-externa-m6.md).

## Planejamento

A pasta [planejamento/](planejamento/) guarda propostas, arquiteturas, catálogos de trabalho e
registros de conversas usados nas decisões. Não são instruções atuais; os documentos de estado e
de entrega prevalecem quando houver diferença.

- [proposta-demo-produto.md](planejamento/proposta-demo-produto.md): rascunho para discussão da demo.
- [proposta-correcao-assistida-ia.md](planejamento/proposta-correcao-assistida-ia.md): escopo original
  do botão "Preparar correção com IA". O comportamento atual está em
  [correcao-com-ia.md](correcao-com-ia.md).
