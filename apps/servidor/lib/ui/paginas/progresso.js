// Tela de andamento da análise: atualiza números, etapa e tempo sem recarregar a página. Os
// valores vêm de GET /auditorias/:id/progresso.json (só o dono). Quando um número sobe, ele cresce
// do valor anterior até o atual. Ao terminar (ou mudar de estado), a página recarrega uma vez para
// mostrar o resultado. Sem JavaScript, a página continua com o fallback de recarga em <noscript>.
(() => {
  const INTERVALO_MS = 5000;
  // Sondagem com prazo menor que o intervalo: fetch pendurado não mata o
  // acompanhamento em silêncio (caso 03); a próxima sondagem é reagendada.
  const SONDAGEM_TIMEOUT_MS = 4000;
  const FALHAS_PARA_AVISO = 3;
  const ATIVIDADE_VELHA_MS = 60000;
  const DURACAO_MS = 700;
  const EM_ANDAMENTO = new Set(['fila', 'executando']);
  const ETAPAS = [
    'Pedido recebido',
    'Lendo as páginas do site',
    'Verificando a acessibilidade',
    'Finalizando o relatório',
  ];
  // Classes espelhadas de classeLinha/classeMarca em detalhe.ts.
  const CLASSE_LINHA = {
    feito: 'border-borda',
    atual: 'border-primaria',
    pendente: 'border-borda',
  };
  const CLASSE_MARCA = {
    feito: 'border-ok bg-ok text-white',
    atual: 'border-primaria bg-superficie text-primaria',
    pendente: 'border-borda bg-superficie text-suave',
  };
  const doc = globalThis.document;
  const reduzir = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const chave = (nome) => `crivo:contador:${globalThis.location.pathname}:${nome}`;

  const lerGuardado = (nome) => {
    try {
      const v = globalThis.sessionStorage.getItem(chave(nome));
      return v === null ? null : Number(v);
    } catch {
      return null;
    }
  };

  const gravar = (nome, valor) => {
    try {
      globalThis.sessionStorage.setItem(chave(nome), String(valor));
    } catch {
      // armazenamento indisponível: segue sem memória
    }
  };

  const animar = (el, de, para) => {
    if (reduzir || de === para) {
      el.textContent = String(para);
      return;
    }
    const inicio = globalThis.performance.now();
    const passo = (agora) => {
      const t = Math.min(1, (agora - inicio) / DURACAO_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(de + (para - de) * eased));
      if (t < 1) globalThis.setTimeout(() => passo(globalThis.performance.now()), 16);
    };
    passo(inicio);
  };

  const aplicar = (nome, valor) => {
    const el = doc.querySelector(`[data-contador="${nome}"]`);
    if (!el || !Number.isFinite(valor)) return;
    const atual = Number(el.textContent);
    if (Number.isFinite(atual) && valor > atual) animar(el, atual, valor);
    else el.textContent = String(valor);
    gravar(nome, valor);
  };

  const iniciarContadores = () => {
    for (const el of doc.querySelectorAll('[data-contador]')) {
      const nome = el.getAttribute('data-contador');
      const atual = Number(el.textContent);
      if (!Number.isFinite(atual)) continue;
      const anterior = lerGuardado(nome);
      gravar(nome, atual);
      if (!reduzir && anterior !== null && Number.isFinite(anterior) && anterior < atual) {
        animar(el, anterior, atual);
      }
    }
  };

  // Mesmas regras de etapasDoAndamento() em detalhe.ts. Manter as duas iguais.
  const estadosDoAndamento = (status, p) => {
    const fila = status === 'fila';
    const carregando = p !== null && p.navegacoes > 0;
    const verificando = p !== null && p.verificacoes > 0;
    const finalizando =
      !fila &&
      p !== null &&
      (p.fase === 'finalizacao' ||
        p.fase === 'desempenho' ||
        p.fase === 'diagnostico' ||
        p.fase === 'relatorio');
    const estados = finalizando
      ? ['feito', 'feito', 'feito', 'atual']
      : [
          'feito',
          fila ? 'pendente' : verificando ? 'feito' : 'atual',
          fila || !carregando ? 'pendente' : verificando ? 'atual' : 'pendente',
          'pendente',
        ];
    const idx = estados.indexOf('atual');
    const atual = idx >= 0 ? idx + 1 : estados.filter((e) => e === 'feito').length;
    return { atual, estados };
  };

  const aplicarEtapas = (status, p) => {
    const { atual, estados } = estadosDoAndamento(status, p);
    const resumo = doc.querySelector('[data-etapa-resumo]');
    if (resumo)
      resumo.textContent = `Etapa ${atual} de ${ETAPAS.length}: ${ETAPAS[atual - 1] ?? ''}`;
    doc.querySelectorAll('[data-etapa]').forEach((li) => {
      const e = estados[Number(li.getAttribute('data-etapa'))] ?? 'pendente';
      li.className = `flex items-start gap-3 border-t-2 pt-3 ${CLASSE_LINHA[e]}`;
      if (e === 'atual') li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
      const marca = li.querySelector('[data-marca]');
      if (marca) {
        marca.className = `grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-extrabold ${CLASSE_MARCA[e]}`;
        marca.textContent = e === 'feito' ? '✓' : e === 'atual' ? '•' : '';
      }
      const rotulo = li.querySelector('[data-rotulo]');
      if (rotulo) rotulo.className = `font-bold ${e === 'pendente' ? 'text-suave' : 'text-tinta'}`;
    });
  };

  // "há 12 s" / "há 3 min" desde o último registro.
  const tempoDesde = (iso) => {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return 'há pouco';
    const segundos = Math.max(0, Math.round((globalThis.Date.now() - t) / 1000));
    if (segundos < 60) return `há ${segundos} s`;
    return `há ${Math.round(segundos / 60)} min`;
  };

  // Perda de acompanhamento não é estado terminal: só o servidor confirma
  // concluída/falhou. O aviso diz isso e o polling continua tentando.
  let falhasSeguidas = 0;
  const avisarAcompanhamento = (texto) => {
    const el = doc.querySelector('[data-acompanhamento]');
    if (!el) return;
    if (texto) {
      el.textContent = texto;
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  };

  const atualizarTempo = () => {
    const el = doc.querySelector('[data-campo="atualizado"]');
    const iso = el?.getAttribute('data-iso');
    if (el && iso) el.textContent = tempoDesde(iso);
    if (falhasSeguidas >= FALHAS_PARA_AVISO) return;
    const t = iso ? Date.parse(iso) : NaN;
    if (Number.isFinite(t) && globalThis.Date.now() - t > ATIVIDADE_VELHA_MS) {
      avisarAcompanhamento(
        'Sem atividade registrada há mais de um minuto. Isso não confirma o fim da análise: se ela passar do prazo máximo, o servidor a encerra como falha e esta página mostra o resultado.',
      );
    } else {
      avisarAcompanhamento('');
    }
  };

  const atualizar = (dados) => {
    const p = dados.progresso ?? null;
    if (p) {
      aplicar('navegacoes', p.navegacoes);
      aplicar('verificacoes', p.verificacoes);
      const el = doc.querySelector('[data-campo="atualizado"]');
      if (el && typeof p.atualizado === 'string') el.setAttribute('data-iso', p.atualizado);
      const faseEl = doc.querySelector('[data-campo="fase"]');
      if (faseEl && typeof p.fase === 'string') faseEl.textContent = p.fase;
      atualizarTempo();
    }
    aplicarEtapas(dados.status, p);
  };

  const agendar = (url, estadoInicial) =>
    globalThis.setTimeout(() => sondar(url, estadoInicial), INTERVALO_MS);

  const sondar = (url, estadoInicial) => {
    const controle =
      typeof globalThis.AbortController === 'function' ? new globalThis.AbortController() : null;
    const prazo = controle
      ? globalThis.setTimeout(() => controle.abort(), SONDAGEM_TIMEOUT_MS)
      : null;
    const falhou = () => {
      falhasSeguidas += 1;
      if (falhasSeguidas >= FALHAS_PARA_AVISO) {
        avisarAcompanhamento(
          'Perdemos contato com o acompanhamento desta página. A análise pode continuar no servidor; isto não é o resultado final. Continuamos tentando e a página se atualiza quando o contato voltar.',
        );
      }
      return agendar(url, estadoInicial);
    };
    globalThis
      .fetch(url, {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        ...(controle ? { signal: controle.signal } : {}),
      })
      .then((r) => (r.ok ? r.json() : null))
      .then((dados) => {
        if (prazo) globalThis.clearTimeout(prazo);
        if (!dados) return falhou();
        falhasSeguidas = 0;
        if (!EM_ANDAMENTO.has(dados.status) || dados.status !== estadoInicial) {
          // Terminou (ou mudou de estado): recarrega uma vez para mostrar o resultado.
          return globalThis.location.reload();
        }
        atualizar(dados);
        return agendar(url, estadoInicial);
      })
      .catch(() => {
        if (prazo) globalThis.clearTimeout(prazo);
        return falhou();
      });
  };

  const iniciar = () => {
    iniciarContadores();
    globalThis.setInterval(atualizarTempo, 1000);
    const barra = doc.querySelector('[data-progresso-url]');
    if (!barra) return;
    agendar(barra.getAttribute('data-progresso-url'), barra.getAttribute('data-status'));
  };

  if (doc.readyState === 'loading')
    doc.addEventListener('DOMContentLoaded', iniciar, { once: true });
  else iniciar();
})();
