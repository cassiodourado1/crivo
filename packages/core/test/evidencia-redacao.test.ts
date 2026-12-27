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
