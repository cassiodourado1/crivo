(() => {
  const iniciar = () => {
    const doc = globalThis.document;
    const form = doc.querySelector('[data-wizard]');
    if (!form || form.dataset.wizardReady === 'true') return;
    form.dataset.wizardReady = 'true';

    const panels = [...form.querySelectorAll('[data-wizard-panel]')];
    const nav = form.querySelector('[data-wizard-nav]');
    const controls = form.querySelector('[data-wizard-controls]');
    const progress = form.querySelector('[data-wizard-progress]');
    const indicators = [...form.querySelectorAll('[data-wizard-indicator]')];
    const summary = form.querySelector('[data-wizard-summary]');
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

    // Sem animações por padrão; só o foco/rolagem suave é permitido quando não reduzido.
    nav.hidden = false;
    controls.hidden = false;
    panels.forEach((panel, index) => {
      panel.hidden = index !== step;
    });

    const atualizarResumo = () => {
      const opcaoSelecionada = areaGratuita.selectedOptions[0];
      const nome = areaGratuita.value ? opcaoSelecionada?.textContent?.trim() : '';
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

    const validarEtapa = () => {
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
      for (const campo of current.querySelectorAll('input, select, textarea')) {
        if (!campo.checkValidity()) {
          campo.reportValidity();
          campo.focus();
          return false;
        }
      }
      return true;
    };

    url.addEventListener('input', () => url.setCustomValidity(''));
    next.addEventListener('click', () => {
      if (validarEtapa()) exibirEtapa(step + 1);
    });
    back.addEventListener('click', () => exibirEtapa(step - 1));
    areaGratuita.addEventListener('change', atualizarResumo);
    form.addEventListener('submit', (evento) => {
      if (step !== panels.length - 1 || !validarEtapa()) {
        evento.preventDefault();
        if (step !== panels.length - 1 && validarEtapa()) exibirEtapa(step + 1);
      }
    });
    atualizarResumo();
    exibirEtapa(0, false);
  };

  if (globalThis.document.readyState === 'loading')
    globalThis.document.addEventListener('DOMContentLoaded', iniciar, { once: true });
  else iniciar();
})();
