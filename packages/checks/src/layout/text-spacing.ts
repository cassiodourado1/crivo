import type { AssertionCheck } from '@validador/core';
import { MAX_BLOCOS } from './shared.js';
import {
  inspectVisualPage,
  occurrence,
  pairShot,
  settle,
  visualMeta,
  visualResult,
} from './shared.js';
export const textSpacingCheck: AssertionCheck = {
  isolation: 'context',
  // 1.1.0: aplicação por fração e até 1500 blocos.
  meta: {
    ...visualMeta(
      'layout-text-spacing',
      'Espaçamento de texto',
      '1.4.12',
      'AA',
      'text-spacing',
      'Aplica line-height 1.5, margem após parágrafos 2em, letter-spacing .12em e word-spacing .16em. Compara cortes de texto antes/depois e verifica aplicação real. Corte novo em texto comum sem alternativa é falha; truncamento deliberado, scripts e aplicação incompleta são revisão. Até 1500 blocos; até 5% dos blocos sem os valores (estilo do site com prioridade) não invalidam a medição.',
    ),
    version: '1.1.1',
  },
  async run(ctx) {
    const before = await ctx.page.evaluate(inspectVisualPage);
    const shotBefore = await pairShot(ctx, 'antes', 'estilos do autor, sem a folha de espaçamento');
    // Folha construída via CSSOM (adoptedStyleSheets): aplica as mesmas declarações sem
    // <style> nem atributo style, que páginas com style-src restritiva bloqueiam.
    await ctx.page.evaluate((css) => {
      const folha = new CSSStyleSheet();
      folha.replaceSync(css);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, folha];
    }, '* { line-height:1.5 !important; letter-spacing:.12em !important; word-spacing:.16em !important } p { margin-bottom:2em !important }');
    await settle(ctx);
    const after = await ctx.page.evaluate(inspectVisualPage);
    const shotAfter = await pairShot(
      ctx,
      'depois',
      'folha de espaçamento 1.4.12 aplicada (line-height 1,5; letter-spacing 0,12em; word-spacing 0,16em; parágrafos 2em)',
    );
    // Fração dos blocos que receberam os quatro valores. Poucos blocos com estilo do site de
    // maior prioridade (até 5%) não invalidam a medição: ficam registrados no motivo.
    const aplicacao = await ctx.page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('p,h1,h2,h3,li')).filter((el) =>
        (el as HTMLElement).innerText?.trim(),
      );
      const ok = els.filter((el) => {
        const s = getComputedStyle(el);
        const n = parseFloat(s.fontSize);
        return (
          parseFloat(s.lineHeight) >= 1.5 * n - 0.1 &&
          parseFloat(s.letterSpacing) >= 0.12 * n - 0.1 &&
          parseFloat(s.wordSpacing) >= 0.16 * n - 0.1 &&
          (el.localName !== 'p' || parseFloat(s.marginBottom) >= 2 * n - 0.1)
        );
      }).length;
      return { total: els.length, ok };
    });
    const semValores = aplicacao.total - aplicacao.ok;
    const applied = aplicacao.total === 0 || semValores <= Math.floor(aplicacao.total * 0.05);
    const newCuts = after.rows.filter(
      (r) =>
        r.clipped &&
        before.rows.some((b) => b.selector === r.selector && b.text === r.text && !b.clipped),
    );
    const bad = newCuts.filter(
      (r) => !r.uncertain && !r.exceptional && r.writingMode === 'horizontal-tb',
    );
    // Revisão por corte NOVO (causado pelo espaçamento), por texto truncado de propósito com
    // reticências (o espaçamento pode esconder mais texto) ou por medição parcial. Cortes antigos
    // em botões e carrosséis com transform não são efeito do 1.4.12.
    const partial = !applied || after.unsupported || after.total > MAX_BLOCOS;
    const truncados = after.rows.filter(
      (r) => r.clipped && r.ellipsis && !newCuts.some((n) => n.selector === r.selector),
    );
    return visualResult(
      ctx,
      bad.length
        ? 'failed'
        : partial || newCuts.length || truncados.length
          ? 'needs-review'
          : after.rows.length
            ? 'passed'
            : 'not-applicable',
      `Comparação de ${after.rows.length} blocos: ${newCuts.length} corte(s) novo(s), ${truncados.length} texto(s) truncado(s) com reticências. Espaçamento aplicado em ${aplicacao.ok} de ${aplicacao.total} bloco(s) de texto${applied ? '' : ' (aplicação incompleta)'}. Sobreposição e alternativas exigem revisão manual.`,
      [
        ...newCuts.map((r) =>
          occurrence(
            r,
            'text-spacing-new-clip',
            'Texto passou a ser cortado após o espaçamento.',
            'Comparar o mesmo texto antes e após os quatro valores de espaçamento.',
          ),
        ),
        ...truncados.map((r) =>
          occurrence(
            r,
            'text-spacing-ellipsis',
            'Texto truncado com reticências: com o espaçamento, pode esconder mais conteúdo. Conferir se o texto completo fica acessível.',
            'Comparar o texto truncado antes e após os quatro valores de espaçamento.',
          ),
        ),
      ].slice(0, 20),
      partial,
      [shotBefore, shotAfter],
    );
  },
};
