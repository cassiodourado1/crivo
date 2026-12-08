# Spec visual: tela de resultados (Lote R)

Escrito para: Cassio e revisores do PR. Origem: `docs/claude-plano-tela-resultados.md` (R.1 a R.4).

**Estado da referência visual.** O protótipo final do Sol (`docs/exemplos/prototipo-tela-resultados.html`)
não estava no repositório em 08/12/2026. Esta spec segue o plano, as decisões travadas e os tokens que já
existem em `apps/report/estatico/relatorio.css` e `apps/servidor/styles/crivo.css`. A aprovação visual deve
ser feita sobre o relatório renderizado com os dados reais da Tramontina (capturas no PR).

## 1. Decisões travadas (pedido do Cassio)

- Detalhes por ocorrência em **cartões**, um por ocorrência, com o código (seletor e trecho de HTML) visível.
  Não usar a versão de linhas agrupadas.
- Cobertura só como **"X de Y"** (testes conclusivos executados). Sem percentual, sem nota, sem velocímetro.
- Tema claro mantido. Sem cores, fontes ou componentes novos: só os tokens abaixo.
- Fora de escopo: orçamento, cadastro, pagamento, CRM, publicação (M7).

## 2. Tokens (existentes)

| Uso                           | Token            | Valor               |
| ----------------------------- | ---------------- | ------------------- |
| Fundo da página               | `--fundo`        | `#f6f4ee`           |
| Superfície (cartões, faixas)  | `--superficie`   | `#ffffff`           |
| Superfície de destaque        | `--superficie-2` | `#ebe7ff`           |
| Divisórias e bordas           | `--borda`        | `#d9d6cd`           |
| Texto                         | `--texto`        | `#1b1d28`           |
| Texto secundário              | `--suave`        | `#54565f`           |
| Acento e links                | `--cor-primaria` | `#4a35c9`           |
| Confirmado / baixa prioridade | `--cor-destaque` | `#1d5c3a`           |
| Alta prioridade               | `--alerta`       | `#9b1b43`           |
| Média prioridade              | (já em uso)      | `#7a4a00`           |
| Raio                          | `--raio`         | `12px`              |
| Largura de grade              | `.faixa`         | `77.5rem` (1240 px) |

**Severidade = texto + ícone + cor.** A cor nunca aparece sozinha:

- Alta: `▲ Prioridade alta` (`--alerta`)
- Média: `◆ Prioridade média` (`#7a4a00`)
- Baixa: `● Prioridade baixa` (`--cor-destaque`)
- Confirmado: rótulo "Confirmado no teste automatizado"; indício: "Indício: precisa de revisão humana".
  Os dois grupos têm títulos de seção distintos e nunca se misturam.

O ícone é `aria-hidden`; o texto é lido por leitores de tela.

## 3. Estrutura em quatro camadas

```
┌ 1. DECISÃO (#resumo) ──────────────────────────────────────────┐
│ domínio · veredito em linguagem simples                        │
│ [ 3 indicadores: barreiras confirmadas · elementos · revisão ] │
│ Comece por: <barreira nº 1> — N elementos em M páginas         │
│ Testes automáticos executados: X de Y (aviso de sentido)       │
└────────────────────────────────────────────────────────────────┘
┌ 2. FILA DE TRABALHO = PLANO (#barreiras) ──────────────────────┐
│ 1 ▸ Título simples · escala ▇▇▇▇ · quem é afetado · tarefa     │
│     primeiro passo · miniatura da evidência · ver ocorrências  │
│ 2 ▸ …                                                          │
│ Indícios para revisão humana (lista compacta, numeração contínua)│
│ Boas práticas (lista compacta)                                 │
└────────────────────────────────────────────────────────────────┘
┌ 3. DETALHES POR OCORRÊNCIA (#detalhes) ────────────────────────┐
│ filtros: prioridade · tipo · página · família · texto · WCAG   │
│ expandir tudo / recolher tudo                                  │
│ por barreira: cabeçalho (dados da barreira, uma vez)           │
│   [cartão ocorrência: página · viewport · seletor · código]    │
└────────────────────────────────────────────────────────────────┘
┌ 4. APÊNDICE (#metodologia) ────────────────────────────────────┐
│ aprovados (recolhido) · cobertura completa §3.5 · fase de      │
│ verificação manual · limites · páginas · não verificadas ·     │
│ dados da execução                                              │
└────────────────────────────────────────────────────────────────┘
```

Módulos opcionais (desempenho, diagnóstico ampliado) continuam como seções independentes entre a fila e
os detalhes, sem alterar barreiras nem cobertura.

### 3.1 Camada 1: decisão

- Mantém só: veredito, 3 indicadores, primeira ação e cobertura "X de Y".
- Indicadores: barreiras confirmadas · elementos reprovados (`totals.byGroup.falha`) · pontos de revisão.
  "Páginas analisadas" sai da capa (vai para o apêndice).
- Primeira ação (`summary.primeiraAcao`): derivada da barreira nº 1, com escala.
  Ex.: "Comece por: Foco do teclado invisível — 120 elementos em 3 páginas".
  Sem barreira confirmada: "Confirme o indício nº 1: …". Sem nenhum: texto que diz que nada foi
  encontrado pelas verificações conclusivas, sem prometer aprovação.
- Sai da capa: lista "O que as barreiras dificultam" (vai para os cartões), método (vai para o apêndice)
  e o próximo passo genérico (substituído pela primeira ação).
- Execução parcial continua visível: uma linha junto da cobertura.
- Cobertura: "Testes automáticos executados: X de Y. Isso mede quanto da análise rodou, não o nível de
  acessibilidade do site." Nunca percentual.

### 3.2 Camada 2: fila de trabalho (o plano)

- Barreiras confirmadas ordenadas por **alcance**: ocorrências × páginas (desc.), depois elementos e título.
  O chip de prioridade é informação, não a ordem.
- Numeração única 1..N, usada na capa, na fila e nos detalhes (`ViewBarrier.numero`).
- Cada `BarreiraCard`:
  - número, título simples;
  - escala: "X ocorrências em Y elementos · Z páginas" e uma barra proporcional ao maior alcance
    (decorativa, `aria-hidden`);
  - severidade (texto + ícone);
  - quem é afetado e tarefa prejudicada;
  - primeiro passo concreto (ação sugerida da regra, sem repetir o título);
  - miniatura do recorte da evidência, ou "sem captura registrada nesta análise";
  - links: "Ver as N ocorrências" (âncora `#b-N` nos detalhes) e a lista de páginas.
- Indícios de revisão: lista compacta com a mesma numeração contínua, sem cartão de falha.
- Boas práticas: lista compacta no fim, marcada como não sendo requisito WCAG.

### 3.3 Camada 3: detalhes por ocorrência

- Agrupados por barreira (`#b-N`). O cabeçalho da barreira traz os dados que se repetiriam em cada cartão:
  quem é afetado, tarefa, critérios WCAG, itens NBR e a regra (`details` recolhido).
- **Um cartão por ocorrência** (`article.ocorrencia`):
  - página (caminho), viewport e estado;
  - seletor e trecho de HTML em `<pre><code>`, como texto (nunca HTML executado);
  - mensagem da ocorrência e medida/limiar quando houver;
  - link para a captura original, quando a ocorrência tiver captura;
  - "Como reproduzir" em `details`.
- Filtros (formulário oculto sem JS): prioridade, tipo, página, família, busca por texto e critério WCAG.
  Os filtros se aplicam aos cartões; uma barreira sem cartões visíveis mostra o aviso de filtro vazio.
- Controles "Expandir tudo" e "Recolher tudo" para os `details` dos cartões (com JS). Sem JS, os
  cartões ficam visíveis.
- A ordenação atual (grupo → prioridade → ocorrências) é mantida nos detalhes.
- Filtros refletidos no hash da URL (`#detalhes?prioridade=alta&tipo=falha`) quando há JS; recriam o mesmo
  filtro ao abrir.

### 3.4 Camada 4: apêndice

- "O que já passou" recolhido em `details`, com a frase de que vale só para o procedimento automatizado.
- Metodologia completa com todos os campos do §3.5 do M1 v3: numerador, denominador, total do catálogo,
  não verificadas, pendências humanas, unidades planejadas.
- Fase "Completar a verificação" (antes no plano): aqui, porque não é correção.
- Limites, páginas analisadas, motivos de não verificação, informações observadas, dados da execução.

## 4. Navegação

- Desktop: estrutura atual, com as seções novas (Resumo, Barreiras e plano, Detalhes, Metodologia), e
  Desempenho e Diagnóstico quando existirem.
- Celular (até 640 px): 4 âncoras principais visíveis (Resumo, Barreiras, Detalhes, Metodologia) e um
  `details` "Mais seções" com as demais. Nenhuma seção deixa de estar na navegação.
- Sem rolagem horizontal em 320 px.

## 5. Acessibilidade e segurança

- Foco visível (`:focus-visible` existente), alvos de toque de 44 px nas âncoras, ordem de leitura igual à visual.
- Todo dado vindo do site é texto escapado. Nada de `v-html`. CSP mantida.
- Severidade sempre com texto; cor nunca é o único meio.

## 6. Desvios do plano (declarados)

1. R.2.4 pedia lista densa de detalhes. O pedido do Cassio fixou **cartões por ocorrência com código visível**.
   Seguido o pedido.
2. "Plano" deixa de ser seção própria: a fila de barreiras é o plano (R.3). A âncora `#plano` vira `#barreiras`.
3. Ordem das barreiras por alcance (R.3). A ordem dos detalhes continua grupo → prioridade → ocorrências (3.3).
4. Item 4.3 (flat na landing e no painel) não é feito neste PR: depende de decisão do Cassio sobre a demo.
   Os cartões do painel e da landing não mudam.

## 7. Aceite

- Uma pessoa lê a capa e sabe a primeira ação sem rolar além da capa.
- Nenhum percentual solto no relatório inteiro.
- Cada dado aparece uma vez: barreira, evidência e plano não se repetem.
- Captura de tela 320 px e de 1240 px incluídas no PR para revisão.
