# Arquitetura da comparação entre auditorias

Proposta para revisão, M9.3 · 23/12/2026 · Base inicial `1a060f5`.
Revisão de 24/12/2026 sobre `6f6324c`, incluindo M9.1 e M9.2.

O M10 deve fechar o ciclo iniciado por “Preparar correção com IA”. A pessoa
escolhe uma auditoria anterior, reaudita o site e recebe uma comparação que
mostra barreiras detectadas nas duas execuções, surgimentos confirmados e
correções verificadas. Cada conclusão vale para as regras, páginas, estados
e viewports efetivamente comparados. A reauditoria fornece a evidência;
o prompt, o relato da correção e o desaparecimento de um cartão são
insuficientes. O produto continua sem nota, selo ou declaração de conformidade.

A referência de produto é “Etapa 3: comparação entre auditorias”, na reanálise
da coordenação de 23/12/2026. As referências técnicas desta proposta são o
[README](../README.md), o [estado do projeto](estado.md), o
[contrato do findings.json](contrato-findings.md) e a
[análise de prontidão](confiabilidade-prontidao.md).

## Entrada, saída e responsabilidades

A primeira entrega funcional recebe dois arquivos locais e explícitos, base e
atual, da mesma origem. A ordem é declarada pelo chamador e validada por
`createdAt` com offset convertido para instante. Recusar mesmo `runId` ou
ordem invertida/empatada com diagnóstico. Validar cada arquivo pelo Zod e
pelas invariantes cruzadas do core. Esquema desconhecido, arquivo inválido e
origens diferentes são erros da entrada, sem emitir comparação vazia.
Auditoria válida que executou zero unidades produz diagnóstico de falta de
verificação e nenhuma confirmação de melhora.

O core expõe uma função pura sobre os dois contratos validados. A CLI lê e
valida arquivos, apresenta erros e grava um artefato local proposto,
`comparison.json`. O relatório consome o artefato e os findings vinculados
por `runId`; conferirá a integridade por resumo de conteúdo dos arquivos
originais antes de exibir referências. O comparador opera sem Chromium, sem
rede e sem depender da CLI, do Nuxt ou do servidor. A coleta da segunda
auditoria continua no fluxo normal, idealmente repetindo a lista explícita de
páginas, as opções e a versão do catálogo. A comparação funciona também com
amostras descobertas, publicando as diferenças de escopo.

Versões independentes para o esquema de saída, a política de comparação
(inclui normalização e evidência mínima) e o mapa de compatibilidade. A saída
inclui as duas execuções e versões originais, versões da política e dos
adaptadores, escopo comparável e lacunas dos dois lados, itens com status e
motivo codificado, referências a fontes e um resumo derivado. Referências de
ocorrência contêm `runId + unitId + occurrenceId`; um lado aprovado pode
apontar apenas para a unidade e, no axe, sua sub-regra. IDs e razões técnicas
são estáveis para integração. Textos para pessoas ficam em pt-BR.

## Identidade e normalização

| Entidade        | Identidade e uso                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Regra           | Usar o par motor e ID canônico. Para o axe, usar a sub-regra e a versão do motor, além do vínculo com a agregadora. Versão faz parte da avaliação de compatibilidade. Código de causa descreve a falha no contexto desse detector.   |
| Página          | URL solicitada normalizada mais URL final confirmada por viewport. O ID local referencia as fontes. Seleção por home, menu, sitemap ou lista explícita explica a amostra.                                                            |
| Unidade         | Identidade da regra, identidade de página, estado equivalente e configuração efetiva de viewport. Comparar largura, altura, escala, toque e modo móvel. O rótulo e o ID de viewport servem à apresentação e às referências internas. |
| Ocorrência      | Causa da regra e identidade do alvo dentro da unidade. `occurrenceId` local pode mudar a cada execução. Cruzar apenas com prova de correspondência ou verificação exaustiva da unidade quando a conclusão for ausência de falha.     |
| Achado agrupado | `groupId`, números de cartões e agrupamentos de apresentação valem no relatório de origem. Projetar as transições dos membros depois da comparação; agrupamento e separação de cartões podem mudar.                                  |

No motor atual, [run-audit.ts](../packages/core/src/engine/run-audit.ts)
numera ocorrências pela posição na unidade, a partir de 1.
[grouping.ts](../packages/core/src/engine/grouping.ts) inclui a ordem de
criação no ID de grupo. Inserir uma ocorrência antes de outra pode mudar
seu ID e atribuir o valor antigo a outro alvo. Testar as duas situações.
O catálogo deve reservar IDs retirados e registrar mudanças de significado
por versão. Um ID de regra reciclado invalida a comparação automática.

Usar parser WHATWG de URL com política versionada e vetores de teste. Aceitar
HTTP(S) sem credenciais e serializar esquema, host, porta canônica e caminho.
Host em minúsculas, IDN na forma ASCII, porta padrão omitida e caminho vazio
como `/`. Preservar diferenças de esquema, porta não padrão, caminho,
maiúsculas do caminho, barra final e escapes significativos como `%2F`.
Preservar ordem, repetição, valores e caixa dos parâmetros e o fragmento
(inclusive rotas por hash). Parâmetros de campanha podem afetar a resposta;
adiar sua remoção até existir equivalência explícita e testada. Conservar URL
original e final na fonte e redigir valores sensíveis na visualização.
Nenhum parâmetro vindo da página serve como comando.

Cruzar primeiro URL solicitada idêntica e confirmar a mesma URL final em
ambos os carregamentos para o viewport correspondente. URL final ausente
por falha torna a unidade não verificada; destino final registrado e
divergente torna a identidade não comparável. Tratar rotas movidas e aliases
como não comparáveis no primeiro corte. Uma extensão pode aceitar mapa
explícito, versionado, bijetivo e revisado, com os destinos registrados.
Redirecionamento ao início, login, página de erro ou destino compartilhado
por várias rotas não prova equivalência. Colisões geram diagnóstico,
incluindo dois candidatos para o mesmo destino quando o mapeamento depende
dele. Não deduzir identidade via título, nome da página ou conteúdo parecido.

Estado usa o mesmo ID, semântica e implementação compatível de detecção e
transição. Exigir que estados interativos tenham sido atingidos e que o
gatilho represente o mesmo alvo quando isso afetar o resultado. ID igual
com detector alterado ou gatilho ambíguo exige equivalência explícita ou
fica inconclusivo. `p1` da base pode ser `p3` na atual.

## Comparabilidade e correspondência

1. Indexar a união das páginas e unidades relevantes das duas execuções.
   Ler `target.discovery`, `sampledPages`, `checks` e `executionPlan`
   para explicar a presença, a ausência e a execução. Consultar `results`
   para evidência. `summary`, `coverage`, `groupedFindings` e `analysis`
   servem como projeções, sem autoridade sobre a transição. Manter no
   resumo as lacunas observadas, inclusive páginas sem unidades cruzáveis.
   A lista de páginas omitidas pode ser truncada. Nunca inferir um inventário
   completo do site.
2. Verificar semântica e ambiente. Mesmo ID com versão divergente exige
   regra de compatibilidade explícita e testada, por par de versões, para
   método, aplicabilidade, limiar, causa e granularidade. Renomes só com mapa
   bijetivo versionado. Versão divergente do axe exige equivalência por
   sub-regra, nunca aprovação pela agregadora. Comparar política de
   prontidão, versão do Crivo e navegador, e os campos de ambiente
   pertinentes ao método (por exemplo, ICU/CLDR para idioma, autoplay para
   mídia). Primeira entrega exige igualdade nas dimensões relevantes, com
   padrão conservador de exigir o mesmo ambiente registrado quando a regra
   não declarar suas dependências. Mudança equivalente de título, tradução,
   critério mapeado ou gravidade pode ser exibida como metadado. Mudança de
   universo de alvos ou de classe de automação impede conclusão.
3. Exigir carga bem-sucedida e em condição aplicável, prontidão `ready`
   para as conclusões de ausência e o estado pretendido atingido. Verificar
   também HTTP e tipo de conteúdo para evitar aprovação em documento de
   erro. A sondagem de prontidão é heurística e antecede parte das recargas;
   limitações e falhas específicas da unidade prevalecem. Ausência de
   evidência de prontidão, atualização contínua, conteúdo provisório ou
   variante inesperada conhecida impedem concluir ausência. Locale, banners,
   experimentos, dados ou conteúdo muito diferentes exigem revisão se
   comprometem o universo avaliado. Prontidão e HTML parecido, isoladamente,
   são insuficientes para atestar equivalência.
4. Comparar por regra/sub-regra, página, estado, viewport e causa. Para
   alvos documentais, a própria unidade pode identificar o alvo quando o
   método define uma única condição. Para elementos, aceitar âncora estável
   cujo significado e unicidade sejam demonstráveis no contexto, com
   confirmação da semântica do alvo. Exemplos incluem ID persistente
   verificado e chave de componente acompanhada de identidade de item.
   Seletor posicional, classe gerada, coordenadas, ordem, mensagem,
   screenshot e HTML truncado só ajudam a investigar. Mesmo seletor pode
   apontar para elemento substituído. Seletores de iframe e shadow DOM
   precisam do contexto completo. O 0.4.0 guarda evidências limitadas;
   sem prova suficiente, abstém-se. A primeira entrega não tenta
   correspondência aproximada.
5. Parear um a um com candidatos inequívocos nos dois lados. Para uma
   mudança de seletor com âncora forte preservada, registrar a diferença
   na evidência. Para âncoras duplicadas, DOM reordenado, conteúdos trocados
   ou conflito de sinais, preservar os dois lados para investigação, sem
   contar uma nova barreira e uma correção para o mesmo candidato.
   Nenhuma nota de similaridade desempata identidade.
6. Aplicar os estados abaixo. Calcular totais executivos sobre unidades ou
   grupos comparáveis explicitamente identificados. Um grupo só conta como
   resolvido se todos os membros históricos relevantes satisfizerem o
   critério e nenhum detector equivalente ainda confirmar a barreira.
   Membros com conclusão mista aparecem no detalhe. Fusão, divisão e troca
   de detectores sem equivalência demonstrada ficam sem classificação
   executiva de melhora. A mesma falha detectada duas vezes num grupo conta
   uma vez na visão por grupo e aparece com os dois detectores vinculados.

### Como aplicar a integridade do M9.1

Derivar a situação dos dois arquivos com `avaliarIntegridade`. Preservar o
diagnóstico de cada página, mesmo após filtrar os itens no relatório.
Página `inacessivel`, `falha-tecnica` ou `nao-auditada` bloqueia confirmações
naquela página. Em página `parcial`, exigir prova de que a lacuna não afeta
a unidade comparada. Por exemplo, orçamento esgotado antes do celular pode
preservar a evidência já completa do desktop. A página continua parcial,
sem conclusão positiva global.

Mesmo em página `auditada`, uma unidade `needs-review` pode contar como
concluída para a integridade. Para confirmar qualquer transição automática,
exigir em **ambos** os lados uma assertion `conclusive-capable`, completa,
com resultado conclusivo do detector relevante e contexto comparável.
Uma unidade agregadora completa ainda exige inspeção da sub-regra.
Aplicar a mesma prova de ausência na base para `new` e na atual para
`resolved`. Duas aprovações entram apenas no escopo comum. Duas falhas
sem identidade demonstrável ficam pendentes de investigação.

### Decisão sobre ausência

Para declarar resolução, exigir falha conclusiva de origem com referência
rastreável e observação suficiente para definir o item. Na atual, exigir
unidade equivalente executada, aplicável, `complete`, sem limitações que
afetem a conclusão, e pelo menos uma destas provas:

- A regra ou sub-regra exata deu `passed`, sem erro e sem indício
  incompatível. Seu método garante que o universo relevante foi avaliado,
  incluindo o alvo antigo ou a condição documental correspondente.
- Uma futura extensão registra aprovação explícita e inequívoca do mesmo
  alvo, com a unidade completa, mesmo quando outros alvos ainda falham.
  O primeiro corte habilita apenas métodos que permitem demonstrar
  a primeira prova com o contrato atual.

`failed` na unidade atual com o seletor antigo ausente não encerra a
ocorrência. No axe exigir `subResults` para os dois lados, inspecionar o
status do detector específico, `error`, contagens e `nodesOmitted` quando
afetarem a evidência. Contagem de passes sem prova de abrangência não
confirma o alvo antigo. Para regras próprias, cadastrar capacidade de
concluir ausência por método e versão após revisar limites, filtros de
alvos e condições de aprovação. Até essa revisão, resultado positivo sem
a prova requerida é `not-verified` para a transição.

Página que sumiu da amostra, mesmo quando estava na lista anterior, fica
“página anterior sem verificação atual”. Página apenas na amostra atual é
“página adicional na amostra”, e suas falhas são detectadas na atual, sem
datação de surgimento. 404/410 observados podem explicar indisponibilidade;
a ferramenta não confirma exclusão permanente nem transfere crédito de
correção. `not-applicable` após remoção de componente ou mudança de escopo
é motivo explícito, sem resolução automática. Limite de páginas, regra
desativada, pacote opcional ausente e novos viewports aparecem na matriz
de escopo; orçamento, navegação e prontidão aparecem como lacunas de
verificação. Uma auditoria parcial pode confirmar uma transição em outra
unidade completa e independente.

## Estados da comparação

Os códigos de transição vivem em `comparison.json`. Os estados de auditoria
em `findings.json` conservam a semântica atual.

| Estado na interface | Código e condição                                                                                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Novo                | `new`. Falha conclusiva e completa na atual, com ausência verificada em base comparável para o mesmo alvo ou universo. Primeira observação sem base fica visível com o motivo da lacuna.                                                                                       |
| Persistente         | `persistent`. Falhas conclusivas completas e ocorrência pareada com segurança nos dois lados. Uma falha concreta de unidade parcial pode aparecer como “detectada”, acompanhada da lacuna, sem entrar nos totais confirmados do primeiro corte.                                |
| Resolvido           | `resolved`. Falha anterior e prova de ausência atual da seção anterior. Mostrar “resolvido na verificação comparada”.                                                                                                                                                          |
| Reaberto            | `reopened`, futuro. Sequência ordenada falha, resolução comprovada, falha correspondente, com identidade comprovada ao longo da série e sem lacuna que invalide a continuidade. Dois arquivos permitem mostrar novo; não demonstram reabertura.                                |
| Alterado            | Dimensão complementar `changes` de um item pareado, por exemplo seletor, medida ou gravidade. A diferença de medida só é interpretável com mesma unidade, método e limiar. Desdobramento ou mudança de causa sem prova de equivalência gera revisão, sem novo estado de ciclo. |
| Não comparável      | `not-comparable`. Diferença conhecida de método, escopo intencional, versão incompatível, identidade ambígua, destino divergente ou aplicabilidade diferente. Mostrar lado e motivo.                                                                                           |
| Não verificado      | `not-verified`. Escopo esperado ou inconclusivo por falta de auditoria, timeout, prontidão, resultado parcial, dados truncados que inviabilizam prova, ausência de plano/resultado migrado comprovável ou revisão pendente.                                                    |

Precedência por item: incompatibilidade demonstrada, insuficiência de
verificação, transição comprovada. Conservar motivos secundários e fatos
positivos de cada lado. Página ausente por descoberta ou motivo desconhecido
recebe `page-not-sampled` e `not-verified`. Escopo explicitamente excluído e
demonstrável recebe `not-comparable`. `needs-review` e
`human-review-required` alimentam a visão de revisão humana, com indícios
presentes, ausentes ou pendentes e links para verificar o contexto. Indícios
jamais viram `new` ou `resolved` no painel de falhas automáticas. Eventual
decisão humana futura deve registrar autor, data, método, evidência e alcance
num artefato próprio. Informativas ficam fora das transições de barreiras,
cobertura e nota. Boas práticas avaliativas podem ter visão própria, sem
compor os totais WCAG.

## Projeções do relatório

| Perspectiva | Conteúdo                                                                                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Executiva   | Contagens por grupo comparável, datas, escopo cruzado e lacunas dos dois lados em destaque. Nomear o denominador e separar pendências humanas. Sem percentual de melhora calculado sobre escopos diferentes. |
| Técnica     | Versões, política, razões da decisão, unidades de origem, evidência antes e depois e instruções de reprodução. Texto capturado permanece texto.                                                              |
| Página      | Identificação por URL, viewports e estados efetivamente executados, páginas adicionais ou ausentes na amostra e motivos.                                                                                     |
| Regra       | Método, versão, sub-regra do axe, causa, escopo e compatibilidade. Mudança de cobertura do catálogo aparece separada das transições.                                                                         |
| Ocorrência  | Alvo, prova de correspondência ou da ausência e referência para abrir a evidência do lado aplicável. Uma ocorrência no celular pode persistir mesmo após resolução no desktop.                               |
| Gravidade   | Mostrar valores de origem e atual e a origem da mudança; separar mudança de metadado de mudança observada na evidência.                                                                                      |
| Tempo       | Primeiro corte com dois instantes. Série futura usa comparações explicitamente escolhidas e marca períodos sem evidência. Nunca preencher lacunas com a última classificação.                                |

Preservar a cobertura de cada auditoria conforme o contrato e apresentar
uma matriz de escopo comum separada. Páginas, grupos e ocorrências ficam
fora do cálculo de cobertura. Uma execução com zero unidades efetivas deve
deixar claro por que o resumo não contém correções verificadas. Na interface,
os estados têm rótulos textuais, navegação por teclado, foco visível e
semântica de tabela. Nenhuma diferença depende só de cor.

### Exemplo de reconciliação dos totais

Considere quatro verificações documentais independentes, cada falha com
uma ocorrência, sem sobreposição de detectores. Em duas execuções com o
mesmo método e viewport, a base tem três falhas e a atual tem duas.

- Em /ajuda, a falha passou com prova de abrangência. Uma resolução.
- Em /contato, a página saiu da amostra sem explicação. Uma lacuna.
- Em /sobre, a mesma condição falhou duas vezes. Uma persistência.
- Em /busca, a aprovação anterior abrangia a condição que agora falhou.
  Uma nova barreira.

O relatório deve mostrar três verificações comparáveis e uma sem
verificação atual. Dentro da interseção há duas falhas em cada data.
A queda bruta de três para duas inclui a perda de escopo. Como teste de
regressão, substituir a lacuna por uma aprovação comprovada em /contato.
O total atual continua em duas falhas, mas agora há quatro verificações
comparáveis e duas resoluções.

## Exemplos de JSON

Recorte ilustrativo de uma unidade atual em `findings.json` 0.4.0.
A página e a versão da regra são resolvidas nas demais seções do arquivo.

```json
{
  "unitId": "content-page-language::p3::loaded::desktop",
  "checkId": "content-page-language",
  "pageId": "p3",
  "stateId": "loaded",
  "viewportId": "desktop",
  "kind": "assertion",
  "status": "passed",
  "completeness": "complete",
  "reason": "O idioma principal foi identificado.",
  "evidence": [],
  "occurrences": [],
  "durationMs": 14
}
```

Recorte da saída proposta. A resolução pressupõe a prova documental da
regra, o mesmo documento e prontidão confirmada. A segunda página faltou à
amostra atual. Os IDs de ocorrência são ilustrativos.

```json
{
  "schemaVersion": "1.0.0",
  "policyVersion": "1.0.0",
  "compatibilityMapVersion": "1.0.0",
  "base": {
    "runId": "1cc30be8-e31c-4d63-88b0-a8dfd0832892",
    "schemaVersion": "0.4.0",
    "createdAt": "2026-12-21T14:00:00Z"
  },
  "current": {
    "runId": "8288c0e1-08e7-48d3-a45f-c9ec648e64be",
    "schemaVersion": "0.4.0",
    "createdAt": "2026-12-23T14:00:00Z"
  },
  "items": [
    {
      "status": "resolved",
      "reasonCodes": ["comparable-document-check-passed"],
      "pageUrl": "https://exemplo.test/ajuda",
      "baseRef": {
        "unitId": "content-page-language::p1::loaded::desktop",
        "occurrenceId": "content-page-language::p1::loaded::desktop#1"
      },
      "currentRef": {
        "unitId": "content-page-language::p3::loaded::desktop"
      }
    },
    {
      "status": "not-verified",
      "reasonCodes": ["page-not-sampled"],
      "pageUrl": "https://exemplo.test/contato",
      "baseRef": {
        "unitId": "content-page-language::p2::loaded::desktop",
        "occurrenceId": "content-page-language::p2::loaded::desktop#1"
      },
      "currentRef": null
    }
  ]
}
```

As referências no exemplo herdam o `runId` do lado correspondente. A saída
completa incluirá matriz de escopo, resumos, identificação dos arquivos e
versão de migração quando usada. O esquema futuro deve exigir ao menos
uma referência por item e ambas, com os tipos corretos, para transições
confirmadas. IDs de linha, se exigidos pelo relatório, derivam da versão da
política e referências ordenadas, valem para aquele par e não substituem a
identidade longitudinal.

## Migração, desempenho e proteção dos dados

Começar com 0.4.0 nativo. O migrador atual aceita 0.1.0, 0.2.0 e 0.3.0 com
validação e preserva o original. A etapa de leitura histórica deve usar essa
migração, manter o esquema de origem e registrar a versão e as limitações.
Se a conversão não comprovar completude, recusar o arquivo com o motivo.
Campos ausentes (por exemplo, prontidão `null` em carregamentos legados)
continuam desconhecidos após migração. A versão do esquema decide leitura;
nenhuma migração concede equivalência semântica a uma regra. Mudanças
futuras para registrar chaves de alvo, inventário de aplicabilidade,
proveniência de estado ou prova de aprovação por elemento exigem proposta
de contrato própria, migração e testes de interoperabilidade.

Indexar entradas com mapas por página e unidade e buckets por causa e chave
de alvo. Para N registros e B bytes de entrada, esperar leitura O(B),
indexação e comparação O(N) em média e ordenação final O(N log N), com
memória proporcional aos arquivos validados e índices. Contabilizar
validação Zod e reconstrução de métricas existentes no benchmark. Não fazer
busca quadrática dentro de buckets ambíguos nem duplicar evidência e imagens
na saída. Limitar bytes antes de parse, quantidade de itens e cardinalidade
de candidatos. Quando exceder orçamento global, abortar com erro explícito,
sem publicar resumo incompleto como comparação concluída. No primeiro
benchmark medir tempo total, pico de memória e tamanho do relatório com
pares de 2 MiB por arquivo e volumes de 5× e 10×, respeitando limites
configurados. Meta provisória para dois arquivos de 2 MiB: p95 de 2 s e
pico de RSS incremental de 128 MiB em Node 22, com hardware e protocolo
registrados. Validar o orçamento com amostras representativas antes de fixar
limites de produção.

Usar caminhos fornecidos pelo operador. URLs, caminhos de screenshots,
seletores e texto do site são dados não confiáveis. Renderizar trechos como
texto, nunca navegar a URLs contidas na entrada para completar prova, e
reutilizar as validações de caminhos do relatório quando houver imagens
locais. O artefato referencia a evidência original; não replica HTML, dados
pessoais ou capturas. O M10 local não requer novo serviço, armazenamento
remoto, IA ou dependência externa. Zod, Vitest e o pipeline de relatório
existente são dependências previstas.

## Casos de teste e aceite

Servir as variantes em sequência na mesma origem e rota. Usar
`fixtures/site/pages/idioma/sem-lang.html` como falha e acrescentar
`lang="pt-BR"` ao elemento raiz para o sucesso. Para a ambiguidade,
repetir com `fixtures/site/pages/prontidao/continua.html` na segunda
coleta. Com `continuous-updates`, as regras podem executar, mas a
prontidão impede provar ausência. Esperar `not-verified` para a transição.
A troca da URL da fixture durante o teste exercitaria outra decisão.

| Caso a preparar em M10                                                                                            | Saída esperada                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Auditoria da fixture `idioma/sem-lang.html` e versão corrigida na mesma URL, mesmo catálogo e configurações       | Regra documental resolve com prova; inverter o cenário com novas datas comprova surgimento. Confirmar o comportamento da regra e do axe separadamente. |
| Mesmo defeito em ambos, ordem de páginas muda, `p1` vira `p3`                                                     | Persistente com referências locais distintas.                                                                                                          |
| Âncora demonstrável preservada com seletor novo; classes geradas, nó movido e caso de âncoras duplicadas          | Primeiro par persiste com seletor alterado. Casos sem identidade forte não geram dupla contagem nem falsa resolução.                                   |
| Unidade tem falhas em dois elementos e apenas um some dos dados                                                   | Sem resolução sem prova do alvo; caso com corte de nós axe também impede inferência.                                                                   |
| URL normalizada por porta padrão; query repetida em ordem trocada; rota hash; barra final; 301 para home; 404/410 | Só a primeira equivalência é automática. Cada diferença ou indisponibilidade gera razão explícita.                                                     |
| Página removida da amostra, página adicional, descoberta truncada                                                 | Lacunas nos lados corretos. Zero novas barreiras atribuídas à diferença de amostra e zero resolvidas por ausência.                                     |
| Desktop completo, celular não executado, modal não atingido, Chromium indisponível                                | Conclusão apenas no desktop quando comprovada. Execução com zero unidades efetivas sem afirmação de melhora.                                           |
| Fixtures de prontidão `fixtures/site/pages/prontidao/`, incluindo tela de espera e atualização contínua           | Nenhuma resolução baseada em tela provisória ou prontidão inconclusiva; testar também conteúdo estável que ainda não é o conteúdo desejado.            |
| Regra retirada, pacote novo, versão do axe divergente, sub-regra sem dados e versão compatível mapeada            | Razões distintas. Equivalência mapeada libera só a regra e as versões testadas.                                                                        |
| `not-applicable`, `needs-review`, indício confirmado apenas por revisão humana e informativas                     | Nenhum deles se transforma em resolução automática. Revisão humana e observações ficam nas visões previstas.                                           |
| Legado convertível sem prontidão, legado inválido, esquema futuro, mesma execução e mesmas datas                  | Ausência de prontidão gera lacuna; demais entradas inválidas são recusadas.                                                                            |
| Mudança de agrupamento ou de gravidade e reordenação de entradas                                                  | Sem duplicação, gravidade rastreável e linhas em ordem determinística.                                                                                 |
| Evidência com HTML hostil, URL com credencial, arquivo grande e caminho externo                                   | Renderização como texto, URL recusada, limites aplicados e nenhuma leitura ou requisição induzida pelo conteúdo.                                       |

Aceite do primeiro comparador: testes unitários de normalização, versão,
referências e matriz de decisão; testes de integração com pares de
`findings.json` integralmente validados pelo core; reauditoria controlada
com evidência antes/depois. Cada estado confirmado precisa de prova
rastreável. Um teste de regressão deve falhar se a condição que exige unidade
comparável e verificada for removida. Cobrir ausência, reprovação parcial,
limites e ambiguidade com testes de contagens e motivos, incluindo um par
inteiramente inconclusivo. Comparações repetidas dos mesmos arquivos
produzem o mesmo resultado sem depender de rede, relógio atual ou ordem de
iteração. Medir desempenho e executar lint, build e testes na implementação.
Aceite da interface inclui teclado, leitor de tela e checagem de links para
as duas evidências. Este documento propõe os casos; nenhum par novo de
fixtures ou artefato real foi produzido no M9.3.

## Comparação local pela CLI (M10.2)

Com o projeto compilado, informe a auditoria anterior, a posterior e uma pasta de saída.

```sh
pnpm build
node packages/cli/dist/index.js comparar \
  --base auditoria-anterior/findings.json \
  --atual auditoria-posterior/findings.json \
  --saida comparacao
```

O comando lê arquivos regulares UTF-8 em ordem cronológica, da mesma origem auditada, e publica
`comparacao/comparison.json`. A operação usa arquivos locais e não inicia Chromium, acessa as URLs
do artefato ou abre caminhos presentes nele. O diretório pode ser criado pelo comando. Um
`comparison.json` que já exista, inclusive um link simbólico, causa erro de conflito. A gravação
valida o contrato, escreve em um temporário na pasta de saída e publica com um link físico
atômico, sem sobrescrita. O sistema de arquivos de saída precisa oferecer essa operação.

| Código | Resultado                                                                                                                                           |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`    | Comparação válida, inclusive quando inteiramente inconclusiva. Publica o artefato e imprime o resumo.                                               |
| `1`    | Erro operacional, como uma falha ao criar ou gravar a saída.                                                                                        |
| `2`    | Erro de uso ou de entrada, como argumento ausente, arquivo ilegível, JSON ou contrato inválido, orçamento excedido ou caminho de saída em conflito. |

O esquema de saída 1.1.0 usa a política 1.5.0. Ela redige as URLs de página (sem query, fragmento
nem credenciais, e com dados sensíveis do caminho trocados por marcador, inclusive segredo e telefone
com hífen) e publica no ambiente só o campo divergente, com valor apenas quando ele tem formato
estrito (versões, hashes e flags); valores livres como o userAgent saem como `[omitido]`. A decisão de
comparabilidade usa os valores completos. O leitor aceita artefatos de política 1.0.0, 1.1.0 e 1.2.0,
anteriores à redação atual, mas o relatório recusa qualquer política que não seja a atual, com mensagem
para gerar de novo. O fluxo nativo usa findings 0.4.0. Para 0.1.0, 0.2.0 e 0.3.0, o core valida o contrato de
origem e usa o migrador existente. Cada lado migrado registra em `execucoes.<lado>.migracao` o
esquema de origem, a versão da migração e as limitações introduzidas. O identificador e a data
da execução são preservados. Ausência de prontidão histórica gera lacuna e impede transições
confirmadas. Um legado incompatível com o migrador é recusado.

A interseção cruza regra avaliativa, URL solicitada, estado e viewport. As contagens do resumo
vêm dos itens do core. O escopo registra páginas, regras, estados e viewports exclusivos de
cada lado. As lacunas são contadas por motivo e lado, por isso uma unidade pode aparecer em
mais de um motivo. Ausências de página, regra ou unidade no plano e unidades parciais ficam
registradas, enquanto as conclusões comprovadas na interseção são preservadas.

| Teto padrão                                                        | Valor               |
| ------------------------------------------------------------------ | ------------------- |
| Bytes por arquivo (antes de ler o conteúdo)                        | 33.554.432 (32 MiB) |
| Páginas amostradas por arquivo (antes da validação e da migração)  | 2.000               |
| Unidades planejadas por arquivo (antes da validação e da migração) | 100.000             |
| Chaves comparadas na união dos planos avaliativos                  | 200.000             |

Os tetos da M10.1 foram mantidos. Com os dados medidos naquele marco, o par de 2 MiB por arquivo
(400 páginas por lado) passa. Os de 10 e 20 MiB (2.015 e 4.035 páginas por lado) excedem o teto
de páginas, embora caibam no de bytes. As cargas ampliadas da medição são sintéticas e não
justificam elevar os limites de produção.

A homologação da CLI compilada usa `node --test scripts/testar-cli-comparacao.mjs` após o build.

## Entregas do M10 e decisões pendentes

1. **Contrato e prova mínima.** Fechar esquema de comparação, motivos,
   limites, matriz de métodos elegíveis e fixtures pareadas. Implementar
   núcleo determinístico para 0.4.0 nativo com igualdade estrita de versões,
   alvos documentais e casos fortes de identidade. A verificação de ausência
   é condição de aceite deste incremento.
2. **CLI local e escopo.** Ligar leitura, validação, arquivo separado e
   resumo. Exercitar catálogos, escopos e auditorias parciais. Liberar leitura
   migrada com sinalização de proveniência após testes dos legados.
3. **Relatório comparativo.** Visões executiva e técnica com filtros por
   página, regra, ocorrência e gravidade. Encadear com
   “Preparar correção com IA” pela escolha explícita das duas execuções.
   Validar com reauditoria controlada e pilotos em projetos autorizados.
   **Adiamento registrado (M10.3):** o filtro por período previsto neste item
   não foi implementado. O comparativo tem um instante por execução; um
   intervalo só faz sentido com série longitudinal (item 4). O filtro fica
   indisponível com o motivo no relatório. Escopo por execução e pendências de
   revisão humana entram em painéis próprios, fora da cobertura.
4. **Extensões condicionadas aos pilotos.** Revisar lacunas de identidade e
   cobertura antes de propor novas evidências de alvo, mapeamento de rota,
   equivalência entre versões, comparações longitudinais e reabertura.
   Histórico hospedado, agendamento e integração externa exigem decisão
   própria.

| Alternativa                                                       | Consequência                                                                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Diferença de IDs, cards ou totais                                 | Simples, perde vínculo com o plano e dá crédito indevido a mudanças de escopo.                                     |
| Similaridade textual, estrutural ou por IA                        | Pode listar candidatos para revisão posterior. Ambiguidade, custo e variação inviabilizam confirmação automática.  |
| Bloquear o par inteiro quando divergir qualquer página ou unidade | Facilita explicar a entrada, mas descarta correções demonstráveis na interseção de auditorias parciais.            |
| Interseção comprovada e lacunas explícitas                        | Mantém conclusões por unidade e aproveita escopos sobrepostos, com abstenção visível quando faltam dados.          |
| Novo contrato de auditoria antes da primeira comparação           | Pode melhorar prova por elemento, com custo de migração e sem preencher evidência que o histórico nunca registrou. |

Recomendação: começar pela interseção comprovada, com artefato próprio e
compatibilidade conservadora. O principal risco residual de falso
“resolvido” é avaliar conteúdo provisório estável ou outra variante sob a
mesma URL. O principal risco de falso “persistente” é reutilização de âncora
por outro elemento. A abstenção conservadora também reduz a quantidade de
correções confirmáveis com 0.4.0. O M10 precisa revisar a lista de métodos
que provam ausência, selecionar pares reais autorizados e calibrar os limites
de volume. A arquitetura aguarda aceite. O M9.3 entrega somente esta
especificação.
