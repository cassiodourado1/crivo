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
const byGroup = (g: IssueGroup) => view.issues.filter((i) => i.group === g);
const issueById = new Map(view.issues.map((i) => [i.id, i]));
const barrierByKey = new Map(view.barriers.map((b) => [b.key, b]));
const top = view.topBarriers.map((k) => barrierByKey.get(k)).filter((b): b is ViewBarrier => !!b);
// Barras de escala: proporcionais ao maior alcance entre as barreiras confirmadas (decorativas;
// o número e o texto dizem a escala).
const maxAlcance = Math.max(1, ...top.map((b) => b.alcance));
// Degrau de 1 a 10 para a barra (a CSP do relatório proíbe style inline; o degrau vira classe CSS).
const faixaEscala = (b: ViewBarrier) =>
  Math.min(10, Math.max(1, Math.ceil((b.alcance / maxAlcance) * 10)));
// Detalhes agrupados por barreira: cada barreira tem âncora própria (#b-N) e reúne os seus itens.
const barriersOf = (g: IssueGroup) => view.barriers.filter((b) => b.group === g);
const issuesOf = (b: ViewBarrier) =>
  b.issueIds.map((id) => issueById.get(id)).filter((i): i is ViewIssue => !!i);
const reviewTop = view.barriers.filter((b) => b.group === 'revisao').slice(0, 5);
// Evidência útil: recorte em torno do elemento, ou captura de item confirmado. Capturas de
// página inteira sem destaque de itens em revisão ficam só nos detalhes técnicos.
const evidence = view.barriers
  .filter((b) => {
    if (!b.evidenceIssueId || b.group === 'boa-pratica') return false;
    const shot = issueById.get(b.evidenceIssueId)?.screenshot;
    return !!shot && (!!shot.crop || b.group === 'falha');
  })
  .slice(0, 6)
  .map((b) => ({ barrier: b, issue: issueById.get(b.evidenceIssueId as string)! }));
const PLAN_LIMIT = 6;
// Partes do domínio terminadas em ponto, para quebrar só após os pontos.
const domainParts = view.summary.domain.split(/(?<=\.)/);
const shortDate = view.site.createdAt.split(' às ')[0];
const acaoSemRotuloDuplicado = (texto: string) => texto.replace(/^ação sugerida:\s*/i, '');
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
            <li><a href="#barreiras">Barreiras</a></li>
            <li><a href="#evidencias">Evidências</a></li>
            <li><a href="#plano">Plano</a></li>
            <li v-if="view.desempenho"><a href="#desempenho">Desempenho</a></li>
            <li v-if="view.diagnostico"><a href="#diagnostico">Diagnóstico ampliado</a></li>
            <li><a href="#detalhes">Detalhes técnicos</a></li>
            <li><a href="#metodologia">Metodologia e limites</a></li>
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
          <h2 id="t-barreiras">Principais barreiras</h2>
          <p class="lead">
            Confirmadas pelo teste automatizado, em ordem de prioridade e alcance. Cada barreira
            reúne os elementos com o mesmo problema.
          </p>
          <ol v-if="top.length" class="lista-barreiras">
            <li v-for="b in top" :key="b.key" :id="`barreira-${b.key}`" class="barreira">
              <span class="numero" aria-hidden="true">{{ b.numero }}</span>
              <div>
                <h3>{{ b.title }}</h3>
                <p class="escala">
                  <span class="escala-barra" aria-hidden="true" :data-faixa="faixaEscala(b)"></span>
                  <span
                    >{{ b.occurrences }} {{ b.occurrences === 1 ? 'ocorrência' : 'ocorrências' }} em
                    {{ b.elements }} {{ b.elements === 1 ? 'elemento' : 'elementos' }} ·
                    {{ b.pages.length }} {{ b.pages.length === 1 ? 'página' : 'páginas' }}</span
                  >
                </p>
                <p class="chips">
                  <span :class="`chip prioridade-${b.priority}`"
                    >Prioridade {{ b.priorityLabel.toLowerCase() }}</span
                  >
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
                </dl>
                <p class="ir">
                  <a :href="`#${b.key}`"
                    >Ver os {{ b.occurrences }} {{ b.occurrences === 1 ? 'item' : 'itens' }} desta
                    barreira nos detalhes técnicos</a
                  >
                </p>
              </div>
            </li>
          </ol>
          <template v-else>
            <p class="destaque-texto">
              Nenhuma barreira foi confirmada pelas verificações conclusivas executadas.
            </p>
            <template v-if="reviewTop.length">
              <h3>Pontos prioritários para revisão humana</h3>
              <p>Indícios, não falhas confirmadas.</p>
              <ul class="lista-simples">
                <li v-for="b in reviewTop" :key="b.key">
                  <strong>{{ b.title }}</strong> — {{ b.task }}
                </li>
              </ul>
            </template>
          </template>
        </div>
      </section>

      <section id="evidencias" class="bloco" aria-labelledby="t-evidencias">
        <div class="faixa">
          <h2 id="t-evidencias">Evidências</h2>
          <p class="lead">
            Recortes das capturas feitas durante o teste, centrados no elemento contornado. A
            captura original completa está disponível em cada legenda.
          </p>
          <div v-if="evidence.length" class="grade-evidencias">
            <figure v-for="e in evidence" :key="e.barrier.key" class="evidencia">
              <img
                v-if="e.issue.screenshot?.crop"
                :src="`./${e.issue.screenshot.crop.src}`"
                :alt="e.issue.screenshot.alt"
                :width="e.issue.screenshot.crop.width"
                :height="e.issue.screenshot.crop.height"
                loading="lazy"
              />
              <img
                v-else-if="e.issue.screenshot"
                :src="`./${e.issue.screenshot.src}`"
                :alt="e.issue.screenshot.alt"
                :width="e.issue.screenshot.width"
                :height="e.issue.screenshot.height"
                loading="lazy"
              />
              <figcaption>
                <span :class="`chip status-${e.barrier.group}`">{{
                  e.barrier.group === 'falha' ? 'Confirmada' : 'Indício para revisão'
                }}</span>
                <strong>{{ e.barrier.title }}</strong>
                <span class="legenda"
                  >{{ e.barrier.group === 'falha' ? 'Dificulta' : 'Pode dificultar' }}:
                  {{ e.barrier.task.charAt(0).toLowerCase() + e.barrier.task.slice(1) }}
                  {{
                    e.issue.screenshot?.crop ? 'O contorno marca o elemento analisado.' : ''
                  }}</span
                >
                <span class="meta"
                  >{{ e.issue.screenshot?.pageShort }} · {{ e.issue.screenshot?.condition }}</span
                >
                <a
                  v-if="e.issue.screenshot"
                  class="link-captura"
                  :href="`./${e.issue.screenshot.src}`"
                  >Abrir captura original</a
                >
                <span v-if="e.issue.screenshot" class="so-pdf"
                  >Captura original: {{ e.issue.screenshot.src }} (na pasta do relatório)</span
                >
                <details v-if="e.issue.screenshot" class="dados-captura">
                  <summary>Dados da captura de “{{ e.barrier.title }}”</summary>
                  <p>{{ e.issue.screenshot.caption }}</p>
                  <p>
                    Captura original de {{ e.issue.screenshot.width }} ×
                    {{ e.issue.screenshot.height }} px<template v-if="e.issue.screenshot.crop"
                      >; recorte de {{ e.issue.screenshot.crop.width }} ×
                      {{ e.issue.screenshot.crop.height }} px a partir de ({{
                        e.issue.screenshot.crop.x
                      }}, {{ e.issue.screenshot.crop.y }})</template
                    >.
                  </p>
                </details>
              </figcaption>
            </figure>
          </div>
          <div v-else class="estado-vazio">
            <p>
              Nesta análise nenhum recorte de tela foi gerado. Os elementos encontrados aparecem com
              seletor e trecho de HTML nos detalhes técnicos.
            </p>
          </div>
        </div>
      </section>

      <section id="plano" class="bloco" aria-labelledby="t-plano">
        <div class="faixa">
          <h2 id="t-plano">Plano de melhorias</h2>
          <p class="lead">
            Priorizado a partir dos achados desta análise. Não é orçamento: horas e investimento são
            estimados por uma pessoa depois de definido o escopo.
          </p>
          <div class="fases">
            <section v-for="f in view.plan" :key="f.id" class="fase" :aria-labelledby="f.id">
              <h3 :id="f.id">{{ f.title }}</h3>
              <p class="fase-porque">{{ f.why }}</p>
              <ul class="lista-simples">
                <li
                  v-for="item in f.items.slice(0, PLAN_LIMIT)"
                  :key="item.title + item.scope"
                  class="item-plano"
                >
                  <p class="item-titulo">{{ item.title }}</p>
                  <p>
                    <span class="rotulo-inline">Ação sugerida:</span>
                    {{ acaoSemRotuloDuplicado(item.deliverable) }}
                  </p>
                  <p><span class="rotulo-inline">Benefício:</span> {{ item.benefit }}</p>
                  <p class="escopo">{{ item.scope }}</p>
                </li>
              </ul>
              <p v-if="f.items.length > PLAN_LIMIT" class="escopo">
                E mais {{ f.items.length - PLAN_LIMIT }} item(ns) desta fase no anexo técnico (seção
                Detalhes técnicos do relatório HTML e PDF técnico).
              </p>
            </section>
          </div>
          <template v-if="view.approved.length">
            <h3>O que já passou nos testes conclusivos</h3>
            <p>
              Aprovação só do procedimento automatizado descrito em cada regra, não do critério
              inteiro.
            </p>
            <ul class="aprovados">
              <li v-for="a in view.approved" :key="a.title">{{ a.title }} · {{ a.wcag }}</li>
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
          <h2 id="t-detalhes">Detalhes técnicos</h2>
          <p class="lead">
            Todos os itens por elemento, com critério WCAG, páginas, seletor, captura e dados de
            reprodução. {{ view.disclaimers[2] }}
          </p>

          <form id="filtros" class="filtros" hidden aria-labelledby="t-filtros">
            <h3 id="t-filtros">Filtrar itens</h3>
            <div class="campos">
              <div>
                <label for="f-prioridade">Prioridade</label>
                <select id="f-prioridade" data-filtro="prioridade">
                  <option value="">Todas ({{ view.totals.issues }})</option>
                  <option v-for="o in view.filters.priority" :key="o.value" :value="o.value">
                    {{ o.label }} ({{ o.count }})
                  </option>
                </select>
              </div>
              <div>
                <label for="f-tipo">Tipo</label>
                <select id="f-tipo" data-filtro="tipo">
                  <option value="">Todos ({{ view.totals.issues }})</option>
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
                  <option value="">Todas ({{ view.totals.issues }})</option>
                  <option v-for="o in view.filters.family" :key="o.value" :value="o.value">
                    {{ o.label }} ({{ o.count }})
                  </option>
                </select>
              </div>
            </div>
            <button type="reset">Limpar filtros</button>
            <p id="filtro-status" role="status">
              Mostrando {{ view.totals.issues }} de {{ view.totals.issues }} problemas.
            </p>
          </form>

          <section
            v-for="g in groups"
            :key="g.id"
            :aria-labelledby="`t-${g.id}`"
            class="grupo"
            :data-grupo="g.id"
          >
            <h3 :id="`t-${g.id}`">{{ g.title }} ({{ byGroup(g.id).length }})</h3>
            <p>{{ g.intro }}</p>
            <p v-if="!byGroup(g.id).length" class="estado-vazio">Nenhum item nesta categoria.</p>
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
              <IssueCard v-for="issue in issuesOf(b)" :key="issue.id" :issue="issue" />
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
