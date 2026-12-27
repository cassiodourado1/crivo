import type { PaginaColetada, SiteColetado } from './coleta.js';
import type { Contexto, Modulo, Resultado, Severidade, Status, Verificacao } from './contrato.js';

const ref = (titulo: string, url: string) => ({ titulo, url });
const LGPD = ref(
  'Lei 13.709/2018 (LGPD)',
  'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm',
);
const DECRETO_7962 = ref(
  'Decreto 7.962/2013 (comércio eletrônico)',
  'https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm',
);
const G_PRODUCT = ref(
  'Google: dados estruturados de produto',
  'https://developers.google.com/search/docs/appearance/structured-data/product',
);
const G_ECOM = ref(
  'GA4: eventos de e-commerce',
  'https://developers.google.com/analytics/devguides/collection/ga4/ecommerce',
);
const G_CONSENT = ref(
  'Google: modo de consentimento',
  'https://developers.google.com/tag-platform/security/guides/consent',
);

type Def = Omit<Verificacao, 'versao' | 'referencias' | 'impacto'> & {
  referencias?: Verificacao['referencias'];
};

const DEFS: Def[] = [
  // Segurança
  {
    id: 'seg-https-redirecionamento',
    modulo: 'seguranca',
    titulo: 'http redireciona para https',
    metodo:
      'GET em http://host/ sem seguir redirecionamento: 301/308 para https é aprovado; 302/307 é revisão; 200 é reprovado.',
    somenteBrasil: false,
  },
  {
    id: 'seg-hsts',
    modulo: 'seguranca',
    titulo: 'HTTPS obrigatório (HSTS)',
    metodo:
      'Cabeçalho Strict-Transport-Security na página: max-age de 1 ano ou mais é aprovado; menor é revisão; ausente é reprovado.',
    somenteBrasil: false,
    referencias: [ref('RFC 6797 (HSTS)', 'https://www.rfc-editor.org/rfc/rfc6797')],
  },
  {
    id: 'seg-clickjacking',
    modulo: 'seguranca',
    titulo: 'Proteção contra exibição em frame de terceiros',
    metodo: 'X-Frame-Options ou frame-ancestors na Content-Security-Policy.',
    somenteBrasil: false,
  },
  {
    id: 'seg-nosniff',
    modulo: 'seguranca',
    titulo: 'X-Content-Type-Options: nosniff',
    metodo: 'Cabeçalho da página.',
    somenteBrasil: false,
  },
  {
    id: 'seg-csp',
    modulo: 'seguranca',
    titulo: 'Política de segurança de conteúdo (CSP)',
    metodo:
      'Presença de Content-Security-Policy e uso de unsafe-inline/unsafe-eval em script-src (revisão).',
    somenteBrasil: false,
  },
  {
    id: 'seg-referrer-policy',
    modulo: 'seguranca',
    titulo: 'Referrer-Policy',
    metodo: 'Cabeçalho da página.',
    somenteBrasil: false,
  },
  {
    id: 'seg-cookies-proprios',
    modulo: 'seguranca',
    titulo: 'Cookies próprios com Secure',
    metodo:
      'Cookies do domínio do site gravados no carregamento: sem Secure num site https é revisão.',
    somenteBrasil: false,
  },
  {
    id: 'seg-certificado',
    modulo: 'seguranca',
    titulo: 'Validade do certificado TLS',
    metodo:
      'Data de expiração lida na conexão TLS: vencido ou a menos de 15 dias é reprovado; menos de 30 dias é revisão.',
    somenteBrasil: false,
  },
  {
    id: 'seg-security-txt',
    modulo: 'seguranca',
    titulo: 'Canal para avisar falhas (security.txt)',
    metodo: '/.well-known/security.txt com campo Contact.',
    somenteBrasil: false,
    referencias: [ref('RFC 9116', 'https://www.rfc-editor.org/rfc/rfc9116')],
  },
  {
    id: 'seg-caa',
    modulo: 'seguranca',
    titulo: 'Registro CAA no DNS',
    metodo: 'Consulta CAA do domínio.',
    somenteBrasil: false,
    referencias: [ref('RFC 8659 (CAA)', 'https://www.rfc-editor.org/rfc/rfc8659')],
  },
  // E-mail
  {
    id: 'email-spf',
    modulo: 'email',
    titulo: 'SPF do domínio',
    metodo:
      'TXT v=spf1: ausente ou com +all é reprovado; mais de um registro é reprovado; ?all é revisão.',
    somenteBrasil: false,
    referencias: [ref('RFC 7208 (SPF)', 'https://www.rfc-editor.org/rfc/rfc7208')],
  },
  {
    id: 'email-dmarc',
    modulo: 'email',
    titulo: 'DMARC do domínio',
    metodo:
      'TXT em _dmarc: ausente ou mais de um registro é reprovado; p=none, pct abaixo de 100 ou política inválida é revisão; quarantine ou reject com pct=100 é aprovado.',
    somenteBrasil: false,
    referencias: [ref('RFC 7489 (DMARC)', 'https://www.rfc-editor.org/rfc/rfc7489')],
  },
  {
    id: 'email-mta-sts',
    modulo: 'email',
    titulo: 'MTA-STS (recebimento com TLS obrigatório)',
    metodo: 'TXT em _mta-sts, quando o domínio recebe e-mail (MX).',
    somenteBrasil: false,
    referencias: [ref('RFC 8461 (MTA-STS)', 'https://www.rfc-editor.org/rfc/rfc8461')],
  },
  {
    id: 'email-tls-rpt',
    modulo: 'email',
    titulo: 'Relatórios de TLS (TLS-RPT)',
    metodo: 'TXT em _smtp._tls, quando o domínio recebe e-mail (MX).',
    somenteBrasil: false,
    referencias: [ref('RFC 8460 (TLS-RPT)', 'https://www.rfc-editor.org/rfc/rfc8460')],
  },
  // Privacidade
  {
    id: 'priv-cookies-sem-consentimento',
    modulo: 'privacidade',
    titulo: 'Cookies de marketing e analytics antes de qualquer interação',
    metodo:
      'Cookies gravados após o carregamento, sem clique em banner, comparados a uma lista versionada de nomes conhecidos.',
    somenteBrasil: false,
    referencias: [LGPD],
  },
  {
    id: 'priv-terceiros-sem-interacao',
    modulo: 'privacidade',
    titulo: 'Serviços de rastreamento contatados sem interação',
    metodo: 'Hosts de rastreamento conhecidos entre as requisições do carregamento (observação).',
    somenteBrasil: false,
  },
  {
    id: 'priv-consent-mode',
    modulo: 'privacidade',
    titulo: 'Estado do modo de consentimento do Google',
    metodo:
      'Parâmetro gcs nas requisições ao Google antes de interação: G111 (concedido) é revisão; G100 (negado) é aprovado.',
    somenteBrasil: false,
    referencias: [G_CONSENT],
  },
  {
    id: 'priv-banner',
    modulo: 'privacidade',
    titulo: 'Banner de consentimento com opção de recusar',
    metodo:
      'Plataforma de consentimento conhecida no DOM ou scripts e botão de recusar visível na primeira tela.',
    somenteBrasil: false,
  },
  {
    id: 'priv-politica',
    modulo: 'privacidade',
    titulo: 'Link para política de privacidade',
    metodo: 'Link cujo texto ou endereço cita privacidade/privacy.',
    somenteBrasil: false,
    referencias: [LGPD],
  },
  // SEO
  {
    id: 'seo-titulo',
    modulo: 'seo',
    titulo: 'Título da página',
    metodo: 'Presença, tamanho (10 a 65 caracteres) e repetição entre as páginas da amostra.',
    somenteBrasil: false,
  },
  {
    id: 'seo-descricao',
    modulo: 'seo',
    titulo: 'Meta description',
    metodo: 'Presença e tamanho (50 a 160 caracteres).',
    somenteBrasil: false,
  },
  {
    id: 'seo-canonical',
    modulo: 'seo',
    titulo: 'Canonical válido',
    metodo:
      'Link canonical presente, na mesma origem e respondendo 200 sem redirecionamento. Respostas 429 (limite de requisições) ficam não verificadas.',
    somenteBrasil: false,
    referencias: [
      ref(
        'Google: URLs canônicas',
        'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls',
      ),
    ],
  },
  {
    id: 'seo-noindex',
    modulo: 'seo',
    titulo: 'Página indexável',
    metodo: 'noindex em meta robots ou X-Robots-Tag.',
    somenteBrasil: false,
  },
  {
    id: 'seo-h1',
    modulo: 'seo',
    titulo: 'Um H1 por página',
    metodo: 'Quantidade de h1: nenhum é reprovado; mais de um é revisão.',
    somenteBrasil: false,
  },
  {
    id: 'seo-conteudo-sem-js',
    modulo: 'seo',
    titulo: 'Conteúdo principal no HTML do servidor',
    metodo:
      'Compara o HTML entregue (sem JavaScript) com a página renderizada: H1 ou JSON-LD só depois do JavaScript é revisão (robôs que não executam JS não veem).',
    somenteBrasil: false,
  },
  {
    id: 'seo-robots',
    modulo: 'seo',
    titulo: 'robots.txt',
    metodo:
      'Bloqueio total para User-agent: * (grupos somados, comentários ignorados) é reprovado; Allow pelo menos tão específico quanto o bloqueio libera a exceção (não é bloqueio total), salvo se um Disallow mais específico cobre todo o caminho permitido; exceção complexa demais para a comparação dentro do limite de trabalho é revisão, não bloqueio confirmado; ausência é observação.',
    somenteBrasil: false,
    referencias: [
      ref(
        'Google: robots.txt',
        'https://developers.google.com/search/docs/crawling-indexing/robots/intro',
      ),
    ],
  },
  {
    id: 'seo-sitemap',
    modulo: 'seo',
    titulo: 'Sitemap',
    metodo:
      'Sitemap do robots.txt ou /sitemap.xml: ausente é revisão; lastmod igual em todas as URLs (20 ou mais) é revisão.',
    somenteBrasil: false,
  },
  {
    id: 'seo-open-graph',
    modulo: 'seo',
    titulo: 'Prévia de compartilhamento (Open Graph)',
    metodo: 'og:title, og:description e og:image absoluta em https.',
    somenteBrasil: false,
  },
  {
    id: 'seo-dados-estruturados',
    modulo: 'seo',
    titulo: 'Dados estruturados (JSON-LD)',
    metodo:
      'JSON-LD válido; em produto, campos exigidos (name, image, offers.price, offers.priceCurrency) e recomendados (brand, sku/gtin/mpn, availability, shippingDetails, hasMerchantReturnPolicy).',
    somenteBrasil: false,
    referencias: [G_PRODUCT],
  },
  {
    id: 'seo-llms-txt',
    modulo: 'seo',
    titulo: 'llms.txt',
    metodo: 'Presença de /llms.txt (observação; não é padrão estabelecido).',
    somenteBrasil: false,
  },
  // Tracking
  {
    id: 'trk-inventario',
    modulo: 'tracking',
    titulo: 'Ferramentas de medição e mídia',
    metodo:
      'IDs de GTM, GA4, Google Ads, Meta, TikTok, Pinterest e Microsoft Ads nas requisições do carregamento.',
    somenteBrasil: false,
  },
  {
    id: 'trk-containers-multiplos',
    modulo: 'tracking',
    titulo: 'Mais de um contêiner GTM ou conta Google Ads',
    metodo: 'Contagem de IDs distintos.',
    somenteBrasil: false,
  },
  {
    id: 'trk-pageview-duplicado',
    modulo: 'tracking',
    titulo: 'Visualização de página contada mais de uma vez',
    metodo:
      'page_view do GA4 por propriedade e PageView do Meta por pixel num único carregamento. Envios POST são registrados e bloqueados (proteção), por isso é indício a confirmar no Tag Assistant.',
    somenteBrasil: false,
  },
  {
    id: 'trk-view-item',
    modulo: 'tracking',
    titulo: 'GA4 recebe view_item na página de produto',
    metodo: 'Em página de produto com GA4, procura view_item nos envios ao GA4 e no dataLayer.',
    somenteBrasil: false,
    referencias: [G_ECOM],
  },
  {
    id: 'trk-gtm-conteudo',
    modulo: 'tracking',
    titulo: 'Conteúdo do contêiner GTM publicado',
    metodo:
      'Leitura do gtm.js que a página baixou: versão e tags por tipo (observação). Não lê gatilhos nem configurações de consentimento.',
    somenteBrasil: false,
  },
  {
    id: 'trk-gtm-pausadas',
    modulo: 'tracking',
    titulo: 'Tags pausadas publicadas no GTM',
    metodo: 'Tags publicadas como pausadas no contêiner.',
    somenteBrasil: false,
  },
  {
    id: 'trk-gtm-tamanho',
    modulo: 'tracking',
    titulo: 'Contêiner GTM grande',
    metodo: 'Mais de 80 tags ou mais de 500 KB é revisão (limites a calibrar).',
    somenteBrasil: false,
  },
  {
    id: 'trk-scripts-duplicados',
    modulo: 'tracking',
    titulo: 'Mesmo script carregado mais de uma vez',
    metodo: 'URLs de script idênticas carregadas mais de uma vez na mesma página.',
    somenteBrasil: false,
  },
  // E-commerce
  {
    id: 'com-plataforma',
    modulo: 'ecommerce',
    titulo: 'Plataforma da loja',
    metodo: 'Assinaturas conhecidas no HTML (observação).',
    somenteBrasil: false,
  },
  {
    id: 'com-imagens-quebradas',
    modulo: 'ecommerce',
    titulo: 'Imagens quebradas',
    metodo: 'Imagens carregadas com largura natural zero.',
    somenteBrasil: false,
  },
  {
    id: 'com-erros-js',
    modulo: 'ecommerce',
    titulo: 'Erros de JavaScript no carregamento',
    metodo: 'Erros não tratados da página (pageerror).',
    somenteBrasil: false,
  },
  {
    id: 'com-preco',
    modulo: 'ecommerce',
    titulo: 'Preço visível na página de produto',
    metodo: 'Valor com símbolo de moeda no texto visível.',
    somenteBrasil: false,
  },
  {
    id: 'com-botao-comprar',
    modulo: 'ecommerce',
    titulo: 'Botão de comprar na primeira tela do celular',
    metodo: 'Botão com texto de compra visível; posição em relação à altura da tela (390×844).',
    somenteBrasil: false,
  },
  {
    id: 'com-confianca-botao',
    modulo: 'ecommerce',
    titulo: 'Garantia, troca ou compra segura perto do botão',
    metodo: 'Texto até 350 px acima ou abaixo do botão de comprar.',
    somenteBrasil: false,
  },
  {
    id: 'com-busca-celular',
    modulo: 'ecommerce',
    titulo: 'Busca visível no topo do celular',
    metodo: 'Campo, ícone ou link de busca visível nos primeiros 140 px.',
    somenteBrasil: false,
  },
  {
    id: 'com-sobreposicoes',
    modulo: 'ecommerce',
    titulo: 'Janelas cobrindo a loja no primeiro acesso',
    metodo: 'Elementos fixos ou diálogos que cobrem mais de 30% da tela após o carregamento.',
    somenteBrasil: false,
  },
  {
    id: 'com-frete',
    modulo: 'ecommerce',
    titulo: 'Cálculo de frete na página de produto',
    metodo: 'Menção a CEP ou cálculo de frete.',
    somenteBrasil: true,
  },
  {
    id: 'com-parcelamento',
    modulo: 'ecommerce',
    titulo: 'Parcelamento perto do preço',
    metodo: 'Texto de parcelas (Nx de R$) ou "sem juros".',
    somenteBrasil: true,
  },
  {
    id: 'com-pix',
    modulo: 'ecommerce',
    titulo: 'Pix na página de produto',
    metodo: 'Menção a Pix.',
    somenteBrasil: true,
  },
  {
    id: 'com-dados-empresa',
    modulo: 'ecommerce',
    titulo: 'CNPJ e contato visíveis',
    metodo: 'CNPJ (padrão numérico) e e-mail ou telefone no texto da página inicial.',
    somenteBrasil: true,
    referencias: [DECRETO_7962],
  },
];

/** "Por que importa" de cada verificação, para leigos (sem números inventados). */
export const IMPACTO: Readonly<Record<string, string>> = {
  'seg-https-redirecionamento':
    'Quem digita o endereço sem https pode navegar sem criptografia, e o navegador marca o site como não seguro.',
  'seg-hsts':
    'Sem HSTS, o primeiro acesso pode ser rebaixado para http numa rede insegura (Wi-Fi público, por exemplo).',
  'seg-clickjacking':
    'Outro site pode exibir a loja dentro de um frame invisível e induzir o visitante a clicar onde não queria.',
  'seg-nosniff':
    'Sem nosniff, o navegador pode interpretar um arquivo enviado ao site como script, abrindo brecha para código malicioso.',
  'seg-csp':
    'A CSP limita quais scripts rodam na página; sem ela, um script injetado (por app ou invasão) roda sem barreira.',
  'seg-referrer-policy':
    'Sem política definida, endereços internos com parâmetros podem vazar para sites de terceiros.',
  'seg-cookies-proprios':
    'Cookie sem Secure pode trafegar sem criptografia; em cookies de sessão, isso facilita o sequestro da sessão.',
  'seg-certificado':
    'Certificado vencido faz o navegador bloquear o site com alerta de segurança: o visitante não entra.',
  'seg-security-txt':
    'Quem encontra uma falha no site não sabe a quem avisar; o aviso acaba em rede social ou não chega.',
  'seg-caa':
    'O CAA diz quais autoridades podem emitir certificado para o domínio, reduzindo o risco de certificado indevido.',
  'email-spf':
    'Sem SPF correto, golpistas conseguem enviar e-mails em nome do domínio e e-mails legítimos caem no spam.',
  'email-dmarc':
    'O DMARC diz aos provedores o que fazer com e-mails falsificados; sem ele, golpes de boleto e Pix em nome da marca passam.',
  'email-mta-sts':
    'Sem MTA-STS, e-mails recebidos (pedidos, notas, trocas) podem ser entregues sem criptografia se a conexão for interceptada.',
  'email-tls-rpt':
    'Os relatórios de TLS avisam quando a entrega de e-mail para o domínio falha ou é rebaixada.',
  'priv-cookies-sem-consentimento':
    'Cookies de marketing gravados antes de qualquer escolha do visitante podem contrariar a exigência de consentimento prévio.',
  'priv-terceiros-sem-interacao':
    'Mostra quem recebe dados do visitante logo no primeiro acesso, antes de qualquer clique.',
  'priv-consent-mode':
    'Com o consentimento marcado como concedido desde o início, o Google recebe dados como se o visitante tivesse aceitado.',
  'priv-banner':
    'Sem opção de recusar com o mesmo destaque de aceitar, o consentimento pode não ser considerado livre.',
  'priv-politica':
    'O visitante precisa encontrar como seus dados são usados; a ausência da política expõe a empresa em reclamações.',
  'seo-titulo':
    'O título é o texto azul do resultado no Google; ausente, curto ou repetido, a página perde cliques.',
  'seo-descricao':
    'A descrição costuma aparecer abaixo do título no Google; sem ela, o buscador escolhe um trecho qualquer.',
  'seo-canonical':
    'O canonical diz ao Google qual é o endereço oficial; apontando para erro ou redirecionamento, ele é ignorado.',
  'seo-noindex': 'Página com noindex não aparece no Google, mesmo que tenha bom conteúdo.',
  'seo-h1': 'O H1 diz do que a página trata para buscadores e leitores de tela.',
  'seo-conteudo-sem-js':
    'Robôs de IA e alguns buscadores não executam JavaScript: o que só aparece depois dele, para eles, não existe.',
  'seo-robots': 'Um bloqueio errado no robots.txt pode tirar o site inteiro dos buscadores.',
  'seo-sitemap':
    'O sitemap ajuda o Google a achar e atualizar as páginas; datas falsas de alteração fazem o Google ignorá-las.',
  'seo-open-graph':
    'É o que aparece quando alguém compartilha o link no WhatsApp ou nas redes; incompleto, sai sem foto ou sem título.',
  'seo-dados-estruturados':
    'Os dados estruturados alimentam preço, estrelas e disponibilidade no Google e nos agentes de IA.',
  'seo-llms-txt':
    'Arquivo proposto para orientar agentes de IA; ainda não é padrão, por isso entra só como observação.',
  'trk-inventario':
    'Mostra quais ferramentas medem o site e quais IDs aparecem; ID desconhecido pode ser de agência antiga ou de terceiro.',
  'trk-containers-multiplos':
    'Dois contêineres ou contas de anúncio podem duplicar conversões ou mandar dados para quem não deveria.',
  'trk-pageview-duplicado':
    'Visualização contada duas vezes distorce sessões, taxa de rejeição e públicos de remarketing.',
  'trk-view-item':
    'Sem view_item, os relatórios de produto e o funil do GA4 ficam vazios e as campanhas otimizam com menos dados.',
  'trk-gtm-conteudo':
    'Mostra o que está publicado no GTM; contêiner grande e sem dono definido vira risco de dados errados.',
  'trk-gtm-pausadas':
    'Tag pausada publicada ninguém sabe se foi pausada de propósito ou esquecida.',
  'trk-gtm-tamanho': 'Contêiner muito grande pesa no carregamento e fica difícil de manter.',
  'trk-scripts-duplicados':
    'Script carregado duas vezes pesa na página e, se for de medição, pode contar a mesma visita ou compra duas vezes.',
  'com-plataforma':
    'A plataforma define o que é configurável no painel e o que exige desenvolvimento.',
  'com-imagens-quebradas':
    'Imagem quebrada na loja passa descuido e derruba a confiança na hora da compra.',
  'com-erros-js':
    'Um erro de JavaScript pode travar botão, frete ou medição, e só alguns clientes percebem (depende do aparelho).',
  'com-preco': 'Sem preço visível em texto, o cliente desiste ou vai comparar no concorrente.',
  'com-botao-comprar':
    'Quem chega pelo anúncio no celular precisa ver preço e botão sem rolar muito.',
  'com-confianca-botao': 'É no clique de comprar que a dúvida sobre segurança e troca pesa mais.',
  'com-busca-celular':
    'Quem já sabe o que quer procura pela busca; escondida no celular, a venda se perde.',
  'com-sobreposicoes':
    'Várias janelas por cima da loja no primeiro acesso escondem o produto, principalmente no celular.',
  'com-frete':
    'Frete é a primeira dúvida do comprador brasileiro; sem saber o custo, ele abandona ou pesquisa em outro lugar.',
  'com-parcelamento':
    'No Brasil, a parcela faz parte do preço percebido: sem ela, o produto parece mais caro que o do concorrente.',
  'com-pix':
    'Pix é um dos meios de pagamento mais usados no Brasil; mostrá-lo (e o desconto, se houver) reduz o abandono.',
  'com-dados-empresa':
    'CNPJ e contato visíveis aumentam a confiança e são pedidos pelo Decreto 7.962/2013 (conferir com o jurídico).',
};

export const VERSAO_REGRAS = '0.1.0';
export const VERIFICACOES: Verificacao[] = DEFS.map((d) => ({
  ...d,
  versao: VERSAO_REGRAS,
  impacto: IMPACTO[d.id] ?? '',
  referencias: d.referencias ?? [],
}));
const MODULO = new Map<string, Modulo>(DEFS.map((d) => [d.id, d.modulo]));

/** Lista versionada de cookies de marketing e analytics (nomes ou prefixos públicos). */
export const COOKIES_MARKETING_VERSAO = '1.0.0';
export const COOKIES_MARKETING: readonly RegExp[] = [
  /^_ga(_|$)/,
  /^_gid$/,
  /^_gcl_/,
  /^_fbp$/,
  /^_fbc$/,
  /^_ttp$/,
  /^_tt_enable_cookie$/,
  /^_uet(sid|vid)$/,
  /^_cl(ck|sk)$/,
  /^_pin_unauth$/,
  /^_pinterest_/,
  /^_hj/,
  /^_scid$/,
  /^_rdt_uuid$/,
  /^li_fat_id$/,
  /^_kla_id$/,
];

export const RASTREADORES: readonly [string, RegExp][] = [
  ['Google Analytics', /(^|\.)(google-analytics\.com|analytics\.google\.com)$/],
  ['Google Tag Manager', /(^|\.)googletagmanager\.com$/],
  ['Google Ads', /(^|\.)(googleadservices\.com|doubleclick\.net|googlesyndication\.com)$/],
  ['Meta', /(^|\.)(facebook\.com|facebook\.net)$/],
  ['TikTok', /(^|\.)(tiktok\.com|tiktokw\.us)$/],
  ['Pinterest', /(^|\.)pinterest\.com$/],
  ['Microsoft Ads', /(^|\.)bat\.bing\.com$/],
  ['Microsoft Clarity', /(^|\.)clarity\.ms$/],
  ['Hotjar', /(^|\.)hotjar\.(com|io)$/],
  ['LinkedIn', /(^|\.)(licdn\.com|ads\.linkedin\.com)$/],
];

const hostDe = (u: string) => {
  try {
    return new URL(u).hostname;
  } catch {
    return '';
  }
};

export function detectarContexto(paginas: readonly PaginaColetada[], origin: string): Contexto {
  const sinais: string[] = [];
  if (/\.br$/.test(hostDe(origin))) sinais.push('domínio .br');
  const secaoBr = (u: string) => {
    try {
      return /^\/(br|pt-br)(\/|$)/i.test(new URL(u).pathname);
    } catch {
      return false;
    }
  };
  if (paginas.some((x) => secaoBr(x.url))) sinais.push('seção /br na URL');
  const p = paginas.find((x) => x.dom);
  if (p?.dom && /^pt(-br)?$/i.test(p.dom.lang)) sinais.push(`lang="${p.dom.lang}"`);
  if (paginas.some((x) => x.dom?.precoVisivel?.startsWith('R$'))) sinais.push('preços em R$');
  if (paginas.some((x) => x.dom?.jsonLd.some((j) => /"priceCurrency"\s*:\s*"BRL"/.test(j))))
    sinais.push('priceCurrency BRL');
  return { pais: sinais.length ? 'BR' : 'outro', sinais, plataforma: p?.dom?.plataforma ?? null };
}

/** Objetos Product do JSON-LD (em @graph, listas ou aninhados). null se algum bloco é inválido. */
export function produtosJsonLd(blocos: readonly string[]): {
  produtos: Record<string, unknown>[];
  invalidos: number;
} {
  const produtos: Record<string, unknown>[] = [];
  let invalidos = 0;
  const visitar = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visitar);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    const t = o['@type'];
    if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) produtos.push(o);
    for (const k of ['@graph', 'mainEntity', 'itemListElement']) if (k in o) visitar(o[k]);
  };
  for (const b of blocos) {
    try {
      visitar(JSON.parse(b));
    } catch {
      invalidos += 1;
    }
  }
  return { produtos, invalidos };
}

const ehProduto = (p: PaginaColetada) =>
  !!p.dom &&
  (produtosJsonLd(p.dom.jsonLd).produtos.length > 0 || p.dom.og['og:type'] === 'product');

export function tipoDePagina(p: PaginaColetada): 'produto' | 'outra' {
  return ehProduto(p) ? 'produto' : 'outra';
}

interface Ids {
  gtm: Set<string>;
  ga4: Set<string>;
  ads: Set<string>;
  meta: Set<string>;
  tiktok: Set<string>;
  pinterest: Set<string>;
  uet: Set<string>;
}

export function idsDeRastreamento(reqs: PaginaColetada['requisicoes']): Ids {
  const ids: Ids = {
    gtm: new Set(),
    ga4: new Set(),
    ads: new Set(),
    meta: new Set(),
    tiktok: new Set(),
    pinterest: new Set(),
    uet: new Set(),
  };
  for (const { url } of reqs) {
    const m = (re: RegExp) => url.match(re)?.[1];
    const add = (s: Set<string>, v: string | undefined) => v && s.add(v);
    add(ids.gtm, m(/googletagmanager\.com\/gtm\.js\?(?:.*&)?id=(GTM-[A-Z0-9]+)/));
    add(ids.ga4, m(/[?&]tid=(G-[A-Z0-9]+)/) ?? m(/gtag\/js\?(?:.*&)?id=(G-[A-Z0-9]+)/));
    add(
      ids.ads,
      m(/[?&]id=(AW-\d+)/) ??
        (m(/googleadservices\.com\/pagead\/conversion\/(\d+)/)
          ? `AW-${m(/pagead\/conversion\/(\d+)/)}`
          : undefined),
    );
    if (/facebook\.com\/tr\/?\?/.test(url)) add(ids.meta, m(/[?&]id=(\d+)/));
    add(ids.tiktok, m(/analytics\.tiktok\.com\/.*[?&]sdkid=([A-Z0-9]+)/i));
    if (/ct\.pinterest\.com/.test(url)) add(ids.pinterest, m(/[?&]tid=(\d+)/));
    if (/bat\.bing\.com\/action/.test(url)) add(ids.uet, m(/[?&]ti=(\d+)/));
  }
  return ids;
}

/** Eventos GA4 (en=) por propriedade, na URL e no corpo de envios em lote. */
export function eventosGa4(reqs: PaginaColetada['requisicoes']): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of reqs) {
    if (!/\/g\/collect\?/.test(r.url)) continue;
    const tid = r.url.match(/[?&]tid=(G-[A-Z0-9]+)/)?.[1] ?? '?';
    const evs = [
      r.url.match(/[?&]en=([^&]+)/)?.[1],
      ...(r.postData ?? '').split(/\r?\n/).map((l) => l.match(/(?:^|&)en=([^&]+)/)?.[1]),
    ]
      .filter((e): e is string => !!e)
      .map((e) => {
        try {
          return decodeURIComponent(e);
        } catch {
          return e;
        }
      });
    out.set(tid, [...(out.get(tid) ?? []), ...evs]);
  }
  return out;
}

const TIPOS_GTM: Record<string, string> = {
  __html: 'HTML personalizado',
  __gaawe: 'evento GA4',
  __googtag: 'tag do Google',
  __awct: 'conversão Google Ads',
  __sp: 'remarketing Google Ads',
  __paused: 'pausada',
  __img: 'imagem personalizada',
};
const tipoGtm = (f: string) =>
  TIPOS_GTM[f] ?? (f.startsWith('__cvt_') ? 'modelo da galeria' : f.replace(/^__/, ''));

/**
 * Qualificador do primeiro mecanismo `all` do SPF (RFC 7208): termos são
 * separados por espaços, o mecanismo não distingue caixa e o qualificador
 * ausente vale `+`. Domínio contendo "+all" (include/exists) não é o mecanismo.
 */
const qualificadorAllSpf = (registro: string): string | null => {
  for (const termo of registro.trim().split(/\s+/).slice(1)) {
    const m = /^([+?~-])?all$/i.exec(termo);
    if (m) return m[1] ?? '+';
  }
  return null;
};

/**
 * Tags do DMARC (RFC 7489): pares `nome=valor` separados por `;`, com espaços
 * permitidos ao redor do `=` e sem distinção de caixa. Tag repetida invalida a
 * leitura daquela tag; `pct` ausente vale 100 e fora de 0-100 é inválido.
 * Tag presente mas sem valor válido (`p=`, `pct=`, só o nome) fica registrada
 * como inválida (null): descartá-la aprovaria `p=reject; p=` e `pct=` como se
 * a tag repetida/vazia não existisse.
 */
const tagsDmarc = (registro: string): Map<string, string | null> => {
  const tags = new Map<string, string | null>();
  for (const parte of registro.split(';')) {
    const m = /^\s*([a-z]+)\s*(?:=(.*))?$/i.exec(parte);
    if (!m) continue;
    const nome = (m[1] ?? '').toLowerCase();
    const bruto = m[2]?.trim() ?? '';
    const valor = bruto !== '' && !/\s/.test(bruto) ? bruto.toLowerCase() : null;
    tags.set(nome, tags.has(nome) ? null : valor);
  }
  return tags;
};

export interface Coleta {
  site: SiteColetado;
  paginas: PaginaColetada[];
}

export function avaliar(coleta: Coleta, ctx: Contexto): Resultado[] {
  const out: Resultado[] = [];
  const br = ctx.pais === 'BR';
  const res = (
    checkId: string,
    pageId: string | null,
    status: Status,
    severidade: Severidade,
    mensagem: string,
    evidencia: string[] = [],
    sugestao: string | null = null,
    confianca: 'confirmado' | 'provavel' = 'confirmado',
  ) => {
    const modulo = MODULO.get(checkId);
    if (!modulo) throw new Error(`verificação desconhecida: ${checkId}`);
    out.push({
      checkId,
      modulo,
      pageId,
      status,
      severidade,
      confianca,
      mensagem,
      evidencia: evidencia.slice(0, 30).map((e) => e.slice(0, 600)),
      sugestao,
    });
  };
  const { site } = coleta;
  const carregadas = coleta.paginas.filter((p) => p.status === 'carregada' && p.dom);
  const home = carregadas[0] ?? null;
  const https = site.origin.startsWith('https:');
  const naoAplicavelBr = (id: string, pageId: string | null) =>
    res(
      id,
      pageId,
      'nao-aplicavel',
      'informativo',
      'Critério do mercado brasileiro; o site não tem sinais de ser brasileiro.',
    );

  for (const p of coleta.paginas.filter((x) => x.status === 'falhou')) {
    for (const d of DEFS.filter(
      (x) =>
        ![
          'seg-https-redirecionamento',
          'seg-certificado',
          'seg-security-txt',
          'seg-caa',
          'seo-robots',
          'seo-sitemap',
          'seo-llms-txt',
        ].includes(x.id) && x.modulo !== 'email',
    ))
      res(
        d.id,
        p.pageId,
        'nao-verificado',
        'informativo',
        `Página não carregada: ${p.motivo ?? 'erro'}.`,
      );
  }

  // ---------- Segurança (site)
  if (!https)
    res(
      'seg-https-redirecionamento',
      null,
      'reprovado',
      'importante',
      'O site auditado usa http, sem criptografia.',
      [site.origin],
      'Servir o site em https com certificado válido.',
    );
  else if (!site.httpParaHttps || site.httpParaHttps.status === null)
    res(
      'seg-https-redirecionamento',
      null,
      'nao-verificado',
      'informativo',
      'Não foi possível acessar a versão http.',
    );
  else {
    const { status, location } = site.httpParaHttps;
    const ev = [`http://${site.host}/ → ${status}${location ? ` ${location}` : ''}`];
    if ((status === 301 || status === 308) && location?.startsWith('https:'))
      res(
        'seg-https-redirecionamento',
        null,
        'aprovado',
        'informativo',
        'http redireciona permanentemente para https.',
        ev,
      );
    else if ((status === 302 || status === 307) && location?.startsWith('https:'))
      res(
        'seg-https-redirecionamento',
        null,
        'revisar',
        'a-melhorar',
        'http redireciona para https com redirecionamento temporário.',
        ev,
        'Usar 301 ou 308.',
      );
    else if (status >= 300 && status < 400)
      res(
        'seg-https-redirecionamento',
        null,
        'revisar',
        'a-melhorar',
        'http redireciona, mas não direto para https.',
        ev,
        'Redirecionar direto para o endereço https final.',
      );
    else
      res(
        'seg-https-redirecionamento',
        null,
        'reprovado',
        'importante',
        'A versão http responde sem redirecionar para https.',
        ev,
        'Redirecionar todo o tráfego http para https (301).',
      );
  }
  if (site.certificadoDias === null)
    res(
      'seg-certificado',
      null,
      https ? 'nao-verificado' : 'nao-aplicavel',
      'informativo',
      https ? 'Certificado não lido.' : 'Site sem https.',
    );
  else if (site.certificadoDias < 15)
    res(
      'seg-certificado',
      null,
      'reprovado',
      'importante',
      site.certificadoDias < 0
        ? 'Certificado vencido.'
        : `Certificado vence em ${site.certificadoDias} dias.`,
      [],
      'Renovar o certificado e conferir a renovação automática.',
    );
  else if (site.certificadoDias < 30)
    res(
      'seg-certificado',
      null,
      'revisar',
      'a-melhorar',
      `Certificado vence em ${site.certificadoDias} dias.`,
      [],
      'Conferir se a renovação automática está ativa.',
    );
  else
    res(
      'seg-certificado',
      null,
      'aprovado',
      'informativo',
      `Certificado válido por mais ${site.certificadoDias} dias.`,
    );
  if (site.securityTxt.status === 200 && /^contact:/im.test(site.securityTxt.texto ?? ''))
    res('seg-security-txt', null, 'aprovado', 'informativo', 'security.txt publicado com contato.');
  else if (site.securityTxt.status === null || site.securityTxt.status === 429)
    res(
      'seg-security-txt',
      null,
      'nao-verificado',
      'informativo',
      'Não foi possível consultar /.well-known/security.txt.',
    );
  else
    res(
      'seg-security-txt',
      null,
      'reprovado',
      'a-melhorar',
      'Não há /.well-known/security.txt com contato.',
      [`status ${site.securityTxt.status}`],
      'Publicar security.txt com Contact e Expires (RFC 9116).',
    );
  const dns = site.dns;
  if (!dns || dns.erro) {
    for (const id of ['seg-caa', 'email-spf', 'email-dmarc', 'email-mta-sts', 'email-tls-rpt'])
      res(
        id,
        null,
        'nao-verificado',
        'informativo',
        dns?.erro ? `Consulta DNS falhou: ${dns.erro}` : 'DNS não consultado nesta execução.',
      );
  } else {
    if (dns.caa?.length)
      res('seg-caa', null, 'aprovado', 'informativo', 'Há registro CAA.', dns.caa);
    else
      res(
        'seg-caa',
        null,
        'reprovado',
        'a-melhorar',
        `Sem registro CAA em ${dns.dominio}.`,
        [],
        'Criar CAA para as autoridades certificadoras usadas.',
      );
    const spf = dns.spf ?? [];
    if (spf.length === 0)
      res(
        'email-spf',
        null,
        'reprovado',
        'importante',
        `Sem registro SPF em ${dns.dominio}.`,
        [],
        'Publicar SPF listando quem envia e-mail pelo domínio, terminando em -all ou ~all.',
      );
    else if (spf.length > 1)
      res(
        'email-spf',
        null,
        'reprovado',
        'importante',
        'Mais de um registro SPF: o SPF fica inválido.',
        spf,
        'Unificar em um único registro.',
      );
    else if (qualificadorAllSpf(spf[0] ?? '') === '+')
      res(
        'email-spf',
        null,
        'reprovado',
        'importante',
        'SPF termina em +all: qualquer servidor pode enviar em nome do domínio.',
        spf,
        'Trocar por -all ou ~all.',
      );
    else if (qualificadorAllSpf(spf[0] ?? '') === '?')
      res(
        'email-spf',
        null,
        'revisar',
        'a-melhorar',
        'SPF termina em ?all (neutro).',
        spf,
        'Usar ~all ou -all.',
      );
    else res('email-spf', null, 'aprovado', 'informativo', 'SPF publicado.', spf);
    const registrosDmarc = dns.dmarc ?? [];
    const dmarc = registrosDmarc[0];
    const tags = dmarc ? tagsDmarc(dmarc) : new Map<string, string | null>();
    const pol = tags.get('p');
    const pctBruto = tags.get('pct');
    const pct =
      pctBruto === undefined
        ? 100
        : pctBruto !== null && /^\d+$/.test(pctBruto) && Number(pctBruto) <= 100
          ? Number(pctBruto)
          : null;
    if (!dmarc)
      res(
        'email-dmarc',
        null,
        'reprovado',
        'importante',
        `Sem DMARC em _dmarc.${dns.dominio}.`,
        [],
        'Publicar DMARC (começar com p=none e relatórios, depois quarantine/reject).',
      );
    else if (registrosDmarc.length > 1)
      res(
        'email-dmarc',
        null,
        'reprovado',
        'importante',
        'Mais de um registro DMARC: a política não é aplicada.',
        registrosDmarc,
        'Unificar em um único registro.',
      );
    else if ((pol === 'quarantine' || pol === 'reject') && pct === 100)
      res('email-dmarc', null, 'aprovado', 'informativo', `DMARC com p=${pol}.`, [dmarc]);
    else if ((pol === 'quarantine' || pol === 'reject') && pct !== null)
      res(
        'email-dmarc',
        null,
        'revisar',
        'a-melhorar',
        `DMARC com p=${pol} aplicado a ${pct}% das mensagens (pct=${pct}).`,
        [dmarc],
        'Subir pct para 100 depois de analisar os relatórios.',
      );
    else if (pol === 'none')
      res(
        'email-dmarc',
        null,
        'revisar',
        'a-melhorar',
        'DMARC em p=none: só monitora, não bloqueia falsificação.',
        [dmarc],
        'Avançar para quarantine ou reject depois de analisar os relatórios.',
      );
    else
      res(
        'email-dmarc',
        null,
        'revisar',
        'a-melhorar',
        'DMARC sem política válida (p ausente, repetido ou pct inválido).',
        [dmarc],
        'Corrigir o registro: uma única tag p (none, quarantine ou reject) e pct de 0 a 100.',
      );
    const recebe = (dns.mx?.length ?? 0) > 0;
    for (const [id, val, nome] of [
      ['email-mta-sts', dns.mtaSts, 'MTA-STS'],
      ['email-tls-rpt', dns.tlsRpt, 'TLS-RPT'],
    ] as const) {
      if (!recebe)
        res(id, null, 'nao-aplicavel', 'informativo', 'O domínio não tem MX (não recebe e-mail).');
      else if (val?.length) res(id, null, 'aprovado', 'informativo', `${nome} publicado.`, val);
      else
        res(id, null, 'reprovado', 'a-melhorar', `Sem ${nome}.`, dns.mx ?? [], `Publicar ${nome}.`);
    }
  }

  // ---------- SEO (site)
  const robots = site.robots;
  if (robots.status === 200 && robots.texto !== null) {
    // Grupos repetidos de User-agent: * se somam, linhas de User-agent
    // seguidas formam um grupo só e # abre comentário. A regra mais
    // específica (padrão mais longo; Allow vence empate) decide: Allow
    // parcial mais específico que o bloqueio total (ex.: Disallow: / com
    // Allow: /publico/) deixa aquela parte rastreável, então não é
    // bloqueio total. Mas a exceção precisa sobreviver aos bloqueios
    // concorrentes: Disallow: / com Allow: /a/b e Disallow: /a*/b continua
    // total, porque o bloqueio mais específico cobre todo o caminho que o
    // Allow liberaria. Comparar só os comprimentos máximos aprovava esse
    // caso indevidamente.
    let agentes: string[] = [];
    let viuRegra = false;
    const regrasRobots: { campo: 'allow' | 'disallow'; valor: string }[] = [];
    const cobreTudo = (p: string) => /^\/(?:\*+\$?)?$/.test(p);
    // RFC 9309: caminho não ASCII vai percent-encoded em UTF-8, então
    // Allow: /é e Disallow: /%C3%A9* são o mesmo caminho. Normalizar
    // antes de comparar (especificidade, prefixo e prova): não ASCII
    // vira percent-encoding UTF-8 e o hex existente sobe para caixa
    // alta. Percent de ASCII não reservado (RFC 3986: A-Z a-z 0-9 - . _ ~)
    // é o próprio caractere nos dois sentidos: Allow: /a e
    // Disallow: /%61* (e o inverso) são o mesmo caminho, então %61
    // normaliza para "a". Reservado não decodifica: %2A/%24 continuam
    // literais percent-encoded, não viram curinga/âncora.
    const normalizarValorRobots = (valor: string): string =>
      [...valor]
        .map((c) => {
          if ((c.codePointAt(0) ?? 0) <= 0x7f) return c;
          try {
            return encodeURIComponent(c);
          } catch {
            return c;
          }
        })
        .join('')
        .replace(/%[0-9a-fA-F]{2}/g, (seq) => {
          const caractere = String.fromCharCode(Number.parseInt(seq.slice(1), 16));
          return /^[A-Za-z0-9._~-]$/.test(caractere) ? caractere : seq.toUpperCase();
        });
    // CR exclusivo também separa linhas (arquivo gerado só com \r); CRLF
    // continua sendo um separador só, não dois. O aparo é só de espaço
    // ASCII e tabulação (o WS da RFC 9309): trim() e \s do JavaScript
    // também apagam U+00A0 e outros espaços Unicode, que aqui são
    // caractere do caminho. Allow: /\u00A0 é o caminho /%C2%A0 (a
    // normalização acima percent-encoda o não ASCII), não o caminho /;
    // apagá-lo transformava a exceção em Allow: / e o bloqueio total
    // /* vencia indevidamente. U+2028/U+2029 também são caractere do
    // caminho (/%E2%80%A8 e /%E2%80%A9 na forma codificada), mas o `.`
    // da regex não casa esses separadores de linha do JavaScript: a
    // captura lia só até eles e descartava o resto do caminho, então
    // Allow: /<U+2028> literal perdia a exceção que a forma codificada
    // mantinha. Depois da separação por CR/LF acima, a captura lê o
    // valor inteiro com [\s\S]*.
    // Aparo por índices, não por regex: em `/^[ \t]+|[ \t]+$/g`, uma
    // sequência longa de espaços internos seguida de caractere faz o
    // motor tentar `[ \t]+$` em cada posição da sequência e retroceder
    // um a um, custo quadrático antes de qualquer teto de trabalho do
    // robots (linha `Allow: /a<100 mil espaços>b` travava a avaliação).
    // Andar das pontas para dentro é linear e apara só espaço/tabulação:
    // U+00A0 na ponta continua caractere do caminho, como acima.
    const apararAscii = (texto: string): string => {
      let inicio = 0;
      let fim = texto.length;
      while (inicio < fim && (texto[inicio] === ' ' || texto[inicio] === '\t')) inicio += 1;
      while (fim > inicio && (texto[fim - 1] === ' ' || texto[fim - 1] === '\t')) fim -= 1;
      return texto.slice(inicio, fim);
    };
    // Controle (%x00-1F) ou espaço (%x20) dentro do caminho, fora da
    // gramática da RFC 9309 (ver validação da regra abaixo). Leitura por
    // código, sem regex de controle, e linear no tamanho do valor.
    const temControleOuEspaco = (valor: string): boolean => {
      for (let i = 0; i < valor.length; i += 1) {
        if (valor.charCodeAt(i) <= 0x20) return true;
      }
      return false;
    };
    // BOM UTF-8 inicial (U+FEFF) é marca de codificação do arquivo, não
    // caractere da primeira linha: sem removê-lo, o aparo ASCII não o
    // apaga, o campo inicial (User-agent) não casa e o grupo inteiro,
    // inclusive um Disallow: /, era ignorado. Só o inicial sai; U+FEFF
    // em outro ponto continua caractere do texto.
    const textoRobots = robots.texto.startsWith('\uFEFF') ? robots.texto.slice(1) : robots.texto;
    for (const bruta of textoRobots.split(/\r\n?|\n/)) {
      const linha = apararAscii(bruta.split('#')[0] ?? '');
      const m = linha.match(/^([a-z-]+)[ \t]*:[ \t]*([\s\S]*)$/i);
      if (!m) continue;
      const campo = (m[1] ?? '').toLowerCase();
      const valor = apararAscii(m[2] ?? '');
      if (campo === 'user-agent') {
        if (viuRegra) {
          agentes = [];
          viuRegra = false;
        }
        agentes.push(valor.toLowerCase());
      } else if (campo === 'allow' || campo === 'disallow') {
        viuRegra = true;
        if (!agentes.includes('*') || !valor.startsWith('/')) continue;
        // RFC 9309: o caminho é `"/" *UTF8-char-noctl`, com
        // UTF8-1-noctl = %x21 / %x22 / %x24-7F, ou seja, sem controle
        // (%x00-1F), sem espaço (%x20, que com a tabulação é o WS da
        // gramática) e sem "#" (%x23, que abre comentário e já saiu na
        // separação da linha). Caminho com qualquer um deles dentro
        // (`Allow: /a b`, `Allow: /a\tb`, `Allow: /a<U+0001>b`) é
        // inválido e a regra não conta: sem validar antes, a exceção
        // inválida sobrevivia à prova e aprovava um bloqueio total
        // (`Disallow: /`). Só rejeitar espaço/tabulação deixava o
        // controle literal passar como exceção. A forma codificada é
        // caminho válido e continua exceção (`Allow: /a%20b`,
        // `Allow: /a%09b`, `Allow: /a%01b`). O aparo acima já tirou
        // espaço/tabulação das pontas, então o que resta é interno;
        // controle na ponta também invalida, porque não é WS aparado.
        // Vale para os dois campos: bloqueio com caminho inválido
        // também não é regra. Não ASCII literal continua aceito e
        // normalizado para percent-encoding, como acima.
        if (temControleOuEspaco(valor)) continue;
        regrasRobots.push({ campo, valor: normalizarValorRobots(valor) });
      }
    }
    const bloqueios = [
      ...new Set(regrasRobots.filter((r) => r.campo === 'disallow').map((r) => r.valor)),
    ];
    const allows = [
      ...new Set(regrasRobots.filter((r) => r.campo === 'allow').map((r) => r.valor)),
    ];
    const bloqueiosTotais = bloqueios.filter(cobreTudo);
    const bloqueioTotal = bloqueiosTotais.length > 0;
    const maiorBloqueioTotal = bloqueiosTotais.reduce((m, v) => Math.max(m, v.length), 0);
    const maiorBloqueio = bloqueios.reduce((m, v) => Math.max(m, v.length), 0);

    // Sobrevivência da exceção é prova, não amostragem: gerar alguns
    // caminhos candidatos e testar só eles reprova indevidamente quando
    // Disallow ancorados cobrem exatamente os candidatos gerados (ex.:
    // Disallow: / com Allow: /p e Disallow: /p$, /px$, /pq$, /p0$, /p/x$
    // e /p/q$ ainda libera /pz). A prova é simbólica: existe caminho que
    // o Allow casa e nenhum Disallow mais específico casa? Os padrões
    // são glob (`*` qualquer sequência, `$` no fim ancora, sem `$` casa
    // como prefixo), logo linguagens regulares: a busca percorre o
    // produto dos autômatos do Allow e dos bloqueios relevantes sobre o
    // alfabeto dos literais que aparecem nos padrões mais um símbolo
    // "outro" (qualquer caractere fora dos literais casa igual em todos
    // os padrões, então um símbolo basta para representá-los).
    //
    // O robots.txt é conteúdo não confiável (a coleta já limita a
    // 200 mil caracteres): padrão e caminho avaliados têm teto efetivo
    // de trabalho contado em unidades aproximadas de operação, somado
    // entre todas as exceções. Estourar o teto não vira bloqueio nem
    // liberação inventados: a classificação é revisão, para conferência
    // humana. Sem bloqueio total não há exceção a provar e nada disso
    // roda.
    const LIMITE_TRABALHO_ROBOTS = 2_000_000;
    const LIMITE_ESTADOS_ROBOTS = 50_000;
    let trabalhoRobots = 0;
    const gastarRobots = (unidades: number): boolean => {
      trabalhoRobots += unidades;
      return trabalhoRobots <= LIMITE_TRABALHO_ROBOTS;
    };

    interface PadraoRobots {
      tokens: string[];
      ancorado: boolean;
    }
    type VereditoRobots = 'sobrevive' | 'coberta' | 'inconclusiva';
    const cachePadroesRobots = new Map<string, PadraoRobots>();
    const padraoRobots = (valor: string): PadraoRobots => {
      const emCache = cachePadroesRobots.get(valor);
      if (emCache) return emCache;
      const ancorado = valor.endsWith('$');
      const corpo = (ancorado ? valor.slice(0, -1) : valor) + (ancorado ? '' : '*');
      const tokens: string[] = [];
      // split('') lê por unidade UTF-16, como a comparação anterior casava.
      for (const c of corpo.split(''))
        if (c !== '*' || tokens[tokens.length - 1] !== '*') tokens.push(c);
      const padrao = { tokens, ancorado };
      cachePadroesRobots.set(valor, padrao);
      return padrao;
    };
    const cachePrefixosRobots = new Map<string, string>();
    const prefixoRobots = (valor: string): string => {
      let prefixo = cachePrefixosRobots.get(valor);
      if (prefixo === undefined) {
        // A âncora terminal não é caractere literal do caminho: o prefixo
        // literal de Allow: /a$ é /a, e o $ intermediário de
        // Disallow: /a$* é literal, exigindo $ no caminho. Sem remover a
        // âncora antes do prefixo, /a$ parecia coberto por /a$* e a
        // exceção que libera /a era descartada.
        const semAncora = valor.endsWith('$') ? valor.slice(0, -1) : valor;
        const estrela = semAncora.indexOf('*');
        prefixo = estrela === -1 ? semAncora : semAncora.slice(0, estrela);
        cachePrefixosRobots.set(valor, prefixo);
        gastarRobots(valor.length);
      }
      return prefixo;
    };

    // Casa um padrão com um caminho concreto por segmentos entre `*`
    // (primeiro é prefixo, último é sufixo ancorado, os do meio aparecem
    // em ordem), sem tabela padrão x caminho: a DP anterior multiplicava
    // os dois comprimentos e entradas grandes viravam bilhões de
    // iterações. Só prova sobrevivência (candidato concreto que nenhum
    // bloqueio casa); não provar nada aqui não reprova, quem decide a
    // cobertura é a prova simbólica.
    const casaPadraoRobots = (valor: string, caminho: string): boolean => {
      const ancorado = valor.endsWith('$');
      const corpo = (ancorado ? valor.slice(0, -1) : valor) + (ancorado ? '' : '*');
      const segmentos = corpo.split('*');
      if (segmentos.length === 1) return caminho === segmentos[0];
      const primeiro = segmentos[0] ?? '';
      if (!caminho.startsWith(primeiro)) return false;
      let pos = primeiro.length;
      for (const segmento of segmentos.slice(1, -1)) {
        if (!segmento) continue;
        const achou = caminho.indexOf(segmento, pos);
        if (achou === -1) return false;
        pos = achou + segmento.length;
      }
      const ultimo = segmentos[segmentos.length - 1] ?? '';
      return ultimo === '' || (caminho.endsWith(ultimo) && caminho.length - ultimo.length >= pos);
    };

    const provaSimbolicaRobots = (
      allow: PadraoRobots,
      relevantes: PadraoRobots[],
      literais: Set<string>,
    ): VereditoRobots => {
      const alfabeto: (string | null)[] = [null, ...literais];
      const fecho = (tokens: string[], estados: number[]): number[] => {
        const conjunto = new Set(estados);
        const pilha = [...estados];
        while (pilha.length > 0) {
          const i = pilha.pop() ?? 0;
          if (tokens[i] === '*' && !conjunto.has(i + 1)) {
            conjunto.add(i + 1);
            pilha.push(i + 1);
          }
        }
        return [...conjunto].sort((a, b) => a - b);
      };
      const transicao = (tokens: string[], estados: number[], simbolo: string | null): number[] => {
        const proximos: number[] = [];
        for (const i of estados) {
          const token = tokens[i];
          if (token === '*') proximos.push(i);
          else if (token !== undefined && simbolo !== null && token === simbolo)
            proximos.push(i + 1);
        }
        return fecho(tokens, proximos);
      };
      interface EstadoRobots {
        allow: number[];
        bloqueios: number[][];
      }
      const inicial: EstadoRobots = {
        allow: fecho(allow.tokens, [0]),
        bloqueios: relevantes.map((padrao) => fecho(padrao.tokens, [0])),
      };
      const chave = (estado: EstadoRobots): string =>
        `${estado.allow.join(',')}|${estado.bloqueios.map((b) => b.join(',')).join('|')}`;
      const visitados = new Set<string>([chave(inicial)]);
      const fila: EstadoRobots[] = [inicial];
      // A fila cresce durante a busca; for-of sobre o array visita
      // também os estados acrescentados.
      for (const estado of fila) {
        const allowAceita = estado.allow.includes(allow.tokens.length);
        const bloqueioAceita = estado.bloqueios.some((conjunto, i) =>
          conjunto.includes(relevantes[i]?.tokens.length ?? -1),
        );
        if (allowAceita && !bloqueioAceita) return 'sobrevive';
        const tamanhoConjuntos =
          estado.allow.length + estado.bloqueios.reduce((soma, b) => soma + b.length, 0);
        // Teto conferido antes de expandir: o custo estimado da expansão
        // é alfabeto x conjuntos, e estourar aqui encerra inconclusivo
        // sem executar o trabalho que estourou.
        if (!gastarRobots(alfabeto.length * (tamanhoConjuntos + relevantes.length + 1)))
          return 'inconclusiva';
        for (const simbolo of alfabeto) {
          const proximoAllow = transicao(allow.tokens, estado.allow, simbolo);
          if (proximoAllow.length === 0) continue;
          const proximo: EstadoRobots = {
            allow: proximoAllow,
            bloqueios: estado.bloqueios.map((conjunto, i) =>
              transicao(relevantes[i]?.tokens ?? [], conjunto, simbolo),
            ),
          };
          const chaveProximo = chave(proximo);
          if (!gastarRobots(chaveProximo.length)) return 'inconclusiva';
          if (visitados.has(chaveProximo)) continue;
          if (visitados.size >= LIMITE_ESTADOS_ROBOTS) return 'inconclusiva';
          visitados.add(chaveProximo);
          fila.push(proximo);
        }
      }
      return 'coberta';
    };

    const avaliaExcecaoRobots = (allowValor: string): VereditoRobots => {
      // Nenhum bloqueio mais específico que o Allow: empate é do Allow e
      // bloqueio total mais curto perde para a exceção.
      if (allowValor.length >= maiorBloqueio) return 'sobrevive';
      if (!gastarRobots(bloqueios.length)) return 'inconclusiva';
      const prefixoAllow = prefixoRobots(allowValor);
      const relevantesValores: string[] = [];
      for (const bloqueio of bloqueios) {
        if (bloqueio.length <= allowValor.length) continue;
        // Prefixo literal incompatível nunca casa caminho do Allow.
        const prefixoBloqueio = prefixoRobots(bloqueio);
        if (!prefixoBloqueio.startsWith(prefixoAllow) && !prefixoAllow.startsWith(prefixoBloqueio))
          continue;
        relevantesValores.push(bloqueio);
      }
      if (trabalhoRobots > LIMITE_TRABALHO_ROBOTS) return 'inconclusiva';
      if (relevantesValores.length === 0) return 'sobrevive';
      relevantesValores.sort((a, b) => a.length - b.length);
      // Bloqueio relevante que cobre tudo, ou prefixo literal com `*`
      // final cobrindo o prefixo do Allow, cobre a exceção inteira.
      for (const bloqueio of relevantesValores) {
        if (cobreTudo(bloqueio)) return 'coberta';
        const semAncora = bloqueio.endsWith('$') ? bloqueio.slice(0, -1) : bloqueio;
        if (semAncora.endsWith('*') && semAncora.indexOf('*') === semAncora.length - 1) {
          const literal = semAncora.slice(0, -1);
          if (prefixoAllow.startsWith(literal)) return 'coberta';
        }
      }
      const paraCompilar = [allowValor, ...relevantesValores].filter(
        (valor) => !cachePadroesRobots.has(valor),
      );
      if (!gastarRobots(paraCompilar.reduce((soma, valor) => soma + valor.length, 0)))
        return 'inconclusiva';
      const allow = padraoRobots(allowValor);
      const relevantes = relevantesValores.map(padraoRobots);
      const totalTokens =
        allow.tokens.length + relevantes.reduce((soma, padrao) => soma + padrao.tokens.length, 0);
      if (!gastarRobots(totalTokens)) return 'inconclusiva';
      const literais = new Set<string>();
      for (const padrao of [allow, ...relevantes])
        for (const token of padrao.tokens) if (token !== '*') literais.add(token);
      // Candidato concreto com caractere que não aparece em nenhum
      // padrão relevante escapa de bloqueios ancorados em caminhos
      // exatos; se algum candidato sobrevive, a exceção está provada
      // sem busca simbólica. Interromper por teto aqui não conclui
      // nada: a prova simbólica decide com o orçamento restante.
      let codigoFresco = 0xe000;
      while (literais.has(String.fromCodePoint(codigoFresco))) codigoFresco += 1;
      const fresco =
        ['~', '^', '`', '{', '}', '|'].find((c) => !literais.has(c)) ??
        String.fromCodePoint(codigoFresco);
      const corpoAllow = allow.ancorado ? allowValor.slice(0, -1) : allowValor;
      const preenchimentos = [fresco, '', fresco + fresco, `/${fresco}`];
      const fins = allow.ancorado
        ? ['']
        : [fresco, fresco + fresco, '', fresco + fresco + fresco, `/${fresco}`];
      const candidatosVistos = new Set<string>();
      let candidatoInterrompido = false;
      for (const fim of fins) {
        if (candidatoInterrompido || candidatosVistos.size >= 12) break;
        for (const enche of preenchimentos) {
          if (candidatosVistos.size >= 12) break;
          if (!gastarRobots(allowValor.length)) {
            candidatoInterrompido = true;
            break;
          }
          const candidato = corpoAllow.split('*').join(enche) + fim;
          if (candidatosVistos.has(candidato)) continue;
          candidatosVistos.add(candidato);
          let bloqueado = false;
          for (const bloqueio of relevantesValores) {
            if (!gastarRobots(bloqueio.length + candidato.length)) {
              candidatoInterrompido = true;
              break;
            }
            if (casaPadraoRobots(bloqueio, candidato)) {
              bloqueado = true;
              break;
            }
          }
          if (candidatoInterrompido) break;
          if (!bloqueado) return 'sobrevive';
        }
      }
      // Allow ancorado sem curinga libera um caminho só: se o candidato
      // único foi avaliado e bloqueado, a exceção está coberta.
      if (allow.ancorado && !allow.tokens.includes('*') && !candidatoInterrompido) return 'coberta';
      return provaSimbolicaRobots(allow, relevantes, literais);
    };

    let excecaoSobrevive = false;
    let excecaoInconclusiva = false;
    if (bloqueioTotal) {
      // Allow mais curto que o bloqueio total mais longo nunca sobrevive:
      // o bloqueio cobre tudo e é mais específico.
      const excecoes = allows
        .filter((valor) => valor.length >= maiorBloqueioTotal)
        .sort((a, b) => b.length - a.length);
      for (const allowValor of excecoes) {
        const veredito = avaliaExcecaoRobots(allowValor);
        if (veredito === 'sobrevive') {
          excecaoSobrevive = true;
          break;
        }
        if (veredito === 'inconclusiva') excecaoInconclusiva = true;
      }
    }
    if (bloqueioTotal && !excecaoSobrevive && excecaoInconclusiva)
      res(
        'seo-robots',
        null,
        'revisar',
        'a-melhorar',
        'robots.txt bloqueia todo o site, mas não foi possível concluir se a exceção do Allow libera algum caminho dentro do limite de comparação.',
        ['User-agent: * / Disallow: /'],
        'Conferir manualmente as regras Allow e Disallow do robots.txt.',
      );
    else if (bloqueioTotal && !excecaoSobrevive)
      res(
        'seo-robots',
        null,
        'reprovado',
        'importante',
        'robots.txt bloqueia todo o site para todos os robôs.',
        ['User-agent: * / Disallow: /'],
        'Remover o bloqueio total, se o site deve aparecer em buscadores.',
      );
    else
      res('seo-robots', null, 'aprovado', 'informativo', 'robots.txt não bloqueia o site inteiro.');
  } else if (robots.status === 404)
    res(
      'seo-robots',
      null,
      'observado',
      'informativo',
      'Sem robots.txt (tudo liberado por padrão).',
    );
  else
    res(
      'seo-robots',
      null,
      'nao-verificado',
      'informativo',
      `robots.txt não lido (status ${robots.status ?? 'sem resposta'}).`,
    );
  const sm = site.sitemap;
  if (sm.status === 200 && sm.texto && /<(urlset|sitemapindex)/.test(sm.texto)) {
    const locs = (sm.texto.match(/<loc>/g) ?? []).length;
    const lastmods = [...sm.texto.matchAll(/<lastmod>\s*([^<]{10})/g)].map((m) => m[1]);
    if (/<urlset/.test(sm.texto) && lastmods.length >= 20 && new Set(lastmods).size === 1)
      res(
        'seo-sitemap',
        null,
        'revisar',
        'a-melhorar',
        `${lastmods.length} URLs com o mesmo lastmod (${lastmods[0]}): parece data de geração, não de alteração.`,
        [],
        'Gerar lastmod a partir da data real de alteração de cada página.',
      );
    else
      res('seo-sitemap', null, 'aprovado', 'informativo', `Sitemap encontrado (${locs} entradas).`);
  } else if (sm.status === 429 || sm.status === null)
    res('seo-sitemap', null, 'nao-verificado', 'informativo', 'Sitemap não lido.');
  else
    res(
      'seo-sitemap',
      null,
      'revisar',
      'a-melhorar',
      'Sitemap não encontrado no robots.txt nem em /sitemap.xml.',
      [`status ${sm.status}`],
      'Publicar sitemap e declará-lo no robots.txt.',
    );
  res(
    'seo-llms-txt',
    null,
    'observado',
    'informativo',
    site.llms.status === 200
      ? 'llms.txt publicado.'
      : 'Sem llms.txt (proposta recente, não é padrão estabelecido).',
  );

  // ---------- Por página
  const titulos = new Map<string, string[]>();
  const vistosGtm = new Set<string>();
  for (const p of carregadas) {
    const d = p.dom;
    if (!d) continue;
    const id = p.pageId;
    const h = (n: string) => p.headers[n.toLowerCase()] ?? null;
    const produto = ehProduto(p);
    // Segurança (cabeçalhos da página)
    if (https) {
      const hsts = h('strict-transport-security');
      const age = Number(hsts?.match(/max-age=(\d+)/i)?.[1] ?? 0);
      if (!hsts)
        res(
          'seg-hsts',
          id,
          'reprovado',
          'a-melhorar',
          'Sem Strict-Transport-Security.',
          [],
          'Enviar HSTS com max-age=31536000; includeSubDomains.',
        );
      else if (age < 31_536_000)
        res(
          'seg-hsts',
          id,
          'revisar',
          'a-melhorar',
          `HSTS com max-age de ${Math.round(age / 86400)} dias (recomendado: 1 ano).`,
          [hsts],
        );
      else res('seg-hsts', id, 'aprovado', 'informativo', 'HSTS de pelo menos 1 ano.', [hsts]);
    } else res('seg-hsts', id, 'nao-aplicavel', 'informativo', 'Site sem https.');
    const csp = h('content-security-policy');
    if (h('x-frame-options') || /frame-ancestors/i.test(csp ?? ''))
      res(
        'seg-clickjacking',
        id,
        'aprovado',
        'informativo',
        'Proteção contra frame de terceiros presente.',
      );
    else
      res(
        'seg-clickjacking',
        id,
        'reprovado',
        'a-melhorar',
        'Sem X-Frame-Options nem frame-ancestors.',
        [],
        'Enviar frame-ancestors na CSP (ou X-Frame-Options: SAMEORIGIN).',
      );
    if (/nosniff/i.test(h('x-content-type-options') ?? ''))
      res('seg-nosniff', id, 'aprovado', 'informativo', 'nosniff presente.');
    else
      res(
        'seg-nosniff',
        id,
        'reprovado',
        'a-melhorar',
        'Sem X-Content-Type-Options: nosniff.',
        [],
        'Enviar X-Content-Type-Options: nosniff.',
      );
    if (!csp)
      res(
        'seg-csp',
        id,
        'revisar',
        'a-melhorar',
        'Sem Content-Security-Policy.',
        [],
        'Definir uma CSP; em plataformas fechadas, isso pode não ser configurável.',
      );
    else if (
      /script-src[^;]*'unsafe-(inline|eval)'/i.test(csp) ||
      !/script-src|default-src/i.test(csp)
    )
      res(
        'seg-csp',
        id,
        'revisar',
        'a-melhorar',
        'CSP presente, mas não restringe scripts (unsafe-inline/eval ou sem script-src).',
        [csp.slice(0, 300)],
      );
    else
      res('seg-csp', id, 'aprovado', 'informativo', 'CSP restringe scripts.', [csp.slice(0, 300)]);
    if (h('referrer-policy'))
      res('seg-referrer-policy', id, 'aprovado', 'informativo', 'Referrer-Policy presente.', [
        h('referrer-policy') ?? '',
      ]);
    else
      res(
        'seg-referrer-policy',
        id,
        'reprovado',
        'a-melhorar',
        'Sem Referrer-Policy (o navegador usa o padrão).',
        [],
        'Enviar Referrer-Policy: strict-origin-when-cross-origin.',
      );
    const dominio = site.host.replace(/^www\./, '');
    const proprios = p.cookies.filter((c) => c.domain.replace(/^\./, '').endsWith(dominio));
    const semSecure = proprios.filter((c) => !c.secure);
    if (!https || proprios.length === 0)
      res(
        'seg-cookies-proprios',
        id,
        'nao-aplicavel',
        'informativo',
        https ? 'Nenhum cookie do domínio gravado no carregamento.' : 'Site sem https.',
      );
    else if (semSecure.length)
      res(
        'seg-cookies-proprios',
        id,
        'revisar',
        'a-melhorar',
        `${semSecure.length} de ${proprios.length} cookies do domínio sem Secure.`,
        semSecure.map((c) => c.name),
        'Marcar cookies com Secure (e HttpOnly nos de sessão).',
      );
    else
      res('seg-cookies-proprios', id, 'aprovado', 'informativo', 'Cookies do domínio com Secure.');

    // Privacidade
    const marketing = p.cookies
      .filter((c) => COOKIES_MARKETING.some((re) => re.test(c.name)))
      .map((c) => c.name);
    if (marketing.length === 0)
      res(
        'priv-cookies-sem-consentimento',
        id,
        'aprovado',
        'informativo',
        `Nenhum cookie de marketing conhecido (lista ${COOKIES_MARKETING_VERSAO}) gravado sem interação.`,
      );
    else
      res(
        'priv-cookies-sem-consentimento',
        id,
        'revisar',
        br ? 'importante' : 'a-melhorar',
        `${marketing.length} cookie(s) de marketing/analytics gravado(s) antes de qualquer clique no banner.`,
        [...new Set(marketing)],
        br
          ? 'Conferir com o jurídico: pela LGPD, cookies não essenciais costumam exigir consentimento prévio. Configurar o banner para bloquear essas tags até o aceite.'
          : 'Conferir a legislação aplicável ao público do site e bloquear essas tags até o consentimento, se exigido.',
      );
    const hosts = [...new Set(p.requisicoes.map((r) => hostDe(r.url)))];
    const rastreadores = RASTREADORES.filter(([, re]) => hosts.some((x) => re.test(x))).map(
      ([n]) => n,
    );
    res(
      'priv-terceiros-sem-interacao',
      id,
      'observado',
      'informativo',
      rastreadores.length
        ? `Serviços de rastreamento contatados sem interação: ${rastreadores.join(', ')}.`
        : 'Nenhum serviço de rastreamento conhecido contatado sem interação.',
      rastreadores,
    );
    const gcs = [
      ...new Set(
        p.requisicoes
          .map((r) => r.url.match(/[?&]gcs=(G1\d\d)/)?.[1])
          .filter((x): x is string => !!x),
      ),
    ];
    if (gcs.length === 0)
      res(
        'priv-consent-mode',
        id,
        hosts.some((x) => /google/.test(x)) ? 'observado' : 'nao-aplicavel',
        'informativo',
        hosts.some((x) => /google/.test(x))
          ? 'Envios ao Google sem parâmetro de consentimento (gcs): modo de consentimento não detectado.'
          : 'Sem envios ao Google.',
      );
    else if (gcs.includes('G111'))
      res(
        'priv-consent-mode',
        id,
        'revisar',
        br ? 'importante' : 'a-melhorar',
        'Envios ao Google com consentimento concedido (gcs=G111) antes de qualquer clique.',
        gcs,
        'Definir o padrão do modo de consentimento como negado (denied) até o aceite.',
      );
    else
      res(
        'priv-consent-mode',
        id,
        'aprovado',
        'informativo',
        'Envios ao Google com consentimento negado antes da interação.',
        gcs,
      );
    if (d.cmp && d.botaoRecusarVisivel)
      res(
        'priv-banner',
        id,
        'aprovado',
        'informativo',
        `Banner de consentimento (${d.cmp}) com opção de recusar visível.`,
      );
    else if (d.cmp)
      res(
        'priv-banner',
        id,
        'revisar',
        'a-melhorar',
        `Banner de consentimento (${d.cmp}) sem botão de recusar visível na primeira tela.`,
        [],
        'Oferecer recusar com o mesmo destaque de aceitar.',
        'provavel',
      );
    else if (marketing.length)
      res(
        'priv-banner',
        id,
        'revisar',
        br ? 'importante' : 'a-melhorar',
        'Cookies de marketing gravados e nenhuma plataforma de consentimento conhecida detectada.',
        [],
        'Conferir se há banner; se não houver, implantar uma plataforma de consentimento.',
        'provavel',
      );
    else
      res(
        'priv-banner',
        id,
        'nao-aplicavel',
        'informativo',
        'Sem cookies de marketing e sem banner detectado.',
      );
    if (id === home?.pageId) {
      if (d.linkPrivacidade)
        res(
          'priv-politica',
          id,
          'aprovado',
          'informativo',
          'Link para política de privacidade presente.',
        );
      else
        res(
          'priv-politica',
          id,
          'reprovado',
          br ? 'importante' : 'a-melhorar',
          'Sem link para política de privacidade na página inicial.',
          [],
          'Publicar a política e linkar no rodapé.',
        );
    }

    // SEO
    const t = d.title.trim();
    titulos.set(t, [...(titulos.get(t) ?? []), id]);
    if (!t) res('seo-titulo', id, 'reprovado', 'importante', 'Página sem título.');
    else if (t.length < 10 || t.length > 65)
      res(
        'seo-titulo',
        id,
        'revisar',
        'a-melhorar',
        `Título com ${t.length} caracteres (recomendado: 10 a 65).`,
        [t],
      );
    else
      res('seo-titulo', id, 'aprovado', 'informativo', 'Título presente e com tamanho adequado.', [
        t,
      ]);
    const desc = d.metaDescription?.trim() ?? '';
    if (!desc)
      res(
        'seo-descricao',
        id,
        'reprovado',
        'a-melhorar',
        'Sem meta description.',
        [],
        'Escrever uma descrição de 50 a 160 caracteres.',
      );
    else if (desc.length < 50 || desc.length > 160)
      res(
        'seo-descricao',
        id,
        'revisar',
        'a-melhorar',
        `Meta description com ${desc.length} caracteres (recomendado: 50 a 160).`,
        [desc],
      );
    else res('seo-descricao', id, 'aprovado', 'informativo', 'Meta description adequada.');
    if (!d.canonical)
      res(
        'seo-canonical',
        id,
        'revisar',
        'a-melhorar',
        'Sem link canonical.',
        [],
        'Declarar o canonical de cada página.',
      );
    else {
      let abs = '';
      try {
        abs = new URL(d.canonical, p.finalUrl ?? p.url).href;
      } catch {
        /* inválido */
      }
      const st = site.canonicals[abs];
      if (!abs)
        res('seo-canonical', id, 'reprovado', 'a-melhorar', 'Canonical inválido.', [d.canonical]);
      else if (new URL(abs).origin !== site.origin)
        res('seo-canonical', id, 'revisar', 'a-melhorar', 'Canonical aponta para outra origem.', [
          abs,
        ]);
      else if (st === 429 || st === null || st === undefined)
        res(
          'seo-canonical',
          id,
          'nao-verificado',
          'informativo',
          st === 429
            ? 'O servidor limitou as requisições (429): status do canonical não verificado. Não indica erro do site.'
            : 'Status do canonical não verificado.',
          [abs],
        );
      else if (st === 200)
        res('seo-canonical', id, 'aprovado', 'informativo', 'Canonical responde 200.', [abs]);
      else
        res(
          'seo-canonical',
          id,
          'reprovado',
          'importante',
          `Canonical responde ${st}.`,
          [abs],
          'Apontar o canonical para o endereço final, que responde 200.',
        );
    }
    const noindex = /noindex/i.test(d.robotsMeta ?? '') || /noindex/i.test(h('x-robots-tag') ?? '');
    if (noindex)
      res(
        'seo-noindex',
        id,
        'reprovado',
        'importante',
        'Página com noindex: não aparece nos buscadores.',
        [d.robotsMeta ?? h('x-robots-tag') ?? ''],
        'Remover o noindex se a página deve aparecer na busca.',
      );
    else res('seo-noindex', id, 'aprovado', 'informativo', 'Página indexável.');
    if (d.h1.length === 0) res('seo-h1', id, 'reprovado', 'a-melhorar', 'Página sem H1.');
    else if (d.h1.length > 1)
      res(
        'seo-h1',
        id,
        'revisar',
        'a-melhorar',
        `${d.h1.length} H1 na página.`,
        d.h1,
        'Deixar um único H1 com o assunto da página.',
      );
    else res('seo-h1', id, 'aprovado', 'informativo', 'Um H1.', d.h1);
    if (!p.htmlBruto)
      res('seo-conteudo-sem-js', id, 'nao-verificado', 'informativo', 'HTML do servidor não lido.');
    else {
      const faltam = [
        d.h1.length && !p.htmlBruto.temH1 ? 'H1' : '',
        d.jsonLd.length && !p.htmlBruto.temJsonLd ? 'JSON-LD' : '',
      ].filter(Boolean);
      if (faltam.length)
        res(
          'seo-conteudo-sem-js',
          id,
          'revisar',
          produto ? 'importante' : 'a-melhorar',
          `${faltam.join(' e ')} só aparece(m) depois do JavaScript.`,
          faltam,
          'Renderizar o conteúdo principal no servidor.',
          'provavel',
        );
      else
        res(
          'seo-conteudo-sem-js',
          id,
          'aprovado',
          'informativo',
          'Conteúdo principal já está no HTML do servidor.',
        );
    }
    const ogFaltam = ['og:title', 'og:description', 'og:image'].filter((k) => !d.og[k]);
    const ogImg = d.og['og:image'];
    if (ogFaltam.length)
      res(
        'seo-open-graph',
        id,
        'reprovado',
        'a-melhorar',
        `Faltam ${ogFaltam.join(', ')}.`,
        [],
        'Completar as tags Open Graph.',
      );
    else if (!/^https:\/\//.test(ogImg ?? ''))
      res('seo-open-graph', id, 'revisar', 'a-melhorar', 'og:image relativa ou em http.', [
        ogImg ?? '',
      ]);
    else res('seo-open-graph', id, 'aprovado', 'informativo', 'Open Graph completo.');
    const { produtos, invalidos } = produtosJsonLd(d.jsonLd);
    if (invalidos)
      res(
        'seo-dados-estruturados',
        id,
        'reprovado',
        'importante',
        `${invalidos} bloco(s) JSON-LD inválido(s) (não é JSON).`,
        [],
        'Corrigir a sintaxe dos blocos JSON-LD.',
      );
    else if (produto && produtos[0]) {
      const pr = produtos[0];
      const offers = (Array.isArray(pr.offers) ? pr.offers[0] : pr.offers) as
        Record<string, unknown> | undefined;
      const tem = (o: Record<string, unknown> | undefined, k: string) =>
        o != null && o[k] != null && o[k] !== '';
      const exigidos = [
        ['name', tem(pr, 'name')],
        ['image', tem(pr, 'image')],
        ['offers.price', tem(offers, 'price') || tem(offers, 'lowPrice')],
        ['offers.priceCurrency', tem(offers, 'priceCurrency')],
      ]
        .filter(([, ok]) => !ok)
        .map(([k]) => k as string);
      const recomendados = [
        ['brand', tem(pr, 'brand')],
        [
          'sku/gtin/mpn',
          tem(pr, 'sku') || tem(pr, 'mpn') || Object.keys(pr).some((k) => k.startsWith('gtin')),
        ],
        ['offers.availability', tem(offers, 'availability')],
        ['offers.shippingDetails', tem(offers, 'shippingDetails')],
        ['offers.hasMerchantReturnPolicy', tem(offers, 'hasMerchantReturnPolicy')],
      ]
        .filter(([, ok]) => !ok)
        .map(([k]) => k as string);
      if (exigidos.length)
        res(
          'seo-dados-estruturados',
          id,
          'reprovado',
          'importante',
          `Produto sem campos exigidos: ${exigidos.join(', ')}.`,
          exigidos,
          'Completar o JSON-LD de produto.',
        );
      else if (recomendados.length)
        res(
          'seo-dados-estruturados',
          id,
          'revisar',
          'a-melhorar',
          `Produto sem campos recomendados: ${recomendados.join(', ')}.`,
          recomendados,
          'Completar os campos recomendados.',
        );
      else
        res(
          'seo-dados-estruturados',
          id,
          'aprovado',
          'informativo',
          'JSON-LD de produto completo.',
        );
    } else if (d.jsonLd.length)
      res(
        'seo-dados-estruturados',
        id,
        'aprovado',
        'informativo',
        `${d.jsonLd.length} bloco(s) JSON-LD válido(s).`,
      );
    else
      res(
        'seo-dados-estruturados',
        id,
        produto ? 'reprovado' : 'observado',
        produto ? 'importante' : 'informativo',
        'Sem dados estruturados (JSON-LD).',
      );

    // Tracking
    const ids = idsDeRastreamento(p.requisicoes);
    const inventario = [
      ...[...ids.gtm].map((x) => `GTM ${x}`),
      ...[...ids.ga4].map((x) => `GA4 ${x}`),
      ...[...ids.ads].map((x) => `Google Ads ${x}`),
      ...[...ids.meta].map((x) => `Meta pixel ${x}`),
      ...[...ids.tiktok].map((x) => `TikTok ${x}`),
      ...[...ids.pinterest].map((x) => `Pinterest ${x}`),
      ...[...ids.uet].map((x) => `Microsoft Ads ${x}`),
    ];
    res(
      'trk-inventario',
      id,
      'observado',
      'informativo',
      inventario.length
        ? `${inventario.length} identificador(es) de medição ou mídia.`
        : 'Nenhuma ferramenta de medição conhecida detectada.',
      inventario,
    );
    if (ids.gtm.size > 1 || ids.ads.size > 1)
      res(
        'trk-containers-multiplos',
        id,
        'revisar',
        'a-melhorar',
        `${ids.gtm.size} contêiner(es) GTM e ${ids.ads.size} conta(s) Google Ads.`,
        [...ids.gtm, ...ids.ads],
        'Confirmar a quem pertence cada um e remover o que não é da empresa.',
      );
    else
      res(
        'trk-containers-multiplos',
        id,
        ids.gtm.size + ids.ads.size ? 'aprovado' : 'nao-aplicavel',
        'informativo',
        'No máximo um contêiner GTM e uma conta Google Ads.',
      );
    const ga4 = eventosGa4(p.requisicoes);
    const dup: string[] = [];
    for (const [tid, evs] of ga4) {
      const n = evs.filter((e) => e === 'page_view').length;
      if (n > 1) dup.push(`GA4 ${tid}: ${n} page_view`);
    }
    for (const mid of ids.meta) {
      const n = p.requisicoes.filter(
        (r) =>
          /facebook\.com\/tr\/?\?/.test(r.url) &&
          r.url.includes(`id=${mid}`) &&
          /[?&]ev=PageView\b/.test(r.url),
      ).length;
      if (n > 1) dup.push(`Meta ${mid}: ${n} PageView`);
    }
    if (dup.length)
      res(
        'trk-pageview-duplicado',
        id,
        'revisar',
        'importante',
        'Visualização de página enviada mais de uma vez no mesmo carregamento.',
        dup,
        'Conferir no Tag Assistant ou no Events Manager se há duas implantações (tema, app e GTM).',
        'provavel',
      );
    else
      res(
        'trk-pageview-duplicado',
        id,
        ga4.size || ids.meta.size ? 'aprovado' : 'nao-aplicavel',
        'informativo',
        'Nenhuma visualização de página duplicada observada.',
      );
    if (!produto)
      res('trk-view-item', id, 'nao-aplicavel', 'informativo', 'Não é página de produto.');
    else if (!ids.ga4.size)
      res('trk-view-item', id, 'nao-aplicavel', 'informativo', 'GA4 não detectado.');
    else if ([...ga4.values()].flat().includes('view_item') || d.dataLayer.includes('view_item'))
      res(
        'trk-view-item',
        id,
        'aprovado',
        'informativo',
        'view_item enviado ou presente no dataLayer.',
      );
    else
      res(
        'trk-view-item',
        id,
        'revisar',
        'importante',
        'Página de produto sem view_item no GA4 nem no dataLayer.',
        d.dataLayer.slice(0, 15),
        'Implantar os eventos de e-commerce do GA4 (view_item, add_to_cart, begin_checkout, purchase).',
        'provavel',
      );
    for (const g of p.gtm) {
      if (vistosGtm.has(g.id)) continue;
      vistosGtm.add(g.id);
      if ('erro' in g) {
        for (const cid of ['trk-gtm-conteudo', 'trk-gtm-pausadas', 'trk-gtm-tamanho'])
          res(cid, id, 'nao-verificado', 'informativo', `Contêiner ${g.id} não lido: ${g.erro}.`);
        continue;
      }
      const porTipo = new Map<string, number>();
      for (const f of g.tags) porTipo.set(tipoGtm(f), (porTipo.get(tipoGtm(f)) ?? 0) + 1);
      res(
        'trk-gtm-conteudo',
        id,
        'observado',
        'informativo',
        `${g.id}${g.versao ? ` versão ${g.versao}` : ''}: ${g.tags.length} tag(s) publicada(s), ${Math.round(g.bytes / 1024)} KB.`,
        [...porTipo].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}: ${n}`),
      );
      const pausadas = porTipo.get('pausada') ?? 0;
      if (pausadas)
        res(
          'trk-gtm-pausadas',
          id,
          'revisar',
          'a-melhorar',
          `${pausadas} tag(s) pausada(s) publicada(s) em ${g.id}.`,
          [],
          'Decidir com quem administra o GTM: reativar ou excluir.',
        );
      else
        res(
          'trk-gtm-pausadas',
          id,
          'aprovado',
          'informativo',
          `Nenhuma tag pausada publicada em ${g.id}.`,
        );
      if (g.tags.length > 80 || g.bytes > 500 * 1024)
        res(
          'trk-gtm-tamanho',
          id,
          'revisar',
          'a-melhorar',
          `${g.id} com ${g.tags.length} tags e ${Math.round(g.bytes / 1024)} KB.`,
          [],
          'Excluir o que não dispara e juntar o que se repete.',
        );
      else
        res(
          'trk-gtm-tamanho',
          id,
          'aprovado',
          'informativo',
          `${g.id} com ${g.tags.length} tags e ${Math.round(g.bytes / 1024)} KB.`,
        );
    }
    const cont = new Map<string, number>();
    for (const s of p.scripts) cont.set(s, (cont.get(s) ?? 0) + 1);
    const repetidos = [...cont].filter(([, n]) => n > 1).map(([s, n]) => `${s} (${n}x)`);
    if (repetidos.length)
      res(
        'trk-scripts-duplicados',
        id,
        'revisar',
        'a-melhorar',
        `${repetidos.length} script(s) carregado(s) mais de uma vez.`,
        repetidos,
        'Deixar uma única instalação de cada ferramenta.',
      );
    else res('trk-scripts-duplicados', id, 'aprovado', 'informativo', 'Nenhum script repetido.');

    // E-commerce
    if (id === home?.pageId)
      res(
        'com-plataforma',
        id,
        'observado',
        'informativo',
        d.plataforma ? `Plataforma: ${d.plataforma}.` : 'Plataforma não identificada.',
      );
    if (d.imagensQuebradas.length)
      res(
        'com-imagens-quebradas',
        id,
        'reprovado',
        'importante',
        `${d.imagensQuebradas.length} imagem(ns) não carregou(aram).`,
        d.imagensQuebradas,
        'Trocar ou remover as imagens quebradas.',
      );
    else res('com-imagens-quebradas', id, 'aprovado', 'informativo', 'Nenhuma imagem quebrada.');
    if (p.erros.length)
      res(
        'com-erros-js',
        id,
        'revisar',
        'a-melhorar',
        `${p.erros.length} erro(s) de JavaScript no carregamento.`,
        p.erros,
        'Abrir o console, achar o tema ou app de origem e corrigir.',
      );
    else
      res(
        'com-erros-js',
        id,
        'aprovado',
        'informativo',
        'Nenhum erro de JavaScript no carregamento.',
      );
    if (id === home?.pageId) {
      if (d.buscaVisivelNoTopo)
        res(
          'com-busca-celular',
          id,
          'aprovado',
          'informativo',
          'Busca visível no topo do celular.',
        );
      else
        res(
          'com-busca-celular',
          id,
          'revisar',
          'a-melhorar',
          'Busca não visível no topo do celular.',
          [],
          'Deixar a busca (campo ou lupa) sempre visível no cabeçalho.',
          'provavel',
        );
      if (d.sobreposicoes > 1)
        res(
          'com-sobreposicoes',
          id,
          'revisar',
          'a-melhorar',
          `${d.sobreposicoes} janelas cobrindo a tela no primeiro acesso.`,
          [],
          'Uma janela por vez: cookies primeiro, captação depois.',
          'provavel',
        );
      else
        res(
          'com-sobreposicoes',
          id,
          'aprovado',
          'informativo',
          'No máximo uma janela cobrindo a tela no primeiro acesso.',
        );
      if (!br)
        res(
          'com-dados-empresa',
          id,
          'nao-aplicavel',
          'informativo',
          'Critério da legislação brasileira; o site não tem sinais de ser brasileiro.',
        );
      else {
        const cnpj = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/.test(d.textoPagina);
        const contato = /[\w.+-]+@[\w-]+\.[\w.]+|\(?\d{2}\)?\s?\d{4,5}-?\d{4}/.test(d.textoPagina);
        if (cnpj && contato)
          res(
            'com-dados-empresa',
            id,
            'aprovado',
            'informativo',
            'CNPJ e contato visíveis na página inicial.',
          );
        else
          res(
            'com-dados-empresa',
            id,
            'revisar',
            'importante',
            `Não encontrado no texto da página inicial: ${[!cnpj ? 'CNPJ' : '', !contato ? 'e-mail ou telefone' : ''].filter(Boolean).join(' e ')}.`,
            [],
            'O Decreto 7.962/2013 (art. 2º) pede nome empresarial, CNPJ, endereço e contato em local de destaque; conferir com o jurídico.',
            'provavel',
          );
      }
    }
    if (!produto) {
      for (const cid of [
        'com-preco',
        'com-botao-comprar',
        'com-confianca-botao',
        'com-frete',
        'com-parcelamento',
        'com-pix',
      ])
        res(cid, id, 'nao-aplicavel', 'informativo', 'Não é página de produto.');
      continue;
    }
    if (d.precoVisivel)
      res('com-preco', id, 'aprovado', 'informativo', `Preço visível (${d.precoVisivel}).`);
    else
      res(
        'com-preco',
        id,
        'reprovado',
        'importante',
        'Preço não encontrado no texto visível.',
        [],
        'Exibir o preço em texto.',
        'provavel',
      );
    const b = d.botaoComprar;
    if (!b) {
      res(
        'com-botao-comprar',
        id,
        'revisar',
        'importante',
        'Botão de comprar não encontrado pelos textos conhecidos.',
        [],
        'Conferir se o botão existe e tem texto claro.',
        'provavel',
      );
      res(
        'com-confianca-botao',
        id,
        'nao-verificado',
        'informativo',
        'Sem botão de comprar identificado.',
      );
    } else {
      if (b.top > 844)
        res(
          'com-botao-comprar',
          id,
          'revisar',
          'a-melhorar',
          `Botão "${b.texto}" começa a ${b.top} px do topo; a tela do celular tem 844 px.`,
          [],
          'Subir preço e botão, ou usar botão fixo ao rolar.',
        );
      else
        res(
          'com-botao-comprar',
          id,
          'aprovado',
          'informativo',
          `Botão "${b.texto}" na primeira tela do celular.`,
        );
      if (
        /garantia|troca|devolu|compra segura|site seguro|pagamento seguro|guarantee|warranty|return|secure checkout|secure payment/i.test(
          d.textoPertoDoBotao,
        )
      )
        res(
          'com-confianca-botao',
          id,
          'aprovado',
          'informativo',
          'Há menção a garantia, troca ou compra segura perto do botão.',
        );
      else
        res(
          'com-confianca-botao',
          id,
          'revisar',
          'a-melhorar',
          'Sem menção a garantia, troca ou compra segura perto do botão de comprar.',
          [],
          'Uma linha curta abaixo do botão com garantia, troca e pagamento seguro (testar antes).',
          'provavel',
        );
    }
    if (!br)
      for (const cid of ['com-frete', 'com-parcelamento', 'com-pix']) naoAplicavelBr(cid, id);
    else {
      if (/\bCEP\b|calcul\w* (o )?frete|frete e prazo/i.test(d.textoPagina))
        res(
          'com-frete',
          id,
          'aprovado',
          'informativo',
          'Há cálculo de frete ou campo de CEP na página.',
        );
      else
        res(
          'com-frete',
          id,
          'revisar',
          'a-melhorar',
          'Sem cálculo de frete ou CEP na página de produto.',
          [],
          'Colocar o cálculo de frete por CEP perto do botão de comprar.',
          'provavel',
        );
      if (/\d{1,2}\s?x\s?(de\s)?R\$|sem juros/i.test(d.textoPagina))
        res('com-parcelamento', id, 'aprovado', 'informativo', 'Parcelamento visível.');
      else
        res(
          'com-parcelamento',
          id,
          'revisar',
          'a-melhorar',
          'Parcelamento não aparece na página de produto.',
          [],
          'Mostrar a parcela máxima sem juros abaixo do preço.',
          'provavel',
        );
      if (/\bpix\b/i.test(d.textoPagina))
        res('com-pix', id, 'aprovado', 'informativo', 'Pix mencionado na página de produto.');
      else
        res(
          'com-pix',
          id,
          'revisar',
          'a-melhorar',
          'Pix não mencionado na página de produto.',
          [],
          'Mostrar o valor no Pix perto do preço, se aceito.',
          'provavel',
        );
    }
  }
  for (const [t, ids] of titulos)
    if (t && ids.length > 1)
      for (const pid of ids) {
        const i = out.findIndex((r) => r.checkId === 'seo-titulo' && r.pageId === pid);
        if (i >= 0)
          out[i] = {
            ...(out[i] as Resultado),
            status: 'revisar',
            severidade: 'a-melhorar',
            mensagem: `Título repetido em ${ids.length} páginas da amostra.`,
            evidencia: [t],
            sugestao: 'Usar um título próprio por página.',
          };
      }
  return out;
}

const NOMES_MODULO: Record<Modulo, string> = {
  seguranca: 'Segurança',
  email: 'E-mail',
  privacidade: 'Privacidade e consentimento',
  seo: 'SEO técnico',
  tracking: 'Tracking e medição',
  ecommerce: 'E-commerce e conversão',
};

/** docs/catalogo-diagnostico.md, gerado a partir do catálogo. */
export function renderCatalogoDiagnostico(): string {
  const linhas = VERIFICACOES.map(
    (v) =>
      `| \`${v.id}\` | ${NOMES_MODULO[v.modulo]} | ${v.titulo} | ${v.metodo} | ${v.somenteBrasil ? 'sim' : 'não'} | ${v.referencias.map((r) => `[${r.titulo}](${r.url})`).join('; ') || '—'} |`,
  );
  return [
    '# Catálogo do diagnóstico ampliado (M8)',
    '',
    '> Gerado por `pnpm docs:gerar` a partir de `packages/diagnostico/src/regras.ts`. Não edite à mão.',
    '',
    `Versão das regras: ${VERSAO_REGRAS}. ${VERIFICACOES.length} verificações. Módulo separado da acessibilidade: não altera o findings.json nem a cobertura WCAG. Sem nota e sem horas.`,
    '',
    'Status: **aprovado**/**reprovado** (o método concluiu), **revisar** (indício para conferência humana), **observado** (informação), **não se aplica** e **não verificado** (com motivo). Itens de LGPD e do Decreto 7.962/2013 são indícios para conferir com o jurídico.',
    '',
    '| ID | Módulo | Verificação | Método | Só Brasil | Referências |',
    '| --- | --- | --- | --- | --- | --- |',
    ...linhas,
    '',
  ].join('\n');
}
