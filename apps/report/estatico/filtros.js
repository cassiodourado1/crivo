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
})();
