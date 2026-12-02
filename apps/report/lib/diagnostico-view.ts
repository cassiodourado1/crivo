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

/**
 * Estado de um módulo solicitado. Módulos não solicitados não entram na view: o contrato só
 * lista as verificações dos módulos escolhidos (em `verificacoes`).
 */
export type EstadoModulo = 'com-achados' | 'sem-achados' | 'nao-verificado' | 'nao-executado';

export interface DiagnosticoModulo {
  id: Modulo;
  nome: string;
  estado: EstadoModulo;
  /** Frase pronta para o leitor. Sempre traz o total de verificações quando houver. */
  resumo: string;
  /** Motivo registrado para "não executado" ou "não verificado"; null quando o teste não registrou. */
  motivo: string | null;
  verificacoes: {
    planejadas: number;
    executadas: number;
    parciais: number;
    naoVerificadas: number;
    naoExecutadas: number;
  };
  /** Reprovado ou para revisar. */
  problemas: DiagnosticoItem[];
  /** Observado: informação descritiva. Não é aprovação nem falha. */
  informacoes: DiagnosticoItem[];
  /** Não verificado, com o motivo na mensagem. */
  naoVerificados: DiagnosticoItem[];
  /** Aprovado ou não aplicável. */
  demais: DiagnosticoItem[];
}

export interface DiagnosticoView {
  aviso: string;
  medidoEm: string;
  contexto: string;
  /** Somente módulos solicitados nesta análise, na ordem do catálogo. */
  modulos: DiagnosticoModulo[];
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
const ORDEM = Object.keys(NOMES) as Modulo[];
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

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Frase de estado para um módulo que rodou, com as contagens de verificações sempre visíveis. */
function frase(
  estado: EstadoModulo,
  planejadas: number,
  executadas: number,
  parciais: number,
  problemas: number,
  naoMedidas: number,
): string {
  const extra =
    naoMedidas > 0 && estado !== 'nao-verificado' && estado !== 'nao-executado'
      ? ` ${plural(naoMedidas, 'verificação não pôde ser medida', 'verificações não puderam ser medidas')}.`
      : '';
  switch (estado) {
    case 'com-achados':
      return `${plural(problemas, 'achado', 'achados')} em ${executadas} de ${plural(planejadas, 'verificação executada', 'verificações executadas')}.${parciais ? ` ${plural(parciais, 'verificação teve', 'verificações tiveram')} resultado parcial entre páginas.` : ''}${extra}`;
    case 'sem-achados':
      return `Nenhum achado em ${executadas} de ${plural(planejadas, 'verificação executada', 'verificações executadas')}.${parciais ? ` ${plural(parciais, 'verificação teve', 'verificações tiveram')} resultado parcial entre páginas.` : ''}${extra}`;
    case 'nao-verificado':
      return `Executado, mas nenhuma das ${planejadas} verificações pôde ser medida.`;
    case 'nao-executado':
      return `Solicitado, mas não executado: ${plural(planejadas, 'verificação não rodou', 'verificações não rodaram')}.`;
  }
}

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

  // Motivos registrados pelo próprio teste: páginas que falharam ao carregar.
  const motivoPaginas = [
    ...new Set(
      run.paginas.filter((p) => p.status === 'falhou' && p.motivo).map((p) => p.motivo as string),
    ),
  ];

  const modulos: DiagnosticoModulo[] = [];
  for (const id of ORDEM) {
    // Selecionado = há verificações do módulo no contrato. Sem elas, o módulo não foi pedido.
    const checks = run.verificacoes.filter((v) => v.modulo === id);
    if (checks.length === 0) continue;

    const rs = run.resultados.filter((r) => r.modulo === id);
    let executadas = 0;
    let parciais = 0;
    let naoVerificadas = 0;
    let naoExecutadas = 0;
    for (const c of checks) {
      const doCheck = rs.filter((r) => r.checkId === c.id);
      if (doCheck.length === 0) naoExecutadas += 1;
      else if (doCheck.some((r) => r.status !== 'nao-verificado')) {
        executadas += 1;
        if (doCheck.some((r) => r.status === 'nao-verificado')) parciais += 1;
      } else naoVerificadas += 1;
    }

    const problemas = rs
      .filter((r) => r.status === 'reprovado' || r.status === 'revisar')
      .sort((a, b) => peso(a.severidade) - peso(b.severidade));
    const motivosNaoVerificado = [
      ...new Set(rs.filter((r) => r.status === 'nao-verificado').map((r) => r.mensagem)),
    ];

    const estado: EstadoModulo =
      rs.length === 0
        ? 'nao-executado'
        : executadas === 0
          ? 'nao-verificado'
          : problemas.length > 0
            ? 'com-achados'
            : 'sem-achados';

    const motivo =
      estado === 'nao-executado'
        ? motivoPaginas.length > 0
          ? motivoPaginas.join('; ')
          : null
        : estado === 'nao-verificado'
          ? motivosNaoVerificado.slice(0, 2).join('; ') || null
          : null;

    const naoMedidas = naoVerificadas + naoExecutadas;
    const problemasItens = problemas.map(item);
    const informacoes = rs.filter((r) => r.status === 'observado').map(item);
    const naoVerificados = rs.filter((r) => r.status === 'nao-verificado').map(item);
    const demais = rs
      .filter(
        (r) =>
          r.status !== 'reprovado' &&
          r.status !== 'revisar' &&
          r.status !== 'observado' &&
          r.status !== 'nao-verificado',
      )
      .map(item);

    modulos.push({
      id,
      nome: NOMES[id],
      estado,
      resumo: frase(estado, checks.length, executadas, parciais, problemas.length, naoMedidas),
      motivo,
      verificacoes: {
        planejadas: checks.length,
        executadas,
        parciais,
        naoVerificadas,
        naoExecutadas,
      },
      problemas: problemasItens,
      informacoes,
      naoVerificados,
      demais,
    });
  }

  return {
    aviso:
      'Módulos separados da acessibilidade: não alteram a cobertura, as barreiras nem o plano. Sem nota e sem estimativa de horas. Só aparecem os módulos solicitados nesta análise. Itens de LGPD e do Decreto 7.962/2013 são indícios para conferir com o jurídico, não parecer legal.',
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
