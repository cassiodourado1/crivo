<script setup lang="ts">
// Um cartão por ocorrência (um elemento ou condição concreta). Dados do site entram como texto.
import type { ViewIssue, ViewOcorrencia } from '../../lib/view-model';

defineProps<{ ocorrencia: ViewOcorrencia; issue: ViewIssue }>();
</script>

<template>
  <article
    class="ocorrencia"
    :data-prioridade="issue.priority"
    :data-tipo="issue.group"
    :data-familia="issue.family"
    :data-paginas="ocorrencia.pageId"
    :data-criterios="ocorrencia.criterios.join(' ')"
  >
    <p class="ocorrencia-cabecalho">
      <span class="chip" :class="`prioridade-${issue.priority}`"
        ><span aria-hidden="true">{{
          issue.priority === 'alta' ? '▲' : issue.priority === 'media' ? '◆' : '●'
        }}</span>
        Prioridade {{ issue.priorityLabel.toLowerCase() }}</span
      >
      <span class="ocorrencia-onde">
        <strong>{{ ocorrencia.pageShort }}</strong> · {{ ocorrencia.viewport }} ·
        {{ ocorrencia.state }}
      </span>
    </p>
    <p v-if="ocorrencia.pageUrl.href" class="ocorrencia-url">
      <a :href="ocorrencia.pageUrl.href">{{ ocorrencia.pageUrl.text }}</a>
    </p>
    <p v-if="ocorrencia.selector">
      Seletor: <code class="seletor">{{ ocorrencia.selector }}</code>
    </p>
    <details class="ocorrencia-evidencias">
      <summary>Evidências, correção e reprodução</summary>
      <template v-if="ocorrencia.html">
        <p class="rotulo-codigo">
          Código encontrado (texto, não executado){{
            ocorrencia.htmlTruncated ? ', truncado' : ''
          }}:
        </p>
        <pre><code>{{ ocorrencia.html }}</code></pre>
      </template>
      <p v-else class="nota">Sem trecho de HTML registrado para esta ocorrência.</p>
      <p v-if="ocorrencia.message">{{ ocorrencia.message }}</p>
      <p v-if="ocorrencia.measurement">Medida: {{ ocorrencia.measurement }}</p>
      <p v-if="ocorrencia.threshold">Limiar: {{ ocorrencia.threshold }}</p>
      <p v-if="ocorrencia.suggestion">Correção sugerida: {{ ocorrencia.suggestion }}</p>
      <p v-if="ocorrencia.screenshotSrc">
        <a class="link-captura" :href="`./${ocorrencia.screenshotSrc}`">Abrir captura original</a>
        <span class="so-pdf"
          >Captura original: {{ ocorrencia.screenshotSrc }} (na pasta do relatório)</span
        >
      </p>
      <p class="rotulo-codigo">Como reproduzir:</p>
      <p>{{ ocorrencia.reproduction }}</p>
    </details>
  </article>
</template>
