import { describe, expect, it } from 'vitest';
import { redactUrlSecrets } from '@validador/core';

describe('redação de segredo em URL na evidência', () => {
  it.each([
    ['<a href="https://user:s3cr3t@exemplo.test/conta">Conta</a>', 's3cr3t'],
    ['<a href="https://exemplo.test/reset?token=abc123def">Redefinir</a>', 'abc123def'],
    [
      '<img src="https://cdn.exemplo.test/foto.jpg?X-Amz-Signature=deadbeef&expires=9">',
      'deadbeef',
    ],
    ['<form action="/entrar?api_key=xyz789">', 'xyz789'],
    ['<a href="//user:pass@exemplo.test/x">x</a>', 'user:pass'],
    ['<iframe src="https://exemplo.test/embed?access_token=tok123&lang=pt"></iframe>', 'tok123'],
  ])('redige %s', (html, secret) => {
    const out = redactUrlSecrets(html);
    expect(out).not.toContain(secret);
    expect(out).toContain('[redigido]');
  });

  it.each([
    '<a href="https://exemplo.test/produtos?utm_source=news&page=2">Produtos</a>',
    '<a href="/busca?q=token">Buscar</a>',
    '<a href="#token">Ir</a>',
    '<a href="mailto:contato@exemplo.test">E-mail</a>',
    '<a href="tel:+5571999999999">Ligar</a>',
    '<img src="/img/banner.jpg" alt="Banner da campanha">',
  ])('preserva %s', (html) => {
    expect(redactUrlSecrets(html)).toBe(html);
  });
});
