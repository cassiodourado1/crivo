import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AuditRun } from '@validador/core';
import { chromium } from 'playwright';
import {
  axeWcagCheck,
  formAccessibleNameCheck,
  formAutocompleteCheck,
  formCaptchaCheck,
  formErrorsCheck,
  formPastePasswordCheck,
  formRequiredCheck,
} from '@validador/checks';

const DIR = fileURLToPath(new URL('../../../fixtures/site/pages/m2/formularios/', import.meta.url));
const PAGES = readdirSync(DIR)
  .filter((f) => f.endsWith('.html'))
  .sort();
let server: FixtureServer;
let run: AuditRun;

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: PAGES.map((p) => `${server.url}m2/formularios/${p}`),
    checks: [
      axeWcagCheck,
      formAccessibleNameCheck,
      formAutocompleteCheck,
      formErrorsCheck,
      formRequiredCheck,
      formPastePasswordCheck,
      formCaptchaCheck,
    ],
    limits: { maxPages: PAGES.length },
  });
}, 600_000);
afterAll(async () => {
  await server.close();
});

const outcome = (checkId: string, page: string, viewportId: string) => {
  const p = run.sampledPages.find((x) => x.requestedUrl.endsWith(`/m2/formularios/${page}`));
  const r = run.results.find(
    (x) => x.checkId === checkId && x.pageId === p?.pageId && x.viewportId === viewportId,
  );
  if (!r) return { status: 'sem unidade', causes: [] as string[] };
  return { status: r.status, causes: [...new Set(r.occurrences.map((o) => o.cause))].sort() };
};

const CASES: [string, string, string, string[]][] = [
  ['form-accessible-name', 'nome-ok.html', 'passed', []],
  ['form-accessible-name', 'nome-ausente.html', 'failed', ['form-missing-name']],
  [
    'form-accessible-name',
    'nome-placeholder.html',
    'needs-review',
    ['form-name-placeholder-only', 'form-name-title-only'],
  ],
  // IDs duplicados (caso da FAI): a cópia visível fica sem rótulo associado.
  [
    'form-accessible-name',
    'nome-id-duplicado.html',
    'failed',
    ['form-missing-name', 'form-name-placeholder-only'],
  ],
  ['form-accessible-name', 'nome-simbolo.html', 'needs-review', ['form-symbol-only-name']],
  // Símbolo vindo só de placeholder/title: os dois indícios coexistem.
  [
    'form-accessible-name',
    'nome-simbolo-origem.html',
    'needs-review',
    ['form-name-placeholder-only', 'form-name-title-only', 'form-symbol-only-name'],
  ],
  ['form-accessible-name', 'sem-senha.html', 'not-applicable', []],
  ['form-autocomplete', 'nome-ok.html', 'needs-review', []],
  ['form-autocomplete', 'autocomplete-ausente.html', 'needs-review', ['form-autocomplete-missing']],
  [
    'form-autocomplete',
    'autocomplete-pistas-compostas.html',
    'needs-review',
    ['form-autocomplete-missing'],
  ],
  ['form-autocomplete', 'sem-senha.html', 'not-applicable', []],
  ['form-errors', 'erros-nativo.html', 'needs-review', ['form-error-native-only']],
  ['form-errors', 'erros-associados.html', 'needs-review', ['form-error-associated']],
  ['form-errors', 'nome-ok.html', 'not-verified', []],
  [
    'form-required',
    'obrigatorio-pseudo.html',
    'needs-review',
    [
      'form-required-no-attribute',
      'form-required-no-visible-indicator',
      'form-required-pseudo-only',
    ],
  ],
  ['form-required', 'obrigatorio-ok.html', 'needs-review', []],
  // "não obrigatório" sem atributo não é indicador; com atributo é contradição.
  ['form-required', 'obrigatorio-negado.html', 'needs-review', ['form-required-contradiction']],
  ['form-paste-password', 'senha.html', 'needs-review', ['form-password-field']],
  ['form-paste-password', 'sem-senha.html', 'not-applicable', []],
  ['form-paste-password', 'sem-senha-com-iframe.html', 'not-verified', []],
  ['form-captcha', 'captcha.html', 'needs-review', ['form-captcha-signal']],
  ['form-captcha', 'sem-captcha-com-form.html', 'not-verified', []],
  ['form-captcha', 'captcha-negado.html', 'not-verified', []],
  // Negação numa menção não invalida a menção positiva seguinte no mesmo texto.
  ['form-captcha', 'captcha-negado-e-positivo.html', 'needs-review', ['form-captcha-signal']],
  ['form-captcha', 'sem-senha.html', 'not-applicable', []],
];

describe('regras de formulário (M2, entrega 2) no fixture', () => {
  it('execução válida pelo contrato 0.2.0', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
  });

  for (const viewportId of ['mobile', 'desktop']) {
    it.each(CASES)(`%s em %s (${viewportId}) → %s %j`, (checkId, page, status, causes) => {
      expect(outcome(checkId, page, viewportId)).toEqual({ status, causes });
    });
  }

  it('IDs duplicados: o navegador associa o label à cópia oculta; a visível fica sem labels', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(`${server.url}m2/formularios/nome-id-duplicado.html`);
      const copias = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[id="campo-dup"]')).map((el) => ({
          copia: el.getAttribute('data-copia'),
          renderizada: el.getClientRects().length > 0,
          labels: Array.from((el as HTMLInputElement).labels ?? []).map((l) =>
            (l.textContent ?? '').trim(),
          ),
        })),
      );
      const oculta = copias.find((c) => c.copia === 'oculta');
      const visivel = copias.find((c) => c.copia === 'visivel');
      expect(oculta).toMatchObject({ renderizada: false });
      expect(oculta?.labels).toContain('Nome');
      expect(visivel).toEqual({ copia: 'visivel', renderizada: true, labels: [] });
    } finally {
      await browser.close();
    }
  });

  it('IDs duplicados: as evidências apontam para a cópia visível, nunca para a oculta', () => {
    const p = run.sampledPages.find((x) =>
      x.requestedUrl.endsWith('/m2/formularios/nome-id-duplicado.html'),
    );
    for (const viewportId of ['mobile', 'desktop']) {
      const r = run.results.find(
        (x) =>
          x.checkId === 'form-accessible-name' &&
          x.pageId === p?.pageId &&
          x.viewportId === viewportId,
      );
      expect(r?.occurrences.length).toBeGreaterThan(0);
      for (const o of r?.occurrences ?? []) {
        const html = o.evidence.htmlSnippet ?? '';
        expect(html).toContain('data-copia="visivel"');
        expect(html).not.toContain('data-copia="oculta"');
      }
    }
  });

  it('nome só de símbolo de placeholder/title: duas ocorrências por campo, campo contado uma vez', () => {
    const p = run.sampledPages.find((x) =>
      x.requestedUrl.endsWith('/m2/formularios/nome-simbolo-origem.html'),
    );
    for (const viewportId of ['mobile', 'desktop']) {
      const r = run.results.find(
        (x) =>
          x.checkId === 'form-accessible-name' &&
          x.pageId === p?.pageId &&
          x.viewportId === viewportId,
      );
      expect(r?.occurrences.map((o) => o.cause).sort()).toEqual([
        'form-name-placeholder-only',
        'form-name-title-only',
        'form-symbol-only-name',
        'form-symbol-only-name',
      ]);
      expect(r?.reason).toContain('2 campo(s): 0 sem nome, 2 para revisão de nome.');
    }
  });

  it('regras humanas nunca aprovam nem reprovam', () => {
    const human = [
      'form-autocomplete',
      'form-errors',
      'form-required',
      'form-paste-password',
      'form-captcha',
    ];
    for (const r of run.results.filter((x) => human.includes(x.checkId))) {
      expect(['needs-review', 'not-applicable', 'not-verified']).toContain(r.status);
    }
  });

  it('form-errors só roda no estado form-empty-validated', () => {
    expect(
      new Set(run.results.filter((r) => r.checkId === 'form-errors').map((r) => r.stateId)),
    ).toEqual(new Set(['form-empty-validated']));
  });

  it('agrupa label/select-name do axe com form-accessible-name no mesmo campo', () => {
    const groups = run.groupedFindings.filter(
      (g) => g.viewportId === 'desktop' && g.cause === 'form-missing-name',
    );
    expect(groups.map((g) => g.selector).sort()).toEqual(['#sem-nome', '#sem-nome-select']);
    for (const g of groups)
      expect(g.members.map((m) => m.checkId).sort()).toEqual(['axe-wcag', 'form-accessible-name']);
  });

  it('form-autocomplete não classifica CPF/CNPJ type=tel como telefone', () => {
    for (const viewportId of ['mobile', 'desktop']) {
      const p = run.sampledPages.find((x) =>
        x.requestedUrl.endsWith('/m2/formularios/autocomplete-ausente.html'),
      );
      const r = run.results.find(
        (x) =>
          x.checkId === 'form-autocomplete' &&
          x.pageId === p?.pageId &&
          x.viewportId === viewportId,
      );
      const selectors = (r?.occurrences ?? []).map((o) => o.evidence.selector);
      expect(selectors).toContain('#tel');
      expect(selectors).not.toContain('#cpf');
      expect(selectors).not.toContain('#cnpj');
      // A exceção de documento é só para type=tel (teclado numérico):
      // type=email name=email_documento continua candidato a e-mail.
      expect(selectors).toContain('#email-documento');
    }
  });

  it('form-autocomplete: pistas compostas casam isoladas (camelCase, snake_case e eMail)', () => {
    for (const viewportId of ['mobile', 'desktop']) {
      const p = run.sampledPages.find((x) =>
        x.requestedUrl.endsWith('/m2/formularios/autocomplete-pistas-compostas.html'),
      );
      const r = run.results.find(
        (x) =>
          x.checkId === 'form-autocomplete' &&
          x.pageId === p?.pageId &&
          x.viewportId === viewportId,
      );
      const selectors = (r?.occurrences ?? []).map((o) => o.evidence.selector);
      // nomeCompleto (camelCase no id), nome_completo (snake_case no name),
      // emailUsuario, email_usuario e eMail: cada um sozinho precisa casar.
      expect(selectors).toEqual(
        expect.arrayContaining(['#nomeCompleto', '#pista2', '#emailUsuario', '#pista4', '#eMail']),
      );
    }
  });

  it('nenhum formulário é enviado', () => {
    expect(server.requests.filter((r) => r.method === 'POST')).toEqual([]);
  });
});
