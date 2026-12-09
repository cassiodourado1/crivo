# Entrega do M4: relatório de diagnóstico local (HTML e PDF)

Data: 17/11/2026. Branch `feat/m4-relatorio`, a partir da `main` em `40dd109`. A autorização
para avançar não representa aceite retroativo do M1 ao M3: as pendências continuam abertas
(seção 8) e aparecem nas limitações de cada relatório.

## 1. O que foi feito

- **`apps/report`:** Nuxt 4.5.2 e Vue 3.5.44, ambos MIT. O Nuxt 4.6.x exige Node ≥ 22.22.3, e o
  projeto usa 22.22.0. O relatório nunca relê o site.
- **Gerador local:**

  ```sh
  pnpm build
  pnpm --filter @validador/report gerar --findings <findings.json> --saida <pasta> [--marca marca.json] [--sem-pdf]
  ```

  1. Valida o `findings.json` pelo contrato do core (0.4.0).
  2. Monta o modelo de visualização puro (`lib/view-model.ts`), com a linguagem simples em
     `lib/linguagem.ts`.
  3. Gera os recortes das evidências.
  4. Renderiza com o Nuxt em geração estática.
  5. Remove todo o JavaScript do framework e aplica a CSP.
  6. Copia só as capturas referenciadas e imprime os PDFs:
     - `relatorio-executivo.pdf` (padrão), para o cliente: capa, principais barreiras,
       evidências selecionadas, plano e limites essenciais, com aviso de onde está o anexo;
     - `relatorio-tecnico.pdf` (opcional, `--pdf-tecnico`): anexo completo por elemento.

     O HTML (`index.html`) é sempre completo.

- **Marca local configurável:** a identidade padrão é CRIVO. `marca.json` aceita `nome`,
  `subtitulo`, `corPrimaria` e `corDestaque`. Uma cor fora de `#rrggbb` ou com contraste menor
  que 4,5:1 com o fundo claro do relatório (`#ffffff`) é recusada, com aviso. Não há logotipo de terceiros.

## 2. Apresentação (refeita após a revisão do Cassio)

Referência visual: `raio_x_slides.pdf`, usado só como referência, sem copiar marca nem nota.
Capa escura verde-azulada (`#123039`) com destaque lima (`#cde58a`) e páginas claras, tipografia grande e espaçamento generoso. Esta descrição foi corrigida no redesenho da tela de resultados: o texto anterior (azul-noite, violeta e menta) não correspondia ao CSS.

1. **Capa e resumo:**
   - marca (na barra da tela e na capa do PDF), domínio e conclusão factual curta, gerada só dos
     números da execução;
   - "O que as barreiras confirmadas dificultam": as tarefas prejudicadas e quem é afetado nas
     três principais barreiras (sem barreira confirmada, "O que precisa ser verificado
     primeiro", com títulos condicionais);
   - aviso "Demonstração de teste" automático quando os dados vêm do site de teste local
     (endereço de loopback);
   - método em uma linha;
   - três indicadores: barreiras confirmadas, pontos em revisão humana e páginas analisadas;
   - próximo passo sugerido;
   - cobertura descrita como execução de testes. Não há nota nem velocímetro.
2. **Principais barreiras:** até 5, só confirmadas. Cada uma reúne os elementos com o mesmo
   problema e traz título em português simples, quem é afetado, tarefa prejudicada e alcance
   (elementos e páginas). As mensagens brutas do axe ficam nos dados técnicos.
3. **Evidências:**
   - **recorte legível** (16:9) centrado no elemento, com contorno desenhado na imagem;
   - **legenda curta**: status (confirmada ou indício), o que a barreira dificulta, página e
     condição (viewport e, quando difere, o tamanho real da captura) e link para a captura
     original preservada; URL completa e dimensões ficam em "Dados da captura";
   - **sem ampliação**: a imagem nunca passa do tamanho natural (capturas pequenas não borram);
   - **altura limitada** com proporção mantida, sem distorção;
   - **sem recorte** quando o destaque é minúsculo ou cobre quase a tela;
   - capturas de página inteira de itens em revisão ficam só nos detalhes técnicos.
4. **Plano de melhorias:**
   - **fases:** corrigir os confirmados, confirmar os indícios, completar a verificação e boas
     práticas;
   - **cada item** traz entregável, benefício esperado e escopo (elementos e páginas), derivados
     dos achados;
   - **até 6 itens visíveis por fase**, com o restante nos detalhes técnicos;
   - **sem estimativas:** sem horas, preço, receita ou risco jurídico; as horas são estimadas
     por uma pessoa depois do escopo.
5. **Detalhes técnicos:**
   - filtros;
   - cada item com dados expansíveis (`details`): regra, critérios WCAG com título e link
     oficiais, NBR marcada como "não verificada", seletor, estado e viewport, medida, limiar,
     reprodução e HTML como texto.
6. **Metodologia e limites:**
   - limites essenciais sempre visíveis;
   - páginas e situação de prontidão;
   - o que não foi verificado e informações observadas;
   - todas as limitações da execução (expansível) e versões.

**Indícios (needs-review)** têm título condicional que pede verificação e nunca afirma o problema
(ex.: "Verificar alternativa para arrastar" em vez de "Ações de arrastar sem alternativa"), e
"Tarefa que pode ser prejudicada". Há teste para o vocabulário.

No celular, a capa vem logo após a barra da marca, sem pilha de metadados antes do diagnóstico;
o domínio quebra só após os pontos.

O PDF tem composição própria em A4 paisagem:

- capa escura de página inteira, com a marca e sem rodapé;
- rodapé das páginas internas com a marca e a paginação ("2 / 66"), via margin boxes do `@page`
  (texto da marca escapado como string CSS);
- páginas internas claras, com acentos de contraste adequado para impressão;
- barreiras em duas colunas e evidências em grade;
- plano em lista contínua;
- detalhes técnicos compactos, sem omitir nada.

**Imagens da apresentação:**

- **Demonstração de teste** (fixture local, identificada na capa), antes em `docs/m4/`
  (removida em 18/11/2026 por estar desatualizada; disponível no histórico do Git): auditoria da
  fixture com 7 páginas, 37 problemas e 16 capturas.
  - tela: `tela-{desktop,celular}-{inicio,capa,barreiras,evidencias,plano,problema}.png`;
  - PDF executivo: `pdf-executivo-pagina-{1,2,4,7,11}.png` (capa, barreiras, evidências, plano e
    limites; 11 páginas).
- **Demonstração com dados reais** (faifaculdade.com.br), fora do repositório, em
  `relatorio-demo-fai/` (relatório) e `relatorio-demo-fai-capturas/` (prints), ignorados pelo
  git.
  - Gerada do `findings.json` já coletado na etapa de confiabilidade (contrato 0.4.0, validado),
    sem auditoria nova.
  - Resultado: 3 páginas, 304 problemas agregados em 6 barreiras confirmadas e 18 pontos de
    revisão, cobertura de execução de 32,9% (execução parcial, com navegações acima de 30 s
    registradas como não verificadas) e uma evidência visual. As demais barreiras não têm
    captura registrada, e o relatório diz isso.
  - PDF executivo de 8 páginas (`pdf-executivo-pagina-{1,2,4,5,8}.png`: capa, barreiras,
    evidências, plano e limites) e técnico de 421 páginas.
  - Não usei o `findings.json` do joaodourado.ba.gov.br: ele é anterior à correção do texto
    visualmente oculto e contém o falso positivo de reflow confirmado na revisão manual. Exibi-lo
    como barreira confirmada seria enganoso.

## 3. Segurança

- **Dados não confiáveis:** todo dado do `findings.json` vira texto. Não há `v-html`.
  - URLs só viram link quando são http(s) sem credenciais.
  - Capturas precisam casar `capturas/<nome>.png`.
  - As cores da marca são validadas antes de entrar no CSS.
- **HTML final:** sem script do Nuxt nem script inline. Há um único
  `<script src="./filtros.js" defer>` e nenhum atributo `style`.
- **CSP** (meta): `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'`.
  - `frame-ancestors` exige cabeçalho HTTP e fica para o M7.
- **Verificador antes de gravar:** o gerador recusa o HTML se encontrar, em tags reais, script
  inesperado, atributo de evento, URL `javascript:`/`data:`, `style`, `iframe`, `object`,
  `embed` ou `base`.
- **Testes:**
  - a fixture `m4/xss.html` leva dados hostis às evidências pelo caminho normal:
    - link `javascript:`;
    - `<script>` em atributo;
    - `<img onerror>`;
    - `placeholder` com HTML.
  - eles aparecem só escapados, sem nenhum diálogo, erro de script ou violação de CSP no
    navegador.

## 4. Acessibilidade do relatório

- **Estrutura e teclado:**
  - landmarks, link de salto e hierarquia h1 → h4;
  - tabelas com cabeçalhos;
  - `details`/`summary` nativos;
  - foco visível de 3 px (roxo, `--cor-primaria`).
- **Visual:**
  - cores com contraste ≥ 4,5:1 na tela e no PDF;
  - controles com 44 px de altura;
  - sem rolagem horizontal em 320 px (há teste).
- **Autoauditoria:** o teste roda o catálogo de produção (42 regras, 2 viewports) no relatório
  gerado e exige **0 reprovações** e documento com 320 px de largura.
- **Teclado** (automatizado no teste):
  - o Tab inicial mostra o link de salto, e Enter leva ao `main`;
  - filtros e botão de limpar são alcançáveis;
  - Enter no `summary` abre os dados técnicos;
  - os filtros atualizam o status anunciado (`role=status`) com contagem consistente.

## 5. PDFs (executivo e técnico)

**PDF executivo** (padrão), para entregar ao cliente:

- capa, principais barreiras, evidências selecionadas, plano e "Metodologia e limites" com os
  limites essenciais;
- o anexo por elemento e a metodologia completa são omitidos;
- um quadro "Anexo completo" diz quantos itens e ocorrências existem e onde estão (seção
  Detalhes técnicos do HTML e `relatorio-tecnico.pdf`); nenhum achado é descartado, o resumo
  só os agrupa em barreiras;
- links de captura viram o caminho do arquivo na pasta do relatório, porque o servidor
  temporário da impressão não existe depois dela.

**Execução parcial explícita:** quando há verificações planejadas que não rodaram, a capa e o
primeiro limite essencial dizem quantas rodaram e o motivo mais frequente. O indicador de
páginas mostra "verificações executadas". No FAI: "162 de 248 verificações planejadas foram
executadas; 86 não chegaram a rodar (orçamento de tempo esgotado)", e cobertura de 32,9%.

**Páginas de cada PDF:**

| Demonstração      | Executivo  | Técnico     |
| ----------------- | ---------- | ----------- |
| FAI (dados reais) | 8 páginas  | 421 páginas |
| Fixture (teste)   | 11 páginas | 66 páginas  |

**Servidor local** (`lib/static-server.ts`): uma URL malformada (`%E0%A4%A`, `%`) responde 400 e
o servidor continua atendendo. Falhas inesperadas viram 500 sem rejeição não tratada. Há teste.

### Detalhes do PDF

Gerado pelo Chromium do Playwright com `tagged: true`, `outline: true` e o tamanho de página do
CSS.

**Verificação** com `pdfinfo` e `pdftotext` no relatório de demonstração:

- `Tagged: yes`, `/Lang (pt-BR)`, título e sumário a partir dos títulos;
- texto selecionável na ordem do HTML;
- 65 páginas, a maior parte com detalhes técnicos.

**Limitações de acessibilidade do PDF:**

- marcação derivada do DOM pelo Chromium, sem validação PDF/UA;
- o rodapé (marca e paginação) é gerado pelo CSS de página e fica fora da árvore de estrutura;
- o contorno das evidências é desenhado no recorte, e o texto equivalente está na legenda e
  no `alt`;
- os filtros não existem no PDF.

## 6. Arquivos

- **Novos:**
  - `apps/report/`: `nuxt.config.ts`, `app/app.vue`, `app/components/IssueCard.vue`, `lib/`
    (`view-model`, `linguagem`, `safe`, `postprocess`, `generate`, `static-server`), `scripts/`
    (`gerar`, `prints`, `auditar-relatorio`), `estatico/` (`relatorio.css`, `filtros.js`) e
    `test/`;
  - `fixtures/site/pages/m4/xss.html`;
  - `docs/m4/*.png` (removidos depois; ver acima).
- **Alterados:**
  - `pnpm-workspace.yaml` (`apps/*`), `vitest.config.ts`, `tsconfig.test.json`,
    `eslint.config.js`, `.prettierignore`, `.gitignore`, `README.md` e
    `docs/limitacoes-e-riscos.md`;
  - `packages/core/test/readiness.test.ts`: o teto do tempo total da execução passou a 120 s,
    porque oscilava sob carga da suíte paralela. A garantia por carregamento continua testada.
- O core e as regras não foram alterados. A CLI não ganhou lógica de relatório.

## 7. Limitações e riscos

- **Linguagem simples:** os títulos, a tarefa prejudicada, o entregável e o benefício vêm de um
  vocabulário por causa (`lib/linguagem.ts`). São textos gerais por tipo de problema, não
  diagnóstico do caso.
  - Causas sem mapeamento recebem texto neutro com o nome da regra.
  - Regras do axe não mapeadas recebem "Item reprovado na verificação automática (regra …)".
- **Conclusão da capa:** só usa números da execução. Não interpreta impacto de negócio.
- **Barreiras agregadas:** agrupam pelo mesmo título simples. Problemas de regras diferentes com
  o mesmo tipo aparecem juntos, e os elementos individuais continuam nos detalhes técnicos.
- **Arquivo aberto direto (file://):** o conteúdo e os estilos aparecem, mas o navegador pode
  bloquear `filtros.js` pela CSP. Sem o script, tudo continua visível.
- **Concorrência:** gerações simultâneas no mesmo checkout não são suportadas (pasta `.gerado`).
- **Tipos:** o typecheck cobre `lib`, `scripts` e `test`. Os arquivos `.vue` são verificados só
  pelo build do Nuxt.

## 8. Pendências preservadas

- **M1:** a dívida de `docs/planejamento/estado-final-m1.md` continua aberta.
- **M2 e prontidão:** a validação externa é parcial (`docs/confiabilidade-prontidao.md`), com
  suspeitas não revisadas.
- **M3:** as regras novas não foram validadas além da amostra.
- **NBR 17225:** o mapeamento continua pendente.
- O M5 e o M6 não foram iniciados.
