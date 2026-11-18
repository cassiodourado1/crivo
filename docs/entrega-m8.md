# Entrega do M8: diagnóstico ampliado

Data: 18/11/2026. Marco aberto pelo responsável para cobrir as áreas do Raio-X usado como
inspiração (`docs/planejamento/relatorio-da-conversa.md`, seção 19), sem copiar código e sem
herdar os problemas encontrados nele.

## O que foi feito

- **Pacote `@validador/diagnostico`:** contrato próprio (`diagnostico-0.1.0`), com
  `diagnostico.json` separado do `findings.json`. Não altera a cobertura WCAG.
- **50 verificações em 6 módulos**, listadas em [catalogo-diagnostico.md](catalogo-diagnostico.md):
  - segurança;
  - e-mail;
  - privacidade e consentimento;
  - SEO técnico;
  - tracking;
  - e-commerce.
- **Coleta separada das regras:**
  - a coleta usa navegador, GET na mesma origem, DNS e TLS, todos injetáveis;
  - as regras são funções puras, testadas com casos aprovado, reprovado e ambíguo.
- **CLI:** `validador diagnostico <url...>`, com o atalho `pnpm diagnostico`.
- **Relatório:** `--diagnostico`, que gera a seção "Diagnóstico ampliado (módulos separados)" no
  HTML e nos PDFs.

## Decisões que evitam os problemas vistos no Raio-X

| Problema observado no Raio-X                                     | Decisão no M8                                                                                                                                       |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loja americana cobrada por CEP, Pix, parcelamento, CNPJ e LGPD   | O contexto do país é detectado pelo domínio .br, pelo `lang` pt, por preços em R$ e por BRL. Fora do Brasil, esses critérios ficam "não se aplica". |
| Achado "crítico" baseado em resposta 429 (limite de requisições) | Uma resposta 429 vira "não verificado", nunca reprovação.                                                                                           |
| Nota 0–100 e horas calculadas                                    | Não há nota nem horas: a estimativa é humana (guia, seção 9).                                                                                       |
| "Obrigatório por lei" afirmado pela ferramenta                   | Itens jurídicos aparecem como "revisar", com sugestão de conferir com o jurídico.                                                                   |
| Pixel de rastreamento contado como imagem quebrada               | Só contam imagens visíveis maiores que 1×1.                                                                                                         |
| Duplicidade de eventos afirmada como certa                       | Duplicidade de eventos vira "revisar (provável)": os envios POST são bloqueados por segurança, e por isso a confirmação é feita no Tag Assistant.   |

## Testes

- **Fixtures** `fixtures/site/pages/m8/`:
  - produto bom (Brasil);
  - produto ruim (Brasil);
  - produto americano, que também é o caso ambíguo do botão com texto fora do padrão.
- **Unitários** de DNS, https, certificado, robots e sitemap, com resolvedor falso.
- **Teste da seção do relatório** e verificação de que o `docs/catalogo-diagnostico.md` está
  atualizado.
- **Segurança:** os testes não acessam terceiros, e o site de teste só recebe GET e HEAD.

## Limitações

- **Requisições:** só GET e HEAD. Envios POST de analytics são registrados e bloqueados.
- **Sem interação:** banners e formulários não são acionados.
- **GTM:** o contêiner é lido do `gtm.js` que a página já baixa (versão, tags por tipo, pausadas,
  tamanho), sem pedido extra. Gatilhos e configurações de consentimento das tags não são lidos.
- **DNS:**
  - o domínio de e-mail é o host sem "www.", sem lista pública de sufixos;
  - DNSSEC não é verificado;
  - em host com IP ou local, o DNS não é consultado.
- **Cookies e rastreadores** são reconhecidos por listas versionadas. O que está fora das listas
  não é detectado.
- **Heurísticas de e-commerce:** a busca pelo texto do botão, pelo preço e pela confiança perto do
  botão é heurística. Os casos incertos vão para "revisar".
- **Fora do escopo:**
  - concorrentes, Web Archive, Wikidata e consultas a IAs;
  - dados de vendas, GA4 e Search Console.
- **Servidor (M7):** o diagnóstico é uma opção da auditoria, com o navegador e as requisições
  (robots, sitemap, canonical) passando pelo proxy de saída. DNS e certificado não são
  consultados no servidor, porque não passariam pelo proxy, e aparecem como não verificados.
  Testado com um proxy que recusa tudo: o site não recebe nenhum pedido.
- **Validação externa:** não foi feita. Os critérios ainda precisam de calibragem em pilotos
  ([protocolo-pilotos.md](protocolo-pilotos.md)).
