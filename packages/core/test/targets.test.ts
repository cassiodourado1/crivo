import { describe, expect, it } from 'vitest';
import { resolveTargets, TargetValidationError } from '@validador/core';

const problems = (urls: string[], max = 10): readonly string[] => {
  try {
    resolveTargets(urls, max);
  } catch (error) {
    if (error instanceof TargetValidationError) return error.problems;
    throw error;
  }
  return [];
};

describe('validação das URLs de entrada', () => {
  it('aceita http e https e atribui pageIds estáveis na ordem informada', () => {
    const t = resolveTargets(['https://exemplo.com.br/', 'https://exemplo.com.br/contato'], 10);
    expect(t.origin).toBe('https://exemplo.com.br');
    expect(t.pages).toEqual([
      { pageId: 'p1', url: 'https://exemplo.com.br/' },
      { pageId: 'p2', url: 'https://exemplo.com.br/contato' },
    ]);
  });

  it('recusa esquemas diferentes de http/https com mensagem clara', () => {
    for (const url of ['ftp://exemplo.com.br/', 'file:///etc/passwd', 'javascript:alert(1)']) {
      expect(problems([url])[0]).toMatch(/apenas http e https são aceitos/);
    }
  });

  it('recusa URLs de origens diferentes', () => {
    const p = problems(['https://exemplo.com.br/', 'https://outro.com.br/']);
    expect(p).toEqual([
      'Todas as URLs devem ter a mesma origem (esquema, domínio e porta). Origens recebidas: https://exemplo.com.br, https://outro.com.br.',
    ]);
    expect(problems(['http://exemplo.com.br/', 'https://exemplo.com.br/'])).toHaveLength(1);
    expect(problems(['https://exemplo.com.br/', 'https://exemplo.com.br:8443/'])).toHaveLength(1);
  });

  it('recusa credenciais na URL, URL inválida e lista vazia', () => {
    expect(problems(['https://usuario:senha@exemplo.com.br/'])[0]).toMatch(/credenciais/);
    expect(problems(['não é url'])[0]).toMatch(/não é uma URL válida/);
    expect(problems([])[0]).toBe('Informe ao menos uma URL.');
  });

  it('não ecoa credencial nem token na mensagem de erro', () => {
    const casos = [
      'https://usuario:segredo@exemplo.com.br/x?token=segredo2',
      'ftp://usuario:segredo@exemplo.com.br/x',
      'https://usuario:segredo@exemplo .com.br/x',
    ];
    for (const url of casos) {
      const mensagem = problems([url]).join(' ');
      expect(mensagem).not.toContain('segredo');
      expect(mensagem).not.toContain('usuario');
    }
    expect(problems([casos[0] as string])[0]).toContain('exemplo.com.br');
  });

  it('descarta fragmento e unifica URLs repetidas', () => {
    const t = resolveTargets(
      ['https://exemplo.com.br/a#topo', 'https://exemplo.com.br/a', 'https://exemplo.com.br/a#x'],
      10,
    );
    expect(t.pages).toEqual([{ pageId: 'p1', url: 'https://exemplo.com.br/a' }]);
  });

  it('respeita o limite de páginas', () => {
    const urls = ['a', 'b', 'c'].map((p) => `https://exemplo.com.br/${p}`);
    expect(problems(urls, 2)).toEqual(['No máximo 2 URLs por execução; recebidas 3.']);
  });
});
