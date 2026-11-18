// Vários sites em paralelo: auditoria, diagnóstico ampliado e relatório, uma pasta por site.
// Uso: pnpm lote sites.txt [--saida <pasta>] [--paralelo <n>] [--paginas <n>] [--sem-diagnostico] [--sem-pdf]
// Sem --saida, grava em relatorios/AAAA-MM-DD_HHhMM/<site>/ na raiz do projeto.
// sites.txt: uma linha por site. A primeira URL é a home (auditoria com descoberta); as demais
// URLs da linha (ex.: uma página de produto) entram no diagnóstico. Linhas com # são ignoradas.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, createWriteStream } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const ROOT = resolve(import.meta.dirname, '..');
const BASE = process.env.INIT_CWD ?? process.cwd();
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    saida: { type: 'string' },
    paralelo: { type: 'string' },
    paginas: { type: 'string' },
    'sem-diagnostico': { type: 'boolean' },
    'sem-pdf': { type: 'boolean' },
  },
});
if (!positionals[0]) {
  console.error(
    'Uso: pnpm lote sites.txt [--saida <pasta>] [--paralelo <n>] [--paginas <n>] [--sem-diagnostico] [--sem-pdf]',
  );
  process.exit(2);
}
const linhas = readFileSync(resolve(BASE, positionals[0]), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => l.split(/\s+/));
// Padrão: relatorios/AAAA-MM-DD_HHhMM/<site>/ na raiz do projeto, uma pasta por rodada (horário
// local), para não encher a raiz nem sobrescrever a rodada anterior do mesmo dia.
const agora = new Date();
const dois = (n) => String(n).padStart(2, '0');
const rodada = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}_${dois(agora.getHours())}h${dois(agora.getMinutes())}`;
const saida = values.saida ? resolve(BASE, values.saida) : join(ROOT, 'relatorios', rodada);
const paralelo = Math.max(
  1,
  Math.min(8, Number(values.paralelo ?? Math.max(1, Math.min(4, Math.floor(cpus().length / 2))))),
);
const paginas = values.paginas ?? '3';
mkdirSync(saida, { recursive: true });

const t0 = Date.now();
const relogio = () => {
  const s = Math.round((Date.now() - t0) / 1000);
  return `[${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}]`;
};
const nomeDe = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.replace(/[^\w.-]+/g, '_');
  }
};

function executar(args, cwd, log) {
  return new Promise((ok) => {
    const p = spawn(process.execPath, args, { cwd, env: { ...process.env, INIT_CWD: cwd } });
    p.stdout.pipe(log, { end: false });
    p.stderr.pipe(log, { end: false });
    p.on('close', (code) => ok(code ?? 1));
  });
}

/** Nenhuma página carregou (ex.: 403 do WAF): não gerar relatório vazio para o cliente. */
function motivoDeBloqueio(file) {
  if (!existsSync(file)) return null;
  const r = JSON.parse(readFileSync(file, 'utf8'));
  const loads = r.sampledPages.flatMap((p) => p.loads ?? []);
  if (loads.length === 0 || loads.some((l) => l.status !== 'failed')) return null;
  const http = [...new Set(loads.map((l) => l.httpStatus).filter(Boolean))];
  return http.length ? `HTTP ${http.join('/')}` : 'nenhuma página carregou';
}

function resumoFindings(file) {
  if (!existsSync(file)) return { falhas: '', revisao: '', naoVerificadas: '', cobertura: '' };
  const r = JSON.parse(readFileSync(file, 'utf8'));
  const cont = (s) => r.results.filter((u) => u.status === s).length;
  const c = r.coverage?.automatableConclusive ?? r.coverage;
  return {
    falhas: cont('failed'),
    revisao: cont('needs-review'),
    naoVerificadas: cont('not-verified'),
    cobertura: c?.ratio != null ? `${Math.round(c.ratio * 1000) / 10}%` : '',
  };
}
function resumoDiagnostico(file) {
  if (!existsSync(file)) return { pais: '', reprovados: '', revisar: '', importantes: '' };
  const d = JSON.parse(readFileSync(file, 'utf8'));
  return {
    pais: d.contexto.pais,
    reprovados: d.resultados.filter((r) => r.status === 'reprovado').length,
    revisar: d.resultados.filter((r) => r.status === 'revisar').length,
    importantes: d.resultados.filter(
      (r) => r.severidade === 'importante' && (r.status === 'reprovado' || r.status === 'revisar'),
    ).length,
  };
}

const resultados = [];
let proximo = 0;
let concluidos = 0;
async function trabalhador() {
  while (proximo < linhas.length) {
    const urls = linhas[proximo++];
    const nome = nomeDe(urls[0]);
    const dir = join(saida, nome);
    mkdirSync(dir, { recursive: true });
    const log = createWriteStream(join(dir, 'execucao.log'));
    const ini = Date.now();
    console.log(`${relogio()} início ${nome}`);
    const cli = join(ROOT, 'packages/cli/dist/index.js');
    const a = await executar(
      [cli, 'auditar', urls[0], '--paginas', paginas, '--saida', dir],
      ROOT,
      log,
    );
    const bloqueio = motivoDeBloqueio(join(dir, 'findings.json'));
    console.log(
      `${relogio()} ${nome}: auditoria ${bloqueio ? `sem acesso (${bloqueio}): peça ao cliente para liberar a ferramenta no firewall/WAF` : a === 0 ? 'concluída' : `falhou (código ${a})`}`,
    );
    let d = null;
    if (!values['sem-diagnostico'] && !bloqueio) {
      d = await executar(
        [cli, 'diagnostico', ...urls, '--saida', join(dir, 'diagnostico')],
        ROOT,
        log,
      );
      console.log(
        `${relogio()} ${nome}: diagnóstico ${d === 0 ? 'concluído' : `falhou (código ${d})`}`,
      );
    }
    let rel = null;
    if (a === 0 && !bloqueio) {
      const args = [
        join(ROOT, 'apps/report/scripts/gerar.ts'),
        '--findings',
        join(dir, 'findings.json'),
        '--saida',
        join(dir, 'relatorio'),
      ];
      if (d === 0) args.push('--diagnostico', join(dir, 'diagnostico', 'diagnostico.json'));
      if (values['sem-pdf']) args.push('--sem-pdf');
      rel = await executar(args, join(ROOT, 'apps/report'), log);
    }
    log.end();
    concluidos += 1;
    const min = ((Date.now() - ini) / 60000).toFixed(1);
    console.log(
      `${relogio()} ${nome}: ${rel === 0 ? 'relatório pronto' : bloqueio ? 'bloqueado, sem relatório' : 'sem relatório'} em ${min} min (${concluidos}/${linhas.length})${rel === 0 ? ` → ${join(dir, 'relatorio', values['sem-pdf'] ? 'index.html' : 'apresentacao.pdf')}` : ''}`,
    );
    resultados.push({
      nome,
      url: urls[0],
      auditoria: a,
      diagnostico: d,
      relatorio: rel,
      bloqueio,
      min,
      ...resumoFindings(join(dir, 'findings.json')),
      ...resumoDiagnostico(join(dir, 'diagnostico', 'diagnostico.json')),
    });
  }
}

console.log(
  `${relogio()} ${linhas.length} site(s), ${paralelo} em paralelo, ${paginas} página(s) por site. Pasta: ${saida}`,
);
await Promise.all(Array.from({ length: Math.min(paralelo, linhas.length) }, trabalhador));
const cab = [
  'site',
  'url',
  'minutos',
  'auditoria_ok',
  'bloqueio',
  'acess_falhas',
  'acess_revisao',
  'acess_nao_verificadas',
  'cobertura_conclusiva',
  'diagnostico_ok',
  'pais',
  'diag_reprovados',
  'diag_revisar',
  'diag_importantes',
  'relatorio',
];
const csv = [
  cab.join(';'),
  ...resultados.map((r) =>
    [
      r.nome,
      r.url,
      r.min,
      r.auditoria === 0 && !r.bloqueio ? 'sim' : 'não',
      r.bloqueio ?? '',
      r.falhas,
      r.revisao,
      r.naoVerificadas,
      r.cobertura,
      r.diagnostico === null ? '' : r.diagnostico === 0 ? 'sim' : 'não',
      r.pais,
      r.reprovados,
      r.revisar,
      r.importantes,
      r.relatorio === 0 ? join(saida, r.nome, 'relatorio', 'apresentacao.pdf') : '',
    ].join(';'),
  ),
].join('\n');
writeFileSync(join(saida, 'resumo.csv'), `${csv}\n`);
console.log(`${relogio()} fim. Resumo: ${join(saida, 'resumo.csv')}`);
