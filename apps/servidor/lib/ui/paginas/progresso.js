// Atualiza o andamento em segundo plano para a animação não ser interrompida por recargas.
// O servidor retorna apenas contagens e estado; o HTML do site auditado nunca é executado aqui.
(() => {
  const DURACAO_MS = 700;
  const INTERVALO_MS = 5000;
  const estadosAtivos = new Set(['fila', 'executando']);
  const reduzir = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const doc = globalThis.document;
  const root = doc.querySelector('[data-progresso-url]');
  if (!root) return;

  const chave = (nome) => `crivo:contador:${globalThis.location.pathname}:${nome}`;

  const ler = (nome) => {
    try {
      const v = globalThis.sessionStorage.getItem(chave(nome));
      return v === null ? null : Number(v);
    } catch {
      return null; // armazenamento bloqueado: segue sem animação de transição
    }
  };

  const gravar = (nome, valor) => {
    try {
      globalThis.sessionStorage.setItem(chave(nome), String(valor));
    } catch {
      // sem armazenamento: a atualização dos dados continua normalmente
    }
  };

  const animar = (el, de, para) => {
    const inicio = globalThis.performance.now();
    const passo = (agora) => {
      const t = Math.min(1, (agora - inicio) / DURACAO_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(de + (para - de) * eased));
      if (t < 1) globalThis.requestAnimationFrame(passo);
    };
    globalThis.requestAnimationFrame(passo);
  };

  const atualizarContador = (el, nome, valor) => {
    const atual = Number(el.textContent);
    gravar(nome, valor);
    if (!Number.isFinite(atual) || reduzir || atual >= valor) {
      el.textContent = String(valor);
      return;
    }
    animar(el, atual, valor);
  };

  const iniciarContadores = () => {
    for (const el of doc.querySelectorAll('[data-contador]')) {
      const nome = el.getAttribute('data-contador');
      const atual = Number(el.textContent);
      if (!Number.isFinite(atual)) continue;
      const anterior = ler(nome);
      gravar(nome, atual);
      if (!reduzir && anterior !== null && Number.isFinite(anterior) && anterior < atual) {
        animar(el, anterior, atual);
      }
    }
  };

  const criarMetricas = (progresso) => {
    const alvo = doc.querySelector('.andamento-dados');
    if (!alvo) return;

    const dl = doc.createElement('dl');
    dl.className = 'andamento-metricas mt-5 grid gap-3 sm:grid-cols-3';
    const itens = [
      { rotulo: 'Páginas carregadas', nome: 'navegacoes', valor: progresso.navegacoes },
      { rotulo: 'Verificações executadas', nome: 'verificacoes', valor: progresso.verificacoes },
      {
        rotulo: 'Última atualização (UTC)',
        nome: 'atualizado',
        valor: progresso.atualizado.slice(11, 19).replace('T', ''),
      },
    ];

    for (const item of itens) {
      const card = doc.createElement('div');
      card.className = 'rounded-md border border-borda bg-fundo px-4 py-3';
      const dt = doc.createElement('dt');
      dt.className = 'text-sm text-suave';
      dt.textContent = item.rotulo;
      const dd = doc.createElement('dd');
      dd.className = 'mt-1 text-2xl font-bold tabular-nums';
      if (item.nome !== 'atualizado') dd.dataset.contador = item.nome;
      else dd.dataset.campo = item.nome;
      dd.textContent = String(item.valor);
      card.append(dt, dd);
      dl.append(card);
    }
    alvo.replaceChildren(dl);
    iniciarContadores();
  };

  const aplicarProgresso = (progresso) => {
    if (!progresso) return;
    const dados = [progresso.navegacoes, progresso.verificacoes];
    if (!dados.every((valor) => Number.isSafeInteger(valor) && valor >= 0)) return;
    if (typeof progresso.atualizado !== 'string') return;

    const existentes = new Map(
      [...doc.querySelectorAll('[data-contador]')].map((el) => [el.dataset.contador, el]),
    );
    if (existentes.size === 0) criarMetricas(progresso);
    else {
      const navegacoes = existentes.get('navegacoes');
      const verificacoes = existentes.get('verificacoes');
      if (navegacoes) atualizarContador(navegacoes, 'navegacoes', progresso.navegacoes);
      if (verificacoes) atualizarContador(verificacoes, 'verificacoes', progresso.verificacoes);
      const atualizado = doc.querySelector('[data-campo="atualizado"]');
      if (atualizado) atualizado.textContent = progresso.atualizado.slice(11, 19).replace('T', '');
    }
    const vazio = doc.querySelector('[data-sem-progresso]');
    if (vazio) vazio.remove();
  };

  const atualizarEstado = (estado) => {
    if (estado !== 'fila' && estado !== 'executando') return false;
    const anterior = root.dataset.status;
    root.dataset.status = estado;
    const barra = root.querySelector('.progresso-barra');
    if (barra) barra.dataset.status = estado;
    const loader = root.querySelector('.andamento-loader');
    if (loader) loader.classList.toggle('em-fila', estado === 'fila');

    if (anterior !== estado) {
      const rotuloSituacao = doc.querySelector('[data-status-auditoria] > span');
      const situacao = rotuloSituacao?.querySelector('span[aria-hidden="true"]');
      if (situacao) situacao.textContent = estado === 'fila' ? '◷' : '◐';
      const textoSituacao = rotuloSituacao
        ? [...rotuloSituacao.childNodes].find((node) => node.nodeType === globalThis.Node.TEXT_NODE)
        : null;
      if (textoSituacao) textoSituacao.nodeValue = estado === 'fila' ? ' Na fila' : ' Executando';
      const titulo = root.querySelector('.andamento-cabecalho h2');
      const descricao = root.querySelector('[data-andamento-descricao]');
      const rotulo = root.querySelector('[data-andamento-status]');
      if (titulo)
        titulo.textContent =
          estado === 'fila' ? 'Aguardando início da sua análise' : 'Sua análise está em andamento';
      if (descricao)
        descricao.textContent =
          estado === 'fila'
            ? 'Recebemos o pedido. A análise começa assim que o Crivo liberar a próxima execução.'
            : 'O Crivo está carregando páginas e executando verificações. Os números abaixo mostram atividade, não uma porcentagem nem previsão de término.';
      if (rotulo)
        rotulo.textContent =
          estado === 'fila' ? 'Na fila, aguardando a próxima execução.' : 'Em execução agora.';
      if (barra) {
        barra.setAttribute(
          'aria-label',
          estado === 'fila' ? 'Análise na fila' : 'Análise em andamento',
        );
        barra.setAttribute(
          'aria-valuetext',
          estado === 'fila'
            ? 'Na fila, aguardando início'
            : 'Em execução, sem percentual: a duração depende do site',
        );
      }
    }
    return true;
  };

  const consultar = async () => {
    if (doc.visibilityState === 'hidden') return;
    const resposta = await fetch(root.dataset.progressoUrl, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    if (!resposta.ok) throw new Error('Falha ao consultar andamento');
    const estado = await resposta.json();
    if (!estado || typeof estado.status !== 'string') throw new Error('Resposta inválida');
    if (!estadosAtivos.has(estado.status)) {
      globalThis.location.reload();
      return false;
    }
    atualizarEstado(estado.status);
    aplicarProgresso(estado.progresso);
    if (estado.parcialDisponivel === true && !doc.querySelector('[data-resultados-parciais]')) {
      const cartao = doc.createElement('div');
      cartao.className = 'mt-5 rounded-md border border-borda p-4';
      const titulo = doc.createElement('p');
      titulo.className = 'font-bold';
      titulo.textContent = 'Primeiros resultados disponíveis: acessibilidade';
      const descricao = doc.createElement('p');
      descricao.className = 'mt-1 text-sm text-suave';
      descricao.textContent =
        'Este relatório é parcial e contém verificações automáticas. Os módulos opcionais continuam em execução; alguns pontos ainda precisam de revisão humana.';
      const link = doc.createElement('a');
      link.href = root.dataset.parcialUrl;
      link.className = 'font-semibold text-primaria underline underline-offset-4';
      link.textContent = 'Ver resultado parcial';
      cartao.dataset.resultadosParciais = '';
      cartao.append(titulo, descricao, link);
      root.after(cartao);
    }
    return true;
  };

  iniciarContadores();
  let timer;
  let consultando = false;
  const agendar = () => {
    globalThis.clearTimeout(timer);
    timer = globalThis.setTimeout(poll, INTERVALO_MS);
  };
  const poll = async () => {
    if (consultando || doc.visibilityState === 'hidden') return agendar();
    consultando = true;
    try {
      if ((await consultar()) === false) return;
    } catch {
      // Falhas temporárias não apagam o progresso já visível; a próxima consulta tenta de novo.
    } finally {
      consultando = false;
    }
    agendar();
  };

  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') poll();
  });
  agendar();
})();
