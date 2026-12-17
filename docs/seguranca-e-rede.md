# Segurança e política de rede

Como o Crivo acessa o site auditado e o que ele deixa de fazer. Esta página é referência para
quem precisa avaliar a ferramenta antes de rodá-la num cliente.

## Regras gerais

- **Robô identificável:** o User-Agent recebe o sufixo `ValidadorAcessibilidade/<versão>`.
- **Interações limitadas:** cliques apenas em gatilhos genéricos de menu e de diálogo (ver
  [como-a-auditoria-funciona.md](como-a-auditoria-funciona.md)), e a validação nativa de formulário
  (`reportValidity`), nunca o envio. Downloads desativados e service workers bloqueados.
- **Só HTTP e HTTPS.** URLs com usuário e senha são recusadas.
- **Dados do site são não confiáveis:** tudo que vem da página é tratado como texto e truncado
  (trechos HTML até 300 caracteres). Nenhum HTML extraído é executado.

## Páginas auditadas e sub-recursos são coisas diferentes

| O quê                                                                     | Tratamento                                                                                                                                                                                                    |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Páginas auditadas                                                         | Somente as URLs informadas, todas da mesma origem. Só nelas as regras são executadas.                                                                                                                         |
| Sub-recursos por GET/HEAD (scripts, estilos, fontes, imagens, CDNs, etc.) | Carregados normalmente, **de qualquer origem**, inclusive de terceiros. Bloqueá-los alteraria a página avaliada. Nenhuma regra é aplicada a eles.                                                             |
| Requisições com outros métodos (POST, PUT, DELETE…)                       | Abortadas, de qualquer origem.                                                                                                                                                                                |
| Navegação do quadro principal para outra origem (ex.: por JavaScript)     | Abortada.                                                                                                                                                                                                     |
| Redirecionamento HTTP da página para outra origem                         | O navegador segue o redirecionamento, então **a URL de destino chega a ser solicitada**. A auditoria detecta a mudança de origem depois da resposta, recusa a página e marca as unidades como `not-verified`. |
| Resposta HTTP ≥ 400 ou conteúdo não HTML                                  | Página recusada; unidades `not-verified`.                                                                                                                                                                     |

**Exemplo:** se `https://www.exemplo.com.br/` redireciona para `https://exemplo.com.br/`, auditar o
endereço com `www` resulta em `not-verified` (outra origem). Informe a URL final.

## Limitações de rede

- Requisições GET e WebSocket disparadas pelo JavaScript da página durante interações não são
  bloqueadas. Bloquear mudaria o resultado; a decisão está registrada em
  [estado.md](estado.md#limitações-remanescentes).
- Um redirecionamento HTTP para outra origem chega a ser solicitado antes de a auditoria recusar a
  página (ver a tabela acima).
