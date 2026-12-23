import { safeCapturePath } from './safe.ts';
import type { ReportView, ViewBarrier } from './view-model.ts';

/**
 * Apresentação para o cliente (slides 1280×720, impressos em PDF), centrada nas pessoas: quem é
 * impedido de quê no site, com evidência. Acessibilidade é o eixo; o diagnóstico ampliado entra
 * só como um slide de "outros riscos". Sem nota, sem horas e sem painel de categorias. Todo texto vindo do site é escapado; não há script. Imagens só pelo formato fixo
 * de captura (capturas/*.png).
 */

const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const corta = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1).trimEnd()}…` : v);

type Tom = 'critico' | 'atencao' | 'ok' | 'neutro';

interface Ponto {
  area: string;
  titulo: string;
  tom: Tom;
  gravidade: string;
  onde: string;
  oQueE: string;
  porQue: string;
  comoResolver: string;
  evidencia: string;
  /** Trecho do elemento encontrado (texto, nunca HTML executado). */
  codigo: string;
  observacao: string;
  comoVerificamos: string;
  imagem: string | null;
  alt: string;
}

const MAX_PONTOS = 6;
const PARCIAL =
  'Algumas verificações não puderam rodar nesta análise (por exemplo, por tempo de carregamento). Elas não contam como aprovação e aparecem no relatório técnico.';

function pontoDeBarreira(view: ReportView, b: ViewBarrier): Ponto {
  const issue = view.issues.find((i) => i.id === (b.evidenceIssueId ?? b.issueIds[0])) ?? null;
  const shot = issue?.screenshot ?? null;
  const img = safeCapturePath(shot?.crop?.src ?? shot?.src ?? null);
  const pagina = issue?.pages[0]?.href ?? '';
  const raw = issue?.technical.find((t) => t.label === 'Mensagem da regra')?.value ?? '';
  const contraste = raw.match(
    /color contrast of ([\d.]+).*?Expected contrast ratio of ([\d.]+):1/s,
  );
  const causa = issue?.technical.find((t) => t.label === 'Causa')?.value ?? '';
  const descricoes: Record<string, string> = {
    'axe:label-content-name-mismatch':
      'O texto visível no controle não está incluído no nome anunciado às tecnologias assistivas.',
    'axe:scrollable-region-focusable':
      'O teste encontrou uma região com rolagem sem elemento que receba foco pelo teclado.',
    'axe:label': 'O teste não identificou um nome acessível para este campo de formulário.',
  };
  const observacao = contraste
    ? `Contraste medido: ${contraste[1]}:1. Mínimo exigido pelo teste neste elemento: ${contraste[2]}:1.`
    : (descricoes[causa] ?? issue?.message ?? b.title);
  const paginas = b.pages.length === 1 ? '1 página' : `${b.pages.length} páginas`;
  const elementos = b.elements === 1 ? '1 elemento' : `${b.elements} elementos`;
  return {
    area: 'Acessibilidade',
    titulo: b.title,
    tom: b.group === 'falha' ? (b.priority === 'alta' ? 'critico' : 'atencao') : 'neutro',
    gravidade:
      b.group === 'falha'
        ? `Barreira confirmada · prioridade ${b.priorityLabel.toLowerCase()}`
        : 'Indício: precisa de revisão humana',
    onde: `${elementos} em ${paginas}${pagina ? ` · ${pagina}` : ''}`,
    oQueE: `Afeta a tarefa: ${b.task}`,
    porQue: `${b.affected} ${b.benefit}`,
    comoResolver: b.deliverable,
    evidencia: b.wcag.length > 0 ? `WCAG ${b.wcag.slice(0, 2).join(' · ')}` : '',
    codigo: issue?.html ?? issue?.selector ?? '',
    observacao,
    comoVerificamos:
      b.group === 'falha'
        ? 'Teste automatizado em navegador real.'
        : 'Indício automatizado; confirmar com revisão humana.',
    imagem: img,
    alt: shot?.alt ?? '',
  };
}

const CSS = `
@page{size:1280px 720px;margin:0}
*{box-sizing:border-box}html,body{margin:0}body{font-family:"Helvetica Neue",Arial,sans-serif;color:#142e35;-webkit-print-color-adjust:exact;print-color-adjust:exact;counter-reset:slide}
.slide{width:1280px;height:720px;padding:54px 64px 72px;position:relative;overflow:hidden;break-after:page;counter-increment:slide;background:#f5f3ec}
.slide::before{content:"";position:absolute;top:0;left:64px;right:64px;height:3px;background:#163e46}
.rodape{position:absolute;left:64px;right:64px;bottom:25px;border-top:1px solid #c9d0ca;padding-top:13px;display:flex;justify-content:space-between;font-size:12px;color:#52656a}.rodape::after{content:counter(slide,decimal-leading-zero)}
.rotulo{font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:#37616a;font-weight:700;margin:0 0 16px}h2{font-size:42px;line-height:1.08;letter-spacing:-.035em;margin:0 0 28px;max-width:1080px}p{margin:0}.lead{font-size:21px;line-height:1.45;max-width:1040px;color:#3a5055}
.capa{background:#123039;color:#f5f3ec;padding:64px;display:grid;grid-template-columns:1.35fr 1fr;gap:65px}.capa::before{background:#cde58a}.capa .marca{font-weight:800;font-size:23px;letter-spacing:.22em}.capa .edicao{margin-top:20px;color:#cde58a;font-size:12px;letter-spacing:.18em;text-transform:uppercase}.capa h1{font-size:76px;line-height:1.02;letter-spacing:-.055em;margin:86px 0 28px}.capa .dominio{font-size:25px;color:#cde58a;overflow-wrap:anywhere}.capa .data{font-size:13px;color:#c2d0d0;margin-top:26px;line-height:1.5}.capa .rodape{color:#bacdce;border-color:#41616a}.capa-painel{align-self:center;border-top:1px solid #5d787e;padding-top:30px}.capa-painel .big{font-size:116px;line-height:1;letter-spacing:-.07em;color:#cde58a}.capa-painel p{font-size:21px;line-height:1.4;margin-top:16px}.capa-painel small{display:block;color:#bfd0d0;line-height:1.5;margin-top:28px;font-size:14px}.capa-painel .recorte{border-top:1px solid #5d787e;padding-top:22px;margin-top:30px;font-size:15px}
.numeros{display:grid;grid-template-columns:repeat(4,1fr);gap:26px;margin-top:38px}.numero{border-top:2px solid #163e46;padding:20px 0}.numero b{display:block;font-size:58px;letter-spacing:-.05em;margin-bottom:8px}.numero span{font-size:17px;line-height:1.4;color:#40585e}.numero.critico b{color:#9c3b25}.numero.atencao b{color:#835419}.aviso{margin-top:22px;font-size:14px;line-height:1.45;color:#52656a}
.pessoas{display:grid;grid-template-columns:1fr 1fr;gap:20px}.pessoa{padding:20px;border:1px solid #ccd4ce;background:#fffef9}.pessoa h3{font-size:20px;line-height:1.3;margin:0 0 12px}.pessoa ul{padding-left:18px;margin:0}.pessoa li{font-size:17px;line-height:1.4;margin-bottom:5px}
.ponto{display:grid;grid-template-columns:1fr 1.1fr;gap:42px;height:552px}.ponto h2{font-size:34px;margin-bottom:20px}.quem{font-size:17px;line-height:1.45;color:#37616a;margin-bottom:22px}.bloco{margin-bottom:20px}.bloco h4{font-size:11px;letter-spacing:.16em;text-transform:uppercase;margin:0 0 7px;color:#37616a}.bloco p{font-size:18px;line-height:1.42}.evid{background:#fffef9;border:1px solid #d5dbd3;padding:20px;align-self:start;max-height:548px;overflow:hidden}.evid h4{font-size:11px;letter-spacing:.17em;text-transform:uppercase;margin:0 0 16px;color:#37616a}.evid img{display:block;width:100%;height:250px;object-fit:contain;background:#edf0ec}.evid h5{font-size:10px;letter-spacing:.13em;text-transform:uppercase;color:#52656a;margin:17px 0 5px}.evid p{font-size:14px;line-height:1.4;overflow-wrap:anywhere}.evid pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.6;background:#edf0ec;padding:20px;margin:0;color:#18383f}.evid .registro{font-size:21px;line-height:1.5;padding:20px 0;color:#163e46}.evid .onde{font-size:13px;line-height:1.45}
.riscos,.bom{list-style:none;margin:0;padding:0}.riscos{display:grid;gap:12px}.riscos li{padding:14px 20px;border-left:3px solid #466b73;background:#fffef9}.riscos strong{display:block;font-size:19px;margin-bottom:5px}.riscos span{font-size:16px;line-height:1.4;color:#40585e}.bom li{font-size:20px;padding:13px 0;border-bottom:1px solid #c9d0ca}.bom li::before{content:"✓";color:#24664e;margin-right:18px}
.fases{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}.fase{border-top:3px solid #163e46;padding:24px 20px;background:#fffef9;min-height:440px}.fase:first-child{background:#e5ecd4}.fase h3{font-size:28px;margin:0 0 12px;letter-spacing:-.025em}.fase small{font-size:14px;line-height:1.45;display:block;margin-bottom:22px;color:#52656a}.fase ul{padding-left:18px;margin:0}.fase li{font-size:16px;line-height:1.4;margin-bottom:12px}.limites li{font-size:19px;line-height:1.5;margin-bottom:18px;color:#40585e}.lei{font-size:26px;line-height:1.5;border-left:4px solid #416c75;padding-left:28px;max-width:1050px}
.fim{background:#123039;color:#f5f3ec}.fim::before{background:#cde58a}.fim h2{font-size:48px;max-width:900px}.fim .rodape{color:#bfd0d0;border-color:#41616a}.passos{list-style:none;counter-reset:p;padding:0;margin:35px 0 0;display:grid;grid-template-columns:1fr 1fr;gap:28px 45px}.passos li{counter-increment:p;border-top:1px solid #5d787e;padding-top:18px}.passos li::before{content:counter(p,decimal-leading-zero);display:block;font-size:14px;color:#cde58a;margin-bottom:10px}.passos strong{display:block;font-size:22px}.passos span{display:block;font-size:16px;line-height:1.45;color:#c2d0d0;margin-top:8px}
`;
/** Documento HTML da apresentação (CSP estrita, sem script). */
function envolver(view: ReportView, out: string[]): string {
  const b = view.branding;
  const dominio = view.summary.domain;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"><title>${esc(`${b.nome} · ${dominio}`)}</title><style>:root{--marca:${b.corPrimaria};--destaque:${b.corDestaque};--marca-escura:#3b2fa8}${CSS}</style></head><body>${out.join('\n')}</body></html>`;
}

export function buildApresentacaoHtml(view: ReportView): string {
  const b = view.branding;
  const dominio = view.summary.domain;
  const naoAuditada = view.summary.situacao.codigo === 'nao-auditada';
  const rodape = `<div class="rodape"><span>${esc(b.nome)} · ${esc(dominio)}</span></div>`;
  const slide = (cls: string, corpo: string) =>
    `<section class="slide ${cls}">${corpo}${rodape}</section>`;
  const semPonto = (t: string) => t.replace(/\.\s*$/, '');
  const qtd = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

  const confirmadas = view.barriers.filter((x) => x.group === 'falha');
  // Indícios de verdade (com suspeita); inventários (só "existe na página") viram checklist.
  const revisao = view.barriers.filter((x) => x.group === 'revisao' && !x.inventario);
  const checklist = view.barriers.filter((x) => x.group === 'revisao' && x.inventario);
  const agora = confirmadas.filter((x) => x.priority === 'alta');
  const depois = confirmadas.filter((x) => x.priority !== 'alta');

  // Quem é impedido de quê: barreiras confirmadas agrupadas pelo público afetado.
  const porPublico = new Map<string, string[]>();
  for (const x of confirmadas) {
    const l = porPublico.get(x.affected) ?? [];
    if (!l.includes(x.task)) l.push(x.task);
    porPublico.set(x.affected, l);
  }

  // Outros riscos (diagnóstico ampliado): só os reprovados, importantes primeiro. Sem placar.
  const peso = (s: string) => (s === 'Importante' ? 0 : s === 'A melhorar' ? 1 : 2);
  const riscos = (view.diagnostico?.modulos ?? [])
    .flatMap((m) => m.problemas.filter((i) => i.status.startsWith('Reprovado')))
    .sort((a, c) => peso(a.severidade) - peso(c.severidade));

  const out: string[] = [];

  // 1. Capa
  out.push(
    slide(
      'capa',
      `<div><div class="marca">${esc(b.nome)}</div><div class="edicao">Diagnóstico digital / plano de melhoria</div><h1>Menos barreiras.<br>Mais acesso.</h1><div class="dominio">${esc(dominio)}</div><div class="data">${esc(view.site.createdAt)}</div></div><div class="capa-painel">${naoAuditada ? '<div class="big">—</div><p>análise não realizada</p><small>Nenhuma verificação foi concluída. O motivo está na página de resultado.</small>' : `<div class="big">${String(confirmadas.length).padStart(2, '0')}</div><p>${confirmadas.length === 1 ? 'tipo de barreira encontrado' : 'tipos de barreira encontrados'} nos testes automatizados.</p><small>Evidências do site, impacto nas tarefas e um caminho concreto para corrigir.</small>`}<div class="recorte">${qtd(view.site.pages.length, 'página na amostra', 'páginas na amostra')} · ${naoAuditada ? 'não auditada' : view.summary.execution.partial ? 'execução parcial' : 'análise automatizada parcial'}${view.summary.notice ? `<br>${esc(view.summary.notice)}` : ''}</div></div>`,
    ),
  );

  // Execução sem verificação concluída: sem números de barreiras nem tom verde.
  if (naoAuditada) {
    out.push(
      slide(
        '',
        `<p class="rotulo">Resultado</p><h2>Esta análise não foi realizada</h2><p class="lead">${esc(corta(view.summary.conclusion, 380))}</p><p class="aviso">${esc(corta(view.summary.execution.text, 260))}</p>`,
      ),
    );
    return envolver(view, out);
  }

  // 2. Resumo
  const numeros = [
    {
      v: confirmadas.length,
      t: 'barreiras confirmadas que impedem ou dificultam o uso',
      tom: confirmadas.length ? 'critico' : 'ok',
    },
    {
      v: porPublico.size,
      t:
        porPublico.size === 1
          ? 'perfil de uso relacionado às barreiras'
          : 'perfis de uso relacionados às barreiras',
      tom: porPublico.size ? 'critico' : 'ok',
    },
    { v: revisao.length, t: 'pontos para um especialista conferir', tom: 'atencao' },
    {
      v: view.site.pages.length,
      t: view.site.pages.length === 1 ? 'página analisada' : 'páginas analisadas',
      tom: 'neutro',
    },
  ];
  out.push(
    slide(
      '',
      `<p class="rotulo">Resumo</p><h2>O que encontramos</h2><p class="lead">${esc(corta(view.summary.conclusion, 380))}</p><div class="numeros">${numeros
        .map((n) => `<div class="numero ${n.tom}"><b>${n.v}</b><span>${esc(n.t)}</span></div>`)
        .join(
          '',
        )}</div>${view.summary.execution.partial ? `<p class="aviso">${esc(corta(PARCIAL, 260))}</p>` : ''}`,
    ),
  );

  // 3. Quem é impedido de quê
  if (porPublico.size > 0) {
    const grupos = [...porPublico.entries()].slice(0, 4);
    out.push(
      slide(
        '',
        `<p class="rotulo">Pessoas</p><h2>Quem encontra barreiras hoje</h2><div class="pessoas">${grupos
          .map(
            ([quem, tarefas]) =>
              `<div class="pessoa"><h3>${esc(semPonto(quem))}</h3><ul>${tarefas
                .slice(0, 3)
                .map((t) => `<li>Dificuldade para: ${esc(semPonto(t).toLowerCase())}</li>`)
                .join('')}</ul></div>`,
          )
          .join(
            '',
          )}</div>${porPublico.size > 4 ? `<p class="aviso">Mais ${porPublico.size - 4} perfis de uso relacionados no relatório completo.</p>` : ''}`,
      ),
    );
  }

  // 4. Uma barreira por slide, contada pela pessoa e pela tarefa.
  for (const x of [...confirmadas]
    .sort((a, b) => (a.priority === 'alta' ? 0 : 1) - (b.priority === 'alta' ? 0 : 1))
    .slice(0, MAX_PONTOS)) {
    const p = pontoDeBarreira(view, x);
    const partes = [
      p.imagem
        ? `<img src="${esc(p.imagem)}" alt="${esc(corta(p.alt, 200))}"><h5>Registro do teste</h5><p>${esc(corta(p.observacao, 180))}</p>`
        : '',
      !p.imagem
        ? `<h5>Registro do teste</h5><p class="registro">${esc(corta(p.observacao, 420))}</p><p class="aviso">Sem captura associada a este achado. Consulte o elemento e o registro completo no relatório técnico.</p>`
        : '',
      `<h5>Onde</h5><p class="onde">${esc(corta(p.onde, 140))}</p>`,
      p.evidencia
        ? `<h5>Referência técnica</h5><p class="onde">${esc(corta(p.evidencia, 200))}</p>`
        : '',
    ];
    out.push(
      slide(
        '',
        `<div class="ponto${p.imagem ? '' : ' sem-imagem'}"><div><p class="rotulo">${esc(x.priority === 'alta' ? 'Barreira confirmada · corrigir agora' : 'Barreira confirmada')}</p><h2>${esc(corta(semPonto(x.task), 110))}</h2><p class="quem">Quem é afetado: ${esc(corta(semPonto(x.affected).replace(/^Pessoas/, 'pessoas'), 160))}</p><div class="bloco"><h4>O que encontramos</h4><p>${esc(corta(x.title, 200))}</p></div><div class="bloco"><h4>O que muda quando corrigir</h4><p>${esc(corta(x.benefit, 300))}</p></div><div class="bloco"><h4>Como resolver</h4><p>${esc(corta(x.deliverable, 300))}</p></div></div><div class="evid"><h4>Evidência</h4>${partes.join('')}</div></div>`,
      ),
    );
  }

  // 5. Para conferir com especialista (uma lista, não um slide por indício).
  if (revisao.length > 0) {
    out.push(
      slide(
        '',
        `<p class="rotulo">Em aberto</p><h2>O que um especialista precisa conferir</h2><p class="lead" style="margin-bottom:22px">O teste encontrou indícios, não certezas. Antes de virar tarefa, uma pessoa confere.</p><ul class="riscos">${revisao
          .slice(0, 4)
          .map(
            (r) =>
              `<li><strong>${esc(corta(semPonto(r.task), 90))}</strong><span>${esc(corta(r.affected, 140))}</span></li>`,
          )
          .join(
            '',
          )}</ul>${revisao.length > 4 ? `<p class="aviso">E mais ${revisao.length - 4} no relatório técnico.</p>` : ''}${checklist.length > 0 ? `<p class="aviso">Checklist da revisão humana (itens que existem na página, sem suspeita apontada): ${esc(checklist.map((c) => semPonto(c.task).toLowerCase()).join('; '))}.</p>` : ''}`,
      ),
    );
  }

  // 6. O que já funciona
  if (view.approved.length > 0) {
    out.push(
      slide(
        '',
        `<p class="rotulo">Pontos fortes</p><h2>Verificações que passaram na amostra</h2><ul class="bom">${view.approved
          .slice(0, 9)
          .map((a) => `<li>${esc(corta(a.title, 90))}</li>`)
          .join('')}</ul>`,
      ),
    );
  }

  // 7. Outros riscos (diagnóstico ampliado), em um slide.
  if (riscos.length > 0) {
    out.push(
      slide(
        '',
        `<p class="rotulo">Além da acessibilidade</p><h2>Outros riscos que vimos no caminho</h2><ul class="riscos">${riscos
          .slice(0, 5)
          .map(
            (r) =>
              `<li><strong>${esc(corta(r.titulo, 90))}</strong><span>${esc(corta(r.impacto || r.mensagem, 170))}</span></li>`,
          )
          .join(
            '',
          )}</ul><p class="aviso">${riscos.length > 5 ? `E mais ${riscos.length - 5} no relatório técnico. ` : ''}Estes pontos não entram na avaliação de acessibilidade.</p>`,
      ),
    );
  }

  // 8. Contexto brasileiro
  out.push(
    slide(
      '',
      `<p class="rotulo">Contexto no Brasil</p><h2>Por que isso importa aqui</h2><p class="lei">${esc(corta(view.legalContext.text.replace(/^Contexto legal:\s*/, ''), 700))}</p>`,
    ),
  );

  // 9. Plano
  const fases = [
    { t: 'Agora', s: 'Barreiras confirmadas que impedem tarefas.', i: agora.map((x) => x.title) },
    {
      t: 'Em seguida',
      s: 'Demais barreiras confirmadas e riscos importantes.',
      i: [
        ...depois.map((x) => x.title),
        ...riscos.filter((r) => r.severidade === 'Importante').map((r) => r.titulo),
      ],
    },
    {
      t: 'Conferir',
      s: 'Indícios que um especialista confirma antes de virar tarefa.',
      i: revisao.map((x) => x.title),
    },
  ];
  out.push(
    slide(
      '',
      `<p class="rotulo">Decisão / escopo de trabalho</p><h2>Por onde começar</h2><div class="fases">${fases
        .map(
          (f) =>
            `<div class="fase"><h3>${f.t}</h3><small>${f.s}</small><ul>${
              f.i
                .slice(0, 5)
                .map((t) => `<li>${esc(corta(t, 80))}</li>`)
                .join('') || '<li>Nada nesta fase.</li>'
            }${f.i.length > 5 ? `<li>e mais ${f.i.length - 5}</li>` : ''}</ul></div>`,
        )
        .join('')}</div>`,
    ),
  );

  // Prioridades logo depois do resumo, antes das evidências.
  const plano = out.pop();
  if (plano) out.splice(2, 0, plano);

  // 10. Método e limites
  const limites = [
    `Esta apresentação destaca até ${MAX_PONTOS} tipos de barreira. O relatório completo preserva todos os achados, páginas, estados e evidências.`,
    'Testes automatizados em navegador real, numa amostra de páginas; cada ponto tem evidência reproduzível.',
    '“Confirmada” vale para o que o teste automático consegue concluir. O site não é declarado “acessível” ou “conforme WCAG” só com teste automático: parte dos critérios exige avaliação humana.',
    ...view.keyLimits.slice(0, 2).map((l) => (/^Execução parcial/.test(l) ? PARCIAL : l)),
    'Sem nota automática e sem estimativa de horas: prazo e investimento são definidos na proposta.',
  ];
  out.push(
    slide(
      '',
      `<p class="rotulo">Método</p><h2>Como chegamos aqui e o que fica de fora</h2><ul class="limites">${limites.map((l) => `<li>${esc(corta(l, 260))}</li>`).join('')}</ul>`,
    ),
  );

  // 11. Próximos passos
  const passos = [
    confirmadas.length > 0
      ? [
          'Corrigir as barreiras confirmadas',
          `Começar pelas ${qtd(agora.length || confirmadas.length, 'barreira', 'barreiras')} da coluna “${agora.length ? 'Agora' : 'Em seguida'}”. Cada uma tem a orientação de como resolver.`,
        ]
      : ['Manter o que funciona', 'Nenhuma barreira confirmada na amostra analisada.'],
    revisao.length > 0
      ? [
          'Conferir os pontos em aberto',
          `${qtd(revisao.length, 'ponto precisa', 'pontos precisam')} de um especialista antes de virar tarefa. Isso evita gastar com o que não é problema.`,
        ]
      : null,
    [
      'Ouvir quem usa',
      'Um teste rápido com pessoas que usam leitor de tela, teclado ou ampliação confirma o que os números não mostram.',
    ],
    [
      'Definir o primeiro ciclo de melhorias',
      'Escolher as tarefas prioritárias. A equipe estima esforço, prazo e investimento a partir desse escopo.',
    ],
    [
      'Medir de novo depois das correções',
      'Uma nova análise mostra o que melhorou, com as mesmas regras e evidências.',
    ],
  ].filter((x): x is string[] => x !== null);
  out.push(
    slide(
      'fim',
      `<p class="rotulo" style="color:var(--destaque)">Próximos passos</p><h2>Transformar o diagnóstico em melhoria</h2><ol class="passos">${passos
        .map(([t, d]) => `<li><strong>${esc(t)}</strong><span>${esc(d)}</span></li>`)
        .join('')}</ol>`,
    ),
  );

  return envolver(view, out);
}
