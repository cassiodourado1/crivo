(() => {
  const iniciar = () => {
    const doc = globalThis.document;
    const form = doc.querySelector('[data-wizard]');
    if (!form || form.dataset.wizardReady === 'true') return;
    form.dataset.wizardReady = 'true';
    // Com JavaScript, a validação passa pela caixa de erros da página; sem JS, vale a nativa.
    form.noValidate = true;

    const panels = [...form.querySelectorAll('[data-wizard-panel]')];
    const nav = form.querySelector('[data-wizard-nav]');
    const controls = form.querySelector('[data-wizard-controls]');
    const progress = form.querySelector('[data-wizard-progress]');
    const indicators = [...form.querySelectorAll('[data-wizard-indicator]')];
    const summary = form.querySelector('[data-wizard-summary]');
    // Compatível com HTML já servido antes de o atributo data-area-description existir.
    const areaDescription =
      form.querySelector('[data-area-description]') || form.querySelector('#ajuda-area-gratuita');
    const url = form.querySelector('#url');
    const areaGratuita = form.querySelector('#areaGratuita');
    const next = form.querySelector('[data-wizard-next]');
    const back = controls.querySelector('[data-wizard-back]');
    const submit = form.querySelector('[data-wizard-submit]');
    const reducedMotion = globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let step = 0;

    if (
      !panels.length ||
      !nav ||
      !controls ||
      !progress ||
      !summary ||
      !url ||
      !next ||
      !back ||
      !submit ||
      !areaGratuita
    )
      return;

    if (areaDescription) {
      areaDescription.setAttribute('aria-live', 'polite');
      areaDescription.setAttribute('aria-atomic', 'true');
    }

    // Sem animações por padrão; só o foco/rolagem suave é permitido quando não reduzido.
    nav.hidden = false;
    controls.hidden = false;
    panels.forEach((panel, index) => {
      panel.hidden = index !== step;
    });

    const atualizarResumo = () => {
      const opcaoSelecionada = areaGratuita.selectedOptions[0];
      const nome = areaGratuita.value ? opcaoSelecionada?.textContent?.trim() : '';
      const descricoes = {
        '': 'Nenhuma área extra: a análise verifica acessibilidade, que já está incluída.',
        seguranca: 'Exemplos: HTTPS, cabeçalhos de segurança e configurações de cookies.',
        privacidade: 'Observa cookies e ferramentas de rastreamento antes de qualquer interação.',
        email:
          'E-mail e domínio ainda não estão disponíveis nesta análise porque o serviço não faz consultas DNS.',
        seo: 'Exemplos: títulos, indexação e sitemap, que ajudam mecanismos de busca a entender o site.',
        tracking: 'Procura ferramentas de medição, como Google Analytics e pixels de anúncio.',
        ecommerce: 'Observa sinais da jornada de compra, como preço, busca, frete e pagamento.',
        desempenho: 'Mede velocidade e carregamento da página em um teste de laboratório.',
        educacao:
          'Verifica pontos úteis em páginas de instituições de ensino, como formulários e documentos.',
        emag: 'Aplica referências eMAG para páginas de órgãos públicos federais.',
      };
      if (areaDescription)
        areaDescription.textContent = descricoes[areaGratuita.value] ?? descricoes[''];
      const vazio = summary.querySelector('[data-summary-empty]');
      summary.querySelectorAll('[data-summary-generated]').forEach((item) => item.remove());
      if (vazio) vazio.hidden = Boolean(nome);
      if (nome) {
        const item = doc.createElement('li');
        item.dataset.summaryGenerated = 'true';
        item.textContent = nome;
        summary.append(item);
      }
    };

    const exibirEtapa = (indice, moverFoco = true) => {
      limparErros();
      step = Math.max(0, Math.min(indice, panels.length - 1));
      panels.forEach((panel, index) => {
        panel.hidden = index !== step;
      });
      indicators.forEach((item, index) => {
        if (index === step) item.setAttribute('aria-current', 'step');
        else item.removeAttribute('aria-current');
      });
      const titulo =
        panels[step].querySelector('legend')?.textContent?.replace(/^\d+\.\s*/, '') ?? '';
      progress.textContent = `Etapa ${step + 1} de ${panels.length}: ${titulo}`;
      back.hidden = step === 0;
      next.hidden = step === panels.length - 1;
      submit.hidden = step !== panels.length - 1;
      atualizarResumo();
      if (moverFoco) {
        panels[step].querySelector('legend')?.focus?.({ preventScroll: true });
        panels[step].scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      }
    };

    const erros = doc.getElementById('erros-formulario');

    const limparErros = () => {
      if (!erros) return;
      erros.hidden = true;
      erros.replaceChildren();
      form
        .querySelectorAll('[aria-invalid="true"]')
        .forEach((campo) => campo.removeAttribute('aria-invalid'));
    };

    const mensagemCampo = (campo) => {
      if (campo.validity.valueMissing && campo.id === 'url') return 'Informe o endereço do site.';
      if (campo.validity.valueMissing && campo.type === 'checkbox')
        return 'Confirme que tem autorização para analisar este site.';
      return campo.validationMessage || 'Verifique este campo.';
    };

    // Erros ficam na própria página (role="alert"), não só no balão nativo do navegador.
    const mostrarErros = (lista) => {
      if (!erros) return;
      erros.replaceChildren();
      const titulo = doc.createElement('p');
      titulo.className = 'font-bold';
      titulo.textContent =
        lista.length === 1
          ? 'Corrija este campo para continuar:'
          : 'Corrija os campos abaixo para continuar:';
      const itens = doc.createElement('ul');
      itens.className = 'mt-2 list-disc pl-6';
      for (const { campo, mensagem } of lista) {
        campo.setAttribute('aria-invalid', 'true');
        const item = doc.createElement('li');
        const link = doc.createElement('a');
        link.href = `#${campo.id}`;
        link.className = 'font-semibold underline underline-offset-4';
        link.textContent = mensagem;
        link.addEventListener('click', (evento) => {
          evento.preventDefault();
          campo.focus();
        });
        item.append(link);
        itens.append(item);
      }
      erros.append(titulo, itens);
      erros.hidden = false;
      lista[0].campo.focus();
    };

    const validarEtapa = () => {
      limparErros();
      const current = panels[step];
      if (step === 0 && url.value.trim()) {
        let mensagem = '';
        try {
          const endereco = new URL(url.value);
          if (!['http:', 'https:'].includes(endereco.protocol))
            mensagem = 'Use um endereço que comece com http:// ou https://.';
        } catch {
          mensagem = 'Informe um endereço válido, começando com http:// ou https://.';
        }
        url.setCustomValidity(mensagem);
      } else {
        url.setCustomValidity('');
      }
      const invalidos = [...current.querySelectorAll('input, select, textarea')]
        .filter((campo) => !campo.checkValidity())
        .map((campo) => ({ campo, mensagem: mensagemCampo(campo) }));
      if (invalidos.length) {
        mostrarErros(invalidos);
        return false;
      }
      return true;
    };

    url.addEventListener('input', () => url.setCustomValidity(''));
    next.addEventListener('click', () => {
      if (validarEtapa()) exibirEtapa(step + 1);
    });
    back.addEventListener('click', () => exibirEtapa(step - 1));
    areaGratuita.addEventListener('change', atualizarResumo);
    areaGratuita.addEventListener('input', atualizarResumo);
    form.addEventListener('submit', (evento) => {
      if (step !== panels.length - 1 || !validarEtapa()) {
        evento.preventDefault();
        if (step !== panels.length - 1 && validarEtapa()) exibirEtapa(step + 1);
      }
    });
    atualizarResumo();
    exibirEtapa(0, false);
    // Erro devolvido pelo servidor (ex.: DNS): sem isto a página recarregada abre no
    // topo da landing e parece que o envio não fez nada. Foco e rolagem vão ao banner,
    // na seção do formulário, sem animação.
    const erroServidor = doc.querySelector('[data-erro-servidor]');
    if (erroServidor) {
      erroServidor.focus({ preventScroll: true });
      // 'instant' ignora o scroll-behavior: smooth da landing: é continuação do envio,
      // não uma navegação por âncora.
      erroServidor.scrollIntoView({ behavior: 'instant', block: 'center' });
    }
  };

  if (globalThis.document.readyState === 'loading')
    globalThis.document.addEventListener('DOMContentLoaded', iniciar, { once: true });
  else iniciar();
})();
