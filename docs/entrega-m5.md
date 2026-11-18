# Entrega do M5: desempenho, módulo independente

Data: 17/11/2026. Branch `feat/m5-desempenho`, a partir da `main` em `7c5ec2c` (merge do M4). A
autorização para avançar não representa aceite retroativo do M1 ao M3. O M6 não foi iniciado.

## 1. O que foi feito

- **Pacote `@validador/desempenho`** (`packages/desempenho`), independente da avaliação de
  acessibilidade. Não altera `findings.json`, cobertura nem achados. Core Web Vitals não são
  requisitos da WCAG, e isso consta nas limitações de cada execução e na saída da CLI.
- **Contrato próprio** `desempenho.json` (`desempenho-0.1.0`), validado por Zod (`src/contrato.ts`).
- **Laboratório local** (`src/laboratorio.ts`):
  - roda no Chromium do Playwright;
  - **N medições por perfil (padrão 3)**, cada uma com contexto novo e cache vazio;
  - mediana, mínimo e máximo de LCP, CLS, FCP, TTFB e bytes transferidos.

  | Perfil  | Condições                                                                                    |
  | ------- | -------------------------------------------------------------------------------------------- |
  | Celular | 390 × 844, CPU limitada 4× e rede emulada (150 ms, 1,6 Mbps de download, 750 kbps de upload) |
  | Desktop | 1366 × 768, sem limitação                                                                    |
  - **CLS** pela definição de janela de sessão (intervalo de 1 s, janela de no máximo 5 s), com as
    origens dos deslocamentos.
  - **LCP** com o elemento identificado.
  - Observação até o `load` e mais 3 s.
  - **INP** sempre `not-verified`: exige interações reais e só aparece nos dados de campo.
  - **Proteções** da auditoria: só GET/HEAD, navegação restrita à origem, sem login e sem
    formulários.

- **PageSpeed Insights** (`src/pagespeed.ts`), **só quando autorizado** (`--pagespeed`), porque
  envia as URLs ao Google:
  - estratégias mobile e desktop, com N medições e mediana de LCP, CLS e TBT do Lighthouse do
    Google;
  - **dados de campo (CrUX)** da mesma resposta: p75 de LCP, INP e CLS com a categoria, e
    indicação de escopo (esta URL ou a origem inteira);
  - erro, cota excedida (429, sem insistir) ou ausência de dados viram `not-verified` com o
    motivo. Sem autorização, `not-requested`. Nenhum número é estimado.
- **Relação com acessibilidade** (`--findings`): só **coocorrência**, quando o mesmo elemento (mesmo
  `id`) aparece como origem de deslocamento ou elemento do LCP e num problema do `findings.json`
  da mesma origem. O texto diz "Coocorrência registrada como observação: não indica causa".
- **CLI:** `validador desempenho <url...> [--saida] [--execucoes 1–5] [--pagespeed] [--findings]`.
  A CLI só repassa as opções ao pacote e imprime o resumo.

## 2. Custos, chaves e cotas

- **Laboratório local:** sem custo nem serviço externo; usa só o Chromium instalado.
- **PageSpeed Insights API v5:** gratuita.
  - Funciona **sem chave**. Nenhuma chave nova foi criada nem é exigida.
  - A variável `PAGESPEED_API_KEY` é opcional, vai só na requisição e não é gravada no
    `desempenho.json`.
  - **Cotas:** não conferi nesta entrega os números oficiais de cota com ou sem chave e não os
    registro. Na prática, a cota excedida aparece como HTTP 429 e vira `not-verified` com o
    motivo.
- **CrUX:** obtido pela resposta do PSI. A API própria do CrUX exige chave e não é usada.
- **Privacidade:** com `--pagespeed`, as URLs vão para o Google, e a limitação registra isso.
  Sem a opção, nada sai da máquina além do acesso às próprias páginas.

## 3. Verificação

- `pnpm build` e `pnpm lint`: sem erros.
- **Testes do M5** (`packages/desempenho/test`, 11 testes):
  - CLS por janela de sessão e estatística;
  - PSI com `fetch` simulado: sucesso com 3 medições, CLS de campo ÷ 100, 429 sem insistir,
    recurso à origem, sem dados de campo e chave só na requisição;
  - coocorrência só por `id` e nunca como causa;
  - laboratório real nas fixtures `m5/`: estável com CLS < 0,01; deslocamento com CLS > 0,1;
    LCP tardio ≥ 1,1 s; perfil celular limitado; PSI autorizado com `fetch` simulado.

  Nenhum teste faz chamada externa.

- **CLI** (2 testes): execução na fixture e erros de uso.
- **CLI local na fixture** (3 páginas, 2 perfis, 3 medições, 58 s):

  | Página         | Perfil  | LCP      | CLS   | TTFB   |
  | -------------- | ------- | -------- | ----- | ------ |
  | `estavel`      | celular | 192 ms   | 0     | 152 ms |
  | `deslocamento` | celular | 200 ms   | 0,257 | 152 ms |
  | `deslocamento` | desktop | 16 ms    | 0,136 | 3 ms   |
  | `lcp-tardio`   | celular | 1.396 ms | 0     | 152 ms |
  | `lcp-tardio`   | desktop | 1.216 ms | 0     | 2 ms   |

  O PageSpeed e o CrUX ficaram "não solicitado".

- **Sem medição externa:** nenhuma medição em site real nesta entrega, nem local nem pelo PSI,
  porque não houve autorização específica.

## 4. Limitações e riscos

- **Variação de ambiente:** o laboratório local varia com a máquina e a rede. Compare só
  medições do mesmo ambiente; os números não são comparáveis aos do PSI nem aos de campo.
- **Emulação:** a limitação de CPU e de rede é do Chromium, não de um aparelho real.
- **Janela de observação:** LCP e deslocamentos posteriores à janela (`load` + 3 s) não são
  observados.
- **Atribuição do CLS:** o Chromium pode atribuir o deslocamento a um ancestral (na fixture, o
  `body`) em vez do bloco que se moveu. A origem é registrada como o navegador informa, e a
  coocorrência por `id` então não encontra o elemento, o que é conservador.
- **Coocorrência:** depende de `id`. Elementos sem `id` nunca são relacionados.
- **Quantidade:** no máximo 5 URLs da mesma origem por execução.
- **Relatório do M4:** exibe o desempenho em seção independente (revisão consolidada), via
  `--desempenho <desempenho.json>` no gerador, no HTML e nos PDFs. A seção não altera cobertura,
  barreiras nem plano, e um `desempenho.json` de outra origem é recusado com aviso.

## 5. Pendências preservadas

- **M1 a M3:** as pendências de aceite continuam abertas.
- **NBR 17225:** mapeamento pendente.
- **Eixo brasileiro (WCAG, eMAG, LBI):** registrado em
  `docs/planejamento/decisao-eixo-brasileiro.md`. O catálogo do M6 será apresentado antes de
  qualquer regra.
