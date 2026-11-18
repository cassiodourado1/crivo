import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  CheckMetaSchema,
  NBR17225_ITEMS,
  NBR17225_SOURCE,
  lookupWcagCriterion,
  renderNbrMappingMarkdown,
} from '@validador/core';
import { NBR_LIMITES, NBR_POR_REGRA, NBR_SEM_ITEM, productionChecks } from '@validador/checks';
import { createEducacaoChecks, NBR_EDUCACAO, NBR_EDUCACAO_LIMITES } from '@validador/packs';

const item = new Map(NBR17225_ITEMS.map((i) => [i.id, i]));

describe('tabela da ABNT NBR 17225:2025', () => {
  it('146 itens únicos da seção 5, com classificação e critérios WCAG 2.2 existentes', () => {
    expect(NBR17225_SOURCE.itens).toBe(146);
    expect(NBR17225_ITEMS).toHaveLength(146);
    expect(item.size).toBe(146);
    expect(NBR17225_ITEMS.filter((i) => i.classificacao === 'requisito')).toHaveLength(96);
    const divergentes: string[] = [];
    for (const i of NBR17225_ITEMS) {
      expect(i.id).toMatch(/^5\.\d+\.\d+$/);
      expect(i.wcag.length, i.id).toBeGreaterThan(0);
      for (const w of i.wcag) {
        const oficial = lookupWcagCriterion(w.criterion);
        expect(oficial, `${i.id} ${w.criterion}`).toBeDefined();
        if (oficial?.level !== w.level) divergentes.push(`${i.id}:${w.criterion}`);
      }
    }
    // Única divergência de nível no Anexo C, registrada no mapeamento.
    expect(divergentes).toEqual(['5.9.4:2.4.6']);
    expect(NBR17225_ITEMS.filter((i) => i.correcoes.length).map((i) => i.id)).toEqual([
      '5.12.1',
      '5.14.2',
    ]);
  });

  it('o contrato aceita só itens existentes e sem repetição', () => {
    const meta = productionChecks.find((c) => c.meta.id === 'content-page-title')!.meta;
    expect(() => CheckMetaSchema.parse(meta)).not.toThrow();
    expect(() => CheckMetaSchema.parse({ ...meta, nbr: ['5.99.1'] })).toThrow(/inexistente/);
    expect(() => CheckMetaSchema.parse({ ...meta, nbr: ['5.13.1', '5.13.1'] })).toThrow(
      /repetidos/,
    );
  });
});

describe('itens da NBR nas regras', () => {
  const regras = [...productionChecks, ...createEducacaoChecks()];

  it('toda regra de produção tem itens ou uma razão registrada, nunca os dois', () => {
    for (const c of productionChecks) {
      const mapped = c.meta.id in NBR_POR_REGRA;
      const semItem = c.meta.id in NBR_SEM_ITEM;
      expect(mapped !== semItem, c.meta.id).toBe(true);
      expect(c.meta.nbr).toEqual(NBR_POR_REGRA[c.meta.id] ?? []);
    }
    const ids = new Set(productionChecks.map((c) => c.meta.id));
    for (const id of [...Object.keys(NBR_POR_REGRA), ...Object.keys(NBR_SEM_ITEM)])
      expect(ids.has(id), id).toBe(true);
  });

  it('critério de atribuição: o item cita, no Anexo C, um critério WCAG que a regra cita', () => {
    for (const c of regras) {
      expect(() => CheckMetaSchema.parse(c.meta), c.meta.id).not.toThrow();
      const ruleWcag = new Set(
        c.meta.kind === 'assertion' ? c.meta.wcag.map((w) => w.criterion) : [],
      );
      for (const id of c.meta.nbr) {
        const it = item.get(id)!;
        expect(
          it.wcag.some((w) => ruleWcag.has(w.criterion)),
          `${c.meta.id} → ${id}`,
        ).toBe(true);
      }
    }
    expect(Object.keys(NBR_EDUCACAO).sort()).toEqual([
      'edu-inscricao-formulario',
      'edu-tabela-cabecalhos',
      'edu-video-incorporado',
    ]);
  });

  it('revisão técnica: todo limite registrado corresponde a um par regra → item existente', () => {
    for (const par of Object.keys({ ...NBR_LIMITES, ...NBR_EDUCACAO_LIMITES })) {
      const [regra, item] = par.split(' → ') as [string, string];
      const c = regras.find((r) => r.meta.id === regra);
      expect(c, par).toBeDefined();
      expect(c!.meta.nbr, par).toContain(item);
    }
  });

  it('docs/mapeamento-nbr.md está atualizado (pnpm docs:gerar)', async () => {
    const doc = await readFile(new URL('../../../docs/mapeamento-nbr.md', import.meta.url), 'utf8');
    expect(doc).toBe(
      renderNbrMappingMarkdown(
        regras.map((c) => c.meta),
        { ...NBR_LIMITES, ...NBR_EDUCACAO_LIMITES },
      ),
    );
    expect(doc).toMatch(/não foi confirmada diretamente/);
    expect(doc).toMatch(/não é cobertura nem conformidade com a NBR 17225/i);
  });
});
