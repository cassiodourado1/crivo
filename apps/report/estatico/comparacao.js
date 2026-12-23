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

  // Preparar correção com IA: só habilita com o par escolhido explicitamente e um item válido.
  // As mensagens e a ordem de montagem seguem lib/comparacao/correcao.ts (validarSelecaoPar e
  // montarInstrucoes); a regra é a mesma nos dois lados.
  var secao = document.getElementById('correcao');
  if (secao) {
    var copiar = document.getElementById('correcao-copiar');
    var texto = document.getElementById('correcao-texto');
    var estado = document.getElementById('correcao-estado');
    var baseId = secao.getAttribute('data-base-id');
    var atualId = secao.getAttribute('data-atual-id');
    var abertura = document.getElementById('correcao-abertura').textContent;
    var orientacao = document.getElementById('correcao-orientacao').textContent;

    function marcado(nome) {
      var campo = secao.querySelector('input[name="' + nome + '"]:checked');
      return campo ? campo.value : null;
    }

    function atualizarCorrecao() {
      var anterior = marcado('par-referencia');
      var posterior = marcado('par-corrigida');
      var itens = Array.prototype.map.call(
        secao.querySelectorAll('input[name="correcao-item"]:checked'),
        function (campo) {
          return campo.value;
        },
      );
      var motivo = null;
      if (anterior === null || posterior === null) {
        motivo =
          'Escolha a execução de referência e a execução corrigida antes de preparar as instruções.';
      } else if (anterior !== baseId) {
        motivo = 'A execução de referência precisa ser a anterior deste comparativo.';
      } else if (posterior !== atualId) {
        motivo = 'A execução corrigida precisa ser a posterior deste comparativo.';
      } else if (itens.length === 0) {
        motivo = 'Selecione ao menos um item novo ou persistente.';
      }
      if (motivo !== null) {
        copiar.disabled = true;
        texto.value = '';
        estado.textContent = motivo;
        return;
      }
      var partes = [abertura, ''];
      itens.forEach(function (id) {
        var bloco = secao.querySelector('pre[data-bloco="' + id + '"]');
        partes.push(bloco ? bloco.textContent : '', '');
      });
      partes.push(orientacao, '');
      texto.value = partes.join('\n');
      copiar.disabled = false;
      estado.textContent = 'Instruções prontas com ' + itens.length + ' item(ns) do par escolhido.';
    }

    secao.addEventListener('change', atualizarCorrecao);
    copiar.addEventListener('click', function () {
      texto.select();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto.value).then(
          function () {
            estado.textContent = 'Instruções copiadas.';
          },
          function () {
            estado.textContent =
              'Não foi possível copiar. O texto está selecionado para cópia manual.';
          },
        );
      } else {
        estado.textContent = 'O texto está selecionado para cópia manual.';
      }
    });
    atualizarCorrecao();
  }

  aplicar();
})();
