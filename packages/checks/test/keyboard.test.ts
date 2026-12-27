import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AuditRun, type UnitResult } from '@validador/core';
import {
  focusNotObscuredCheck,
  focusOrderCheck,
  focusVisibleCheck,
  keyboardMenuCheck,
  keyboardModalCheck,
  skipLinkCheck,
  traversalCheck,
} from '@validador/checks';
import { CLOSE_NAME } from '../src/keyboard/modal.js';

const DIR = fileURLToPath(new URL('../../../fixtures/site/pages/m2/teclado/', import.meta.url));
const PAGES = readdirSync(DIR)
  .filter((f) => f.endsWith('.html'))
  .sort();

let server: FixtureServer;
let run: AuditRun;

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: PAGES.map((p) => `${server.url}m2/teclado/${p}`),
    checks: [
      traversalCheck,
      focusVisibleCheck,
      focusNotObscuredCheck,
      skipLinkCheck,
      focusOrderCheck,
      keyboardMenuCheck,
      keyboardModalCheck,
    ],
    limits: { maxPages: PAGES.length },
  });
}, 600_000);
afterAll(async () => {
  await server.close();
});

const get = (checkId: string, page: string, viewportId: string): UnitResult => {
  const p = run.sampledPages.find((x) => x.requestedUrl.endsWith(`/m2/teclado/${page}`));
  const r = run.results.find(
    (x) => x.checkId === checkId && x.pageId === p?.pageId && x.viewportId === viewportId,
  );
  if (!r) throw new Error(`sem resultado ${checkId} ${page} ${viewportId}`);
  return r;
};
const outcome = (checkId: string, page: string, viewportId: string) => {
  const r = get(checkId, page, viewportId);
  return { status: r.status, causes: [...new Set(r.occurrences.map((o) => o.cause))].sort() };
};

/** [regra, página, status, causas] — iguais no celular e no desktop. */
const CASES: [string, string, string, string[]][] = [
  // keyboard-traversal: nunca failed; armadilha, orçamento e candidatos são indícios
  ['keyboard-traversal', 'traversal-ok.html', 'passed', []],
  ['keyboard-traversal', 'traversal-armadilha.html', 'needs-review', ['keyboard-trap-indicator']],
  ['keyboard-traversal', 'traversal-composto.html', 'passed', []],
  [
    'keyboard-traversal',
    'traversal-clicavel.html',
    'needs-review',
    ['keyboard-click-without-focus', 'keyboard-role-not-focusable'],
  ],
  ['keyboard-traversal', 'traversal-muitos.html', 'needs-review', ['keyboard-budget-exhausted']],
  // keyboard-focus-visible
  ['keyboard-focus-visible', 'foco-visivel-ok.html', 'passed', []],
  ['keyboard-focus-visible', 'foco-visivel-sombra.html', 'passed', []],
  ['keyboard-focus-visible', 'foco-visivel-nenhum.html', 'failed', ['focus-visible-none']],
  // Link de submenu fechado (opacity 0) na ordem do Tab: o foco vai para algo que não aparece.
  [
    'keyboard-focus-visible',
    'foco-visivel-submenu-fechado.html',
    'failed',
    ['focus-visible-hidden'],
  ],
  // Rolagem suave (validação externa M6): o indicador padrão abaixo da dobra não é reprovado.
  ['keyboard-focus-visible', 'foco-visivel-rolagem-suave.html', 'passed', []],
  [
    'keyboard-focus-visible',
    'foco-visivel-rolagem-suave-nenhum.html',
    'failed',
    ['focus-visible-none', 'focus-visible-outside'],
  ],
  [
    'keyboard-focus-visible',
    'foco-visivel-externo.html',
    'needs-review',
    ['focus-visible-outside'],
  ],
  [
    'keyboard-focus-visible',
    'foco-visivel-animado.html',
    'needs-review',
    ['focus-visible-unstable'],
  ],
  ['keyboard-focus-visible', 'foco-visivel-campo.html', 'needs-review', ['focus-visible-caret']],
  ['keyboard-focus-visible', 'traversal-muitos.html', 'needs-review', ['focus-visible-budget']],
  // keyboard-focus-not-obscured
  [
    'keyboard-focus-not-obscured',
    'foco-encoberto.html',
    'failed',
    ['focus-obscured-contained-opaque'],
  ],
  [
    'keyboard-focus-not-obscured',
    'foco-encoberto-translucido.html',
    'needs-review',
    ['focus-obscured-full-unproven'],
  ],
  ['keyboard-focus-not-obscured', 'foco-encoberto-parcial.html', 'passed', []],
  // keyboard-skip-link
  ['keyboard-skip-link', 'salto-ok.html', 'passed', []],
  ['keyboard-skip-link', 'salto-fragmento-malformado.html', 'passed', []],
  // Fragmento misto: %20 decodifica e o % final fica literal (id="a b%").
  ['keyboard-skip-link', 'salto-fragmento-misto.html', 'passed', []],
  // Fragmento literal primeiro: id="a%20b%" é o alvo de href="#a%20b%".
  ['keyboard-skip-link', 'salto-fragmento-literal.html', 'passed', []],
  // name em input não é alvo: href="#a%20b" vai para o id decodificado
  // id="a b" do main, não para o input name="a%20b" depois dele.
  ['keyboard-skip-link', 'salto-fragmento-name-input.html', 'passed', []],
  // Âncora legada <a name> continua alvo, mesmo com input de mesmo name.
  ['keyboard-skip-link', 'salto-ancora-name.html', 'passed', []],
  ['keyboard-skip-link', 'salto-quebrado-com-main.html', 'needs-review', ['skip-link-broken']],
  ['keyboard-skip-link', 'salto-quebrado-sem-mecanismo.html', 'failed', ['skip-link-broken']],
  ['keyboard-skip-link', 'salto-js.html', 'needs-review', ['skip-link-broken']],
  ['keyboard-skip-link', 'salto-ausente.html', 'needs-review', ['skip-link-absent']],
  // keyboard-focus-order (humana)
  [
    'keyboard-focus-order',
    'ordem-positiva.html',
    'needs-review',
    ['focus-order-positive-tabindex'],
  ],
  ['keyboard-focus-order', 'traversal-ok.html', 'needs-review', []],
  [
    'keyboard-focus-order',
    'tabindex-inteiro.html',
    'needs-review',
    ['focus-order-positive-tabindex'],
  ],
  ['keyboard-traversal', 'tabindex-inteiro.html', 'passed', []],
  // keyboard-menu
  ['keyboard-menu', 'menu-teclado-ok.html', 'passed', []],
  ['keyboard-menu', 'menu-setas.html', 'passed', []],
  ['keyboard-menu', 'menu-sem-teclado.html', 'failed', ['menu-not-keyboard-operable']],
  [
    'keyboard-menu',
    'menu-sem-teclado-alternativa.html',
    'needs-review',
    ['menu-not-keyboard-operable'],
  ],
  ['keyboard-menu', 'traversal-ok.html', 'not-applicable', []],
  // keyboard-modal: nunca failed
  ['keyboard-modal', 'modal-teclado-ok.html', 'passed', []],
  // "Não fechar" antes do Fechar real não pode ser o controle escolhido
  ['keyboard-modal', 'modal-fechar-negado.html', 'passed', []],
  // "Salvar e fechar" é o controle de fechar, depois do "Não fechar".
  ['keyboard-modal', 'modal-fechar-composto.html', 'passed', []],
  // Escape inoperante: a saída é "Clique no botão para fechar", em que
  // "no" é a contração em+o, não a negação inglesa.
  ['keyboard-modal', 'modal-fechar-no-botao.html', 'passed', []],
  // Escape inoperante: a saída é "Não salvar. Fechar janela", em que a
  // negação é da frase anterior, separada por ponto final.
  ['keyboard-modal', 'modal-fechar-frase-ponto.html', 'passed', []],
  // Idem com exclamação e interrogação separando as frases.
  ['keyboard-modal', 'modal-fechar-frase-exclamacao.html', 'passed', []],
  ['keyboard-modal', 'modal-fechar-frase-interrogacao.html', 'passed', []],
  [
    'keyboard-modal',
    'modal-armadilha.html',
    'needs-review',
    ['dialog-no-name', 'modal-no-keyboard-exit'],
  ],
  ['keyboard-modal', 'modal-so-ponteiro.html', 'needs-review', ['modal-not-opened-by-keyboard']],
  ['keyboard-modal', 'traversal-ok.html', 'not-applicable', []],
];

describe('regras de teclado e foco (M2, entrega 1) no fixture', () => {
  it('execução válida pelo contrato 0.2.0', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
  });

  for (const viewportId of ['mobile', 'desktop']) {
    it.each(CASES)(`%s em %s (${viewportId}) → %s %j`, (checkId, page, status, causes) => {
      expect(outcome(checkId, page, viewportId)).toEqual({ status, causes });
    });
  }

  it('keyboard-traversal e keyboard-modal nunca reprovam nesta versão', () => {
    const fails = run.results.filter(
      (r) => ['keyboard-traversal', 'keyboard-modal'].includes(r.checkId) && r.status === 'failed',
    );
    expect(fails).toEqual([]);
  });

  it('keyboard-focus-order (humana) nunca aprova nem reprova', () => {
    for (const r of run.results.filter((x) => x.checkId === 'keyboard-focus-order')) {
      expect(['needs-review', 'not-applicable', 'not-verified']).toContain(r.status);
    }
  });
});

describe('CLOSE_NAME (controle de fechar do diálogo)', () => {
  it('reconhece o termo em qualquer posição do nome', () => {
    for (const nome of [
      'Fechar',
      'Fechar janela',
      'Salvar e fechar',
      'Clique para fechar',
      // "no" contração em+o, seguido do objeto clicado: não é negação.
      'Clique no botão para fechar',
      'Clique no X para fechar',
      // Negação só invalida o termo correspondente: "fechar" não está negado.
      'Fechar sem cancelar',
      // Ponto final separa frases: a negação anterior não esconde o fechar.
      'Não salvar. Fechar janela',
      'Do not save. Close window',
      // Exclamação e interrogação também separam frases.
      'Não salvar! Fechar janela',
      'Não salvar? Fechar janela',
      'Do not save! Close window',
      'Do not save? Close window',
      '×',
      'x',
    ])
      expect(CLOSE_NAME.test(nome), nome).toBe(true);
  });

  it('negação antes do termo não é controle de fechar', () => {
    for (const nome of [
      'Não fechar',
      'No fechar',
      'No close',
      'Do not close',
      // Locução inglesa: o termo negado vem depois de need/way + to.
      'No need to close',
      'No way to close',
      // Ponto final não apaga a negação da própria frase do termo.
      'Não salvar. Não fechar',
      'Não fechar. Salvar',
      // Idem com exclamação e interrogação.
      'Não salvar! Não fechar',
      'Não salvar? Não fechar',
      'Não fechar! Salvar',
      'Não fechar? Salvar',
    ])
      expect(CLOSE_NAME.test(nome), nome).toBe(false);
  });
});
