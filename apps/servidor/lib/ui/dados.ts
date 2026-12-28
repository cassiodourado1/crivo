import { parseOpcoes, type AuditRow } from '../db.ts';

/** Módulos do diagnóstico ampliado, na ordem de exibição. Os ids são os do contrato de opções. */
export const DIAGNOSTICO_MODULOS = [
  {
    id: 'seguranca',
    nome: 'Segurança',
    resumo: 'HTTPS, cabeçalhos de segurança, políticas e cookies do site.',
    simbolo: '01',
  },
  {
    id: 'email',
    nome: 'E-mail e domínio',
    resumo: 'SPF, DMARC, MTA-STS e relatórios de segurança de e-mail.',
    simbolo: '02',
  },
  {
    id: 'privacidade',
    nome: 'Privacidade e consentimento',
    resumo: 'Cookies e serviços de rastreamento observados antes de qualquer interação.',
    simbolo: '03',
  },
  {
    id: 'seo',
    nome: 'SEO técnico',
    resumo: 'Títulos, conteúdo, indexação, sitemap, dados estruturados e compartilhamento.',
    simbolo: '04',
  },
  {
    id: 'tracking',
    nome: 'Tracking e medição',
    resumo: 'GTM, GA4, pixels, tags duplicadas e sinais de eventos de e-commerce.',
    simbolo: '05',
  },
  {
    id: 'ecommerce',
    nome: 'E-commerce e conversão',
    resumo: 'Preço, compra no celular, busca, frete, pagamento e sinais da loja.',
    simbolo: '06',
  },
] as const;

export const STATUS_LABEL: Record<AuditRow['status'], string> = {
  fila: 'Na fila',
  executando: 'Executando',
  concluida: 'Concluída',
  falhou: 'Falhou',
};

export const STATUS_ICONE: Record<AuditRow['status'], string> = {
  fila: '◷',
  executando: '◐',
  concluida: '✓',
  falhou: '!',
};

export const STATUS_COR: Record<AuditRow['status'], string> = {
  fila: 'text-primaria',
  executando: 'text-primaria',
  concluida: 'text-ok',
  falhou: 'text-erro',
};

/** Resumo legível das opções guardadas na auditoria. */
export function opcoesTexto(raw: string): string {
  const o = parseOpcoes(raw);
  const ativos = [
    o.pacoteEducacao ? 'pacote educacional' : '',
    o.inspecionarPdf ? 'inspeção de PDF' : '',
    o.instituicaoFederal ? 'padrão federal' : '',
    o.desempenho ? 'desempenho' : '',
    o.permitirAutoPostPouso ? 'auto-post de pouso autorizado' : '',
    ...DIAGNOSTICO_MODULOS.filter(({ id }) => o.diagnosticoModulos.includes(id)).map(
      ({ nome }) => nome,
    ),
  ].filter(Boolean);
  return ativos.length ? ativos.join(', ') : 'nenhuma (só acessibilidade)';
}
