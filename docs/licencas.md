# Licenças de dependências de produção

Verificado nas versões instaladas (`node_modules`) de cada pacote do workspace, em 01/12/2026.
Lista de dependências diretas declaradas em `dependencies` de cada `package.json`. Dependências
transitivas não foram listadas aqui: para conferir o conjunto completo, rode `pnpm licenses list --prod`
em cada pacote.

| Pacote               | Versão | Licença    | Usado por                                                      |
| -------------------- | ------ | ---------- | -------------------------------------------------------------- |
| playwright           | 1.65.1 | Apache-2.0 | core, checks, desempenho, diagnostico, packs, servidor, report |
| @playwright/test     | 1.65.1 | Apache-2.0 | report (dev: asserções de teste de navegador)                  |
| zod                  | 4.6.7  | MIT        | core, desempenho, diagnostico                                  |
| axe-core             | 4.14.1 | MPL-2.0    | checks                                                         |
| @axe-core/playwright | 4.14.0 | MPL-2.0    | checks                                                         |
| vue                  | 3.5.45 | MIT        | servidor (interface do painel)                                 |
| vue                  | 3.5.44 | MIT        | report (relatório estático)                                    |
| nuxt                 | 4.5.2  | MIT        | report (geração do relatório estático)                         |

Observação: `vue` aparece em duas versões (3.5.45 no servidor, 3.5.44 no relatório). Ambas são MIT, e
a diferença não afeta a licença.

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
