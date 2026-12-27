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

describe('redação de URL: &amp; e parâmetro percent-encoded', () => {
  it.each([
    // Como a URL aparece no HTML: o separador é &amp;, não &.
    ['<a href="/conta?a=1&amp;token=segredo-amp">Conta</a>', 'segredo-amp'],
    ['<a href="/conta?a=1&amp;access_token=segredo-amp2&amp;lang=pt">Conta</a>', 'segredo-amp2'],
    ['<a href="/conta?A=1&AMP;TOKEN=segredo-amp3">Conta</a>', 'segredo-amp3'],
    // Nome do parâmetro percent-encoded, no todo ou em parte.
    ['<a href="/conta?%74oken=segredo-enc">Conta</a>', 'segredo-enc'],
    ['<a href="/conta?access%5Ftoken=segredo-enc2">Conta</a>', 'segredo-enc2'],
    ['<a href="/conta?api%2Dkey=segredo-enc3">Conta</a>', 'segredo-enc3'],
    // Letra maiúscula percent-encoded: %54 é "T", código diferente do "t" (%74).
    ['<a href="/conta?%54oken=SEGREDO">Conta</a>', 'SEGREDO'],
    ['<a href="/conta?%41PI_%4BEY=segredo-enc6">Conta</a>', 'segredo-enc6'],
    // O = percent-encoded e o separador percent-encoded também não escondem.
    ['<a href="/conta?token%3Dsegredo-enc4">Conta</a>', 'segredo-enc4'],
    ['<a href="/conta?a=1%26token%3Dsegredo-enc5">Conta</a>', 'segredo-enc5'],
  ])('redige %s', (html, secret) => {
    const out = redactUrlSecrets(html);
    expect(out).not.toContain(secret);
    expect(out).toContain('[redigido]');
  });

  it('preserva o restante da query ao redor do parâmetro redigido', () => {
    expect(redactUrlSecrets('<a href="/conta?a=1&amp;token=segredo-amp&amp;lang=pt">x</a>')).toBe(
      '<a href="/conta?a=1&amp;token=[redigido]&amp;lang=pt">x</a>',
    );
    expect(redactUrlSecrets('<a href="/busca?tokenize=sim&page=2">x</a>')).toBe(
      '<a href="/busca?tokenize=sim&page=2">x</a>',
    );
  });
});

describe('redação de URL: // na query não é autoridade', () => {
  it('parâmetro sensível depois de next=// sai inteiro, sem expor o trecho após o @', () => {
    const out = redactUrlSecrets(
      '<a href="https://exemplo.test/callback?next=//abc&token=valor@segredo-query">x</a>',
    );
    expect(out).not.toContain('segredo-query');
    expect(out).not.toContain('valor');
    expect(out).toContain('next=//abc');
    expect(out).toContain('token=[redigido]');
  });

  it('preserva // na query sem segredo', () => {
    const html = '<a href="/busca?next=//abc@def">x</a>';
    expect(redactUrlSecrets(html)).toBe(html);
  });

  it('credencial em URL com esquema aninhada na query continua redigida', () => {
    const out = redactUrlSecrets(
      '<a href="/callback?next=https://user:pass@exemplo.test/conta">x</a>',
    );
    expect(out).not.toContain('user:pass');
    expect(out).toContain('next=https://[redigido]@exemplo.test/conta');
  });

  it('href= dentro do valor da query não abre autoridade: query preservada', () => {
    const html = '<a href="/busca?next=href=//abc@def">x</a>';
    expect(redactUrlSecrets(html)).toBe(html);
  });

  it('atributo de verdade sem aspas continua redigido', () => {
    expect(redactUrlSecrets('<a href=//usuario:senha@exemplo.test/x>x</a>')).toBe(
      '<a href=//[redigido]@exemplo.test/x>x</a>',
    );
  });

  it('token com apóstrofo dentro de aspas duplas: sufixo não vaza', () => {
    const out = redactUrlSecrets('<a href="/?token=abc\'SEGREDO&lang=pt">x</a>');
    expect(out).not.toContain('SEGREDO');
    expect(out).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
  });

  it('protocol-relative no início da URL continua redigida', () => {
    expect(redactUrlSecrets('<a href="//user:pass@exemplo.test/x">x</a>')).toBe(
      '<a href="//[redigido]@exemplo.test/x">x</a>',
    );
    expect(redactUrlSecrets('<a href=//user:pass@exemplo.test/x>x</a>')).toBe(
      '<a href=//[redigido]@exemplo.test/x>x</a>',
    );
  });

  it('token com dois apóstrofos internos: sufixo não vaza', () => {
    const out = redactUrlSecrets('<a href="/?token=abc\'\'SEGREDO&lang=pt">x</a>');
    expect(out).not.toContain('SEGREDO');
    expect(out).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const tres = redactUrlSecrets("<a href=\"/?token=abc'''SEGREDO&lang=pt\">x</a>");
    expect(tres).not.toContain('SEGREDO');
    expect(tres).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
  });

  it('token iniciado por apóstrofos: valor inteiro é redigido', () => {
    const out = redactUrlSecrets('<a href="/?token=\'\'SEGREDO&lang=pt">x</a>');
    expect(out).not.toContain('SEGREDO');
    expect(out).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const um = redactUrlSecrets('<a href="/?token=\'SEGREDO&lang=pt">x</a>');
    expect(um).not.toContain('SEGREDO');
    expect(um).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
  });

  it('userinfo em texto HTML depois de tag é redigido', () => {
    expect(redactUrlSecrets('<p>(//usuario:senha@exemplo.test/x)</p>')).toBe(
      '<p>(//[redigido]@exemplo.test/x)</p>',
    );
  });

  it('userinfo fora da autoridade depois de ( na query é preservado', () => {
    const html = '<a href="https://exemplo.test/?next=(//abc@def)">x</a>';
    expect(redactUrlSecrets(html)).toBe(html);
  });

  it('> dentro de atributo com aspas não é fronteira de autoridade', () => {
    // O > é texto do valor da query: abc não é userinfo e fica preservado.
    const html = '<a href="/?next=>(//abc@def)">x</a>';
    expect(redactUrlSecrets(html)).toBe(html);
    const simples = "<a href='/?next=>(//abc@def)'>x</a>";
    expect(redactUrlSecrets(simples)).toBe(simples);
    const direto = '<a href="/?next=>//abc@def">x</a>';
    expect(redactUrlSecrets(direto)).toBe(direto);
  });

  it('> que fecha tag continua fronteira, mesmo com aspas fechadas antes', () => {
    expect(redactUrlSecrets('<p>(//usuario:senha@exemplo.test/x)</p>')).toBe(
      '<p>(//[redigido]@exemplo.test/x)</p>',
    );
    expect(redactUrlSecrets('<div title="x>y">(//usuario:senha@exemplo.test/x)</div>')).toBe(
      '<div title="x>y">(//[redigido]@exemplo.test/x)</div>',
    );
  });

  it('< dentro de atributo com aspas não abre tag: userinfo depois do fechamento é redigido', () => {
    // O < de title="a<b" é texto do valor; quem fecha a tag é o > depois
    // das aspas, e o (//... seguinte é conteúdo com credencial exposta.
    expect(redactUrlSecrets('<p title="a<b">(//usuario:senha@exemplo.test/x)</p>')).toBe(
      '<p title="a<b">(//[redigido]@exemplo.test/x)</p>',
    );
    expect(redactUrlSecrets("<p title='a<b'>(//usuario:senha@exemplo.test/x)</p>")).toBe(
      "<p title='a<b'>(//[redigido]@exemplo.test/x)</p>",
    );
  });

  it('< e > dentro do valor da query não são fronteira: // na query é preservado', () => {
    // O > depois de a<b está dentro das aspas do href: é texto do valor
    // da query, não fechamento de tag, e abc não é userinfo.
    const html = '<a href="/?next=a<b>(//abc@def)">x</a>';
    expect(redactUrlSecrets(html)).toBe(html);
    const simples = "<a href='/?next=a<b>(//abc@def)'>x</a>";
    expect(redactUrlSecrets(simples)).toBe(simples);
    // Fragmento de atributo sem tag também preserva.
    const fragmento = 'href="/?next=a<b>(//abc@def)"';
    expect(redactUrlSecrets(fragmento)).toBe(fragmento);
  });

  it('token com > no sufixo dentro de aspas: valor inteiro é redigido', () => {
    // Dentro do href com aspas, o > é texto do valor: parar nele
    // vazaria o sufixo do token.
    const out = redactUrlSecrets('<a href="/?token=abc>SEGREDO">x</a>');
    expect(out).not.toContain('SEGREDO');
    expect(out).toBe('<a href="/?token=[redigido]">x</a>');
    const comParametro = redactUrlSecrets('<a href="/?token=abc>SEGREDO&lang=pt">x</a>');
    expect(comParametro).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const simples = redactUrlSecrets("<a href='/?token=abc>SEGREDO&lang=pt'>x</a>");
    expect(simples).toBe("<a href='/?token=[redigido]&lang=pt'>x</a>");
    // < dentro das aspas também é texto do valor do token.
    const menor = redactUrlSecrets('<a href="/?token=abc<SEGREDO&lang=pt">x</a>');
    expect(menor).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    // Sem aspas, o > fecha a tag e o que segue é conteúdo, não token.
    expect(redactUrlSecrets('<a href=/?token=abc>texto</a>')).toBe(
      '<a href=/?token=[redigido]>texto</a>',
    );
  });

  it('token começando com > ou < dentro de aspas: valor inteiro é redigido', () => {
    // O valor já começa com >/<: exigir um caractere válido antes de
    // estender pelo contexto de aspas preservava o segredo inteiro.
    const maior = redactUrlSecrets('<a href="/?token=>SEGREDO">x</a>');
    expect(maior).not.toContain('SEGREDO');
    expect(maior).toBe('<a href="/?token=[redigido]">x</a>');
    const comParametro = redactUrlSecrets('<a href="/?token=>SEGREDO&lang=pt">x</a>');
    expect(comParametro).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const simples = redactUrlSecrets("<a href='/?token=>SEGREDO&lang=pt'>x</a>");
    expect(simples).toBe("<a href='/?token=[redigido]&lang=pt'>x</a>");
    const menor = redactUrlSecrets('<a href="/?token=<SEGREDO&lang=pt">x</a>');
    expect(menor).not.toContain('SEGREDO');
    expect(menor).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const menorSimples = redactUrlSecrets("<a href='/?token=<SEGREDO'>x</a>");
    expect(menorSimples).toBe("<a href='/?token=[redigido]'>x</a>");
    // Sem aspas, >/< inicial é fronteira de tag/texto, não valor: preserva.
    expect(redactUrlSecrets('<a href=/?token=>texto</a>')).toBe('<a href=/?token=>texto</a>');
    expect(redactUrlSecrets('<a href=/?token=<texto</a>')).toBe('<a href=/?token=<texto</a>');
    // Token vazio: o > depois das aspas de fechamento é conteúdo, preserva.
    expect(redactUrlSecrets('<a href="/?token=">texto</a>')).toBe('<a href="/?token=">texto</a>');
  });

  it('quebra de linha entre = e aspas não esconde o token', () => {
    // href=<newline>"...": as aspas depois da quebra abrem o valor do
    // atributo, então o > dentro dele é texto do token, não fechamento.
    const out = redactUrlSecrets('<a href=\n"/?token=abc>SEGREDO&lang=pt">x</a>');
    expect(out).not.toContain('SEGREDO');
    expect(out).toBe('<a href=\n"/?token=[redigido]&lang=pt">x</a>');
    const simples = redactUrlSecrets("<a href=\r\n'/?token=abc>SEGREDO&lang=pt'>x</a>");
    expect(simples).toBe("<a href=\r\n'/?token=[redigido]&lang=pt'>x</a>");
    const fragmento = redactUrlSecrets("href=\n'/?token=abc>SEGREDO&lang=pt'");
    expect(fragmento).toBe("href=\n'/?token=[redigido]&lang=pt'");
    // Quebra entre o = do parâmetro e as aspas/valor também não esconde.
    expect(redactUrlSecrets('/?token=\n"abc>SEGREDO"')).toBe('/?token=[redigido]"');
    const dentro = redactUrlSecrets('<a href="/?token=\nabc>SEGREDO&lang=pt">x</a>');
    expect(dentro).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const maior = redactUrlSecrets('<a href="/?token=\n>SEGREDO&lang=pt">x</a>');
    expect(maior).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
  });

  it('quebra de linha dentro das aspas depois de > não vaza o sufixo', () => {
    // Dentro do href com aspas, a quebra é removida da URL: o SEGREDO
    // depois dela continua sendo o valor do token.
    const out = redactUrlSecrets('<a href="/?token=>\nSEGREDO">x</a>');
    expect(out).not.toContain('SEGREDO');
    expect(out).toBe('<a href="/?token=[redigido]">x</a>');
    const comParametro = redactUrlSecrets('<a href="/?token=>\r\nSEGREDO&lang=pt">x</a>');
    expect(comParametro).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const simples = redactUrlSecrets("<a href='/?token=>\nSEGREDO&lang=pt'>x</a>");
    expect(simples).toBe("<a href='/?token=[redigido]&lang=pt'>x</a>");
    const fragmento = redactUrlSecrets('href="/?token=>\nSEGREDO"');
    expect(fragmento).toBe('href="/?token=[redigido]"');
    const sufixo = redactUrlSecrets('<a href="/?token=abc>\nSEGREDO&lang=pt">x</a>');
    expect(sufixo).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    // Quebra antes do próximo parâmetro não consome o restante.
    const parametro = redactUrlSecrets('<a href="/?token=abc\n&lang=pt">x</a>');
    expect(parametro).toBe('<a href="/?token=[redigido]\n&lang=pt">x</a>');
  });

  it('token vazio sem aspas não consome o atributo da linha seguinte', () => {
    // Sem aspas, a quebra encerra o valor do href: title é atributo
    // seguinte, não valor do token, e fica preservado.
    const html = '<a href=/?token=\ntitle="Ajuda">x</a>';
    expect(redactUrlSecrets(html)).toBe(html);
    const fragmento = 'href=/?token=\ntitle="Ajuda"';
    expect(redactUrlSecrets(fragmento)).toBe(fragmento);
    const simples = "<a href=/?token=\r\ntitle='Ajuda'>x</a>";
    expect(redactUrlSecrets(simples)).toBe(simples);
    const semAspas = '<a href=/?token=\ntitle=Ajuda>x</a>';
    expect(redactUrlSecrets(semAspas)).toBe(semAspas);
    const booleano = '<a href=/?token=\nhidden>x</a>';
    expect(redactUrlSecrets(booleano)).toBe(booleano);
    const espacado = 'href=/?token=\ntitle = "Ajuda"';
    expect(redactUrlSecrets(espacado)).toBe(espacado);
    // Preservar o atributo não esconde parâmetro sensível dentro dele.
    expect(redactUrlSecrets('<a href=/?token=\ntitle="/?token=SEGREDO">x</a>')).toBe(
      '<a href=/?token=\ntitle="/?token=[redigido]">x</a>',
    );
    // Dentro das aspas, o mesmo texto é valor do token e é redigido.
    expect(redactUrlSecrets('<a href="/?token=\ntitle=SEGREDO">x</a>')).toBe(
      '<a href="/?token=[redigido]">x</a>',
    );
    // Fora de HTML, forma de atributo depois da quebra é o valor do
    // token: URL avulsa redige, SEGREDO= não é atributo seguinte.
    expect(redactUrlSecrets('https://exemplo.test/?token=\nSEGREDO=')).toBe(
      'https://exemplo.test/?token=[redigido]',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=\ntitle="Ajuda"')).toBe(
      'https://exemplo.test/?token=[redigido]"',
    );
  });

  it('tabulação entre = e valor não esconde o token', () => {
    // O navegador remove tab da URL: em URL avulsa e dentro das aspas do
    // href, o SEGREDO depois da tabulação é o valor do parâmetro.
    expect(redactUrlSecrets('https://exemplo.test/?token=\tSEGREDO=')).toBe(
      'https://exemplo.test/?token=[redigido]',
    );
    const href = redactUrlSecrets('<a href="/?token=\tSEGREDO&lang=pt">x</a>');
    expect(href).not.toContain('SEGREDO');
    expect(href).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const simples = redactUrlSecrets("<a href='/?token=\tSEGREDO&lang=pt'>x</a>");
    expect(simples).toBe("<a href='/?token=[redigido]&lang=pt'>x</a>");
    const fragmento = redactUrlSecrets('href="/?token=\tSEGREDO"');
    expect(fragmento).toBe('href="/?token=[redigido]"');
    // Fora de HTML, forma de atributo depois da tabulação é o valor do
    // token: URL avulsa redige, como já fazia com quebra de linha.
    expect(redactUrlSecrets('https://exemplo.test/?token=\ttitle="Ajuda"')).toBe(
      'https://exemplo.test/?token=[redigido]"',
    );
    // Sem aspas, a tabulação encerra o valor do href: title é atributo
    // seguinte, não valor do token, e fica preservado.
    const html = '<a href=/?token=\ttitle="Ajuda">x</a>';
    expect(redactUrlSecrets(html)).toBe(html);
    const fragmentoSemAspas = 'href=/?token=\ttitle="Ajuda"';
    expect(redactUrlSecrets(fragmentoSemAspas)).toBe(fragmentoSemAspas);
    // Preservar o atributo não esconde parâmetro sensível dentro dele.
    expect(redactUrlSecrets('<a href=/?token=\ttitle="/?token=SEGREDO">x</a>')).toBe(
      '<a href=/?token=\ttitle="/?token=[redigido]">x</a>',
    );
  });

  it('quebra/tabulação depois do valor em URL avulsa não vaza o sufixo', () => {
    // `new URL` remove tab/CR/LF da URL inteira: token=abc<quebra>SEGREDO=
    // é um valor só, e redigir só o abc deixava o SEGREDO exposto.
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\nSEGREDO=')).toBe(
      'https://exemplo.test/?token=[redigido]',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\tSEGREDO=&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\r\nSEGREDO=')).toBe(
      'https://exemplo.test/?token=[redigido]',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\ndef\tSEGREDO=')).toBe(
      'https://exemplo.test/?token=[redigido]',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\n"SEGREDO"')).toBe(
      'https://exemplo.test/?token=[redigido]"',
    );
    // Fora de HTML, forma de atributo depois da quebra é sufixo do valor.
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\ntitle="Ajuda"')).toBe(
      'https://exemplo.test/?token=[redigido]"',
    );
    // Separador antes do próximo parâmetro não consome o restante.
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\n&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]\n&lang=pt',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\t&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]\t&lang=pt',
    );
    // Sem aspas dentro da tag, a quebra encerra o href: o abc é redigido
    // e o title seguinte fica preservado; idem no fragmento de atributo.
    expect(redactUrlSecrets('<a href=/?token=abc\ntitle="Ajuda">x</a>')).toBe(
      '<a href=/?token=[redigido]\ntitle="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('href=/?token=abc\ttitle="Ajuda"')).toBe(
      'href=/?token=[redigido]\ttitle="Ajuda"',
    );
  });

  it('espaço dentro das aspas não vaza o sufixo do token', () => {
    // Dentro do href com aspas, o espaço faz parte do valor da URL (o
    // navegador o percent-encoda): o trecho depois dele continua sendo o
    // token e só o & separa o parâmetro seguinte, que fica preservado.
    const out = redactUrlSecrets('<a href="/?token=abc def&lang=pt">x</a>');
    expect(out).not.toContain('def');
    expect(out).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    const simples = redactUrlSecrets("<a href='/?token=abc def&lang=pt'>x</a>");
    expect(simples).toBe("<a href='/?token=[redigido]&lang=pt'>x</a>");
    const fragmento = redactUrlSecrets('href="/?token=abc def ghi&lang=pt"');
    expect(fragmento).toBe('href="/?token=[redigido]&lang=pt"');
    const amp = redactUrlSecrets('<a href="/?token=abc def&amp;lang=pt">x</a>');
    expect(amp).toBe('<a href="/?token=[redigido]&amp;lang=pt">x</a>');
    const semParametro = redactUrlSecrets('<a href="/?token=abc def">x</a>');
    expect(semParametro).toBe('<a href="/?token=[redigido]">x</a>');
    const fragmentoUrl = redactUrlSecrets('<a href="/?token=abc def#secao">x</a>');
    expect(fragmentoUrl).toBe('<a href="/?token=[redigido]#secao">x</a>');
    // Espaço logo depois do = também é valor dentro das aspas.
    const inicial = redactUrlSecrets('<a href="/?token= abc&lang=pt">x</a>');
    expect(inicial).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    // Dentro das aspas, forma de atributo depois do espaço é sufixo do
    // valor, como já era depois de quebra de linha.
    const atributoDentro = redactUrlSecrets('<a href="/?token=abc title=SEGREDO&lang=pt">x</a>');
    expect(atributoDentro).toBe('<a href="/?token=[redigido]&lang=pt">x</a>');
    // Espaço antes do próximo parâmetro ou do fechamento não consome o
    // restante da query nem o atributo seguinte.
    expect(redactUrlSecrets('<a href="/?token=abc &lang=pt">x</a>')).toBe(
      '<a href="/?token=[redigido] &lang=pt">x</a>',
    );
    expect(redactUrlSecrets('<a href="/?token=abc " title="Ajuda">x</a>')).toBe(
      '<a href="/?token=[redigido] " title="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('<a href="/?token=abc def" title="Ajuda">x</a>')).toBe(
      '<a href="/?token=[redigido]" title="Ajuda">x</a>',
    );
    // Fora das aspas, em atributo sem aspas e em texto livre, o espaço
    // encerra o valor: o title seguinte e a palavra depois da URL ficam
    // preservados. URL avulsa/campo inteiro é o caso seguinte.
    expect(redactUrlSecrets('<a href=/?token=abc title="Ajuda">x</a>')).toBe(
      '<a href=/?token=[redigido] title="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('<a href=/?token= title="Ajuda">x</a>')).toBe(
      '<a href=/?token= title="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('href=/?token= title="Ajuda"')).toBe('href=/?token= title="Ajuda"');
    expect(redactUrlSecrets('Veja https://exemplo.test/?token=abc def&lang=pt no relatório')).toBe(
      'Veja https://exemplo.test/?token=[redigido] def&lang=pt no relatório',
    );
    const livre = 'Veja https://exemplo.test/?token= SEGREDO no relatório';
    expect(redactUrlSecrets(livre)).toBe(livre);
  });

  it('espaço em URL avulsa/campo inteiro é parte do valor e não vaza o sufixo', () => {
    // Campo de URL dos findings (requestedUrl/finalUrl/requestedUrls): o
    // espaço interno é percent-encodado na URL, então o trecho depois
    // dele continua sendo o token; só o parâmetro seguinte fica.
    const out = redactUrlSecrets('https://exemplo.test/?token=abc def&lang=pt');
    expect(out).not.toContain('def');
    expect(out).toBe('https://exemplo.test/?token=[redigido]&lang=pt');
    expect(redactUrlSecrets('https://exemplo.test/?token= SEGREDO')).toBe(
      'https://exemplo.test/?token=[redigido]',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token= SEGREDO&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=abc def ghi&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=abc def#secao')).toBe(
      'https://exemplo.test/?token=[redigido]#secao',
    );
    // Espaço antes do próximo parâmetro não consome o restante.
    expect(redactUrlSecrets('https://exemplo.test/?token=abc &lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido] &lang=pt',
    );
    // Forma de atributo depois do espaço é sufixo do valor no campo
    // inteiro, não atributo seguinte: redige junto, como dentro das aspas.
    expect(redactUrlSecrets('https://exemplo.test/?token=abc title=SEGREDO&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    // Relativa e protocol-relative avulsas também são a string inteira.
    expect(redactUrlSecrets('/busca?token=abc def&lang=pt')).toBe(
      '/busca?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('//exemplo.test/?token=abc def&lang=pt')).toBe(
      '//exemplo.test/?token=[redigido]&lang=pt',
    );
    // O modo explícito distingue o campo da leitura de texto livre:
    // true cobre relativo sem barra inicial, false preserva o sufixo.
    expect(redactUrlSecrets('busca?token=abc def&lang=pt', { urlInteira: true })).toBe(
      'busca?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('busca?token= SEGREDO', { urlInteira: true })).toBe(
      'busca?token=[redigido]',
    );
    expect(
      redactUrlSecrets('https://exemplo.test/?token=abc def&lang=pt', { urlInteira: false }),
    ).toBe('https://exemplo.test/?token=[redigido] def&lang=pt');
    // `<`/`>` e aspas internas também são texto do valor no campo inteiro.
    expect(redactUrlSecrets('https://exemplo.test/?token=abc>SEGREDO&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=>SEGREDO&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=abc"SEGREDO&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    // Credencial com espaço na autoridade do campo inteiro sai inteira;
    // em texto livre o espaço encerra a URL como escrita e fica.
    expect(redactUrlSecrets('https://usuario:senha com espaco@exemplo.test/conta')).toBe(
      'https://[redigido]@exemplo.test/conta',
    );
    const livre = 'Veja https://usuario:senha com espaco@exemplo.test/conta no relatório';
    expect(redactUrlSecrets(livre)).toBe(livre);
  });

  it('NBSP logo depois do = não esconde o token, preservando lang', () => {
    // NBSP (U+00A0) é \s para a classe do valor, mas não separa atributo
    // nem palavra: sem ele no casamento, o parâmetro inteiro escapava e
    // o segredo saía exposto na URL avulsa/findings. Ele faz parte do
    // valor, então redige em URL avulsa, dentro de aspas e em atributo
    // sem aspas, e só o parâmetro seguinte fica.
    expect(redactUrlSecrets('https://exemplo.test/?token=\u00a0SEGREDO&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('busca?token=\u00a0SEGREDO&lang=pt', { urlInteira: true })).toBe(
      'busca?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('<a href="/?token=\u00a0SEGREDO&lang=pt">x</a>')).toBe(
      '<a href="/?token=[redigido]&lang=pt">x</a>',
    );
    expect(redactUrlSecrets("<a href='/?token=\u00a0SEGREDO&lang=pt'>x</a>")).toBe(
      "<a href='/?token=[redigido]&lang=pt'>x</a>",
    );
    // Sem aspas o NBSP não encerra o atributo: o trecho depois dele
    // continua sendo o valor do href, não um atributo seguinte.
    expect(redactUrlSecrets('<a href=/?token=\u00a0SEGREDO&lang=pt>x</a>')).toBe(
      '<a href=/?token=[redigido]&lang=pt>x</a>',
    );
    // NBSP interno, depois de valor já iniciado, também é sufixo do
    // token na URL avulsa e dentro das aspas.
    expect(redactUrlSecrets('https://exemplo.test/?token=abc\u00a0SEGREDO&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('<a href="/?token=abc\u00a0SEGREDO&lang=pt">x</a>')).toBe(
      '<a href="/?token=[redigido]&lang=pt">x</a>',
    );
    // Sem aspas, o NBSP interno também não encerra o href: redige o
    // valor inteiro, preservando o lang e o title seguinte, separado
    // por espaço de verdade; idem sem lang e no fragmento de atributo.
    expect(redactUrlSecrets('<a href=/?token=abc\u00a0SEGREDO&lang=pt title="Ajuda">x</a>')).toBe(
      '<a href=/?token=[redigido]&lang=pt title="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('<a href=/?token=abc\u00a0SEGREDO title="Ajuda">x</a>')).toBe(
      '<a href=/?token=[redigido] title="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('href=/?token=abc\u00a0SEGREDO\u00a0OUTRO&lang=pt title="Ajuda"')).toBe(
      'href=/?token=[redigido]&lang=pt title="Ajuda"',
    );
    // NBSP interno sem valor depois dele não consome lang nem title.
    expect(redactUrlSecrets('<a href=/?token=abc\u00a0&lang=pt title="Ajuda">x</a>')).toBe(
      '<a href=/?token=[redigido]\u00a0&lang=pt title="Ajuda">x</a>',
    );
    // NBSP sem valor depois dele não consome o parâmetro seguinte.
    expect(redactUrlSecrets('https://exemplo.test/?token=\u00a0&lang=pt')).toBe(
      'https://exemplo.test/?token=\u00a0&lang=pt',
    );
    expect(redactUrlSecrets('<a href="/?token=\u00a0&lang=pt">x</a>')).toBe(
      '<a href="/?token=\u00a0&lang=pt">x</a>',
    );
  });

  it('espaço unicode não encerra valor sem aspas, preservando lang e title', () => {
    // Só branco ASCII do HTML delimita valor de atributo sem aspas:
    // U+202F e os demais espaços unicode são caractere do valor, então
    // o sufixo depois deles é o próprio segredo e sai redigido junto,
    // preservando o parâmetro seguinte e o atributo seguinte, separados
    // por `&` e por branco ASCII.
    expect(redactUrlSecrets('<a href=/?token=abc\u202fSEGREDO&lang=pt title=Ajuda>x</a>')).toBe(
      '<a href=/?token=[redigido]&lang=pt title=Ajuda>x</a>',
    );
    expect(redactUrlSecrets('<a href=/?token=\u202fSEGREDO&lang=pt title="Ajuda">x</a>')).toBe(
      '<a href=/?token=[redigido]&lang=pt title="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('href=/?token=abc\u202fSEGREDO\u2003OUTRO&lang=pt title="Ajuda"')).toBe(
      'href=/?token=[redigido]&lang=pt title="Ajuda"',
    );
    // Todos os espaços que o \s do JS reconhece além do branco ASCII.
    for (const espaco of [
      '\u000b',
      '\u00a0',
      '\u1680',
      '\u2000',
      '\u2003',
      '\u200a',
      '\u2028',
      '\u2029',
      '\u202f',
      '\u205f',
      '\u3000',
      '\ufeff',
    ]) {
      expect(
        redactUrlSecrets(`<a href=/?token=abc${espaco}SEGREDO&lang=pt title="Ajuda">x</a>`),
      ).toBe('<a href=/?token=[redigido]&lang=pt title="Ajuda">x</a>');
      expect(redactUrlSecrets(`<a href=/?token=${espaco}SEGREDO&lang=pt title="Ajuda">x</a>`)).toBe(
        '<a href=/?token=[redigido]&lang=pt title="Ajuda">x</a>',
      );
    }
    // Dentro de aspas e na URL avulsa o espaço unicode também é valor.
    expect(redactUrlSecrets('<a href="/?token=abc\u202fSEGREDO&lang=pt">x</a>')).toBe(
      '<a href="/?token=[redigido]&lang=pt">x</a>',
    );
    expect(redactUrlSecrets('https://exemplo.test/?token=\u202fSEGREDO&lang=pt')).toBe(
      'https://exemplo.test/?token=[redigido]&lang=pt',
    );
    // Espaço unicode sem valor depois dele não consome lang nem title.
    expect(redactUrlSecrets('<a href=/?token=abc\u202f&lang=pt title="Ajuda">x</a>')).toBe(
      '<a href=/?token=[redigido]\u202f&lang=pt title="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('<a href=/?token=abc\u202f title="Ajuda">x</a>')).toBe(
      '<a href=/?token=[redigido]\u202f title="Ajuda">x</a>',
    );
    expect(redactUrlSecrets('<a href=/?token=\u202f&lang=pt title="Ajuda">x</a>')).toBe(
      '<a href=/?token=\u202f&lang=pt title="Ajuda">x</a>',
    );
    // Tabulação removida da URL não expõe sufixo depois de espaço
    // unicode em texto livre; num fragmento, title depois de tabulação
    // e espaço unicode continua atributo seguinte preservado.
    expect(redactUrlSecrets('Veja https://exemplo.test/?token=abc\t\u202fSEGREDO&lang=pt')).toBe(
      'Veja https://exemplo.test/?token=[redigido]&lang=pt',
    );
    expect(redactUrlSecrets('href=/?token=abc\t\u202ftitle="Ajuda"')).toBe(
      'href=/?token=[redigido]\t\u202ftitle="Ajuda"',
    );
    expect(redactUrlSecrets('href=/?token=\n\u202ftitle="Ajuda"')).toBe(
      'href=/?token=\n\u202ftitle="Ajuda"',
    );
    // Aspas depois de espaço unicode são caractere do valor sem aspas,
    // não abertura de valor entre aspas: o `>` fecha a tag e o texto
    // seguinte fica preservado.
    expect(redactUrlSecrets('<a href=\u202f"/?token=abc>SEGREDO&lang=pt">x</a>')).toBe(
      '<a href=\u202f"/?token=[redigido]>SEGREDO&lang=pt">x</a>',
    );
    // Credencial com espaço unicode no userinfo de href sem aspas idem,
    // preservando host e title.
    expect(
      redactUrlSecrets('<a href=//usuario:senha\u202fSEGREDO@exemplo.test/x title=Ajuda>x</a>'),
    ).toBe('<a href=//[redigido]@exemplo.test/x title=Ajuda>x</a>');
    expect(redactUrlSecrets('<a href=https://usuario:senha\u202f@exemplo.test/x>x</a>')).toBe(
      '<a href=https://[redigido]@exemplo.test/x>x</a>',
    );
  });

  it('atributo de verdade protocol-relative continua redigido', () => {
    expect(redactUrlSecrets('<a href=//usuario:senha@exemplo.test/x>x</a>')).toBe(
      '<a href=//[redigido]@exemplo.test/x>x</a>',
    );
    expect(redactUrlSecrets('<img src="//usuario:senha@exemplo.test/x">')).toBe(
      '<img src="//[redigido]@exemplo.test/x">',
    );
    // Abertura de verdade, com fronteira antes dela, também é autoridade.
    expect(redactUrlSecrets('url(//usuario:senha@exemplo.test/x)')).toBe(
      'url(//[redigido]@exemplo.test/x)',
    );
    expect(redactUrlSecrets('(//usuario:senha@exemplo.test/x)')).toBe(
      '(//[redigido]@exemplo.test/x)',
    );
  });
});
