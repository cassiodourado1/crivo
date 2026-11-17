// Gera docs/catalogo.md e docs/findings.schema.json a partir do código compilado.
import { writeFile } from 'node:fs/promises';
import { productionChecks } from '@validador/checks';
import {
  renderCatalogMarkdown,
  renderFindingsJsonSchema,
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
console.log('Gerados: docs/catalogo.md, docs/findings.schema.json, docs/mapeamento-wcag.md');
