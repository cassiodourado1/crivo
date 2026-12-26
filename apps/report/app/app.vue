<script setup lang="ts">
// Dados já saneados por lib/view-model.ts. Tudo é renderizado como texto ({{ }}): o relatório
// nunca usa v-html nem atributos de evento com dados do site.
import type { IssueGroup, ReportView, ViewBarrier, ViewIssue } from '../lib/view-model';
import type { EstadoModulo } from '../lib/diagnostico-view';
import data from '../.gerado/relatorio.json';

const view = data as unknown as ReportView;
// Rótulos dos estados de módulo: cada um diz o que aconteceu, sem zeros.
const rotuloEstado: Record<EstadoModulo, string> = {
  'com-achados': 'Com achados',
  'sem-achados': 'Sem achados',
  'nao-verificado': 'Não verificado',
  'nao-executado': 'Não executado',
};
const groups: { id: IssueGroup; title: string; intro: string }[] = [
  {
    id: 'falha',
    title: 'Confirmados pelo teste automatizado',
    intro: 'Reprovados na amostra observada. Confirme cada item antes de divulgar e corrigir.',
  },
  {
    id: 'revisao',
    title: 'Indícios para revisão humana',
    intro: 'Sinais que as regras não concluem sozinhas. Não são falhas confirmadas nem aprovações.',
  },
  {
    id: 'boa-pratica',
    title: 'Recomendações de boa prática',
    intro: 'Melhorias recomendadas que não são requisitos da WCAG.',
  },
];
const issueById = new Map(view.issues.map((i) => [i.id, i]));
const paginaPorId = new Map(view.site.pages.map((p) => [p.pageId, p.link.text]));
const barriersOf = (g: IssueGroup) => view.barriers.filter((b) => b.group === g);
const issuesOf = (b: ViewBarrier): ViewIssue[] =>
  b.issueIds.map((id) => issueById.get(id)).filter((i): i is ViewIssue => !!i);
const cartoesDe = (b: ViewBarrier) =>
  issuesOf(b).flatMap((issue) => issue.ocorrencias.map((o) => ({ o, issue })));
const totalCartoes = view.issues.reduce((n, i) => n + i.ocorrencias.length, 0);
const totalCartoesDe = (g: IssueGroup) =>
  view.issues.filter((i) => i.group === g).reduce((n, i) => n + i.ocorrencias.length, 0);
const confirmadas = barriersOf('falha');
const revisao = barriersOf('revisao');
const praticas = barriersOf('boa-pratica');
// Barra de escala: degrau de 1 a 10 (a CSP do relatório proíbe style inline; o degrau vira classe).
const maxAlcance = Math.max(1, ...confirmadas.map((b) => b.alcance));
const faixaEscala = (b: ViewBarrier) =>
  Math.min(10, Math.max(1, Math.ceil((b.alcance / maxAlcance) * 10)));
// Prioridade com símbolo: a severidade nunca depende só da cor.
const simbolo = (p: string) => (p === 'alta' ? '▲' : p === 'media' ? '◆' : '●');
const paginasDe = (b: ViewBarrier) => b.pages.map((id) => paginaPorId.get(id) ?? id).join(', ');
// Dados de cada regra da barreira, uma vez por regra (não por achado): reduz o HTML sem perder dados.
const regrasDe = (b: ViewBarrier) => {
  const porRegra = new Map<
    string,
    {
      ruleTitle: string;
      explanation: string;
      wcagNote: string | null;
      nbr: string;
      itens: number;
      technical: { label: string; value: string }[];
    }
  >();
  for (const i of issuesOf(b)) {
    const atual = porRegra.get(i.ruleTitle);
    if (atual) {
      atual.itens += i.occurrenceCount;
      continue;
    }
    porRegra.set(i.ruleTitle, {
      ruleTitle: i.ruleTitle,
      explanation: i.explanation,
      wcagNote: i.wcagNote,
      nbr: i.nbr,
      itens: i.occurrenceCount,
      technical: i.technical.filter((t) =>
        ['Regra', 'Causa', 'Regra do axe-core'].includes(t.label),
      ),
    });
  }
  return [...porRegra.values()];
};
// Critérios WCAG da barreira, sem repetição (um link por critério).
const wcagDe = (b: ViewBarrier) => {
  const vistos = new Map<string, ViewIssue['wcag'][number]>();
  for (const i of issuesOf(b))
    for (const w of i.wcag) if (!vistos.has(w.criterion)) vistos.set(w.criterion, w);
  return [...vistos.values()];
};
// Evidência visual de uma barreira confirmada (ou revisão com recorte): recorte se houver.
const miniatura = (b: ViewBarrier) => {
  const i = b.evidenceIssueId ? issueById.get(b.evidenceIssueId) : undefined;
  const shot = i?.screenshot;
  if (!i || !shot) return null;
  if (!shot.crop && b.group !== 'falha') return null;
  const src = shot.crop ? shot.crop.src : shot.src;
  const width = shot.crop ? shot.crop.width : shot.width;
  const height = shot.crop ? shot.crop.height : shot.height;
  return {
    src,
    width,
    height,
    alt: shot.alt,
    pageShort: shot.pageShort,
    condition: shot.condition,
    original: shot.src,
  };
};
// Partes do domínio terminadas em ponto, para quebrar só após os pontos.
const domainParts = view.summary.domain.split(/(?<=\.)/);
const shortDate = view.site.createdAt.split(' às ')[0];
useHead({ title: `Diagnóstico de acessibilidade: ${view.summary.domain}` });
</script>

<template>
  <div class="relatorio">
    <a class="pular" href="#conteudo">Pular para o conteúdo</a>
    <header class="barra">
      <div class="barra-interna">
        <p class="marca">
          {{ view.branding.nome }} <span class="marca-sub">{{ view.branding.subtitulo }}</span>
        </p>
        <nav aria-label="Seções do relatório">
          <ul>
            <li><a href="#resumo">Resumo</a></li>
            <li><a href="#barreiras">Barreiras e plano</a></li>
            <li v-if="view.desempenho" class="nav-extra"><a href="#desempenho">Desempenho</a></li>
            <li v-if="view.diagnostico" class="nav-extra">
              <a href="#diagnostico">Diagnóstico ampliado</a>
            </li>
            <li><a href="#detalhes">Detalhes técnicos</a></li>
            <li><a href="#metodologia">Metodologia e limites</a></li>
            <li v-if="view.desempenho || view.diagnostico" class="nav-mais">
              <details>
                <summary>Mais seções</summary>
                <ul>
                  <li v-if="view.desempenho"><a href="#desempenho">Desempenho</a></li>
                  <li v-if="view.diagnostico"><a href="#diagnostico">Diagnóstico ampliado</a></li>
                </ul>
              </details>
            </li>
          </ul>
        </nav>
      </div>
    </header>

    <main id="conteudo" tabindex="-1">
      <section id="resumo" class="capa" aria-labelledby="t-dominio">
        <div class="faixa">
          <p class="capa-marca">{{ view.branding.nome }}</p>
          <p v-if="view.summary.notice" class="aviso-demo">{{ view.summary.notice }}</p>
          <p class="sobretitulo">Diagnóstico de acessibilidade · {{ shortDate }}</p>
          <h1 id="t-dominio">
            <template v-for="(part, n) in domainParts" :key="n"
              >{{ part }}<wbr v-if="n < domainParts.length - 1"
            /></template>
          </h1>
          <p class="conclusao">{{ view.summary.conclusion }}</p>
          <p v-if="view.summary.execution.partial" class="execucao-parcial">
            {{ view.summary.execution.text }}
          </p>
          <ul
            v-if="view.summary.situacao.paginas.length"
            class="situacao-paginas"
            aria-label="Situação de cada página"
          >
            <li v-for="p in view.summary.situacao.paginas" :key="p.pageId">
              <strong>{{ p.pageId }}</strong> {{ p.requestedUrl }}: {{ p.rotulo
              }}<span v-if="p.detalhe"> — {{ p.detalhe }}</span>
            </li>
          </ul>
          <ul class="indicadores">
            <li v-for="ind in view.summary.indicators" :key="ind.label">
              <span class="valor">{{ ind.value }}</span>
              <span class="rotulo">{{ ind.label }}</span>
              <span class="detalhe">{{ ind.detail }}</span>
            </li>
          </ul>
          <div class="decisao">
            <h2 class="decisao-titulo">Primeira ação</h2>
            <p>{{ view.summary.primeiraAcao }}</p>
          </div>
          <p class="cobertura">
            Testes automáticos executados: {{ view.coverage.numerator }} de
            {{ view.coverage.denominator }}. Isso mede quanto da análise rodou, não o nível de
            acessibilidade do site. <a href="#metodologia">Ver metodologia e limites</a>.
          </p>
        </div>
      </section>

      <section id="barreiras" class="bloco" aria-labelledby="t-barreiras">
        <div class="faixa">
          <h2 id="t-barreiras">Barreiras e plano de correção</h2>
          <p class="lead">
            Em ordem de alcance. Cada barreira mostra o primeiro passo e, quando há, a evidência. Os
            itens completos, um cartão por ocorrência, estão nos detalhes técnicos.
          </p>
          <template v-if="confirmadas.length">
            <h3>Corrigir primeiro: barreiras confirmadas</h3>
            <ol class="lista-barreiras">
              <li v-for="b in confirmadas" :id="`barreira-${b.key}`" :key="b.key" class="barreira">
                <span class="numero" aria-hidden="true">{{ b.numero }}</span>
                <div class="barreira-corpo">
                  <h4>{{ b.title }}</h4>
                  <p class="escala">
                    <span
                      class="escala-barra"
                      aria-hidden="true"
                      :data-faixa="faixaEscala(b)"
                    ></span>
                    <span
                      >{{ b.occurrences }}
                      {{ b.occurrences === 1 ? 'ocorrência' : 'ocorrências' }} em {{ b.elements }}
                      {{ b.elements === 1 ? 'elemento' : 'elementos' }} · {{ b.pages.length }}
                      {{ b.pages.length === 1 ? 'página' : 'páginas' }}</span
                    >
                  </p>
                  <p class="chips">
                    <span :class="`chip prioridade-${b.priority}`"
                      ><span aria-hidden="true">{{ simbolo(b.priority) }}</span> Prioridade
                      {{ b.priorityLabel.toLowerCase() }}</span
                    >
                    <span class="chip">Confirmado no teste automatizado</span>
                  </p>
                  <dl class="par">
                    <div>
                      <dt>Quem é afetado</dt>
                      <dd>{{ b.affected }}</dd>
                    </div>
                    <div>
                      <dt>Tarefa prejudicada</dt>
                      <dd>{{ b.task }}</dd>
                    </div>
                    <div>
                      <dt>Primeiro passo</dt>
                      <dd>{{ b.primeiroPasso }}</dd>
                    </div>
                  </dl>
                  <figure v-if="miniatura(b)" class="evidencia-barreira">
                    <img
                      :src="`./${miniatura(b)?.src}`"
                      :alt="miniatura(b)?.alt"
                      :width="miniatura(b)?.width"
                      :height="miniatura(b)?.height"
                      loading="lazy"
                    />
                    <figcaption>
                      <span class="meta"
                        >Evidência: {{ miniatura(b)?.pageShort }} ·
                        {{ miniatura(b)?.condition }}</span
                      >
                      <a class="link-captura" :href="`./${miniatura(b)?.original}`"
                        >Abrir captura original</a
                      >
                    </figcaption>
                  </figure>
                  <p v-else class="sem-captura">
                    Sem captura registrada para esta barreira nesta análise.
                  </p>
                  <p class="ir">
                    <a :href="`#${b.key}`">Ver as {{ b.occurrences }} ocorrências nos detalhes</a>
                    · Páginas: {{ paginasDe(b) }}
                  </p>
                </div>
              </li>
            </ol>
          </template>
          <p v-else class="destaque-texto">
            <template v-if="view.summary.situacao.codigo === 'nao-auditada'">
              Nenhuma verificação foi concluída nesta análise: não há resultado sobre as páginas.
            </template>
            <template v-else>
              Nenhuma barreira foi confirmada pelas verificações conclusivas executadas.
            </template>
          </p>

          <template v-if="revisao.length">
            <h3>Indícios para revisão humana ({{ revisao.length }})</h3>
            <p>
              Sinais que as regras não concluem sozinhas. Não são falhas confirmadas nem aprovações.
            </p>
            <ol class="lista-plano" :start="revisao[0]?.numero ?? 1">
              <li v-for="b in revisao" :id="`barreira-${b.key}`" :key="b.key">
                <p>
                  <strong>{{ b.title }}</strong> · {{ b.occurrences }}
                  {{ b.occurrences === 1 ? 'ocorrência' : 'ocorrências' }} em {{ b.elements }}
                  {{ b.elements === 1 ? 'elemento' : 'elementos' }} · {{ b.pages.length }}
                  {{ b.pages.length === 1 ? 'página' : 'páginas' }}
                </p>
                <p>Primeiro passo: {{ b.primeiroPasso }}</p>
                <figure v-if="miniatura(b)" class="evidencia-barreira">
                  <img
                    :src="`./${miniatura(b)?.src}`"
                    :alt="miniatura(b)?.alt"
                    :width="miniatura(b)?.width"
                    :height="miniatura(b)?.height"
                    loading="lazy"
                  />
                  <figcaption>
                    <span class="meta"
                      >Evidência: {{ miniatura(b)?.pageShort }} ·
                      {{ miniatura(b)?.condition }}</span
                    >
                    <a class="link-captura" :href="`./${miniatura(b)?.original}`"
                      >Abrir captura original</a
                    >
                  </figcaption>
                </figure>
                <p><a :href="`#${b.key}`">Ver as ocorrências nos detalhes</a></p>
              </li>
            </ol>
          </template>

          <template v-if="praticas.length">
            <h3>Boas práticas recomendadas ({{ praticas.length }})</h3>
            <p>Melhorias que não são requisitos WCAG, mas facilitam o uso.</p>
            <ul class="lista-simples">
              <li v-for="b in praticas" :key="b.key">
                <strong>{{ b.title }}</strong> · {{ b.primeiroPasso }} ·
                <a :href="`#${b.key}`">ver os itens</a>
              </li>
            </ul>
          </template>
        </div>
      </section>

      <section v-if="view.desempenho" id="desempenho" class="bloco" aria-labelledby="t-desempenho">
        <div class="faixa">
          <h2 id="t-desempenho">Desempenho (módulo separado)</h2>
          <p class="lead">{{ view.desempenho.aviso }} Medido em {{ view.desempenho.medidoEm }}.</p>
          <section
            v-for="(p, n) in view.desempenho.paginas"
            :key="p.url"
            class="desempenho-pagina"
            :aria-labelledby="`t-desemp-${n}`"
          >
            <h3 :id="`t-desemp-${n}`" class="quebra">{{ p.url }}</h3>
            <table>
              <caption class="vh">
                Medições de laboratório por perfil (mediana; variação entre parênteses)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Perfil</th>
                  <th scope="col">LCP</th>
                  <th scope="col">CLS</th>
                  <th scope="col">FCP</th>
                  <th scope="col">TTFB</th>
                  <th scope="col">Medições</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="perf in p.perfis" :key="perf.perfil">
                  <th scope="row">{{ perf.perfil }}</th>
                  <td>{{ perf.lcp }}</td>
                  <td>{{ perf.cls }}</td>
                  <td>{{ perf.fcp }}</td>
                  <td>{{ perf.ttfb }}</td>
                  <td>{{ perf.medicoes }}</td>
                </tr>
              </tbody>
            </table>
            <ul class="lista-simples nota-desempenho">
              <li v-for="perf in p.perfis" :key="`c-${perf.perfil}`">
                {{ perf.perfil }}: {{ perf.condicoes }}
              </li>
              <li>{{ p.inp }}</li>
              <li v-for="ps in p.pagespeed" :key="ps">{{ ps }}</li>
              <li>{{ p.campo }}</li>
            </ul>
          </section>
          <template v-if="view.desempenho.observacoes.length">
            <h3>Relação com acessibilidade (coocorrência, não causa)</h3>
            <ul>
              <li v-for="o in view.desempenho.observacoes" :key="o">{{ o }}</li>
            </ul>
          </template>
          <details>
            <summary>Limitações das medições de desempenho</summary>
            <ul>
              <li v-for="l in view.desempenho.limitacoes" :key="l">{{ l }}</li>
            </ul>
          </details>
        </div>
      </section>

      <section
        v-if="view.diagnostico"
        id="diagnostico"
        class="bloco"
        aria-labelledby="t-diagnostico"
      >
        <div class="faixa">
          <h2 id="t-diagnostico">Diagnóstico ampliado (módulos separados)</h2>
          <p class="lead">
            {{ view.diagnostico.aviso }} Medido em {{ view.diagnostico.medidoEm }}.
          </p>
          <p>{{ view.diagnostico.contexto }}</p>
          <section
            v-for="m in view.diagnostico.modulos"
            :key="m.id"
            class="diagnostico-modulo"
            :aria-labelledby="`t-diag-${m.id}`"
          >
            <h3 :id="`t-diag-${m.id}`">
              {{ m.nome }}
              <span class="diagnostico-estado" :data-estado="m.estado">{{
                rotuloEstado[m.estado]
              }}</span>
            </h3>
            <p class="nota-desempenho">{{ m.resumo }}</p>
            <p v-if="m.motivo" class="nota-desempenho">Motivo registrado: {{ m.motivo }}</p>
            <template v-if="m.estado === 'com-achados' || m.estado === 'sem-achados'">
              <ul v-if="m.problemas.length" class="diagnostico-lista">
                <li v-for="(i, n) in m.problemas" :key="`${m.id}-${n}`">
                  <p>
                    <strong>{{ i.titulo }}</strong> · {{ i.status }} · {{ i.severidade }} ·
                    <span class="quebra">{{ i.pagina }}</span>
                  </p>
                  <p>{{ i.mensagem }}</p>
                  <p v-if="i.evidencia" class="quebra">
                    <span class="vh">Evidência: </span>{{ i.evidencia }}
                  </p>
                  <p v-if="i.sugestao">Sugestão: {{ i.sugestao }}</p>
                </li>
              </ul>
              <details v-if="m.informacoes.length">
                <summary>Informações descritivas ({{ m.informacoes.length }})</summary>
                <p class="nota-desempenho">Não são aprovações nem falhas.</p>
                <ul>
                  <li v-for="(i, n) in m.informacoes" :key="`${m.id}-o-${n}`">
                    {{ i.titulo }}: {{ i.mensagem }}
                  </li>
                </ul>
              </details>
            </template>
            <details v-if="m.naoVerificados.length">
              <summary>Não verificadas ({{ m.naoVerificados.length }})</summary>
              <ul>
                <li v-for="(i, n) in m.naoVerificados" :key="`${m.id}-nv-${n}`">
                  {{ i.titulo }}: {{ i.mensagem }}
                </li>
              </ul>
            </details>
            <details v-if="m.demais.length">
              <summary>Verificações aprovadas ou não aplicáveis ({{ m.demais.length }})</summary>
              <ul>
                <li v-for="(i, n) in m.demais" :key="`${m.id}-d-${n}`">
                  {{ i.titulo }}: {{ i.status }}. {{ i.mensagem }}
                </li>
              </ul>
            </details>
          </section>
          <details>
            <summary>Limitações do diagnóstico ampliado</summary>
            <ul>
              <li v-for="l in view.diagnostico.limitacoes" :key="l">{{ l }}</li>
            </ul>
          </details>
        </div>
      </section>

      <section id="detalhes" class="bloco claro" aria-labelledby="t-detalhes">
        <div class="faixa">
          <h2 id="t-detalhes">Detalhes técnicos por ocorrência</h2>
          <p class="lead">
            Um cartão por ocorrência, com a página, o viewport e o código encontrado. Os dados de
            cada barreira aparecem uma vez, no topo do seu grupo. {{ view.disclaimers[2] }}
          </p>

          <PrepararCorrecao />

          <form id="filtros" class="filtros" hidden aria-labelledby="t-filtros">
            <h3 id="t-filtros">Filtrar ocorrências</h3>
            <div class="campos">
              <div>
                <label for="f-prioridade">Prioridade</label>
                <select id="f-prioridade" data-filtro="prioridade">
                  <option value="">Todas ({{ totalCartoes }})</option>
                  <option v-for="o in view.filters.priority" :key="o.value" :value="o.value">
                    {{ o.label }} ({{ o.count }})
                  </option>
                </select>
              </div>
              <div>
                <label for="f-tipo">Tipo</label>
                <select id="f-tipo" data-filtro="tipo">
                  <option value="">Todos ({{ totalCartoes }})</option>
                  <option v-for="o in view.filters.group" :key="o.value" :value="o.value">
                    {{ o.label }} ({{ o.count }})
                  </option>
                </select>
              </div>
              <div>
                <label for="f-pagina">Página</label>
                <select id="f-pagina" data-filtro="pagina">
                  <option value="">Todas</option>
                  <option v-for="o in view.filters.page" :key="o.value" :value="o.value">
                    {{ o.label }} ({{ o.count }})
                  </option>
                </select>
              </div>
              <div>
                <label for="f-familia">Família</label>
                <select id="f-familia" data-filtro="familia">
                  <option value="">Todas ({{ totalCartoes }})</option>
                  <option v-for="o in view.filters.family" :key="o.value" :value="o.value">
                    {{ o.label }} ({{ o.count }})
                  </option>
                </select>
              </div>
              <div>
                <label for="f-criterio">Critério WCAG</label>
                <select id="f-criterio" data-filtro="criterio">
                  <option value="">Todos</option>
                  <option v-for="o in view.filters.criterio" :key="o.value" :value="o.value">
                    {{ o.label }} ({{ o.count }})
                  </option>
                </select>
              </div>
              <div>
                <label for="f-busca">Buscar no texto</label>
                <input id="f-busca" type="search" data-filtro="busca" autocomplete="off" />
              </div>
            </div>
            <div class="acoes-filtro">
              <button type="reset">Limpar filtros</button>
              <button type="button" data-acao="expandir">Expandir todos os detalhes</button>
              <button type="button" data-acao="recolher">Recolher todos os detalhes</button>
            </div>
            <p id="filtro-status" role="status">
              Mostrando {{ totalCartoes }} de {{ totalCartoes }} ocorrências.
            </p>
          </form>

          <section
            v-for="g in groups"
            :key="g.id"
            :aria-labelledby="`t-${g.id}`"
            class="grupo"
            :data-grupo="g.id"
          >
            <h3 :id="`t-${g.id}`">{{ g.title }} ({{ totalCartoesDe(g.id) }} ocorrências)</h3>
            <p>{{ g.intro }}</p>
            <p v-if="!barriersOf(g.id).length" class="estado-vazio">Nenhum item nesta categoria.</p>
            <p class="vazio-filtro" hidden>Nenhum item desta categoria corresponde aos filtros.</p>
            <section
              v-for="b in barriersOf(g.id)"
              :id="b.key"
              :key="b.key"
              class="barreira-detalhe"
              :aria-labelledby="`${b.key}-t`"
            >
              <h4 :id="`${b.key}-t`" tabindex="-1">
                Barreira {{ b.numero }}: {{ b.title }}
                <span class="contagem"
                  >· {{ b.occurrences }} {{ b.occurrences === 1 ? 'ocorrência' : 'ocorrências' }} em
                  {{ b.elements }} {{ b.elements === 1 ? 'elemento' : 'elementos' }}</span
                >
              </h4>
              <p class="ir">
                <a :href="`#barreira-${b.key}`">Voltar à lista de barreiras</a>
              </p>
              <dl class="par">
                <div>
                  <dt>Quem é afetado</dt>
                  <dd>{{ b.affected }}</dd>
                </div>
                <div>
                  <dt>Tarefa prejudicada</dt>
                  <dd>{{ b.task }}</dd>
                </div>
                <div>
                  <dt>Primeiro passo</dt>
                  <dd>{{ b.primeiroPasso }}</dd>
                </div>
                <div>
                  <dt>Páginas</dt>
                  <dd>{{ paginasDe(b) }}</dd>
                </div>
                <div v-if="wcagDe(b).length">
                  <dt>Critérios WCAG 2.2</dt>
                  <dd>
                    <ul class="lista-simples">
                      <li v-for="w in wcagDe(b)" :key="w.criterion">
                        <a :href="w.href">{{ w.criterion }} {{ w.title }}</a> (nível {{ w.level }})
                      </li>
                    </ul>
                  </dd>
                </div>
              </dl>
              <details class="dados-regra">
                <summary>Dados das regras desta barreira ({{ regrasDe(b).length }})</summary>
                <div v-for="r in regrasDe(b)" :key="r.ruleTitle" class="regra">
                  <h5>
                    {{ r.ruleTitle }} · {{ r.itens }}
                    {{ r.itens === 1 ? 'ocorrência' : 'ocorrências' }}
                  </h5>
                  <p>{{ r.explanation }}</p>
                  <p v-if="r.wcagNote" class="nota">{{ r.wcagNote }}</p>
                  <p>{{ r.nbr }}</p>
                  <dl class="tecnico">
                    <div v-for="t in r.technical" :key="t.label">
                      <dt>{{ t.label }}</dt>
                      <dd>{{ t.value }}</dd>
                    </div>
                  </dl>
                </div>
              </details>
              <p v-if="!cartoesDe(b).length" class="estado-vazio">
                Sem ocorrências detalhadas nesta barreira.
              </p>
              <ul v-else class="cartoes" :aria-label="`Ocorrências da barreira ${b.numero}`">
                <li v-for="c in cartoesDe(b)" :key="c.o.id">
                  <OcorrenciaCard :ocorrencia="c.o" :issue="c.issue" />
                </li>
              </ul>
            </section>
          </section>
        </div>
      </section>

      <section id="metodologia" class="bloco claro" aria-labelledby="t-metodologia">
        <div class="faixa">
          <h2 id="t-metodologia">Metodologia e limites</h2>
          <h3>Limites essenciais</h3>
          <ul class="limites">
            <li v-for="l in view.keyLimits" :key="l">{{ l }}</li>
          </ul>
          <p class="contexto-legal">
            {{ view.legalContext.text }}
            <a v-if="view.legalContext.source.href" :href="view.legalContext.source.href"
              >Texto oficial da lei (planalto.gov.br)</a
            >
          </p>
          <p class="anexo">
            Anexo completo: os {{ view.totals.issues }} itens por elemento ({{
              view.totals.occurrences
            }}
            ocorrências), com critério WCAG, seletor, trecho de HTML e dados de reprodução, estão na
            seção Detalhes técnicos do relatório HTML (index.html) e no PDF técnico
            (relatorio-tecnico.pdf), quando gerado. Nenhum achado foi descartado do resumo: ele
            apenas reúne os itens em barreiras.
          </p>

          <div class="metodologia-completa">
            <h3>Verificação manual pendente</h3>
            <p>
              <strong>{{ view.verificacaoManual.titulo }}.</strong>
              {{ view.verificacaoManual.acao }} {{ view.verificacaoManual.beneficio }} Escopo:
              {{ view.verificacaoManual.escopo }}
            </p>

            <details v-if="view.approved.length" class="aprovados-detalhe">
              <summary>O que já passou nos testes conclusivos ({{ view.approved.length }})</summary>
              <p>
                Aprovação só do procedimento automatizado descrito em cada regra, não do critério
                inteiro.
              </p>
              <ul class="aprovados">
                <li v-for="a in view.approved" :key="a.title">{{ a.title }} · {{ a.wcag }}</li>
              </ul>
            </details>

            <h3>Como a análise foi feita</h3>
            <p>{{ view.summary.method }} Estados: {{ view.site.states.join(' ') }}</p>
            <p>{{ view.coverage.catalog }}</p>
            <p>
              Pendências humanas fora da cobertura: {{ view.coverage.humanPending }} de
              {{ view.coverage.humanApplicable }} verificações aplicáveis. Não verificadas:
              {{ view.notVerified.total }}.
            </p>

            <h3>Páginas analisadas</h3>
            <table>
              <caption class="vh">
                Páginas da amostra e situação do carregamento por viewport
              </caption>
              <thead>
                <tr>
                  <th scope="col">Página</th>
                  <th scope="col">Endereço</th>
                  <th scope="col">Situação</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in view.site.pages" :key="p.pageId">
                  <th scope="row">{{ p.pageId }}</th>
                  <td>
                    <a v-if="p.link.href" :href="p.link.href">{{ p.link.text }}</a>
                    <span v-else>{{ p.link.text }}</span>
                  </td>
                  <td>
                    <ul class="lista-simples">
                      <li v-for="l in p.loads" :key="l.viewport">
                        {{ l.viewport }}: {{ l.status }}
                      </li>
                    </ul>
                  </td>
                </tr>
              </tbody>
            </table>

            <template v-if="view.notVerified.reasons.length">
              <h3>O que não foi verificado</h3>
              <table>
                <caption class="vh">
                  Motivos de verificações não concluídas
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Motivo</th>
                    <th scope="col">Verificações</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="r in view.notVerified.reasons" :key="r.reason">
                    <td>{{ r.reason }}</td>
                    <td>{{ r.units }}</td>
                  </tr>
                </tbody>
              </table>
            </template>

            <section
              v-if="view.investigacaoGuiada.total"
              class="investigacao-guiada"
              aria-labelledby="t-investigacao"
            >
              <h3 id="t-investigacao">
                Investigação guiada das lacunas ({{ view.investigacaoGuiada.total }})
              </h3>
              <p>
                São {{ view.investigacaoGuiada.total }}
                {{
                  view.investigacaoGuiada.total === 1
                    ? 'verificação parcial ou não concluída'
                    : 'verificações parciais ou não concluídas'
                }}
                e cada uma aponta o que falta verificar. Não são aprovações nem reprovações: a
                cobertura e as contagens acima não mudam com esta lista.
              </p>
              <div
                class="tabela-rolagem"
                tabindex="0"
                role="region"
                aria-label="Tabela de lacunas por unidade, com rolagem horizontal"
              >
                <table>
                  <caption class="vh">
                    Lacunas por unidade: regra, página, estado, viewport, status, completude, motivo
                    registrado e próximo passo
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Regra</th>
                      <th scope="col">Página</th>
                      <th scope="col">Estado</th>
                      <th scope="col">Viewport</th>
                      <th scope="col">Status e completude</th>
                      <th scope="col">Motivo registrado</th>
                      <th scope="col">Próximo passo</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="l in view.investigacaoGuiada.itens" :key="l.unitId">
                      <th scope="row">{{ l.ruleTitle }} ({{ l.checkId }})</th>
                      <td>
                        {{ l.pageId }}:
                        <a v-if="l.pageUrl.href" :href="l.pageUrl.href">{{ l.pageUrl.text }}</a>
                        <span v-else>{{ l.pageUrl.text }}</span>
                      </td>
                      <td>{{ l.state }}</td>
                      <td>{{ l.viewport }}</td>
                      <td>{{ l.status }}; {{ l.completude }}</td>
                      <td>{{ l.motivoPublico }}</td>
                      <td>{{ l.proximoPasso }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <template v-if="view.informational.length">
              <h3>Informações observadas</h3>
              <p>Informação descritiva: não é aprovação nem violação e não entra na cobertura.</p>
              <ul class="lista-simples">
                <li v-for="i in view.informational" :key="i.title">
                  <strong>{{ i.title }}</strong> ({{ i.units }} verificação(ões); páginas:
                  {{ i.pages.join(', ') }})
                </li>
              </ul>
            </template>

            <details class="todas-limitacoes">
              <summary>
                Todas as limitações registradas na execução ({{ view.limitations.length }})
              </summary>
              <ul>
                <li v-for="d in view.disclaimers" :key="d">{{ d }}</li>
                <li v-for="l in view.limitations" :key="l">{{ l }}</li>
              </ul>
            </details>

            <h3>Dados da execução</h3>
            <dl class="tecnico">
              <div v-for="t in view.technical" :key="t.label">
                <dt>{{ t.label }}</dt>
                <dd>{{ t.value }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
    </main>

    <footer class="rodape">
      <div class="faixa">
        <p>
          {{ view.branding.nome }} · Gerado a partir do findings.json da execução, sem acessar o
          site auditado. {{ view.disclaimers[0] }}
        </p>
      </div>
    </footer>
  </div>
</template>
