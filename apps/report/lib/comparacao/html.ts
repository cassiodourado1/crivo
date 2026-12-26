/**
 * HTML estático do comparativo (M10.3). Todo texto vindo do comparison.json ou dos findings.json
 * (URL, HTML capturado, seletor, medidas, instruções) é escapado e nunca vira marcação. Nenhum
 * script inline e nenhum atributo style: a CSP do relatório bloqueia ambos.
 *
 * Interatividade: filtros e contadores em comparacao.js (progressivo: sem JavaScript, todos os
 * itens aparecem). Visões executiva e técnica ficam na mesma página, com âncoras, para que
 * teclado e leitor de tela percorram o conteúdo na ordem do documento.
 */
import { REPORT_CSP } from '../postprocess.ts';
import { higienizarSeletor, higienizarTexto, higienizarTrechoHtml } from '../prompt-correcao.ts';
import { novoRegistro, urlApresentada } from './apresentacao.ts';
import {
  ROTULO_PRESENCA,
  type EscopoExecucaoVisao,
  type ExecucaoVisao,
  type ItemVisao,
  type LadoVisao,
  type EvidenciaVisao,
  type VisaoComparacao,
  type Lado,
  contarPorStatus,
  ROTULO_STATUS,
} from './visao.ts';
import type { StatusItem } from '@validador/core';

/** Caminho relativo à origem (ex.: href="/reset/…"): a mesma redação de urlApresentada, sem origem. */
const BASE_RELATIVA = 'https://pagina.invalido';

export function caminhoApresentado(valor: string): string {
  const saida = urlApresentada(new URL(valor, BASE_RELATIVA).href);
  return saida.startsWith(BASE_RELATIVA) ? saida.slice(BASE_RELATIVA.length) || '/' : saida;
}

/** Token de URL dentro de um texto: começa em http(s) e vai até espaço ou aspas. */
const URL_EM_TEXTO = /https?:\/\/[^\s"'<>[\]]+/gi;
/** Caminho raiz dentro de um texto (ex.: "ver /contato/…"): começa no início ou depois de espaço ou abre-parênteses. */
const CAMINHO_EM_TEXTO = /(^|[\s(["'<>[])(\/(?!\/)[^\s"'<>()[\]]*)/g;

/**
 * URLs e caminhos raiz que aparecem dentro de um texto (por exemplo, a instrução de reprodução)
 * recebem a mesma redação de urlApresentada. Pontuação final da frase fica de fora do token.
 */
export function redigirUrlsEmTexto(texto: string): string {
  const comUrls = texto.replace(URL_EM_TEXTO, (token) => {
    const nucleo = token.replace(/[.,;:!?)]+$/, '');
    return urlApresentada(nucleo) + token.slice(nucleo.length);
  });
  return comUrls.replace(CAMINHO_EM_TEXTO, (_, antes: string, token: string) => {
    const nucleo = token.replace(/[.,;:!?)]+$/, '');
    return antes + caminhoApresentado(nucleo) + token.slice(nucleo.length);
  });
}

/**
 * Texto vindo do site ou de uma execução (mensagem, medida, instrução, causa): URLs dentro dele
 * recebem a redação de urlApresentada, e o restante passa pelo saneamento do texto copiável. Aplicado
 * antes do escape HTML, porque escapar não remove dado pessoal nem segredo.
 */
export function textoApresentado(valor: string): string {
  return higienizarTexto(redigirUrlsEmTexto(valor), novoRegistro());
}

/** Seletor CSS vindo da página: sai com as regras de higienizarSeletor (atributos e texto). */
export function seletorApresentado(valor: string): string {
  return higienizarSeletor(valor, novoRegistro());
}

/**
 * Atributo de URL com caminho raiz (href="/…", src='/…', href=/…). O sanitizador de trecho não
 * recebe a redação do núcleo para caminho relativo, então ela entra aqui, antes dele.
 */
const ATRIBUTO_DE_CAMINHO =
  /(\s(?:href|src|action|formaction|poster|cite|longdesc|background|ping)\s*=\s*)(?:"(\/(?!\/)[^"]*)"|'(\/(?!\/)[^']*)'|(\/(?!\/)[^\s"'<>]*))/gi;

function redigirCaminhosDeAtributo(trecho: string): string {
  return trecho.replace(
    ATRIBUTO_DE_CAMINHO,
    (_, pre: string, aspasDupla?: string, aspasSimples?: string, solto?: string) => {
      if (aspasDupla !== undefined) return `${pre}"${caminhoApresentado(aspasDupla)}"`;
      if (aspasSimples !== undefined) return `${pre}'${caminhoApresentado(aspasSimples)}'`;
      return `${pre}${caminhoApresentado(solto ?? '')}`;
    },
  );
}

/**
 * Trecho HTML capturado, como texto: atributos de valor, conteúdo digitado e estruturas
 * desconhecidas saem; padrões de e-mail, CPF e segredo viram marcador. URLs e caminhos em atributos
 * (href, src) recebem a redação de urlApresentada antes do saneamento do trecho.
 */
export function trechoApresentado(valor: string): string {
  return higienizarTrechoHtml(redigirUrlsEmTexto(redigirCaminhosDeAtributo(valor)), novoRegistro());
}

export function esc(valor: string): string {
  return valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ROTULO_LADO: Record<Lado, string> = {
  base: 'Execução anterior',
  atual: 'Execução posterior',
};

/** Chave de captura disponível na pasta de saída: `<lado>/<caminho>`. */
export const chaveCaptura = (lado: Lado, src: string): string => `${lado}/${src}`;

export interface OpcoesHtml {
  /** Capturas copiadas para a pasta de saída (ver chaveCaptura). Ausentes viram texto. */
  capturasDisponiveis: ReadonlySet<string>;
  /** Trecho adicional da página (por exemplo, o bloco de correção). */
  correcao?: string;
}

/** Sufixo de variante para textos de contexto (nomes acessíveis, títulos). Vazio fora de variantes. */
const sufixoVariante = (item: ItemVisao): string =>
  item.variante === null ? '' : `, variante ${item.variante}`;

/**
 * Link de evidência: o texto visível continua no início do nome, seguido do item, da variante e da
 * regra. Assim, leitura fora de contexto e lista de links distinguem cada item (sem repetir a URL).
 */
const linkEvidencia = (item: ItemVisao, lado: Lado) => {
  const visivel = `Ver evidência ${lado === 'base' ? 'da anterior' : 'da posterior'}`;
  const nome = `${visivel}: item ${item.id}${sufixoVariante(item)}, regra ${item.checkId}`;
  return `<a href="#${item.id}-${lado}" data-evidencia aria-label="${esc(nome)}">${visivel}</a>`;
};

function linhaDl(rotulo: string, valor: string | null): string {
  return valor === null ? '' : `<div><dt>${esc(rotulo)}</dt><dd>${esc(valor)}</dd></div>`;
}

/** Valor opcional de texto do site, já saneado (null continua null). */
const textoOpcional = (valor: string | null): string | null =>
  valor === null ? null : textoApresentado(valor);

/**
 * `contexto` descreve de onde vem a evidência (lado, item, variante e ocorrência ou evidência geral).
 * É texto já montado a partir de dados do próprio relatório; entra no nome acessível escapado.
 */
function renderEvidencia(
  ev: EvidenciaVisao,
  lado: Lado,
  opcoes: OpcoesHtml,
  contexto: string,
): string {
  let captura = '<p class="nota">Sem captura de tela nesta evidência.</p>';
  if (ev.captura) {
    const chave = chaveCaptura(lado, ev.captura.src);
    if (opcoes.capturasDisponiveis.has(chave)) {
      const destaque = ev.captura.destaque
        ? `Área destacada: ${Math.round(ev.captura.destaque.width)} × ${Math.round(ev.captura.destaque.height)} px.`
        : 'Sem área destacada nesta captura.';
      captura = `<figure><img src="evidencias/${esc(lado)}/${esc(ev.captura.src)}" alt="Captura da ${esc(contexto)}" loading="lazy"><figcaption>${esc(destaque)} <a href="evidencias/${esc(lado)}/${esc(ev.captura.src)}" aria-label="${esc(`Abrir captura em tamanho original: ${contexto}`)}">Abrir captura em tamanho original</a></figcaption></figure>`;
    } else {
      captura = '<p class="nota">Captura indisponível na pasta de saída.</p>';
    }
  }
  const seletor = ev.seletor === null ? null : seletorApresentado(ev.seletor);
  const trecho = ev.trechoHtml === null ? null : trechoApresentado(ev.trechoHtml);
  return `<dl class="evidencia">${linhaDl('URL solicitada', ev.paginaSolicitada)}${linhaDl('URL final', urlApresentada(ev.finalUrl))}${linhaDl('Viewport', ev.viewportId)}${linhaDl('Estado', ev.stateId)}${linhaDl('Seletor', seletor)}${linhaDl('Medida', textoOpcional(ev.medida))}${linhaDl('Limiar', textoOpcional(ev.limiar))}${linhaDl('Reprodução', textoApresentado(ev.reproducao))}${linhaDl('Sugestão', textoOpcional(ev.sugestao))}</dl>${
    trecho !== null
      ? `<p class="rotulo">Trecho capturado (texto, não HTML)${ev.trechoTruncado ? ' — truncado' : ''}:</p><pre class="trecho">${esc(trecho)}</pre>`
      : ''
  }${captura}`;
}

/**
 * Contexto de uma evidência geral (sem ocorrência). Com uma só, o texto basta. Com várias no mesmo
 * lado, o ordinal (posição no findings.json, estável entre gerações) distingue os nomes acessíveis e
 * os alt. Nada além do número entra no nome: sem caminho, URL ou texto bruto da evidência.
 */
function contextoEvidenciaGeral(contextoLado: string, indice: number, total: number): string {
  return total > 1
    ? `${contextoLado}, evidência geral ${indice + 1} da unidade`
    : `${contextoLado}, evidência geral da unidade`;
}

function renderLado(
  item: ItemVisao,
  lado: Lado,
  dados: LadoVisao | null,
  opcoes: OpcoesHtml,
): string {
  const rotulo = ROTULO_LADO[lado];
  const id = `${item.id}-${lado}`;
  // Destino do link de evidência: a seção tem o id do fragmento; o título (focalizável) recebe o foco.
  const titulo = `<h4 id="${id}-titulo" tabindex="-1">${esc(rotulo)} · item ${esc(item.id)}${esc(sufixoVariante(item))}</h4>`;
  const contextoLado = `${rotulo.toLowerCase()}, item ${item.id}${sufixoVariante(item)}`;
  if (!dados) {
    return `<section id="${id}" class="lado" aria-labelledby="${id}-titulo">${titulo}<p>Sem referência nesta execução: ${esc(item.motivos.map((m) => textoApresentado(m.mensagem)).join(' '))}</p></section>`;
  }
  const corpo =
    dados.ocorrencias.length > 0
      ? dados.ocorrencias
          .map(
            (o) =>
              `<article class="ocorrencia"><h5>Ocorrência ${esc(o.occurrenceId)}</h5>${o.classificacao === 'confirmada' ? '<p><span class="rotulo">Evidência:</span> confirmada nesta execução.</p>' : o.classificacao === 'nao-confirmada' ? '<p><span class="rotulo">Evidência:</span> não confirmada, pendência de revisão.</p>' : ''}<p><span class="rotulo">Causa:</span> <code>${esc(textoApresentado(o.causa))}</code></p><p>${esc(textoApresentado(o.mensagem))}</p>${renderEvidencia(o.evidencia, lado, opcoes, `${contextoLado}, ocorrência ${o.occurrenceId}`)}</article>`,
          )
          .join('')
      : `<p>Sem ocorrências neste lado. Unidade: ${esc(dados.statusUnidade)}. ${esc(textoApresentado(dados.motivoUnidade))}</p>${dados.evidencias.map((e, indice) => renderEvidencia(e, lado, opcoes, contextoEvidenciaGeral(contextoLado, indice, dados.evidencias.length))).join('')}`;
  return `<section id="${id}" class="lado" aria-labelledby="${id}-titulo">${titulo}<p class="rotulo">Execução ${esc(dados.runId)} · unidade ${esc(dados.unitId)}</p>${corpo}</section>`;
}

function renderItem(item: ItemVisao, opcoes: OpcoesHtml): string {
  // Lados nomeados e ausência explícita. Não se infere gravidade de um lado a partir do outro.
  const grav = `Anterior: ${item.gravidade.base ?? 'sem gravidade registrada'}. Posterior: ${item.gravidade.atual ?? 'sem gravidade registrada'}.`;
  const motivos = item.motivos.map((m) => `<li>${esc(textoApresentado(m.mensagem))}</li>`).join('');
  // Identificador do mapa do núcleo (visao.ts), o mesmo do comparison.json. Não se redige de novo: o
  // sanitizador de URL troca formas já redigidas por outras (ex.: catalogo-…-redigido-cpf → redigido-segredo).
  const pagina = item.pageUrl;
  const dados = [
    `data-status="${esc(item.status)}"`,
    `data-pagina="${esc(pagina)}"`,
    `data-regra="${esc(item.checkId)}"`,
    `data-gravidade="${esc(`${item.gravidade.base ?? ''}|${item.gravidade.atual ?? ''}`)}"`,
    `data-presenca="${esc(item.presenca)}"`,
  ].join(' ');
  // O cabeçalho de linha do item (th com id) é o que a célula de detalhes referencia por headers.
  return `<tr id="${item.id}" ${dados}>
<th id="cab-${item.id}" scope="row">${esc(item.id)}</th>
<td>${esc(item.rotuloStatus)}</td>
<td>${esc(item.checkId)}${item.regraTitulo ? `<br><span class="nota">${esc(textoApresentado(item.regraTitulo))}</span>` : ''}</td>
<td><span class="url">${esc(pagina)}</span>${item.variante === null ? '' : `<br><span class="nota">variante ${item.variante}: mesma página com outra query</span>`}<br><span class="nota">${esc(item.stateId)} · ${esc(item.viewportId)}</span></td>
<td>${esc(grav)}</td>
<td>${esc(ROTULO_PRESENCA[item.presenca])}</td>
<td><ul class="motivos">${motivos}</ul></td>
<td>${linkEvidencia(item, 'base')}<br>${linkEvidencia(item, 'atual')}</td>
</tr>
<tr class="detalhe" data-detalhe-de="${item.id}"><td colspan="8" headers="cab-${item.id}"><details id="det-${item.id}"><summary>Detalhes e evidências do item ${esc(item.id)}</summary><div class="lados">${renderLado(item, 'base', item.base, opcoes)}${renderLado(item, 'atual', item.atual, opcoes)}</div></details></td></tr>`;
}

function renderExecucao(e: ExecucaoVisao): string {
  const migracao = e.migracao
    ? `<p>Migrada de ${esc(e.migracao.esquemaOrigem)} (migração ${esc(e.migracao.versao)}). Limitações: ${e.migracao.limitacoes.map((l) => esc(l)).join('; ')}.</p>`
    : '<p>Nativa, sem migração.</p>';
  return `<section aria-labelledby="prov-${e.lado}"><h3 id="prov-${e.lado}">${esc(ROTULO_LADO[e.lado])}</h3><dl>${linhaDl('Identificador da execução', e.runId)}${linhaDl('Data de criação', e.createdAt)}${linhaDl('Páginas amostradas', String(e.paginasAmostradas))}${linhaDl('Unidades planejadas', String(e.unidadesPlanejadas))}${linhaDl('Unidades executadas', String(e.unidadesExecutadas))}${linhaDl('Unidades conclusivas', String(e.unidadesConclusivas))}</dl>${migracao}</section>`;
}

const CONTAGENS: { status: StatusItem; rotulo: string }[] = [
  { status: 'resolved', rotulo: 'Resolvidos na verificação comparada' },
  { status: 'new', rotulo: 'Novos' },
  { status: 'persistent', rotulo: 'Persistentes' },
  { status: 'not-comparable', rotulo: 'Não comparáveis' },
  { status: 'not-verified', rotulo: 'Não verificados' },
];

/**
 * Resumo curto de antes e depois para copiar, montado só do modelo da visão executiva (resumo,
 * escopo e datas das execuções). Nenhum dado da página entra: sem origem, URL, regra, ocorrência
 * ou identificador de execução. A contagem é declarada por item comparado, para dois resultados
 * do mesmo defeito em viewports distintos não virarem duas correções independentes, e página
 * ausente de uma amostra aparece como contagem de escopo, nunca como aprovação.
 */
export function textoResumoComparacao(visao: VisaoComparacao): string {
  const r = visao.resumo;
  const verificadas = visao.escopo.unidadesVerificadasNosDoisLados;
  const linhas = [
    'Comparação entre auditorias',
    `Execução anterior: ${visao.execucoes.base.createdAt}`,
    `Execução posterior: ${visao.execucoes.atual.createdAt}`,
    `Transições confirmadas: ${r.transicoesConfirmadas}. Itens comparados: ${r.itens}.`,
    `Resolvidos na verificação comparada: ${r.resolvidos}. Novos: ${r.novos}. Persistentes: ${r.persistentes}. Não comparáveis: ${r.naoComparaveis}. Não verificados: ${r.naoVerificados}.`,
    'A contagem é por item comparado (regra, página, estado e viewport), não por correção independente.',
    `Unidades verificadas nos dois lados: ${verificadas} de ${visao.escopo.unidadesCruzadas} unidades cruzadas. Este é o denominador das conclusões; não há percentual de melhora porque os escopos podem diferir.`,
    `Páginas comuns às duas amostras: ${visao.escopo.paginas.comuns}. Só na anterior: ${visao.escopo.paginas.somenteBase.length}. Só na posterior: ${visao.escopo.paginas.somenteAtual.length}.`,
  ];
  if (verificadas === 0) {
    linhas.push(
      'Comparação inteiramente inconclusiva: nenhuma unidade foi verificada nos dois lados. Não há correções verificadas.',
    );
  }
  linhas.push(
    'Esta comparação não declara conformidade WCAG (Web Content Accessibility Guidelines) e não gera nota. Itens não verificados e não comparáveis não são aprovações.',
    'Pendências de revisão humana vêm de cada execução e aparecem no painel próprio: indícios nunca entram nas transições nem na cobertura.',
  );
  return `${linhas.join('\n')}\n`;
}

function renderExecutiva(visao: VisaoComparacao): string {
  const r = visao.resumo;
  const valores: Record<StatusItem, number> = {
    resolved: r.resolvidos,
    new: r.novos,
    persistent: r.persistentes,
    'not-comparable': r.naoComparaveis,
    'not-verified': r.naoVerificados,
  };
  const contagens = CONTAGENS.map(
    ({ status, rotulo }) =>
      `<li><span>${esc(rotulo)}</span> <strong data-contagem="${esc(status)}">${valores[status]}</strong></li>`,
  ).join('');
  const cruzadas = visao.escopo.unidadesCruzadas;
  const verificadas = visao.escopo.unidadesVerificadasNosDoisLados;
  return `<section id="executiva" aria-labelledby="titulo-executiva">
<h2 id="titulo-executiva">Visão executiva</h2>
<p>Transições confirmadas: <strong>${r.transicoesConfirmadas}</strong>. Itens comparados: <strong>${r.itens}</strong>.</p>
<ul class="contagens">${contagens}</ul>
<p>Unidades verificadas nos dois lados: <strong>${verificadas}</strong> de <strong>${cruzadas}</strong> unidades cruzadas. Este é o denominador das conclusões; não há percentual de melhora porque os escopos podem diferir.</p>
${verificadas === 0 ? '<p class="aviso">Comparação inteiramente inconclusiva: nenhuma unidade foi verificada nos dois lados. Não há correções verificadas.</p>' : ''}
<p class="nota">Esta comparação não declara conformidade WCAG (Web Content Accessibility Guidelines) e não gera nota. Itens não verificados e não comparáveis não são aprovações.</p>
<p class="nota">Pendências de revisão humana vêm de cada execução e aparecem no painel próprio: indícios nunca entram nas transições nem na cobertura.</p>
<h3>Resumo para copiar</h3>
<p class="nota">Texto curto de antes e depois com os números e as ressalvas acima, sem dados das páginas. Revise antes de compartilhar. Sem JavaScript, selecione o texto no campo e copie manualmente.</p>
<label for="resumo-texto">Resumo da comparação</label>
<textarea id="resumo-texto" readonly rows="10" spellcheck="false" aria-describedby="resumo-estado">${esc(textoResumoComparacao(visao))}</textarea>
<div><button type="button" id="resumo-copiar" hidden>Copiar resumo</button></div>
<p id="resumo-estado" role="status" aria-live="polite" aria-atomic="true"></p>
</section>`;
}

const percentual = (razao: number | null): string =>
  razao === null ? 'sem unidades elegíveis' : `${(razao * 100).toFixed(1).replace('.', ',')}%`;

/** Escopo declarado por execução: catálogo, cobertura com denominador próprio e não verificadas. */
function renderEscopo(visao: VisaoComparacao): string {
  const b = visao.escopoExecucoes.base;
  const a = visao.escopoExecucoes.atual;
  const linha = (rotulo: string, valor: (e: EscopoExecucaoVisao) => string) =>
    `<tr><th scope="row">${esc(rotulo)}</th><td>${valor(b)}</td><td>${valor(a)}</td></tr>`;
  const motivos = (e: EscopoExecucaoVisao) =>
    e.naoVerificadasPorMotivo.length === 0
      ? 'Nenhuma'
      : `<ul>${e.naoVerificadasPorMotivo.map((m) => `<li>${esc(String(m.unidades))} · ${esc(textoApresentado(m.motivo))}</li>`).join('')}</ul>`;
  return `<section id="escopo" aria-labelledby="titulo-escopo">
<h2 id="titulo-escopo">Escopo e cobertura por execução</h2>
<p>Cada execução tem o próprio denominador. Os números abaixo não são somados entre execuções nem se misturam com as unidades cruzadas da comparação.</p>
<div class="tabela-rolagem" tabindex="0" role="region" aria-label="Tabela de catálogo, cobertura e unidades não verificadas por execução, com rolagem horizontal"><table><caption>Catálogo, cobertura e unidades não verificadas por execução</caption>
<thead><tr><th scope="col">Medida</th><th scope="col">Execução anterior</th><th scope="col">Execução posterior</th></tr></thead>
<tbody>
${linha('Verificações no catálogo', (e) => String(e.catalogo.verificacoes))}
${linha('WCAG automatizáveis (conclusivas)', (e) => String(e.catalogo.wcagAutomatizaveis))}
${linha('WCAG com revisão humana', (e) => String(e.catalogo.wcagRevisaoHumana))}
${linha('Boas práticas (fora da cobertura)', (e) => String(e.catalogo.boasPraticas))}
${linha('Informativas (fora da cobertura)', (e) => String(e.catalogo.informativas))}
${linha('Cobertura automatizável conclusiva', (e) => `${e.cobertura.numerador} de ${e.cobertura.denominador} unidades (${percentual(e.cobertura.razao)})`)}
${linha('Revisão pendente em conclusivas', (e) => String(e.cobertura.revisaoPendente))}
${linha('Unidades conclusivas não verificadas', (e) => String(e.cobertura.naoVerificadas))}
${linha('Motivos das não verificadas', motivos)}
</tbody></table></div>
<p class="nota">A cobertura conta só unidades aplicáveis de regras conclusivas. Não é nota nem percentual de conformidade.</p>
</section>`;
}

/** Painel próprio das pendências de revisão humana, fora da cobertura e das transições. */
function renderPendencias(visao: VisaoComparacao): string {
  const b = visao.escopoExecucoes.base.pendenciasHumanas;
  const a = visao.escopoExecucoes.atual.pendenciasHumanas;
  const regras = new Map<string, string | null>();
  for (const p of [...b.porRegra, ...a.porRegra]) regras.set(p.checkId, p.titulo);
  const celula = (
    lista: { checkId: string; revisoes: number; naoVerificadas: number }[],
    checkId: string,
  ) => {
    const p = lista.find((x) => x.checkId === checkId);
    return p ? `${p.revisoes} para revisar · ${p.naoVerificadas} não verificadas` : '—';
  };
  const linhas = [...regras.entries()]
    .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
    .map(
      ([checkId, titulo]) =>
        `<tr><th scope="row">${esc(checkId)}${titulo ? `<br><span class="nota">${esc(titulo)}</span>` : ''}</th><td>${esc(celula(b.porRegra, checkId))}</td><td>${esc(celula(a.porRegra, checkId))}</td></tr>`,
    )
    .join('');
  const resumo = (e: typeof b, rotulo: string) =>
    `<li>${esc(rotulo)}: ${e.aplicaveis} unidades aplicáveis, ${e.revisoes} para revisar, ${e.naoVerificadas} não verificadas.</li>`;
  return `<section id="pendencias-humanas" aria-labelledby="titulo-pendencias">
<h2 id="titulo-pendencias">Pendências de revisão humana</h2>
<ul>${resumo(b, 'Execução anterior')}${resumo(a, 'Execução posterior')}</ul>
<p class="nota">Painel separado. Indício de revisão humana não é aprovação nem violação: fica fora da cobertura e das transições da comparação.</p>
${linhas ? `<div class="tabela-rolagem" tabindex="0" role="region" aria-label="Tabela de pendências por regra de revisão humana, com rolagem horizontal"><table><caption>Pendências por regra de revisão humana</caption><thead><tr><th scope="col">Regra</th><th scope="col">Execução anterior</th><th scope="col">Execução posterior</th></tr></thead><tbody>${linhas}</tbody></table></div>` : '<p>Nenhuma pendência de revisão humana registrada nas duas execuções.</p>'}
</section>`;
}

function renderLacunas(visao: VisaoComparacao): string {
  if (visao.lacunas.length === 0) {
    return '<section id="lacunas" aria-labelledby="titulo-lacunas"><h2 id="titulo-lacunas">Lacunas</h2><p>Nenhuma lacuna registrada.</p></section>';
  }
  const linhas = visao.lacunas
    .map(
      (l) =>
        `<tr><td>${esc(ROTULO_LADO[l.lado])}</td><td>${esc(textoApresentado(l.mensagem))}<br><code>${esc(l.motivo)}</code></td><td>${l.unidades}</td></tr>`,
    )
    .join('');
  return `<section id="lacunas" aria-labelledby="titulo-lacunas"><h2 id="titulo-lacunas">Lacunas</h2><p>Uma unidade pode aparecer em mais de um motivo.</p><div class="tabela-rolagem" tabindex="0" role="region" aria-label="Tabela de lacunas por execução e motivo, com rolagem horizontal"><table><caption>Lacunas por execução e motivo</caption><thead><tr><th scope="col">Execução</th><th scope="col">Motivo</th><th scope="col">Unidades</th></tr></thead><tbody>${linhas}</tbody></table></div></section>`;
}

function renderProveniencia(visao: VisaoComparacao): string {
  const diferencas = visao.ambiente.diferencas.length
    ? `<ul>${visao.ambiente.diferencas.map((d) => `<li>${esc(d.campo)}: anterior «${esc(textoApresentado(d.base))}», posterior «${esc(textoApresentado(d.atual))}»</li>`).join('')}</ul>`
    : '<p>Nenhuma diferença de ambiente registrada.</p>';
  return `<section id="proveniencia" aria-labelledby="titulo-proveniencia"><h2 id="titulo-proveniencia">Proveniência e escopo</h2>
<dl><div><dt>Origem auditada</dt><dd>${esc(urlApresentada(visao.origem))}</dd></div><div><dt>Esquema do comparativo</dt><dd>${esc(visao.versoes.esquema)}</dd></div><div><dt>Política de prova</dt><dd>${esc(visao.versoes.politica)}</dd></div><div><dt>Mapa de compatibilidade</dt><dd>${esc(visao.versoes.mapaCompatibilidade)}</dd></div><div><dt>Ambiente comparável</dt><dd>${visao.ambiente.comparavel ? 'Sim' : 'Não'}</dd></div><div><dt>Período</dt><dd>${esc(visao.periodo.base)} → ${esc(visao.periodo.atual)}. ${esc(visao.periodo.motivo)}</dd></div></dl>
${renderExecucao(visao.execucoes.base)}${renderExecucao(visao.execucoes.atual)}
<h3>Diferenças de ambiente</h3>${diferencas}
<h3>Escopo</h3><p>Páginas comuns: ${visao.escopo.paginas.comuns}. Só na anterior: ${visao.escopo.paginas.somenteBase.length}. Só na posterior: ${visao.escopo.paginas.somenteAtual.length}. Regras só em um lado: ${visao.escopo.regras.somenteBase.length + visao.escopo.regras.somenteAtual.length}.</p>
</section>`;
}

function renderFiltros(visao: VisaoComparacao): string {
  const opt = (valor: string, rotulo: string) =>
    `<option value="${esc(valor)}">${esc(rotulo)}</option>`;
  // Ajuda curta e específica para os controles cujo nome não basta. Liga-se ao select por aria-describedby.
  const ajuda: Record<string, string> = {
    pagina:
      'Páginas que diferem só pela query aparecem como variantes numeradas, cada uma com resultado próprio.',
    gravidade: 'Corresponde à gravidade registrada em qualquer uma das execuções.',
    presenca:
      'Indica em quais execuções o item tem ocorrência: nas duas, só em uma delas ou em nenhuma. Não é a quantidade de ocorrências.',
  };
  const selecao = (id: string, rotulo: string, opcoes: string[]) => {
    const texto = ajuda[id];
    const descricao = texto === undefined ? '' : ` aria-describedby="ajuda-${id}"`;
    const nota = texto === undefined ? '' : `<p id="ajuda-${id}" class="nota">${esc(texto)}</p>`;
    return `<div class="campo"><label for="filtro-${id}">${esc(rotulo)}</label><select id="filtro-${id}" data-filtro="${id}"${descricao}><option value="">Todos</option>${opcoes.join('')}</select>${nota}</div>`;
  };
  return `<div class="filtros" role="group" aria-labelledby="titulo-filtros" aria-describedby="ajuda-filtros">
<h3 id="titulo-filtros">Filtros</h3>
<p id="ajuda-filtros" class="nota ajuda">Os filtros mudam só a tabela de itens desta visão técnica. Os totais desta seção e as contagens da visão executiva são do comparativo inteiro e não mudam com os filtros.</p>
${selecao(
  'status',
  'Status',
  visao.opcoes.status.map((s) => opt(s, ROTULO_STATUS[s])),
)}
${selecao(
  'pagina',
  'Página',
  // Identificadores finais do mapa: uma variante (alias) é uma opção própria, com o rótulo textual da variante.
  [...new Set(visao.opcoes.paginas)].map((p) => {
    const variante = visao.itens.find((i) => i.pageUrl === p)?.variante;
    return opt(p, variante === null || variante === undefined ? p : `${p} (variante ${variante})`);
  }),
)}
${selecao(
  'regra',
  'Regra',
  visao.opcoes.regras.map((r) =>
    opt(r.checkId, r.titulo ? `${r.checkId} — ${r.titulo}` : r.checkId),
  ),
)}
${selecao(
  'gravidade',
  'Gravidade (em qualquer lado)',
  visao.opcoes.gravidades.map((g) => opt(g, g)),
)}
${selecao(
  'presenca',
  'Ocorrência',
  (Object.keys(ROTULO_PRESENCA) as (keyof typeof ROTULO_PRESENCA)[]).map((p) =>
    opt(p, ROTULO_PRESENCA[p]),
  ),
)}
<div class="campo"><label for="filtro-periodo">Período</label><select id="filtro-periodo" disabled aria-describedby="periodo-motivo"><option>Indisponível neste comparativo</option></select><p id="periodo-motivo" class="nota">${esc(visao.periodo.motivo)}</p></div>
<button type="button" id="filtro-limpar">Limpar filtros</button>
<p id="filtro-resultado" role="status" aria-live="polite" aria-atomic="true">Mostrando ${visao.itens.length} de ${visao.itens.length} itens.</p>
</div>`;
}

function renderTecnica(visao: VisaoComparacao, opcoes: OpcoesHtml): string {
  const contagem = contarPorStatus(visao.itens);
  const linhas = visao.itens.map((i) => renderItem(i, opcoes)).join('\n');
  return `<section id="tecnica" aria-labelledby="titulo-tecnica">
<h2 id="titulo-tecnica">Visão técnica</h2>
<p>Itens no comparativo: ${visao.itens.length}. Totais do comparativo por status (não mudam com os filtros): resolvidos ${contagem.resolved}, novos ${contagem.new}, persistentes ${contagem.persistent}, não comparáveis ${contagem['not-comparable']}, não verificados ${contagem['not-verified']}.</p>
${renderFiltros(visao)}
<div class="tabela-rolagem" tabindex="0" role="region" aria-label="Tabela de itens comparados, com rolagem horizontal"><table id="tabela-itens"><caption>Itens comparados no comparativo (${visao.itens.length})</caption>
<thead><tr><th scope="col">Item</th><th scope="col">Status</th><th scope="col">Regra</th><th scope="col">Página</th><th scope="col">Gravidade por execução</th><th scope="col">Ocorrências</th><th scope="col">Motivos</th><th scope="col">Evidências</th></tr></thead>
<tbody>
${linhas}
</tbody></table></div>
</section>`;
}

export function renderizarComparacao(visao: VisaoComparacao, opcoes: OpcoesHtml): string {
  const corpo = [
    `<a class="pular" href="#conteudo">Pular para o conteúdo</a>`,
    `<header><h1>Comparação entre auditorias</h1><p>Origem: <span class="url">${esc(urlApresentada(visao.origem))}</span></p><p>Anterior: ${esc(visao.execucoes.base.createdAt)} · posterior: ${esc(visao.execucoes.atual.createdAt)}</p></header>`,
    // Mesma ordem das seções no documento. O main aceita foco pelo link de salto, sem entrar na ordem de Tab.
    `<nav aria-label="Seções do comparativo"><ul><li><a href="#executiva">Executiva</a></li><li><a href="#escopo">Escopo</a></li><li><a href="#pendencias-humanas">Pendências humanas</a></li><li><a href="#lacunas">Lacunas</a></li><li><a href="#tecnica">Técnica</a></li><li><a href="#proveniencia">Proveniência</a></li>${opcoes.correcao ? '<li><a href="#correcao">Preparar correção com inteligência artificial (IA)</a></li>' : ''}</ul></nav>`,
    `<main id="conteudo" tabindex="-1">`,
    renderExecutiva(visao),
    renderEscopo(visao),
    renderPendencias(visao),
    renderLacunas(visao),
    renderTecnica(visao, opcoes),
    renderProveniencia(visao),
    opcoes.correcao ?? '',
    `</main>`,
    `<footer><p class="nota">Gerado pelo Validador de Acessibilidade a partir de comparison.json, com as duas execuções em findings.json. Revise antes de compartilhar.</p><p class="nota"><strong>Dados sensíveis:</strong> a redação desta página e a do <code>comparison.json</code> são heurísticas: cobrem formas reconhecíveis (e-mail, CPF, telefone, número longo e segredo, inclusive com hífen), não todo dado pessoal. O <code>comparison.json</code> copiado tem as URLs de página sem query nem fragmento; dado reconhecível no caminho sai como marcador (ex.: <code>redigido-cpf</code>), e não se garante que nenhum dado sobrou. No ambiente, só valores de formato técnico. Revise também o <code>comparison.json</code> antes de compartilhá-lo. As capturas em <code>evidencias/</code> são cópias fiéis das execuções e podem mostrar dados pessoais do site. Compartilhe a pasta somente com quem deve ver esses dados.</p></footer>`,
  ].join('\n');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">
<title>Comparação entre auditorias</title>
<link rel="stylesheet" href="comparacao.css">
</head>
<body>
${corpo}
<script src="comparacao.js" defer></script>
</body>
</html>
`;
}
