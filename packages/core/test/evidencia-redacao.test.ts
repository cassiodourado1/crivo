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

describe('redação de valor sem aspas com espaço unicode', () => {
  it('espaço unicode não encerra o value sem aspas, preservando title', () => {
    // Só branco ASCII do HTML delimita valor sem aspas: U+202F e os
    // demais espaços unicode são caractere do valor, então o sufixo
    // depois deles sai redigido junto e o title seguinte, separado por
    // branco ASCII, fica preservado.
    expect(redactSensitiveHtml('<input type=password value=abc\u202fSEGREDO title=Ajuda>')).toBe(
      '<input type=password value="[redigido]" title=Ajuda>',
    );
    for (const espaco of ['\u000b', '\u2003', '\u2028', '\u202f', '\u3000', '\ufeff']) {
      expect(
        redactSensitiveHtml(`<input type=password value=abc${espaco}SEGREDO title="Ajuda">`),
      ).toBe('<input type=password value="[redigido]" title="Ajuda">');
    }
    expect(redactSensitiveHtml('<input type=password value=\u202fSEGREDO title=Ajuda>')).toBe(
      '<input type=password value="[redigido]" title=Ajuda>',
    );
    // Um `value=` depois do espaço unicode é texto do primeiro valor sem
    // aspas, não um segundo atributo: um único intervalo até o branco
    // ASCII antes do title, que fica preservado por inteiro.
    expect(
      redactSensitiveHtml(
        '<input type=password value=abc\u202fvalue=SEGREDOMUITOLONGO title=Ajuda>',
      ),
    ).toBe('<input type=password value="[redigido]" title=Ajuda>');
    // Um `value` sem `=` depois do espaço unicode também é texto do
    // primeiro valor, não um segundo atributo de intervalo vazio: nada
    // de `[redigido]` colado no title.
    expect(redactSensitiveHtml('<input type=password value=abc\u202fvalue title=Ajuda>')).toBe(
      '<input type=password value="[redigido]" title=Ajuda>',
    );
    // Atributo sem `=` dentro do intervalo não conta para detecção: um
    // `type` vazio ali não mascara o `type=password` seguinte.
    expect(redactSensitiveHtml('<input value=abc\u202ftype type=password>')).toBe(
      '<input value="[redigido]" type=password>',
    );
    // O intervalo sem aspas só encerra em branco ASCII ou `>`: espaço
    // unicode no fim do valor também é caractere dele e sai junto.
    expect(redactSensitiveHtml('<input type=password value=abc\u202f title=Ajuda>')).toBe(
      '<input type=password value="[redigido]" title=Ajuda>',
    );
    // Detecção ampla continua: `type` depois de espaço unicode dentro do
    // intervalo do value ainda torna o campo sensível.
    expect(redactSensitiveHtml('<input value=abc\u202ftype=password>')).toBe(
      '<input value="[redigido]">',
    );
    // Atributo interno com `=` não tem precedência sobre o real seguinte:
    // o value sem aspas é único até branco ASCII ou `>`, então
    // `type=text`/`autocomplete=off` depois do espaço unicode são texto
    // do segredo e não mascaram o campo sensível real.
    expect(redactSensitiveHtml('<input value=SEGREDO\u202ftype=text type=password>')).toBe(
      '<input value="[redigido]" type=password>',
    );
    expect(
      redactSensitiveHtml(
        '<input value=SEGREDO\u202fautocomplete=off autocomplete=current-password>',
      ),
    ).toBe('<input value="[redigido]" autocomplete=current-password>');
    // E o real também vence no sentido contrário: `type=text` real não
    // vira sensível por um `type=password` interno ao value.
    const livreReal = '<input value=abc\u202ftype=password type=text>';
    expect(redactSensitiveHtml(livreReal)).toBe(livreReal);
    // Aspa dentro do value sem aspas é caractere dele, não abertura de
    // valor entre aspas: a leitura do pseudoatributo para no fim do
    // intervalo (branco ASCII) e não consome os atributos reais
    // seguintes, preservados depois da redação.
    expect(
      redactSensitiveHtml('<input value=SEGREDO\u202ftype="text type=password title="Ajuda">'),
    ).toBe('<input value="[redigido]" type=password title="Ajuda">');
    expect(
      redactSensitiveHtml("<input value=SEGREDO\u202ftype='text type=password title='Ajuda'>"),
    ).toBe('<input value="[redigido]" type=password title=\'Ajuda\'>');
    // Idem para um `value=` interno entre aspas: ele não vira segundo
    // intervalo nem consome o `type=password` real seguinte.
    expect(
      redactSensitiveHtml('<input value=SEGREDO\u202fvalue="x type=password title="Ajuda">'),
    ).toBe('<input value="[redigido]" type=password title="Ajuda">');
    // E o real também vence com aspa interna sem fechamento no
    // intervalo: `type="password`/`autocomplete="current-password`
    // internos não tornam sensível o campo real seguinte.
    const livreAspa = '<input value=abc\u202ftype="password type=text title="Ajuda">';
    expect(redactSensitiveHtml(livreAspa)).toBe(livreAspa);
    const livreAutocomplete =
      '<input value=abc\u202fautocomplete="current-password autocomplete=off title="Ajuda">';
    expect(redactSensitiveHtml(livreAutocomplete)).toBe(livreAutocomplete);
    // Pseudoatributo vazio no fim do intervalo (`type=` colado no branco
    // ASCII que encerra o value) não consome o atributo real seguinte: o
    // avanço depois do `=` também para no fim do intervalo, senão o
    // `type=password` real virava valor do pseudoatributo e o segredo
    // saía exposto. Idem `value=`/`autocomplete=` internos vazios.
    expect(redactSensitiveHtml('<input value=SEGREDO\u202ftype= type=password>')).toBe(
      '<input value="[redigido]" type=password>',
    );
    expect(redactSensitiveHtml('<input value=SEGREDO\u202ftype=\ttype=hidden>')).toBe(
      '<input value="[redigido]"\ttype=hidden>',
    );
    expect(redactSensitiveHtml('<input value=SEGREDO\u202fvalue= type=password>')).toBe(
      '<input value="[redigido]" type=password>',
    );
    expect(
      redactSensitiveHtml('<input value=SEGREDO\u202fautocomplete= autocomplete=current-password>'),
    ).toBe('<input value="[redigido]" autocomplete=current-password>');
    // E o real também vence no sentido contrário com pseudoatributo
    // vazio: `type=text` real não vira sensível nem é consumido.
    const livreVazio = '<input value=abc\u202ftype= type=text>';
    expect(redactSensitiveHtml(livreVazio)).toBe(livreVazio);
    // Aspa interna ao value sem aspas também não abre valor entre aspas
    // na busca do fim da tag: o primeiro `>` encerra a primeira tag e a
    // segunda, sensível, é lida e redigida em vez de engolida pela aspa
    // sem fechamento.
    expect(
      redactSensitiveHtml(
        '<input value=abc\u202ftype="text type=text><input type=password value=SEGREDO>',
      ),
    ).toBe('<input value=abc\u202ftype="text type=text><input type=password value="[redigido]">');
    expect(
      redactSensitiveHtml(
        "<input value=abc\u202ftype='text type=text><input type=password value=SEGREDO>",
      ),
    ).toBe('<input value=abc\u202ftype=\'text type=text><input type=password value="[redigido]">');
    // Idem aspa dentro de outro valor sem aspas: o primeiro `>` encerra
    // a tag e a seguinte continua sendo lida.
    expect(
      redactSensitiveHtml(
        '<input title=abc\u202ftype="text type=text><input type=password value=SEGREDO>',
      ),
    ).toBe('<input title=abc\u202ftype="text type=text><input type=password value="[redigido]">');
    // Valor entre aspas de verdade continua protegendo o `>` interno,
    // inclusive com branco em volta do `=`, e o value seguinte é
    // redigido.
    expect(redactSensitiveHtml('<input title="a>b" type=password value=SEGREDO>')).toBe(
      '<input title="a>b" type=password value="[redigido]">',
    );
    expect(redactSensitiveHtml('<input title = "a>b" type = password value = SEGREDO>')).toBe(
      '<input title = "a>b" type = password value = "[redigido]">',
    );
    // Leitura ampla de separadores continua achando o value depois de
    // espaço unicode, sem vazar o segredo.
    expect(redactSensitiveHtml('<input type=password\u202fvalue=SEGREDO>')).toBe(
      '<input type=password\u202fvalue="[redigido]">',
    );
    // Campo não sensível fica intacto, espaço unicode incluído.
    const livre = '<input type=text value=abc\u202fMaria title=Ajuda>';
    expect(redactSensitiveHtml(livre)).toBe(livre);
  });

  it('valor vazio fica intacto, sem corromper o atributo seguinte', () => {
    for (const html of [
      '<input type=password value title=Ajuda>',
      '<input type=password value>',
      '<input type=password value="" title=Ajuda>',
      "<input type=password value='' title=Ajuda>",
      '<input type=password value=>',
      '<input type=password value= >',
    ]) {
      expect(redactSensitiveHtml(html)).toBe(html);
    }
    // Valor vazio duplicado depois de um valor real: só o real é
    // redigido e o title fica preservado por inteiro.
    expect(redactSensitiveHtml('<input type=password value=abc value title=Ajuda>')).toBe(
      '<input type=password value="[redigido]" value title=Ajuda>',
    );
  });
});
