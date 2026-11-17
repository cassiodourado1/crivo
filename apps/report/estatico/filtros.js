// Filtros do relatório (M4). Melhoria progressiva: sem JavaScript, todos os problemas ficam
// visíveis e o formulário permanece oculto. Só lê atributos data-* gerados pelo relatório;
// nunca insere HTML.
(function () {
  'use strict';
  var form = document.getElementById('filtros');
  if (!form) return;
  var status = document.getElementById('filtro-status');
  var items = Array.prototype.slice.call(document.querySelectorAll('article.problema'));
  var groups = Array.prototype.slice.call(document.querySelectorAll('section.grupo'));
  var selects = Array.prototype.slice.call(form.querySelectorAll('select[data-filtro]'));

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
    var shown = 0;
    items.forEach(function (el) {
      var paginas = (el.getAttribute('data-paginas') || '').split(' ');
      var ok =
        (!prioridade || el.getAttribute('data-prioridade') === prioridade) &&
        (!tipo || el.getAttribute('data-tipo') === tipo) &&
        (!familia || el.getAttribute('data-familia') === familia) &&
        (!pagina || paginas.indexOf(pagina) !== -1);
      el.hidden = !ok;
      if (ok) shown += 1;
    });
    groups.forEach(function (g) {
      var total = g.querySelectorAll('article.problema').length;
      var visible = g.querySelectorAll('article.problema:not([hidden])').length;
      var empty = g.querySelector('.vazio-filtro');
      if (empty) empty.hidden = !(total > 0 && visible === 0);
    });
    if (status) {
      status.textContent = 'Mostrando ' + shown + ' de ' + items.length + ' problemas.';
    }
  }

  form.hidden = false;
  form.addEventListener('change', apply);
  form.addEventListener('reset', function () {
    setTimeout(apply, 0);
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
  });
})();
