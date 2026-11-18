import { EMAG_31, EMAG_FONTE, type CoberturaEmag } from './emag.js';

const LABEL: Record<CoberturaEmag, string> = {
  real: 'Real',
  parcial: 'Parcial',
  manual: 'Manual',
  ausente: 'Ausente',
};

/** docs/mapeamento-emag.md: cobertura do eMAG 3.1 sem e com o pacote educacional. */
export function renderEmagMarkdown(): string {
  const count = (pick: (c: CoberturaEmag | undefined, base: CoberturaEmag) => CoberturaEmag) => {
    const c: Record<CoberturaEmag, number> = { real: 0, parcial: 0, manual: 0, ausente: 0 };
    for (const r of EMAG_31) c[pick(r.pacote?.cobertura, r.cobertura)] += 1;
    return `${c.real} real, ${c.parcial} parcial, ${c.manual} manual e ${c.ausente} ausente`;
  };
  const rows = EMAG_31.map(
    (r) =>
      `| ${r.n} | ${r.titulo} | ${r.wcag20.length ? r.wcag20.join(', ') : 'sem correspondência'} | ${r.regras} | ${LABEL[r.cobertura]}${r.nota ? ` (${r.nota})` : ''} | ${r.pacote ? `${LABEL[r.pacote.cobertura]}: ${r.pacote.regras}` : '—'} |`,
  );
  return [
    '# Mapeamento eMAG 3.1 → regras',
    '',
    '> Gerado por `pnpm docs:gerar` a partir de `packages/packs/src/educacao/emag.ts`. Não edite à mão.',
    '',
    `Fonte oficial: eMAG ${EMAG_FONTE.versao} (${EMAG_FONTE.publicacao}), ${EMAG_FONTE.url}, conferida em ${EMAG_FONTE.conferidoEm}. A coluna WCAG traz os critérios da WCAG 2.0 citados no texto oficial de cada recomendação; a base técnica do produto é a WCAG 2.2.`,
    '',
    '**Cobertura** (classificação do catálogo M6; painel derivado, sem duplicar unidades de verificação):',
    '',
    '- **Real:** regra conclusiva verifica tudo o que o texto oficial da recomendação exige, inclusive a técnica pedida, no procedimento e na amostra observados. Nenhuma recomendação atende a esse critério hoje.',
    '- **Parcial:** cobre parte da recomendação ou só casos específicos.',
    '- **Manual:** só regra de revisão humana ou observação informativa.',
    '- **Ausente:** sem regra.',
    '',
    `Catálogo de produção: ${count((_p, base) => base)}. Com o pacote educacional (\`--pacote educacao\`): ${count((p, base) => p ?? base)}.`,
    '',
    'Não é nota nem percentual de conformidade com o eMAG; nenhuma linha declara a recomendação atendida.',
    '',
    `**Revisão técnica (${EMAG_FONTE.revisaoTecnica}):** a classificação proposta no catálogo do M6 (D5) foi confrontada com o texto oficial e com os métodos reais das regras. As cinco recomendações antes classificadas como "real" (1.5, 3.1, 4.1, 6.1 e 6.2) passaram a "parcial", com o limite registrado em cada linha. Relação com regra não é conformidade. A classificação continua sujeita a revisão por especialista.`,
    '',
    '| Rec. | Título | WCAG 2.0 citada | Regras do catálogo | Cobertura | Com o pacote educacional |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}
