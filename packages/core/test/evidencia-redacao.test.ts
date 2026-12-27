import { describe, expect, it } from 'vitest';
import { redactSensitiveHtml } from '@validador/core';

describe('redação de valor sensível na evidência', () => {
  it.each([
    '<input type="password" value="segredo1">',
    '<input value="segredo2" type="password">',
    "<input type='PASSWORD' value='segredo3'>",
    '<input type=hidden name="csrf" value="segredo4">',
    '<input type="text" autocomplete="one-time-code" value="segredo5">',
    '<input autocomplete="current-password" value="segredo6">',
  ])('redige %s', (html) => {
    const out = redactSensitiveHtml(html);
    expect(out).not.toMatch(/segredo\d/);
    expect(out).toContain('value="[redigido]"');
  });

  it.each([
    '<input type="text" value="Maria">',
    '<input type="email" value="a@b.com">',
    '<input type="checkbox" value="sim" checked>',
    '<input type="submit" value="Enviar">',
    '<img alt="value=segredo" src="/x.png">',
    '<input type="search" value="acessibilidade">',
  ])('preserva %s', (html) => {
    expect(redactSensitiveHtml(html)).toBe(html);
  });
});

describe('redação estrutural: data-value e > dentro de aspas', () => {
  it.each([
    // data-value não é value: o value de verdade, depois dele, é redigido e
    // o data-value fica intacto.
    [
      '<input type="password" data-value="visivel" value="segredo-data">',
      '<input type="password" data-value="visivel" value="[redigido]">',
    ],
    [
      '<input type="hidden" value="segredo-data2" data-value="visivel2">',
      '<input type="hidden" value="[redigido]" data-value="visivel2">',
    ],
    // Sem atributo value, nada é redigido: data-value sozinho não conta.
    [
      '<input type="password" data-value="visivel3">',
      '<input type="password" data-value="visivel3">',
    ],
    // `>` dentro de valor entre aspas não encerra a tag: o value depois dele
    // continua sendo encontrado e redigido.
    [
      '<input type="password" title="a > b" value="segredo-maior">',
      '<input type="password" title="a > b" value="[redigido]">',
    ],
    [
      "<input type='hidden' data-note='x>y' value='segredo-maior2'>",
      "<input type='hidden' data-note='x>y' value=\"[redigido]\">",
    ],
    // value= dentro do valor de outro atributo não é atributo value.
    [
      '<input type="password" title="value=exemplo" value="segredo-titulo">',
      '<input type="password" title="value=exemplo" value="[redigido]">',
    ],
    // data-type não torna o campo sensível.
    [
      '<input type="text" data-type="password" value="Maria">',
      '<input type="text" data-type="password" value="Maria">',
    ],
    // Valor entre aspas contendo > é redigido por inteiro.
    [
      '<input type="password" value="segredo>com-maior">',
      '<input type="password" value="[redigido]">',
    ],
  ])('%s', (html, esperado) => {
    expect(redactSensitiveHtml(html)).toBe(esperado);
  });
});
