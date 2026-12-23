// Filtros do comparativo (M10.3). Progressivo: sem JavaScript a página mostra todos os itens.
// Só altera o atributo hidden das linhas e o texto do status; não lê nem escreve dados do site.
(function () {
  'use strict';
  var tabela = document.getElementById('tabela-itens');
  var resultado = document.getElementById('filtro-resultado');
  var limpar = document.getElementById('filtro-limpar');
  if (!tabela || !resultado || !limpar) return;
  var linhas = Array.prototype.slice.call(tabela.querySelectorAll('tbody tr[data-status]'));
  var detalhes = {};
  Array.prototype.forEach.call(tabela.querySelectorAll('tbody tr[data-detalhe-de]'), function (tr) {
    detalhes[tr.getAttribute('data-detalhe-de')] = tr;
  });

  function valor(nome) {
    var campo = document.getElementById('filtro-' + nome);
    return campo ? campo.value : '';
  }

  function aplicar() {
    var status = valor('status');
    var pagina = valor('pagina');
    var regra = valor('regra');
    var gravidade = valor('gravidade');
    var presenca = valor('presenca');
    var visiveis = 0;
    linhas.forEach(function (tr) {
      var gravidades = (tr.getAttribute('data-gravidade') || '').split('|');
      var ok =
        (!status || tr.getAttribute('data-status') === status) &&
        (!pagina || tr.getAttribute('data-pagina') === pagina) &&
        (!regra || tr.getAttribute('data-regra') === regra) &&
        (!gravidade || gravidades.indexOf(gravidade) !== -1) &&
        (!presenca || tr.getAttribute('data-presenca') === presenca);
      tr.hidden = !ok;
      var detalhe = detalhes[tr.id];
      if (detalhe) detalhe.hidden = !ok;
      if (ok) visiveis += 1;
    });
    resultado.textContent =
      'Mostrando ' +
      visiveis +
      ' de ' +
      linhas.length +
      ' itens.' +
      (visiveis === 0 ? ' Nenhum item corresponde aos filtros escolhidos.' : '');
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-filtro]'), function (campo) {
    campo.addEventListener('change', aplicar);
  });
  limpar.addEventListener('click', function () {
    Array.prototype.forEach.call(document.querySelectorAll('[data-filtro]'), function (campo) {
      campo.value = '';
    });
    aplicar();
  });
  aplicar();
})();
