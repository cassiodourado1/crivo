import { z } from 'zod';
import type { CheckMeta } from '../contracts/check-meta.js';
import { AuditRunSchema, SCHEMA_VERSION } from '../contracts/findings.js';
import { WCAG22_CRITERIA, WCAG22_SOURCE } from '../contracts/wcag22-table.js';

const KIND = { assertion: 'Avaliativa (assertion)', informational: 'Informativa (informational)' };
const AUTOMATION = {
  'conclusive-capable': 'Pode concluir sozinha (conclusive-capable)',
  'human-review-required': 'Exige julgamento humano (human-review-required)',
};
const NORMATIVE = {
  wcag: 'WCAG (entra na cobertura se conclusive-capable)',
  'best-practice': 'Boa prática (sem critério WCAG; fora da cobertura WCAG)',
};
const SEVERITY = { critical: 'Crítica', serious: 'Grave', moderate: 'Moderada', minor: 'Leve' };
const CONFIDENCE = { high: 'Alta', medium: 'Média', low: 'Baixa' };
const STATUS = {
  'conclusive-capable': 'passed, failed, needs-review, not-verified, not-applicable',
  'human-review-required': 'needs-review, not-applicable, not-verified (nunca passed nem failed)',
  informational: 'observed, not-observed, not-verified',
};

const wcagList = (c: CheckMeta) =>
  c.wcag.length ? c.wcag.map((w) => `${w.criterion} (${w.level})`).join(', ') : '—';

const list = (items: readonly string[], empty: string): string =>
  items.length === 0 ? `- ${empty}` : items.map((i) => `- ${i}`).join('\n');

/** Gera docs/catalogo.md a partir dos metadados das regras (determinístico). */
export function renderCatalogMarkdown(checks: readonly CheckMeta[]): string {
  const sorted = [...checks].sort((a, b) => a.id.localeCompare(b.id));
  const rows = sorted.map((c) => {
    const automation = c.kind === 'assertion' ? c.automationLevel : '—';
    const wcag = c.wcag.length > 4 ? `${c.wcag.length} critérios (ver seção)` : wcagList(c);
    return `| \`${c.id}\` | ${c.title} | ${c.kind} | ${automation} | ${c.normative} | ${wcag} | ${c.version} |`;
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
        `- **Severidade:** ${SEVERITY[c.severity]}`,
      );
    }
    lines.push(
      `- **Classificação normativa:** ${NORMATIVE[c.normative]}`,
      `- **Critérios WCAG 2.2 (nível oficial):** ${wcagList(c)}`,
      `- **Família:** ${c.family}`,
      `- **Confiança:** ${CONFIDENCE[c.confidence]}`,
      `- **ABNT NBR 17225:** ${c.nbr.length ? c.nbr.join(', ') : 'não mapeada (pendente de conferência no texto oficial)'}`,
      `- **Versão da regra:** ${c.version}`,
      `- **Status aceitos pelo contrato:** ${STATUS[c.kind === 'assertion' ? c.automationLevel : 'informational']}`,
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
    '| ID | Título | Tipo | Automação | Normativa | WCAG (nível) | Versão |',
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

/** Âncora do critério na Recomendação WCAG 2.2 (derivada do título oficial em inglês). */
export function wcagAnchor(title: string): string {
  return title.toLowerCase().replace(/[(),]/g, '').replace(/\s+/g, '-');
}

/**
 * Gera docs/mapeamento-wcag.md: todos os critérios da WCAG 2.2 (tabela extraída do texto
 * oficial) e as regras do catálogo que os verificam. Critérios sem regra ficam explícitos.
 */
export function renderWcagMappingMarkdown(checks: readonly CheckMeta[]): string {
  const rows = WCAG22_CRITERIA.map(([criterion, level, title]) => {
    const covering = checks
      .filter((c) => c.wcag.some((w) => w.criterion === criterion))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((c) =>
        c.kind === 'assertion'
          ? `\`${c.id}\` (${c.automationLevel === 'conclusive-capable' ? 'conclusiva' : 'revisão humana'})`
          : `\`${c.id}\` (informativa)`,
      );
    const source = `[${title}](${WCAG22_SOURCE.url}#${wcagAnchor(title)})`;
    return `| ${criterion} | ${level} | ${source} | ${covering.length ? covering.join(', ') : 'sem regra no catálogo'} | pendente |`;
  });
  const covered = WCAG22_CRITERIA.filter(([c]) =>
    checks.some((m) => m.wcag.some((w) => w.criterion === c)),
  ).length;
  return [
    '# Mapeamento WCAG 2.2 → regras',
    '',
    '> Gerado por `pnpm docs:gerar` a partir dos metadados das regras. Não edite à mão.',
    '',
    `Fonte: ${WCAG22_SOURCE.url} (Recomendação de ${WCAG22_SOURCE.recommendation}), tabela extraída em ${WCAG22_SOURCE.extractedAt}, SHA-256 do documento \`${WCAG22_SOURCE.sha256}\`. Os links apontam para a âncora do critério na Recomendação, derivada do título oficial.`,
    '',
    `Critérios com ao menos uma regra: ${covered} de ${WCAG22_CRITERIA.length}. **Isso não é cobertura de conformidade**: uma regra pode verificar só parte do critério, e regras de revisão humana nunca aprovam. Regras de boa prática e informativas não aparecem aqui (wcag vazio).`,
    '',
    '**NBR 17225:** nenhuma correspondência foi registrada. O número e o item só serão incluídos depois de conferidos no texto oficial da norma; até lá, o campo `nbr` das regras fica vazio e a coluna abaixo indica a pendência.',
    '',
    '| Critério | Nível | Título oficial (fonte) | Regras | NBR 17225 |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}
