// Filtros do relatório (M4/Lote 3). Melhoria progressiva: sem JavaScript, todos os cartões de
// ocorrência ficam visíveis e o formulário permanece oculto. Só lê atributos data-* gerados pelo
// relatório e o texto já renderizado; nunca insere HTML.
(function () {
  'use strict';
  var form = document.getElementById('filtros');
  if (!form) return;
  var status = document.getElementById('filtro-status');
  var cards = Array.prototype.slice.call(document.querySelectorAll('article.ocorrencia'));
  var groups = Array.prototype.slice.call(document.querySelectorAll('section.grupo'));
  var barreiras = Array.prototype.slice.call(document.querySelectorAll('section.barreira-detalhe'));
  var selects = Array.prototype.slice.call(form.querySelectorAll('select[data-filtro]'));
  var busca = form.querySelector('input[data-filtro="busca"]');

  function value(name) {
    for (const select of selects) {
      if (select.getAttribute('data-filtro') === name) return select.value;
    }
    return '';
  }

  function apply() {
    var prioridade = value('prioridade');
    var tipo = value('tipo');
    var pagina = value('pagina');
    var familia = value('familia');
    var criterio = value('criterio');
    var texto = busca ? busca.value.trim().toLowerCase() : '';
    var shown = 0;
    cards.forEach(function (el) {
      var criterios = (el.getAttribute('data-criterios') || '').split(' ');
      var ok =
        (!prioridade || el.getAttribute('data-prioridade') === prioridade) &&
        (!tipo || el.getAttribute('data-tipo') === tipo) &&
        (!familia || el.getAttribute('data-familia') === familia) &&
        (!pagina || el.getAttribute('data-paginas') === pagina) &&
        (!criterio || criterios.indexOf(criterio) !== -1) &&
        (!texto || el.textContent.toLowerCase().indexOf(texto) !== -1);
      el.hidden = !ok;
      if (el.parentElement && el.parentElement.tagName === 'LI') el.parentElement.hidden = !ok;
      if (ok) shown += 1;
    });
    barreiras.forEach(function (b) {
      var visible = b.querySelectorAll('article.ocorrencia:not([hidden])').length;
      var total = b.querySelectorAll('article.ocorrencia').length;
      b.hidden = total > 0 && visible === 0;
    });
    groups.forEach(function (g) {
      var total = g.querySelectorAll('article.ocorrencia').length;
      var visible = g.querySelectorAll('article.ocorrencia:not([hidden])').length;
      var empty = g.querySelector(':scope > .vazio-filtro');
      if (empty) empty.hidden = !(total > 0 && visible === 0);
    });
    if (status) {
      status.textContent = 'Mostrando ' + shown + ' de ' + cards.length + ' ocorrências.';
    }
  }

  function setAll(open) {
    var details = document.querySelectorAll(
      'article.ocorrencia details, section.barreira-detalhe > details',
    );
    Array.prototype.forEach.call(details, function (d) {
      d.open = open;
    });
  }

  // Filtros na URL (Lote 4.1): #detalhes?prioridade=alta&tipo=falha&busca=texto. Ao abrir, o
  // mesmo filtro é recriado; ao mudar, o hash é atualizado sem recarregar a página.
  var FILTROS = ['prioridade', 'tipo', 'pagina', 'familia', 'criterio'];
  var PREFIXO = '#detalhes?';

  function lerHash() {
    var h = location.hash || '';
    if (h.indexOf(PREFIXO) !== 0) return false;
    var params = new URLSearchParams(h.slice(PREFIXO.length));
    selects.forEach(function (select) {
      var nome = select.getAttribute('data-filtro');
      var v = params.get(nome);
      if (!v || FILTROS.indexOf(nome) === -1) return;
      for (const opt of select.options) {
        if (opt.value === v) select.value = v;
      }
    });
    if (busca) busca.value = params.get('busca') || '';
    return true;
  }

  function escreverHash() {
    var params = new URLSearchParams();
    selects.forEach(function (select) {
      var nome = select.getAttribute('data-filtro');
      if (select.value) params.set(nome, select.value);
    });
    if (busca && busca.value.trim()) params.set('busca', busca.value.trim());
    var txt = params.toString();
    history.replaceState(
      null,
      '',
      location.pathname + location.search + (txt ? PREFIXO + txt : '#detalhes'),
    );
  }

  function mudou() {
    apply();
    escreverHash();
  }

  form.hidden = false;
  form.addEventListener('change', mudou);
  if (busca) busca.addEventListener('input', mudou);
  form.addEventListener('reset', function () {
    setTimeout(mudou, 0);
  });
  if (lerHash()) {
    apply();
    var detalhes = document.getElementById('detalhes');
    if (detalhes) detalhes.scrollIntoView();
  }
  form.addEventListener('click', function (e) {
    var alvo = e.target && e.target.closest ? e.target.closest('button[data-acao]') : null;
    if (!alvo) return;
    setAll(alvo.getAttribute('data-acao') === 'expandir');
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
  });
  // Impressão do HTML (M9.2): details fechado não imprime o conteúdo no Chromium,
  // então abre as evidências antes de imprimir e restaura depois.
  var abertosParaImprimir = [];
  window.addEventListener('beforeprint', function () {
    abertosParaImprimir = [];
    document.querySelectorAll('article.ocorrencia details:not([open])').forEach(function (d) {
      d.open = true;
      abertosParaImprimir.push(d);
    });
  });
  window.addEventListener('afterprint', function () {
    abertosParaImprimir.forEach(function (d) {
      d.open = false;
    });
    abertosParaImprimir = [];
  });
})();

// Preparar correção com IA (diálogo opcional). Só concatena textos já montados pela Etapa 1
// (abertura, blocos e orientação) na mesma ordem de montarPrompt; nunca insere HTML. Sem
// JavaScript, o botão continua oculto.
(function () {
  'use strict';
  var botao = document.getElementById('preparar-correcao');
  var dialogo = document.getElementById('dialogo-correcao');
  if (!botao || !dialogo || typeof dialogo.showModal !== 'function') return;
  var previa = document.getElementById('correcao-texto');
  var status = document.getElementById('correcao-status');
  var copiar = document.getElementById('correcao-copiar');
  var checks = Array.prototype.slice.call(
    dialogo.querySelectorAll('input[name="correcao-achado"]'),
  );
  var abertura = document.getElementById('correcao-abertura').textContent;
  var orientacao = document.getElementById('correcao-orientacao').textContent;
  var blocos = {};
  Array.prototype.forEach.call(document.querySelectorAll('pre.correcao-bloco'), function (p) {
    blocos[p.getAttribute('data-bloco')] = p.textContent;
  });

  function escolhidos() {
    return checks.filter(function (c) {
      return c.checked;
    });
  }

  function montar(ids) {
    var partes = [abertura, '## Achados selecionados'];
    ids.forEach(function (id) {
      partes.push(blocos[id]);
    });
    partes.push(orientacao);
    return partes.join('\n\n') + '\n';
  }

  function atualizar() {
    var marcados = escolhidos();
    if (marcados.length === 0) {
      previa.value = '';
      copiar.disabled = true;
      status.textContent = 'Selecione ao menos um achado para gerar as instruções.';
      return;
    }
    // Mesma ordem do relatório: a lista de caixas já segue a ordem de montarPrompt.
    var texto = montar(
      marcados.map(function (c) {
        return c.value;
      }),
    );
    previa.value = texto;
    copiar.disabled = false;
    status.textContent =
      marcados.length +
      (marcados.length === 1 ? ' achado selecionado' : ' achados selecionados') +
      '. Instruções com ' +
      texto.length +
      ' caracteres.';
  }

  function falhaDeCopia() {
    status.textContent =
      'Não foi possível copiar automaticamente. Selecione o texto em "Instruções para o agente" e use Ctrl+C ou Cmd+C.';
    previa.focus();
    previa.select();
  }

  botao.hidden = false;
  botao.addEventListener('click', function () {
    dialogo.showModal();
    atualizar();
    // O foco inicial deve ir ao primeiro achado: sem isso, o navegador pode focar o corpo rolável.
    if (checks[0]) checks[0].focus();
  });
  checks.forEach(function (c) {
    c.addEventListener('change', atualizar);
  });
  dialogo.addEventListener('click', function (e) {
    var alvo = e.target && e.target.closest ? e.target.closest('[data-correcao]') : null;
    if (!alvo) return;
    var marcar = alvo.getAttribute('data-correcao') === 'todos';
    checks.forEach(function (c) {
      c.checked = marcar;
    });
    atualizar();
  });
  document.getElementById('correcao-cancelar').addEventListener('click', function () {
    dialogo.close();
  });
  copiar.addEventListener('click', function () {
    var texto = previa.value;
    if (!texto) return;
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      falhaDeCopia();
      return;
    }
    navigator.clipboard.writeText(texto).then(function () {
      status.textContent = 'Instruções copiadas (' + texto.length + ' caracteres).';
    }, falhaDeCopia);
  });
  // Elemento focado dentro do corpo rolável é trazido para a área visível (o foco nativo, neste
  // caso, não rolava o corpo até o campo da prévia). O rodapé não rola: não precisa disso.
  var corpo = dialogo.querySelector('.correcao-conteudo');
  dialogo.addEventListener('focusin', function (e) {
    if (corpo && e.target && corpo.contains(e.target)) {
      // Rolagem calculada pelo retângulo: o alinhamento nativo deixava a base do campo de fora.
      var area = corpo.getBoundingClientRect();
      var alvoRect = e.target.getBoundingClientRect();
      var folga = 16;
      if (alvoRect.bottom > area.bottom - folga) {
        corpo.scrollTop += alvoRect.bottom - (area.bottom - folga);
      } else if (alvoRect.top < area.top + folga) {
        corpo.scrollTop -= area.top + folga - alvoRect.top;
      }
    }
  });
  // Tab e Shift+Tab ficam dentro do diálogo: no fim ou no início da lista, o foco dá a volta.
  dialogo.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    var foco = Array.prototype.slice.call(
      dialogo.querySelectorAll(
        'input:not([disabled]), button:not([disabled]), textarea:not([disabled])',
      ),
    );
    if (foco.length === 0) return;
    var primeiro = foco[0];
    var ultimo = foco[foco.length - 1];
    var atual = document.activeElement;
    if (!dialogo.contains(atual) || atual === dialogo) {
      e.preventDefault();
      (e.shiftKey ? ultimo : primeiro).focus();
    } else if (!e.shiftKey && atual === ultimo) {
      e.preventDefault();
      primeiro.focus();
    } else if (e.shiftKey && atual === primeiro) {
      e.preventDefault();
      ultimo.focus();
    }
  });
  // Ao fechar (Cancelar, Esc ou fechamento do próprio diálogo), o foco volta ao botão de origem.
  dialogo.addEventListener('close', function () {
    botao.focus();
  });
})();
