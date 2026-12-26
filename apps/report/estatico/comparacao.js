// Evidências, resumo para copiar, filtros e correção do comparativo (M10.3, M11.3). Progressivo: sem JavaScript, a página
// mostra todos os itens e os links de evidência continuam levando ao fragmento. Este script só altera
// o atributo open dos detalhes, o atributo hidden das linhas, o foco e o texto de regiões de status.
// Não lê nem escreve dados do site.
(function () {
  'use strict';

  /** Escreve o texto só quando muda: a região de status não repete o que já foi anunciado. */
  function anunciar(elemento, mensagem) {
    if (elemento.textContent !== mensagem) elemento.textContent = mensagem;
  }

  /** Destino de evidência: a seção de um lado de um item (ex.: c3-atual), com título focalizável. */
  function ehDestinoDeLado(id) {
    return /-(base|atual)$/.test(id);
  }

  // Preenchido na seção de filtros abaixo: limpa os filtros só quando o destino está oculto por
  // eles (ex.: voltar pelo histórico para uma evidência fora do filtro atual).
  var recuperarDestinoFiltrado = null;

  /**
   * Abre o detalhe que contém o lado escolhido e leva o foco ao título dele. Vale também quando o
   * lado não tem evidência: a seção existe e explica o motivo.
   */
  function revelarLado(id) {
    if (!ehDestinoDeLado(id)) return;
    var secao = document.getElementById(id);
    var titulo = document.getElementById(id + '-titulo');
    if (!secao || !titulo) return;
    if (recuperarDestinoFiltrado) recuperarDestinoFiltrado(secao);
    var detalhe = secao.closest('details');
    if (detalhe && !detalhe.open) detalhe.open = true;
    titulo.focus();
  }

  // A navegação por fragmento é nativa e roda depois do clique (e depois do carregamento, na entrada por
  // endereço). Ela abre o detalhe e tira o foco de um destino que não é focalizável. Por isso o foco vai
  // ao título num setTimeout, depois dessa navegação. O fragmento continua o destino (histórico e links).
  function aposNavegacao(id) {
    setTimeout(function () {
      revelarLado(id);
    }, 0);
  }

  // Só a ativação normal move o foco. Clique com modificador (nova aba ou janela) ou com botão que não
  // é o principal deixa a página de origem como está: sem abrir detalhe nem levar o foco.
  document.addEventListener('click', function (evento) {
    if (
      evento.button !== 0 ||
      evento.altKey ||
      evento.ctrlKey ||
      evento.metaKey ||
      evento.shiftKey
    ) {
      return;
    }
    var origem = evento.target;
    var link = origem && origem.closest ? origem.closest('a[data-evidencia]') : null;
    if (link) aposNavegacao((link.getAttribute('href') || '').slice(1));
  });

  // Entrada por endereço com fragmento (ex.: #c3-atual), no carregamento ou com o documento já aberto
  // (hashchange, inclusive voltar e avançar). Fragmentos que não são lado são ignorados em revelarLado.
  function aoFragmento() {
    var fragmento;
    try {
      fragmento = decodeURIComponent(location.hash.slice(1));
    } catch {
      return; // fragmento malformado: a página segue no topo, como sem script
    }
    if (fragmento) aposNavegacao(fragmento);
  }
  window.addEventListener('hashchange', aoFragmento);
  if (document.readyState === 'complete') aoFragmento();
  else window.addEventListener('load', aoFragmento);

  // Resumo para copiar da visão executiva: o texto já vem pronto no campo somente leitura. O botão
  // nasce oculto no HTML e só aparece depois que o manipulador abaixo é registrado: sem JavaScript
  // não fica um controle inoperante na página nem na ordem de tabulação, e o texto continua
  // selecionável para cópia manual. Se o clipboard falhar ou não existir, o foco e a seleção vão
  // ao texto para cópia manual. Fica antes da guarda dos filtros: o resumo existe sem a tabela.
  var resumoCopiar = document.getElementById('resumo-copiar');
  var resumoTexto = document.getElementById('resumo-texto');
  var resumoEstado = document.getElementById('resumo-estado');
  if (resumoCopiar && resumoTexto && resumoEstado) {
    var selecionarResumo = function (mensagem) {
      resumoTexto.focus();
      resumoTexto.select();
      anunciar(resumoEstado, mensagem);
    };
    resumoCopiar.addEventListener('click', function () {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        var escrita;
        try {
          escrita = navigator.clipboard.writeText(resumoTexto.value);
        } catch {
          selecionarResumo('Não foi possível copiar. O texto está selecionado para cópia manual.');
          return;
        }
        escrita.then(
          function () {
            anunciar(resumoEstado, 'Resumo copiado.');
            // Sucesso: o foco permanece no botão, a não ser que a pessoa já tenha saído dele.
            var ativo = document.activeElement;
            if (!ativo || ativo === document.body || ativo === resumoCopiar) resumoCopiar.focus();
          },
          function () {
            selecionarResumo(
              'Não foi possível copiar. O texto está selecionado para cópia manual.',
            );
          },
        );
      } else {
        selecionarResumo('O texto está selecionado para cópia manual.');
      }
    });
    resumoCopiar.hidden = false;
  }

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

  // Filtros: só ocultam as linhas da visão técnica. Foco e valores dos controles não mudam aqui.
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
      // Resumo e detalhe saem juntos; a escrita só acontece quando o estado muda.
      if (tr.hidden !== !ok) tr.hidden = !ok;
      var detalhe = detalhes[tr.id];
      if (detalhe && detalhe.hidden !== !ok) detalhe.hidden = !ok;
      if (ok) visiveis += 1;
    });
    anunciar(
      resultado,
      'Mostrando ' +
        visiveis +
        ' de ' +
        linhas.length +
        ' itens.' +
        (visiveis === 0 ? ' Nenhum item corresponde aos filtros escolhidos.' : ''),
    );
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-filtro]'), function (campo) {
    campo.addEventListener('change', aplicar);
  });
  function limparFiltros() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-filtro]'), function (campo) {
      campo.value = '';
    });
    aplicar();
  }
  limpar.addEventListener('click', limparFiltros);

  // Navegação (clique, fragmento, voltar/avançar) para evidência oculta pelos filtros: sem isto o
  // fragmento muda, mas o destino continua invisível e sem foco. Limpa os filtros, reaplica e
  // anuncia a limpeza junto da contagem. Destino já visível preserva os filtros como estão.
  recuperarDestinoFiltrado = function (secaoDestino) {
    var linhaDetalhe = secaoDestino.closest('tr[data-detalhe-de]');
    if (!linhaDetalhe || !linhaDetalhe.hidden) return;
    limparFiltros();
    anunciar(
      resultado,
      'Filtros limpos para mostrar a evidência escolhida. ' + resultado.textContent,
    );
  };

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
        motivo = 'Selecione ao menos um item elegível para correção.';
      }
      if (motivo !== null) {
        copiar.disabled = true;
        texto.value = '';
        anunciar(estado, motivo);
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
      anunciar(estado, 'Instruções prontas com ' + itens.length + ' item(ns) do par escolhido.');
    }

    // Fallback manual: o foco e a seleção vão ao texto, que é o que a pessoa precisa copiar.
    function selecionarParaCopia(mensagem) {
      texto.focus();
      texto.select();
      anunciar(estado, mensagem);
    }

    secao.addEventListener('change', atualizarCorrecao);
    copiar.addEventListener('click', function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto.value).then(
          function () {
            anunciar(estado, 'Instruções copiadas.');
            // Sucesso: o foco permanece no botão, a não ser que a pessoa já tenha saído dele.
            var ativo = document.activeElement;
            if (!ativo || ativo === document.body || ativo === copiar) copiar.focus();
          },
          function () {
            selecionarParaCopia(
              'Não foi possível copiar. O texto está selecionado para cópia manual.',
            );
          },
        );
      } else {
        selecionarParaCopia('O texto está selecionado para cópia manual.');
      }
    });
    atualizarCorrecao();
  }

  aplicar();
})();
