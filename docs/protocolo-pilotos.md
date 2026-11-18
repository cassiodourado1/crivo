# Protocolo de pilotos em sites reais

Objetivo: medir, com amostra pequena e revisão manual, se o validador acerta em sites reais
antes de usá-lo com clientes. Este documento só define o protocolo; nenhum piloto foi executado
com ele ainda.

Os critérios de sucesso abaixo são **propostas** para o responsável ajustar antes do primeiro
piloto.

## 1. Escolha dos sites

- **Quantidade:** de 3 a 5 sites. Cada um deve ser projeto próprio ou ter autorização já
  existente do responsável pelo site. Não é preciso formalizar nada além disso.
- **Variedade:** ao menos um site de construtor de página (WordPress/Elementor), um de aplicação
  de página única (SPA) e um institucional simples. Se o pacote educacional for usado, inclua um
  site de instituição de ensino.
- **Fora do piloto:**
  - áreas com login, pagamento ou cadastro, e formulários que precisem ser enviados;
  - sites que não sejam projeto próprio nem tenham autorização do responsável;
  - sites que o responsável não quer expor, mesmo internamente.

## 2. Limites de cada execução

| Item       | Limite                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Páginas    | `--paginas 3` (máximo 8). Só mesma origem, sem login.                                                                                                                                                                                                                                                                                                                                                                                                         |
| Execuções  | Uma por site. Só repetir com hipótese nova e registrada (ex.: "a página falhou por tempo; repetir uma vez fora do horário de pico"). Nunca repetir até "dar certo".                                                                                                                                                                                                                                                                                           |
| Tempo      | Orçamento interno de 20 min por execução. O que não couber vira `not-verified`, com o motivo.                                                                                                                                                                                                                                                                                                                                                                 |
| Rede       | O validador não envia formulários, não clica em compra ou cadastro e bloqueia requisições que não sejam GET ou HEAD, navegações e downloads durante as interações, exceto PDF autorizado. **Não é proteção absoluta:** conexões WebSocket não são bloqueadas, e um GET pode ter efeito no servidor do site, se o site for mal construído. O JavaScript da página também roda e pode ter efeitos locais. Ver [limitacoes-e-riscos.md](limitacoes-e-riscos.md). |
| PDF        | Só com `--inspecionar-pdf` e com autorização: até 10 PDFs únicos por execução, 10 MB cada.                                                                                                                                                                                                                                                                                                                                                                    |
| Desempenho | Opcional, com `--execucoes 3`. **PageSpeed (`--pagespeed`) fora do piloto:** envia as URLs ao Google.                                                                                                                                                                                                                                                                                                                                                         |
| Dados      | Os `findings.json`, capturas e relatórios ficam fora do repositório (pastas `auditoria-*` e `relatorio-*`, ignoradas pelo Git). Não circular evidências com dado pessoal.                                                                                                                                                                                                                                                                                     |

## 3. Comandos

Os comandos foram conferidos na versão atual (ver [guia-de-uso.md](guia-de-uso.md)). Rode-os na
pasta do projeto e troque `SITE` e a data. Escolha **uma** das duas variantes por execução. Se
rodar as duas, cada uma vai para uma pasta diferente, porque reutilizar a pasta sobrescreve o
`findings.json`.

Variante básica:

```sh
pnpm auditar https://SITE/ --paginas 3 --saida auditoria-piloto-SITE-2026-11-20
pnpm relatorio --findings auditoria-piloto-SITE-2026-11-20/findings.json --saida auditoria-piloto-SITE-2026-11-20/relatorio --pdf-tecnico
```

Variante com o pacote educacional, quando fizer sentido (pasta própria):

```sh
pnpm auditar https://SITE/ --paginas 3 --pacote educacao --inspecionar-pdf --saida auditoria-piloto-SITE-educacao-2026-11-20
pnpm relatorio --findings auditoria-piloto-SITE-educacao-2026-11-20/findings.json --saida auditoria-piloto-SITE-educacao-2026-11-20/relatorio --pdf-tecnico
```

## 4. Revisão manual: o que conferir

Para cada site, revise no navegador (inspecionar elemento, teclado e, se possível, VoiceOver):

1. **Todas as reprovações das regras conclusivas** ("Confirmado no teste automatizado" no
   relatório). Classifique cada uma como **verdadeiro positivo**, **falso positivo** ou
   **indeterminado**, com o motivo.
2. **Uma amostra de aprovações:** até 10 unidades aprovadas por site, escolhidas antes de olhar o
   resultado, por exemplo as primeiras de cada regra. Separe dois casos:
   - **Falha dentro do escopo (falso negativo):** a regra aprovou algo que o método dela declara
     verificar. Exemplo: `content-page-language` aprovou um `lang` com sintaxe inválida.
   - **Lacuna do método:** o problema está fora do que a regra declara verificar. Exemplo: `lang`
     com sintaxe válida, mas idioma diferente do conteúdo, quando a regra só verifica sintaxe.
     Não é falso negativo da regra. Registre como lacuna, porque o item fica para revisão humana.

   O escopo de cada regra está no método e na lista do que ela não verifica, em
   [catalogo.md](catalogo.md).

3. **Os indícios em revisão humana** ("Indício: precisa de revisão humana"). Marque se foram
   úteis (apontaram algo real) ou ruído. Revisão humana nunca vira aprovação.
4. **Os `not-verified`.** Registre o motivo (tempo, prontidão, página que não carregou, estado não
   alcançado) e se ele é do site ou do validador.

**Evidência de cada classificação:** seletor, página, viewport e o que foi observado (ex.: "cor
computada #7a7a7a sobre branco, 4,29:1"; "Tab chega ao botão e o anel aparece depois da
rolagem"). Captura de tela quando ajudar. Sem evidência, a classificação fica
**indeterminado**.

## 5. Registro

Crie `docs/validacao-pilotos-AAAA-MM-DD.md` com uma linha por achado revisado:

| Site | Página | Viewport | Regra / causa | Seletor | Resultado do validador | Classificação manual | Evidência |
| ---- | ------ | -------- | ------------- | ------- | ---------------------- | -------------------- | --------- |

Ao final de cada site, registre:

- tempo da execução;
- unidades planejadas e executadas;
- a cobertura conclusiva informada pela CLI.

## 6. Métricas e critérios de sucesso (propostos)

| Métrica                               | Como calcular                                                                                                                                                                                                                 | Meta proposta                                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Reprovações conclusivas               | Contagens separadas por regra e no total: verdadeiros positivos, falsos positivos e indeterminados. Precisão = VP ÷ (VP + FP), sem os indeterminados. Com VP + FP = 0, a precisão é **não estimável**: registre as contagens. | Nenhuma regra com falso positivo sistemático. A precisão no total é referência: ≥ 95% como meta de acompanhamento. |
| Falsos negativos                      | Falhas dentro do escopo na amostra de aprovações. Lacunas do método são contadas à parte.                                                                                                                                     | 0 falsos negativos. Cada um vira correção; cada lacuna, limite documentado.                                        |
| Utilidade dos indícios                | indícios úteis ÷ indícios revisados                                                                                                                                                                                           | Só acompanhar; sem meta no primeiro piloto                                                                         |
| `not-verified` por causa do validador | unidades `not-verified` cuja causa é do validador ÷ unidades aplicáveis                                                                                                                                                       | ≤ 10%. Lentidão do próprio site é registrada à parte.                                                              |
| Relatório                             | HTML e PDF executivo gerados sem erro                                                                                                                                                                                         | 100% dos sites                                                                                                     |
| Tempo                                 | duração da execução com `--paginas 3`                                                                                                                                                                                         | ≤ 20 min por site, ou motivo registrado                                                                            |

**Leitura das métricas:** com 3 a 5 sites e algumas dezenas de achados, as porcentagens descrevem
só a amostra revisada. Uma precisão de 95% numa amostra pequena **não é garantia estatística**
para outros sites. Apresente sempre as contagens absolutas junto da porcentagem.

## 7. Falso positivo ou falso negativo encontrado

1. **Registre o caso**, com a evidência.
2. **Reproduza numa fixture** (`fixtures/site/pages/...`) com caso aprovado, reprovado e, se for
   heurística, ambíguo.
3. **Corrija a regra** com teste automatizado e suba a versão da regra.
4. **Repita a execução só no site** onde o problema apareceu. Isso conta como hipótese nova.
5. **Não edite o relatório à mão** para esconder o achado. O relatório é gerado pelos dados.

Exemplo real: o falso positivo de foco visível por rolagem suave
([validacao-externa-m6.md](validacao-externa-m6.md)).

## 8. O que o piloto não prova

- Conformidade com a WCAG, o eMAG, a NBR 17225 ou a LBI.
- Que o site inteiro foi avaliado: a amostra é de 3 páginas.
- Experiência real de pessoas com deficiência. O piloto não substitui teste com usuários.
