import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { etapasDoAndamento } from '../lib/ui/paginas/detalhe.ts';

/**
 * As regras de etapa existem duas vezes: no servidor (etapasDoAndamento) e no navegador
 * (estadosDoAndamento em progresso.js). Este teste extrai a versão do navegador do arquivo e
 * compara as duas para todos os estados relevantes, para que uma mudança em uma não fique
 * silenciosamente diferente da outra.
 */
const fonte = readFileSync(new URL('../lib/ui/paginas/progresso.js', import.meta.url), 'utf8');
const inicio = fonte.indexOf('  const estadosDoAndamento');
const fim = fonte.indexOf('  const aplicarEtapas');
const estadosNoNavegador = new Function(
  `${fonte.slice(inicio, fim)}\nreturn estadosDoAndamento;`,
)() as (
  status: string,
  p: { navegacoes: number; verificacoes: number; fase?: string | null } | null,
) => { atual: number; estados: string[] };

describe('paridade das regras de etapa (servidor x navegador)', () => {
  const casos: [
    string,
    { navegacoes: number; verificacoes: number; fase?: string | null } | null,
  ][] = [
    ['fila', null],
    ['executando', null],
    ['executando', { navegacoes: 0, verificacoes: 0 }],
    ['executando', { navegacoes: 1, verificacoes: 0 }],
    ['executando', { navegacoes: 4, verificacoes: 1 }],
    ['executando', { navegacoes: 19, verificacoes: 137 }],
    ['fila', { navegacoes: 3, verificacoes: 5 }],
    ['executando', { navegacoes: 4, verificacoes: 84, fase: 'acessibilidade' }],
    ['executando', { navegacoes: 4, verificacoes: 84, fase: 'finalizacao' }],
    ['executando', { navegacoes: 4, verificacoes: 84, fase: 'relatorio' }],
    ['executando', { navegacoes: 4, verificacoes: 84, fase: null }],
  ];

  for (const [status, p] of casos) {
    it(`${status} ${JSON.stringify(p)}: mesma etapa e mesmos estados`, () => {
      const servidor = etapasDoAndamento(status as 'fila' | 'executando', p);
      const navegador = estadosNoNavegador(status, p);
      expect(navegador.atual).toBe(servidor.atual);
      expect(navegador.estados).toEqual(servidor.estados);
    });
  }
});
