// Gera docs/catalogo.md e docs/findings.schema.json a partir do código compilado.
import { writeFile } from 'node:fs/promises';
import { NBR_LIMITES, productionChecks } from '@validador/checks';
import { renderCatalogoDiagnostico } from '@validador/diagnostico';
import { createEducacaoChecks, NBR_EDUCACAO_LIMITES, renderEmagMarkdown } from '@validador/packs';
import {
  renderCatalogMarkdown,
  renderFindingsJsonSchema,
  renderNbrMappingMarkdown,
  renderWcagMappingMarkdown,
} from '@validador/core';

const docs = new URL('../docs/', import.meta.url);
await writeFile(
  new URL('catalogo.md', docs),
  renderCatalogMarkdown(productionChecks.map((c) => c.meta)),
);
await writeFile(new URL('findings.schema.json', docs), renderFindingsJsonSchema());
await writeFile(
  new URL('mapeamento-wcag.md', docs),
  renderWcagMappingMarkdown(productionChecks.map((c) => c.meta)),
);
await writeFile(
  new URL('catalogo-educacao.md', docs),
  renderCatalogMarkdown(createEducacaoChecks().map((c) => c.meta)),
);
await writeFile(new URL('mapeamento-emag.md', docs), renderEmagMarkdown());
await writeFile(
  new URL('mapeamento-nbr.md', docs),
  renderNbrMappingMarkdown(
    [...productionChecks, ...createEducacaoChecks()].map((c) => c.meta),
    {
      ...NBR_LIMITES,
      ...NBR_EDUCACAO_LIMITES,
    },
  ),
);
await writeFile(new URL('catalogo-diagnostico.md', docs), renderCatalogoDiagnostico());
console.log(
  'Gerados: docs/catalogo.md, docs/findings.schema.json, docs/mapeamento-wcag.md, docs/catalogo-educacao.md, docs/mapeamento-emag.md, docs/mapeamento-nbr.md, docs/catalogo-diagnostico.md',
);
