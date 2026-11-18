import type { DiagnosticoRun, Modulo } from '@validador/diagnostico';

/**
 * Seção do diagnóstico ampliado (M8) no relatório: independente da acessibilidade. Não altera
 * cobertura, barreiras nem plano. Sem nota e sem horas. Só texto já validado pelo contrato.
 */
export interface DiagnosticoItem {
  checkId: string;
  titulo: string;
  /** Por que importa (texto do catálogo, para leigos). */
  impacto: string;
  /** Como foi verificado (texto do catálogo). */
  metodo: string;
  status: string;
  severidade: string;
  pagina: string;
  mensagem: string;
  evidencia: string;
  sugestao: string | null;
}

export interface DiagnosticoView {
  aviso: string;
  medidoEm: string;
  contexto: string;
  modulos: {
    id: Modulo;
    nome: string;
    resumo: string;
    problemas: DiagnosticoItem[];
    demais: DiagnosticoItem[];
  }[];
  limitacoes: string[];
}

const NOMES: Record<Modulo, string> = {
  seguranca: 'Segurança',
  email: 'E-mail',
  privacidade: 'Privacidade e consentimento',
  seo: 'SEO técnico',
  tracking: 'Tracking e medição',
  ecommerce: 'E-commerce e conversão',
};
const STATUS: Record<string, string> = {
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
  revisar: 'Revisar',
  observado: 'Observação',
  'nao-aplicavel': 'Não se aplica',
  'nao-verificado': 'Não verificado',
};
const SEV: Record<string, string> = {
  importante: 'Importante',
  'a-melhorar': 'A melhorar',
  informativo: 'Informativo',
};

export function buildDiagnosticoView(run: DiagnosticoRun): DiagnosticoView {
  const titulo = new Map(run.verificacoes.map((v) => [v.id, v.titulo]));
  const impacto = new Map(run.verificacoes.map((v) => [v.id, v.impacto]));
  const metodo = new Map(run.verificacoes.map((v) => [v.id, v.metodo]));
  const url = new Map(run.paginas.map((p) => [p.pageId, p.url]));
  const item = (r: DiagnosticoRun['resultados'][number]): DiagnosticoItem => ({
    checkId: r.checkId,
    titulo: titulo.get(r.checkId) ?? r.checkId,
    impacto: impacto.get(r.checkId) ?? '',
    metodo: metodo.get(r.checkId) ?? '',
    status: `${STATUS[r.status] ?? r.status}${r.confianca === 'provavel' && (r.status === 'revisar' || r.status === 'reprovado') ? ' (provável: conferir)' : ''}`,
    severidade: SEV[r.severidade] ?? r.severidade,
    pagina: r.pageId ? (url.get(r.pageId) ?? r.pageId) : 'site inteiro',
    mensagem: r.mensagem,
    evidencia: r.evidencia.join(' · '),
    sugestao: r.sugestao,
  });
  const peso = (s: string) => (s === 'importante' ? 0 : s === 'a-melhorar' ? 1 : 2);
  const modulos = (Object.keys(NOMES) as Modulo[]).map((id) => {
    const rs = run.resultados.filter((r) => r.modulo === id);
    const prob = rs
      .filter((r) => r.status === 'reprovado' || r.status === 'revisar')
      .sort((a, b) => peso(a.severidade) - peso(b.severidade));
    const n = (s: string) => rs.filter((r) => r.status === s).length;
    return {
      id,
      nome: NOMES[id],
      resumo: `${n('reprovado')} reprovado(s), ${n('revisar')} para revisar, ${n('aprovado')} aprovado(s), ${n('nao-verificado')} não verificado(s).`,
      problemas: prob.map(item),
      demais: rs.filter((r) => !prob.includes(r)).map(item),
    };
  });
  return {
    aviso:
      'Módulos separados da acessibilidade: não alteram a cobertura, as barreiras nem o plano. Sem nota e sem estimativa de horas. Itens de LGPD e do Decreto 7.962/2013 são indícios para conferir com o jurídico, não parecer legal.',
    medidoEm: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(run.createdAt),
    ),
    contexto:
      run.contexto.pais === 'BR'
        ? `Site tratado como brasileiro (${run.contexto.sinais.join(', ')}): critérios do mercado e da legislação brasileira aplicados.`
        : 'Site sem sinais de ser brasileiro: critérios do mercado e da legislação brasileira (CEP, Pix, parcelamento, CNPJ) não foram aplicados.',
    modulos,
    limitacoes: run.limitacoes,
  };
}
