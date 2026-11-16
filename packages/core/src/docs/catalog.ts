import { z } from 'zod';
import type { CheckMeta } from '../contracts/check-meta.js';
import { AuditRunSchema, SCHEMA_VERSION } from '../contracts/findings.js';

const KIND = { assertion: 'Avaliativa (assertion)', informational: 'Informativa (informational)' };
const AUTOMATION = {
  'conclusive-capable': 'Pode concluir sozinha (conclusive-capable)',
  'human-review-required': 'Exige julgamento humano (human-review-required)',
};
const LEVEL = { A: 'A', AA: 'AA', AAA: 'AAA', 'best-practice': 'Boa prática (sem critério WCAG)' };
const SEVERITY = { critical: 'Crítica', serious: 'Grave', moderate: 'Moderada', minor: 'Leve' };
const CONFIDENCE = { high: 'Alta', medium: 'Média', low: 'Baixa' };
const STATUS = {
  assertion: 'passed, failed, needs-review, not-verified, not-applicable',
  informational: 'observed, not-observed, not-verified',
};

const list = (items: readonly string[], empty: string): string =>
  items.length === 0 ? `- ${empty}` : items.map((i) => `- ${i}`).join('\n');

/** Gera docs/catalogo.md a partir dos metadados das regras (determinístico). */
export function renderCatalogMarkdown(checks: readonly CheckMeta[]): string {
  const sorted = [...checks].sort((a, b) => a.id.localeCompare(b.id));
  const rows = sorted.map((c) => {
    const wcag = c.wcag.length ? c.wcag.join(', ') : '—';
    const level = c.kind === 'assertion' ? LEVEL[c.level] : '—';
    const automation = c.kind === 'assertion' ? c.automationLevel : '—';
    return `| \`${c.id}\` | ${c.title} | ${c.kind} | ${automation} | ${wcag} | ${level} | ${c.version} |`;
  });

  const sections = sorted.map((c) => {
    const lines = [
      `## \`${c.id}\` — ${c.title}`,
      '',
      c.description,
      '',
      `- **Tipo:** ${KIND[c.kind]}`,
    ];
    if (c.kind === 'assertion') {
      lines.push(
        `- **Nível de automação:** ${AUTOMATION[c.automationLevel]}`,
        `- **Critérios WCAG:** ${c.wcag.join(', ') || '—'} (nível ${LEVEL[c.level]})`,
        `- **Severidade:** ${SEVERITY[c.severity]}`,
      );
    }
    lines.push(
      `- **Família:** ${c.family}`,
      `- **Confiança:** ${CONFIDENCE[c.confidence]}`,
      `- **ABNT NBR 17225:** ${c.nbr.length ? c.nbr.join(', ') : 'não mapeada (pendente de conferência no texto oficial)'}`,
      `- **Versão da regra:** ${c.version}`,
      `- **Status aceitos pelo contrato do tipo:** ${STATUS[c.kind]}`,
      '',
      '### Método',
      '',
      c.method,
      '',
      '### Aplicabilidade',
      '',
      c.applicability,
      '',
      '### Exceções consideradas',
      '',
      list(c.exceptions, 'Nenhuma.'),
      '',
      '### Exige revisão manual',
      '',
      list(c.manualReview, 'Nada declarado.'),
      '',
      '### Referências',
      '',
      c.references.map((r) => `- [${r.title}](${r.url})`).join('\n'),
    );
    return lines.join('\n');
  });

  return [
    '# Catálogo de regras',
    '',
    '<!-- Arquivo gerado por `pnpm docs:gerar`. Não editar manualmente. -->',
    '',
    `Contrato do findings.json: versão \`${SCHEMA_VERSION}\` (esquema em [findings.schema.json](findings.schema.json)).`,
    '',
    `Total de regras no catálogo de produção: **${checks.length}**.`,
    '',
    'Resultados de regras informativas são descritivos: `observed` não é aprovação e',
    '`not-observed` não é violação. Eles não entram em cobertura nem em nota.',
    'Nenhum resultado automático equivale a declarar conformidade com a WCAG.',
    'Em regras avaliativas, `passed` significa que a verificação automatizada descrita',
    'no método foi aprovada; não significa atendimento integral do critério WCAG citado.',
    '',
    '| ID | Título | Tipo | Automação | WCAG | Nível | Versão |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
    ...sections.flatMap((s) => [s, '']),
  ].join('\n');
}

/**
 * JSON Schema do findings.json (forma estrutural). As validações cruzadas
 * (unicidade de unidades, coerência de indicadores) existem apenas no Zod.
 */
export function renderFindingsJsonSchema(): string {
  const schema = z.toJSONSchema(AuditRunSchema, { target: 'draft-2020-12', io: 'output' });
  return `${JSON.stringify(schema, null, 2)}\n`;
}
