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
  comoVerificamos: string;
  imagem: string | null;
  alt: string;
}

const MAX_PONTOS = 16;
const PARCIAL =
  'Algumas verificações não puderam rodar nesta análise (por exemplo, por tempo de carregamento). Elas não contam como aprovação e aparecem no relatório técnico.';

function pontoDeBarreira(view: ReportView, b: ViewBarrier): Ponto {
  const issue = view.issues.find((i) => i.id === (b.evidenceIssueId ?? b.issueIds[0])) ?? null;
  const shot = issue?.screenshot ?? null;
  const img = safeCapturePath(shot?.crop?.src ?? shot?.src ?? null);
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
    onde: `${elementos} em ${paginas}`,
    oQueE: `Afeta a tarefa: ${b.task}`,
    porQue: `${b.affected} ${b.benefit}`,
    comoResolver: b.deliverable,
    evidencia: b.wcag.length > 0 ? `WCAG ${b.wcag.slice(0, 2).join(' · ')}` : '',
    codigo: issue?.html ?? issue?.selector ?? '',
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
*{box-sizing:border-box}
html,body{margin:0;background:#fff}
body{font-family:Inter,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#16162a;-webkit-print-color-adjust:exact;print-color-adjust:exact;counter-reset:slide}
.slide{width:1280px;height:720px;padding:60px 76px 70px;position:relative;overflow:hidden;break-after:page;counter-increment:slide;background:#fff}
.slide::before{content:"";position:absolute;left:0;top:0;width:100%;height:8px;background:var(--marca)}
.rodape{position:absolute;left:76px;right:76px;bottom:26px;display:flex;justify-content:space-between;font-size:13px;color:#6b6b80}
.rodape::after{content:counter(slide)}
.capa{background:#121226;color:#fff;padding:96px 96px}
.capa::before{height:100%;width:14px}
.capa .marca{font-size:20px;letter-spacing:.28em;text-transform:uppercase;color:var(--marca);font-weight:700}
.capa h1{font-size:68px;line-height:1.05;margin:120px 0 20px;font-weight:800;letter-spacing:-.02em}
.capa .dominio{font-size:34px;color:var(--destaque);font-weight:600}
.capa .data{position:absolute;left:96px;bottom:80px;font-size:18px;color:#c9c9e0}
.capa .rodape{display:none}
.rotulo{font-size:15px;letter-spacing:.18em;text-transform:uppercase;color:#5a4fcf;font-weight:700;margin:0 0 10px}
h2{font-size:40px;line-height:1.12;margin:0 0 28px;font-weight:800;letter-spacing:-.015em}
p{margin:0}
.lead{font-size:22px;line-height:1.45;color:#33334a;max-width:1040px}
.numeros{display:grid;grid-template-columns:repeat(4,1fr);gap:22px;margin-top:40px}
.numero{border-radius:18px;padding:26px 24px;background:#f4f3fb}
.numero b{display:block;font-size:56px;line-height:1;font-weight:800;margin-bottom:12px}
.numero span{font-size:18px;line-height:1.35;color:#3d3d55}
.numero.critico b{color:#b4123a}.numero.atencao b{color:#a14a00}.numero.ok b{color:#047857}
.aviso{margin-top:26px;font-size:16px;color:#5b5b70;line-height:1.4}
.areas{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
.area{border-radius:16px;padding:20px 20px 18px;border:2px solid #e6e4f2;min-height:176px}
.area h3{font-size:20px;margin:0 0 10px}
.selo{display:inline-block;font-size:13px;font-weight:700;padding:5px 11px;border-radius:999px;margin-bottom:12px}
.critico .selo,.selo.critico{background:#fde7ec;color:#9e0f33}
.atencao .selo,.selo.atencao{background:#fff1df;color:#8a3f00}
.ok .selo,.selo.ok{background:#e1f6ee;color:#05603f}
.neutro .selo,.selo.neutro{background:#ecebf5;color:#45455e}
.area.critico{border-color:#f3b4c3}.area.atencao{border-color:#f6cf9c}.area.ok{border-color:#a7e3cc}
.area p{font-size:16px;line-height:1.45;color:#3d3d55}
.lista{list-style:none;margin:0;padding:0;counter-reset:item}
.lista li{display:grid;grid-template-columns:64px 1fr;gap:18px;align-items:start;padding:16px 0;border-bottom:1px solid #ecebf5;counter-increment:item}
.lista li::before{content:counter(item);width:48px;height:48px;border-radius:50%;background:var(--marca-escura);color:#fff;font-weight:800;font-size:22px;display:flex;align-items:center;justify-content:center}
.lista strong{font-size:22px;display:block;margin-bottom:4px}
.lista span{font-size:16px;color:#4a4a62;line-height:1.4;display:block}
.lista em{font-style:normal;font-size:13px;font-weight:700;color:#5a4fcf;text-transform:uppercase;letter-spacing:.08em}
.duas{display:grid;grid-template-columns:1fr 1fr;gap:44px}
.bom{list-style:none;padding:0;margin:0}
.bom li{font-size:18px;line-height:1.35;padding:9px 0 9px 34px;position:relative;border-bottom:1px solid #f0eff7}
.bom li::before{content:"✓";position:absolute;left:0;top:8px;color:#047857;font-weight:800;font-size:20px}
h3.col{font-size:16px;text-transform:uppercase;letter-spacing:.14em;color:#6b6b80;margin:0 0 10px}
.ponto{display:grid;grid-template-columns:1fr 470px;gap:44px;height:540px}
.ponto.sem-imagem{grid-template-columns:1fr 400px}
.ponto h2{font-size:38px;margin-bottom:16px}
.meta{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:22px}
.meta .selo{margin:0}
.bloco{margin-bottom:24px}
.bloco h4{margin:0 0 6px;font-size:15px;text-transform:uppercase;letter-spacing:.14em;color:#5a4fcf}
.bloco p{font-size:21px;line-height:1.42;color:#25253b;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
.evid{background:#f6f5fb;border-radius:16px;padding:22px;align-self:start;max-height:540px;overflow:hidden}
.evid h4{margin:0 0 10px;font-size:14px;text-transform:uppercase;letter-spacing:.14em;color:#6b6b80}
.evid img{display:block;width:100%;max-height:230px;object-fit:contain;object-position:top;border-radius:10px;border:1px solid #dddbe9;background:#fff}
.evid h5{margin:14px 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:#6b6b80}
.evid p{font-size:16px;line-height:1.45;color:#2d2d45;word-break:break-word}
.evid pre{margin:0;white-space:pre-wrap;word-break:break-all;font-size:13.5px;line-height:1.45;background:#16162a;color:#e8e6ff;border-radius:10px;padding:12px 14px;font-family:ui-monospace,Menlo,Consolas,monospace}
.evid .onde{font-size:15px;color:#4a4a62}
.tabela{width:100%;border-collapse:collapse;font-size:16px}
.tabela th{text-align:left;font-size:13px;text-transform:uppercase;letter-spacing:.12em;color:#6b6b80;padding:8px 10px;border-bottom:2px solid #e6e4f2}
.tabela td{padding:9px 10px;border-bottom:1px solid #f0eff7;vertical-align:top}
.fases{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}
.fase{border-radius:16px;padding:22px;background:#f6f5fb;min-height:470px}
.fase h3{font-size:22px;margin:0 0 6px}
.fase small{display:block;font-size:14px;color:#5b5b70;margin-bottom:14px;line-height:1.35}
.fase ul{margin:0;padding-left:20px}
.fase li{font-size:16px;line-height:1.35;margin-bottom:8px}
.limites li{font-size:18px;line-height:1.45;margin-bottom:12px;color:#33334a}
.fim{background:#121226;color:#fff}
.fim h2{font-size:46px;margin:0 0 34px}
.passos{list-style:none;margin:0;padding:0;counter-reset:p;display:grid;gap:22px}
.passos li{counter-increment:p;display:grid;grid-template-columns:60px 1fr;column-gap:20px}
.passos li::before{content:counter(p);grid-row:span 2;width:48px;height:48px;border-radius:50%;background:var(--destaque);color:#121226;font-weight:800;font-size:22px;display:flex;align-items:center;justify-content:center}
.passos strong{font-size:24px;color:#fff}
.passos span{font-size:18px;line-height:1.4;color:#d4d4ea;margin-top:4px}
.fim .lead{color:#dcdcf0}
.fim .rodape{color:#a9a9c4}
.pessoas{display:grid;grid-template-columns:repeat(2,1fr);gap:18px}
.pessoa{border-radius:16px;padding:20px 24px;background:#f6f5fb;border-left:6px solid var(--marca-escura)}
.pessoa h3{font-size:20px;line-height:1.3;margin:0 0 10px}
.pessoa ul{margin:0;padding-left:20px}
.pessoa li{font-size:17px;line-height:1.4;color:#33334a;margin-bottom:4px}
.quem{font-size:19px;line-height:1.4;color:#3b2fa8;font-weight:600;margin:0 0 14px;max-width:700px}
.riscos{list-style:none;margin:0;padding:0;display:grid;gap:14px}
.riscos li{padding:14px 18px;border-radius:12px;background:#f6f5fb}
.riscos strong{display:block;font-size:19px;margin-bottom:4px}
.riscos span{font-size:16px;line-height:1.4;color:#3d3d55}
.lei{font-size:24px;line-height:1.5;color:#25253b;max-width:1060px;border-left:6px solid var(--marca-escura);padding-left:28px}
`;

export function buildApresentacaoHtml(view: ReportView): string {
  const b = view.branding;
  const dominio = view.summary.domain;
  const rodape = `<div class="rodape"><span>${esc(b.nome)} · ${esc(dominio)}</span></div>`;
  const slide = (cls: string, corpo: string) =>
    `<section class="slide ${cls}">${corpo}${rodape}</section>`;
  const semPonto = (t: string) => t.replace(/\.\s*$/, '');
  const qtd = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

  const confirmadas = view.barriers.filter((x) => x.group === 'falha');
  const revisao = view.barriers.filter((x) => x.group === 'revisao');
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
      `<div class="marca">${esc(b.nome)}</div><h1>Quem consegue usar este site?</h1><div class="dominio">${esc(dominio)}</div><div class="data">${esc(b.subtitulo)} · análise de ${esc(view.site.createdAt)}</div>`,
    ),
  );

  // 2. Resumo
  const numeros = [
    {
      v: confirmadas.length,
      t: 'barreiras confirmadas que impedem ou dificultam o uso',
      tom: confirmadas.length ? 'critico' : 'ok',
    },
    {
      v: porPublico.size,
      t: porPublico.size === 1 ? 'grupo de pessoas afetado' : 'grupos de pessoas afetados',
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
    const grupos = [...porPublico.entries()].slice(0, 6);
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
          .join('')}</div>`,
      ),
    );
  }

  // 4. Uma barreira por slide, contada pela pessoa e pela tarefa.
  for (const x of confirmadas.slice(0, MAX_PONTOS)) {
    const p = pontoDeBarreira(view, x);
    const partes = [
      p.imagem ? `<img src="${esc(p.imagem)}" alt="${esc(corta(p.alt, 200))}">` : '',
      p.codigo
        ? `<h5>Encontrado no site</h5><pre>${esc(corta(p.codigo.replace(/\s+/g, ' '), 360))}</pre>`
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
          )}</ul>${revisao.length > 4 ? `<p class="aviso">E mais ${revisao.length - 4} no relatório técnico.</p>` : ''}`,
      ),
    );
  }

  // 6. O que já funciona
  if (view.approved.length > 0) {
    out.push(
      slide(
        '',
        `<p class="rotulo">Pontos fortes</p><h2>O que já funciona para essas pessoas</h2><ul class="bom">${view.approved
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
      `<p class="rotulo">Plano</p><h2>Plano de ação por prioridade</h2><div class="fases">${fases
        .map(
          (f) =>
            `<div class="fase"><h3>${f.t}</h3><small>${f.s}</small><ul>${
              f.i
                .slice(0, 7)
                .map((t) => `<li>${esc(corta(t, 80))}</li>`)
                .join('') || '<li>Nada nesta fase.</li>'
            }${f.i.length > 7 ? `<li>e mais ${f.i.length - 7}</li>` : ''}</ul></div>`,
        )
        .join('')}</div>`,
    ),
  );

  // 10. Método e limites
  const limites = [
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
          `Começar pelas ${qtd(agora.length || confirmadas.length, 'barreira', 'barreiras')} da coluna “Agora”. Cada uma tem a orientação de como resolver.`,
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
    ['Receber a proposta', 'Com o escopo escolhido, enviamos prazo e investimento.'],
    [
      'Medir de novo depois das correções',
      'Uma nova análise mostra o que melhorou, com as mesmas regras e evidências.',
    ],
  ].filter((x): x is string[] => x !== null);
  out.push(
    slide(
      'fim',
      `<p class="rotulo" style="color:var(--destaque)">Próximos passos</p><h2>O que fazer a partir daqui</h2><ol class="passos">${passos
        .map(([t, d]) => `<li><strong>${esc(t)}</strong><span>${esc(d)}</span></li>`)
        .join('')}</ol>`,
    ),
  );

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"><title>${esc(`${b.nome} · ${dominio}`)}</title><style>:root{--marca:${b.corPrimaria};--destaque:${b.corDestaque};--marca-escura:#3b2fa8}${CSS}</style></head><body>${out.join('\n')}</body></html>`;
}
