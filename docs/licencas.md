# Licenças de dependências de produção

Verificado com `pnpm licenses list --prod` em 16/11/2026.

| Pacote               | Versão | Licença    |
| -------------------- | ------ | ---------- |
| playwright           | 1.65.1 | Apache-2.0 |
| playwright-core      | 1.65.1 | Apache-2.0 |
| zod                  | 4.6.7  | MIT        |
| axe-core             | 4.14.1 | MPL-2.0    |
| @axe-core/playwright | 4.14.0 | MPL-2.0    |

O projeto é MIT. A licença MIT do projeto **não substitui** a das dependências.

## Obrigações do MPL-2.0 (axe-core, @axe-core/playwright)

O MPL-2.0 é copyleft por arquivo. Como os pacotes são usados sem modificação, como
dependências instaladas pelo npm:

- Ao distribuir o axe-core (por exemplo, empacotado num binário ou num relatório que
  embuta o script), manter os avisos de licença e informar onde obter o código-fonte
  desses arquivos (o pacote publicado no npm e o repositório do projeto).
- Arquivos MPL modificados teriam de ser distribuídos sob MPL-2.0. **Não modificamos
  nenhum arquivo do axe-core**: a versão é fixada em 4.14.1 (`pnpm.overrides`).
- O código do validador que apenas usa o axe-core pode continuar sob MIT (o MPL-2.0
  permite combinação numa "Larger Work").
- O pacote axe-core inclui `LICENSE-3RD-PARTY.txt`, que deve acompanhar qualquer
  redistribuição do pacote.

Esta nota não é parecer jurídico; registra as obrigações conforme o texto da licença.
