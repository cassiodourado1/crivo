<script setup lang="ts">
// Diálogo opcional "Preparar correção com IA". Os textos já vêm montados pela Etapa 1
// (lib/prompt-correcao.ts) e entram como texto escapado. Sem JavaScript, o botão fica oculto e o
// relatório não muda. O filtros.js só concatena esses textos na ordem de montarPrompt.
import pacote from '../../.gerado/correcao.json';

const blocos = pacote.blocos;
</script>

<template>
  <div class="correcao">
    <button
      type="button"
      id="preparar-correcao"
      class="correcao-abrir"
      hidden
      aria-haspopup="dialog"
      aria-controls="dialogo-correcao"
    >
      Preparar correção com IA
    </button>
    <dialog id="dialogo-correcao" class="correcao-dialogo" aria-labelledby="correcao-titulo">
      <header class="correcao-cabecalho">
        <h3 id="correcao-titulo">Preparar correção com IA</h3>
        <p class="correcao-intro">
          Escolha os achados e copie as instruções para colar no seu agente de código. Boa prática
          não é requisito WCAG.
        </p>
      </header>
      <div class="correcao-conteudo">
        <fieldset class="correcao-lista">
          <legend>Achados confirmados e boas práticas ({{ blocos.length }})</legend>
          <p v-if="!blocos.length" class="nota">
            Nenhum achado reprovado com ocorrência confirmada.
          </p>
          <label v-for="b in blocos" :key="b.issueId" class="correcao-item">
            <input type="checkbox" name="correcao-achado" :value="b.issueId" />
            <span class="correcao-corpo">
              <span class="correcao-titulo">{{ b.titulo }}</span>
              <span class="correcao-meta">
                <span>Regra {{ b.regra }}</span>
                <span
                  >{{ b.registradas }}
                  {{ b.registradas === 1 ? 'ocorrência' : 'ocorrências' }}</span
                >
                <span v-if="b.boaPratica" class="correcao-chip">Boa prática</span>
              </span>
              <span v-if="b.referencia" class="correcao-ref">{{ b.referencia }}</span>
            </span>
          </label>
          <p v-if="pacote.naoIncluidos.length" class="nota">
            {{ pacote.naoIncluidos.length }} achado(s) reprovado(s) sem ocorrência confirmada não
            entram nas instruções.
          </p>
        </fieldset>
        <div class="correcao-acoes">
          <button type="button" class="correcao-auxiliar" data-correcao="todos">
            Selecionar todos
          </button>
          <button type="button" class="correcao-auxiliar" data-correcao="limpar">
            Limpar seleção
          </button>
        </div>
        <label for="correcao-texto">Instruções para o agente</label>
        <p class="correcao-privacidade">
          O Crivo remove automaticamente alguns dados sensíveis. Revise as instruções antes de
          compartilhá-las.
        </p>
        <textarea id="correcao-texto" readonly rows="6" spellcheck="false"></textarea>
      </div>
      <footer class="correcao-rodape">
        <p id="correcao-status" role="status" class="correcao-status"></p>
        <div class="correcao-botoes">
          <button type="button" id="correcao-cancelar">Cancelar</button>
          <button type="button" id="correcao-copiar" class="correcao-primario" disabled>
            Copiar instruções
          </button>
        </div>
      </footer>
    </dialog>
    <div id="correcao-dados" hidden>
      <pre id="correcao-abertura">{{ pacote.abertura }}</pre>
      <pre id="correcao-orientacao">{{ pacote.orientacao }}</pre>
      <pre v-for="b in blocos" :key="b.issueId" class="correcao-bloco" :data-bloco="b.issueId">{{
        b.texto
      }}</pre>
    </div>
  </div>
</template>
