# Catálogo do diagnóstico ampliado (M8)

> Gerado por `pnpm docs:gerar` a partir de `packages/diagnostico/src/regras.ts`. Não edite à mão.

Versão das regras: 0.1.0. 50 verificações. Módulo separado da acessibilidade: não altera o findings.json nem a cobertura WCAG. Sem nota e sem horas.

Status: **aprovado**/**reprovado** (o método concluiu), **revisar** (indício para conferência humana), **observado** (informação), **não se aplica** e **não verificado** (com motivo). Itens de LGPD e do Decreto 7.962/2013 são indícios para conferir com o jurídico.

| ID | Módulo | Verificação | Método | Só Brasil | Referências |
| --- | --- | --- | --- | --- | --- |
| `seg-https-redirecionamento` | Segurança | http redireciona para https | GET em http://host/ sem seguir redirecionamento: 301/308 para https é aprovado; 302/307 é revisão; 200 é reprovado. | não | — |
| `seg-hsts` | Segurança | HTTPS obrigatório (HSTS) | Cabeçalho Strict-Transport-Security na página: max-age de 1 ano ou mais é aprovado; menor é revisão; ausente é reprovado. | não | [RFC 6797 (HSTS)](https://www.rfc-editor.org/rfc/rfc6797) |
| `seg-clickjacking` | Segurança | Proteção contra exibição em frame de terceiros | X-Frame-Options ou frame-ancestors na Content-Security-Policy. | não | — |
| `seg-nosniff` | Segurança | X-Content-Type-Options: nosniff | Cabeçalho da página. | não | — |
| `seg-csp` | Segurança | Política de segurança de conteúdo (CSP) | Presença de Content-Security-Policy e uso de unsafe-inline/unsafe-eval em script-src (revisão). | não | — |
| `seg-referrer-policy` | Segurança | Referrer-Policy | Cabeçalho da página. | não | — |
| `seg-cookies-proprios` | Segurança | Cookies próprios com Secure | Cookies do domínio do site gravados no carregamento: sem Secure num site https é revisão. | não | — |
| `seg-certificado` | Segurança | Validade do certificado TLS | Data de expiração lida na conexão TLS: vencido ou a menos de 15 dias é reprovado; menos de 30 dias é revisão. | não | — |
| `seg-security-txt` | Segurança | Canal para avisar falhas (security.txt) | /.well-known/security.txt com campo Contact. | não | [RFC 9116](https://www.rfc-editor.org/rfc/rfc9116) |
| `seg-caa` | Segurança | Registro CAA no DNS | Consulta CAA do domínio. | não | [RFC 8659 (CAA)](https://www.rfc-editor.org/rfc/rfc8659) |
| `email-spf` | E-mail | SPF do domínio | TXT v=spf1: ausente ou com +all é reprovado; mais de um registro é reprovado; ?all é revisão. | não | [RFC 7208 (SPF)](https://www.rfc-editor.org/rfc/rfc7208) |
| `email-dmarc` | E-mail | DMARC do domínio | TXT em _dmarc: ausente ou mais de um registro é reprovado; p=none, pct abaixo de 100 ou política inválida é revisão; quarantine ou reject com pct=100 é aprovado. | não | [RFC 7489 (DMARC)](https://www.rfc-editor.org/rfc/rfc7489) |
| `email-mta-sts` | E-mail | MTA-STS (recebimento com TLS obrigatório) | TXT em _mta-sts, quando o domínio recebe e-mail (MX). | não | [RFC 8461 (MTA-STS)](https://www.rfc-editor.org/rfc/rfc8461) |
| `email-tls-rpt` | E-mail | Relatórios de TLS (TLS-RPT) | TXT em _smtp._tls, quando o domínio recebe e-mail (MX). | não | [RFC 8460 (TLS-RPT)](https://www.rfc-editor.org/rfc/rfc8460) |
| `priv-cookies-sem-consentimento` | Privacidade e consentimento | Cookies de marketing e analytics antes de qualquer interação | Cookies gravados após o carregamento, sem clique em banner, comparados a uma lista versionada de nomes conhecidos. | não | [Lei 13.709/2018 (LGPD)](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) |
| `priv-terceiros-sem-interacao` | Privacidade e consentimento | Serviços de rastreamento contatados sem interação | Hosts de rastreamento conhecidos entre as requisições do carregamento (observação). | não | — |
| `priv-consent-mode` | Privacidade e consentimento | Estado do modo de consentimento do Google | Parâmetro gcs nas requisições ao Google antes de interação: G111 (concedido) é revisão; G100 (negado) é aprovado. | não | [Google: modo de consentimento](https://developers.google.com/tag-platform/security/guides/consent) |
| `priv-banner` | Privacidade e consentimento | Banner de consentimento com opção de recusar | Plataforma de consentimento conhecida no DOM ou scripts e botão de recusar visível na primeira tela. | não | — |
| `priv-politica` | Privacidade e consentimento | Link para política de privacidade | Link cujo texto ou endereço cita privacidade/privacy. | não | [Lei 13.709/2018 (LGPD)](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) |
| `seo-titulo` | SEO técnico | Título da página | Presença, tamanho (10 a 65 caracteres) e repetição entre as páginas da amostra. | não | — |
| `seo-descricao` | SEO técnico | Meta description | Presença e tamanho (50 a 160 caracteres). | não | — |
| `seo-canonical` | SEO técnico | Canonical válido | Link canonical presente, na mesma origem e respondendo 200 sem redirecionamento. Respostas 429 (limite de requisições) ficam não verificadas. | não | [Google: URLs canônicas](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) |
| `seo-noindex` | SEO técnico | Página indexável | noindex em meta robots ou X-Robots-Tag. | não | — |
| `seo-h1` | SEO técnico | Um H1 por página | Quantidade de h1: nenhum é reprovado; mais de um é revisão. | não | — |
| `seo-conteudo-sem-js` | SEO técnico | Conteúdo principal no HTML do servidor | Compara o HTML entregue (sem JavaScript) com a página renderizada: H1 ou JSON-LD só depois do JavaScript é revisão (robôs que não executam JS não veem). | não | — |
| `seo-robots` | SEO técnico | robots.txt | Bloqueio total para User-agent: * (grupos somados, comentários ignorados) é reprovado; Allow pelo menos tão específico quanto o bloqueio libera a exceção (não é bloqueio total), salvo se um Disallow mais específico cobre todo o caminho permitido; exceção complexa demais para a comparação dentro do limite de trabalho é revisão, não bloqueio confirmado; ausência é observação. | não | [Google: robots.txt](https://developers.google.com/search/docs/crawling-indexing/robots/intro) |
| `seo-sitemap` | SEO técnico | Sitemap | Sitemap do robots.txt ou /sitemap.xml: ausente é revisão; lastmod igual em todas as URLs (20 ou mais) é revisão. | não | — |
| `seo-open-graph` | SEO técnico | Prévia de compartilhamento (Open Graph) | og:title, og:description e og:image absoluta em https. | não | — |
| `seo-dados-estruturados` | SEO técnico | Dados estruturados (JSON-LD) | JSON-LD válido; em produto, campos exigidos (name, image, offers.price, offers.priceCurrency) e recomendados (brand, sku/gtin/mpn, availability, shippingDetails, hasMerchantReturnPolicy). | não | [Google: dados estruturados de produto](https://developers.google.com/search/docs/appearance/structured-data/product) |
| `seo-llms-txt` | SEO técnico | llms.txt | Presença de /llms.txt (observação; não é padrão estabelecido). | não | — |
| `trk-inventario` | Tracking e medição | Ferramentas de medição e mídia | IDs de GTM, GA4, Google Ads, Meta, TikTok, Pinterest e Microsoft Ads nas requisições do carregamento. | não | — |
| `trk-containers-multiplos` | Tracking e medição | Mais de um contêiner GTM ou conta Google Ads | Contagem de IDs distintos. | não | — |
| `trk-pageview-duplicado` | Tracking e medição | Visualização de página contada mais de uma vez | page_view do GA4 por propriedade e PageView do Meta por pixel num único carregamento. Envios POST são registrados e bloqueados (proteção), por isso é indício a confirmar no Tag Assistant. | não | — |
| `trk-view-item` | Tracking e medição | GA4 recebe view_item na página de produto | Em página de produto com GA4, procura view_item nos envios ao GA4 e no dataLayer. | não | [GA4: eventos de e-commerce](https://developers.google.com/analytics/devguides/collection/ga4/ecommerce) |
| `trk-gtm-conteudo` | Tracking e medição | Conteúdo do contêiner GTM publicado | Leitura do gtm.js que a página baixou: versão e tags por tipo (observação). Não lê gatilhos nem configurações de consentimento. | não | — |
| `trk-gtm-pausadas` | Tracking e medição | Tags pausadas publicadas no GTM | Tags publicadas como pausadas no contêiner. | não | — |
| `trk-gtm-tamanho` | Tracking e medição | Contêiner GTM grande | Mais de 80 tags ou mais de 500 KB é revisão (limites a calibrar). | não | — |
| `trk-scripts-duplicados` | Tracking e medição | Mesmo script carregado mais de uma vez | URLs de script idênticas carregadas mais de uma vez na mesma página. | não | — |
| `com-plataforma` | E-commerce e conversão | Plataforma da loja | Assinaturas conhecidas no HTML (observação). | não | — |
| `com-imagens-quebradas` | E-commerce e conversão | Imagens quebradas | Imagens carregadas com largura natural zero. | não | — |
| `com-erros-js` | E-commerce e conversão | Erros de JavaScript no carregamento | Erros não tratados da página (pageerror). | não | — |
| `com-preco` | E-commerce e conversão | Preço visível na página de produto | Valor com símbolo de moeda no texto visível. | não | — |
| `com-botao-comprar` | E-commerce e conversão | Botão de comprar na primeira tela do celular | Botão com texto de compra visível; posição em relação à altura da tela (390×844). | não | — |
| `com-confianca-botao` | E-commerce e conversão | Garantia, troca ou compra segura perto do botão | Texto até 350 px acima ou abaixo do botão de comprar. | não | — |
| `com-busca-celular` | E-commerce e conversão | Busca visível no topo do celular | Campo, ícone ou link de busca visível nos primeiros 140 px. | não | — |
| `com-sobreposicoes` | E-commerce e conversão | Janelas cobrindo a loja no primeiro acesso | Elementos fixos ou diálogos que cobrem mais de 30% da tela após o carregamento. | não | — |
| `com-frete` | E-commerce e conversão | Cálculo de frete na página de produto | Menção a CEP ou cálculo de frete. | sim | — |
| `com-parcelamento` | E-commerce e conversão | Parcelamento perto do preço | Texto de parcelas (Nx de R$) ou "sem juros". | sim | — |
| `com-pix` | E-commerce e conversão | Pix na página de produto | Menção a Pix. | sim | — |
| `com-dados-empresa` | E-commerce e conversão | CNPJ e contato visíveis | CNPJ (padrão numérico) e e-mail ou telefone no texto da página inicial. | sim | [Decreto 7.962/2013 (comércio eletrônico)](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm) |
