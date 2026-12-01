# Exemplos de findings.json

Três arquivos gerados contra o site de teste (`pnpm fixture:servir`, em `http://127.0.0.1:4173/`):

| Arquivo | Conteúdo |
| --- | --- |
| `findings-fixture.json` | 10 URLs informadas diretamente, com estados e regras de produção |
| `findings-fixture-descoberta.json` | Descoberta a partir de uma URL (`--paginas 6`) |
| `findings-fixture-casos-limite.json` | Casos de idioma (`lang`) inválidos e uma página inexistente |

**Contrato:** `0.4.0`. Os arquivos foram gerados originalmente em 17/11/2026 no contrato 0.2.0 e
migrados em 01/12/2026 com `pnpm migrar`. A migração não reexecutou as auditorias: ela recalcula os
indicadores pela fórmula atual e grava `readiness = null` (não avaliada), porque a prontidão de página só
existe a partir do contrato 0.4.0. O relatório de migração de cada arquivo lista divergências e itens não
convertidos; nos três casos não houve nenhum.

**Versões das regras:** são as versões gravadas na execução original. Desde então, algumas regras
mudaram de versão no código (por exemplo, `layout-text-spacing` passou para 1.1.1). Para exemplos com
as versões atuais, rode de novo `pnpm auditar` contra o site de teste.

Os exemplos servem para conferir o formato e a estrutura do contrato. Não são resultados de sites reais.
