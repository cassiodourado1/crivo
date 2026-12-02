<script setup lang="ts">
import type { ViewIssue } from '../../lib/view-model';

const props = defineProps<{ issue: ViewIssue }>();
const i = props.issue;
</script>

<template>
  <article
    :id="i.id"
    class="problema"
    :data-prioridade="i.priority"
    :data-tipo="i.group"
    :data-familia="i.family"
    :data-paginas="i.pages.map((p) => p.pageId).join(' ')"
    :aria-labelledby="`${i.id}-t`"
  >
    <details class="problema-detalhe">
      <summary :id="`${i.id}-t`" class="problema-resumo">
        <h4 class="problema-titulo">{{ i.title }}</h4>
        <span class="chips">
          <span :class="`chip prioridade-${i.priority}`">Prioridade {{ i.priorityLabel }}</span>
          <span class="chip">Confiança {{ i.confidenceLabel }}</span>
          <span class="chip">{{ i.sourceLabel }}</span>
        </span>
      </summary>
      <div class="problema-conteudo">
        <dl class="par">
          <div>
            <dt>Quem é afetado</dt>
            <dd>{{ i.affected }}</dd>
          </div>
          <div>
            <dt>
              {{ i.group === 'revisao' ? 'Tarefa que pode ser prejudicada' : 'Tarefa prejudicada' }}
            </dt>
            <dd>{{ i.task }}</dd>
          </div>
          <div>
            <dt>Correção sugerida</dt>
            <dd>{{ i.suggestion }}</dd>
          </div>
          <div>
            <dt>Páginas</dt>
            <dd>
              <ul class="lista-simples">
                <li v-for="p in i.pages" :key="p.pageId">
                  {{ p.pageId }}:
                  <a v-if="p.href" :href="p.href">{{ p.text }}</a>
                  <span v-else>{{ p.text }}</span>
                </li>
              </ul>
            </dd>
          </div>
        </dl>
        <details>
          <summary>Dados técnicos de “{{ i.title }}”</summary>
          <dl class="tecnico">
            <div>
              <dt>Regra</dt>
              <dd>{{ i.ruleTitle }}</dd>
            </div>
            <div>
              <dt>O que a regra verifica</dt>
              <dd>{{ i.explanation }}</dd>
            </div>
            <div>
              <dt>WCAG 2.2</dt>
              <dd>
                <ul v-if="i.wcag.length" class="lista-simples">
                  <li v-for="w in i.wcag" :key="w.criterion">
                    <a :href="w.href">{{ w.criterion }} {{ w.title }}</a> (nível {{ w.level }})
                  </li>
                </ul>
                <span v-else>Sem critério WCAG (boa prática).</span>
                <span v-if="i.wcagNote" class="nota">{{ i.wcagNote }}</span>
              </dd>
            </div>
            <div>
              <dt>NBR 17225</dt>
              <dd>{{ i.nbr }}</dd>
            </div>
            <div>
              <dt>Estado e viewport</dt>
              <dd>{{ i.states.join(' ') }} — {{ i.viewports.join('; ') }}</dd>
            </div>
            <div v-if="i.selector">
              <dt>Seletor</dt>
              <dd>
                <code>{{ i.selector }}</code>
              </dd>
            </div>
            <div v-for="t in i.technical" :key="t.label">
              <dt>{{ t.label }}</dt>
              <dd>{{ t.value }}</dd>
            </div>
            <div v-if="i.screenshot">
              <dt>Captura</dt>
              <dd>
                <a class="link-captura" :href="`./${i.screenshot.src}`"
                  >Abrir captura original ({{ i.screenshot.width }} ×
                  {{ i.screenshot.height }} px)</a
                >
                <span class="so-pdf"
                  >Captura original: {{ i.screenshot.src }} (na pasta do relatório)</span
                >
              </dd>
            </div>
          </dl>
          <template v-if="i.html">
            <p>Trecho de HTML registrado (texto, não executado):</p>
            <pre><code>{{ i.html }}</code></pre>
          </template>
        </details>
      </div>
    </details>
  </article>
</template>
