import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../lib/config.ts';
import { chaveSessaoContato, registrarContato } from '../lib/contato.ts';
import { openDb } from '../lib/db.ts';
import { processarNotificacoes, reativarNotificacoes } from '../lib/notificacao.ts';

const dir = mkdtempSync(join(tmpdir(), 'notificacao-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const cfgComEmail = () =>
  loadConfig({
    VALIDADOR_EMAIL_TOKEN: 'token-teste',
    VALIDADOR_EMAIL_REMETENTE: 'avisos@exemplo.com.br',
    VALIDADOR_EMAIL_DESTINO: 'destino@exemplo.com.br',
  });

function bancoComContato(notificar = true) {
  const db = openDb(join(dir, `${crypto.randomUUID()}.db`));
  const r = registrarContato(db, {
    valores: {
      nome: 'Pessoa Teste',
      email: 'visitante@exemplo.com',
      empresaSite: '',
      assunto: 'consultoria',
      mensagem: 'Mensagem secreta do visitante.',
    },
    envioId: crypto.randomUUID(),
    chaveSessao: chaveSessaoContato('csrf-teste'),
    limites: { porSessaoHora: 3, globalHora: 30, intervaloSegundos: 0 },
    notificar,
  });
  if (!r.ok) throw new Error('registro falhou');
  return { db, id: r.id };
}

describe('configuração do aviso por e-mail', () => {
  it('sem variáveis, aviso desligado', () => {
    expect(loadConfig({}).emailNotificacao).toBeNull();
  });
  it('configuração parcial é erro, não silêncio', () => {
    expect(() => loadConfig({ VALIDADOR_EMAIL_TOKEN: 'x' })).toThrow(/incompleta/);
    expect(() => loadConfig({ VALIDADOR_EMAIL_API_URL: 'https://api.exemplo.com' })).toThrow(
      /incompleta/,
    );
    expect(() =>
      loadConfig({
        VALIDADOR_EMAIL_TOKEN: '   ',
        VALIDADOR_EMAIL_REMETENTE: 'a@exemplo.com',
        VALIDADOR_EMAIL_DESTINO: 'b@exemplo.com',
      }),
    ).toThrow(/incompleta/);
  });
  it('API fora de HTTPS é recusada', () => {
    expect(() =>
      loadConfig({
        VALIDADOR_EMAIL_TOKEN: 'x',
        VALIDADOR_EMAIL_REMETENTE: 'a@exemplo.com',
        VALIDADOR_EMAIL_DESTINO: 'b@exemplo.com',
        VALIDADOR_EMAIL_API_URL: 'http://api.exemplo.com/emails',
      }),
    ).toThrow(/HTTPS/);
  });
});

describe('processarNotificacoes', () => {
  it('envia aviso só com ID e assunto, sem dado do visitante', async () => {
    const { db, id } = bancoComContato();
    const chamadas: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      chamadas.push({ url, init });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    expect(await processarNotificacoes(db, cfgComEmail(), new Date(), fetchFn)).toBe(1);
    expect(chamadas).toHaveLength(1);
    const corpo = JSON.parse(String(chamadas[0]?.init.body)) as Record<string, unknown>;
    expect(corpo.to).toEqual(['destino@exemplo.com.br']);
    expect(String(corpo.text)).toContain(id);
    expect(String(corpo.text)).not.toContain('Consultoria');
    expect(chamadas[0]?.init.redirect).toBe('error');
    expect(String(corpo.text)).not.toContain('visitante@exemplo.com');
    expect(String(corpo.text)).not.toContain('Mensagem secreta');
    expect(corpo).not.toHaveProperty('reply_to');
    const linha = db
      .prepare('SELECT enviada_em FROM notificacoes_contato WHERE contato_id = ?')
      .get(id) as { enviada_em: string | null };
    expect(linha.enviada_em).not.toBeNull();
    // Segunda passada não reenvia.
    expect(await processarNotificacoes(db, cfgComEmail(), new Date(), fetchFn)).toBe(0);
    db.close();
  });

  it('falha transitória agenda retry e depois envia', async () => {
    const { db, id } = bancoComContato();
    const agora = new Date();
    const falha = (async () => new Response('erro', { status: 503 })) as typeof fetch;
    expect(await processarNotificacoes(db, cfgComEmail(), agora, falha)).toBe(0);
    const linha = db
      .prepare(
        'SELECT tentativas, proxima_tentativa FROM notificacoes_contato WHERE contato_id = ?',
      )
      .get(id) as { tentativas: number; proxima_tentativa: string | null };
    expect(linha.tentativas).toBe(1);
    expect(linha.proxima_tentativa).not.toBeNull();
    const ok = (async () => new Response('{}', { status: 200 })) as typeof fetch;
    const depois = new Date(agora.getTime() + 61_000);
    expect(await processarNotificacoes(db, cfgComEmail(), depois, ok)).toBe(1);
    db.close();
  });

  it('sem configuração, nada é enfileirado nem enviado', async () => {
    const { db } = bancoComContato(false);
    const n = db.prepare('SELECT COUNT(*) AS n FROM notificacoes_contato').get() as { n: number };
    expect(n.n).toBe(0);
    expect(await processarNotificacoes(db, loadConfig({}))).toBe(0);
    db.close();
  });
});

describe('concorrência e recuperação', () => {
  it('processamentos simultâneos enviam um aviso só', async () => {
    const { db } = bancoComContato();
    let chamadas = 0;
    const lento = (async () => {
      chamadas++;
      await new Promise((r) => setTimeout(r, 50));
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const agora = new Date();
    const resultados = await Promise.all([
      processarNotificacoes(db, cfgComEmail(), agora, lento),
      processarNotificacoes(db, cfgComEmail(), agora, lento),
    ]);
    expect(chamadas).toBe(1);
    expect(resultados.reduce((a, b) => a + b, 0)).toBe(1);
    db.close();
  });

  it('falha definitiva pode ser reativada pelo admin', async () => {
    const { db } = bancoComContato();
    const negado = (async () => new Response('erro', { status: 401 })) as typeof fetch;
    expect(await processarNotificacoes(db, cfgComEmail(), new Date(), negado)).toBe(0);
    expect(reativarNotificacoes(db)).toBe(1);
    const ok = (async () => new Response('{}', { status: 200 })) as typeof fetch;
    expect(await processarNotificacoes(db, cfgComEmail(), new Date(), ok)).toBe(1);
    db.close();
  });
});

describe('recuperação de reserva', () => {
  it('reserva expirada volta a ser processada com a mesma chave de idempotência', async () => {
    const { db, id } = bancoComContato();
    const chaves: (string | null)[] = [];
    let vez = 0;
    const fetchFn = (async (_url: string, init: RequestInit) => {
      chaves.push(new Headers(init.headers).get('idempotency-key'));
      vez++;
      return vez === 1
        ? new Response('erro', { status: 503 })
        : new Response('{}', { status: 200 });
    }) as typeof fetch;
    const agora = new Date();
    expect(await processarNotificacoes(db, cfgComEmail(), agora, fetchFn)).toBe(0);
    // Simula queda com reserva vencida e retry vencido.
    db.prepare(
      'UPDATE notificacoes_contato SET proxima_tentativa = ?, reservada_ate = ? WHERE contato_id = ?',
    ).run(agora.toISOString(), new Date(agora.getTime() - 1000).toISOString(), id);
    expect(await processarNotificacoes(db, cfgComEmail(), agora, fetchFn)).toBe(1);
    expect(chaves).toEqual([`contato-${id}`, `contato-${id}`]);
    db.close();
  });
});

describe('reserva por item e queda após aceite', () => {
  it('segundo item reserva a partir do seu próprio início', async () => {
    const { db, id: id1 } = bancoComContato();
    const r2 = registrarContato(db, {
      valores: {
        nome: 'Outra Pessoa',
        email: 'outra@exemplo.com',
        empresaSite: '',
        assunto: 'testar',
        mensagem: 'Segunda mensagem de teste.',
      },
      envioId: crypto.randomUUID(),
      chaveSessao: chaveSessaoContato('outra-sessao'),
      limites: { porSessaoHora: 3, globalHora: 30, intervaloSegundos: 0 },
      notificar: true,
    });
    if (!r2.ok) throw new Error('segundo registro falhou');
    const reservas: (string | null)[] = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const chave = new Headers(init.headers).get('idempotency-key') ?? '';
      const alvo = chave.replace('contato-', '');
      const linha = db
        .prepare('SELECT reservada_ate FROM notificacoes_contato WHERE contato_id = ?')
        .get(alvo) as { reservada_ate: string | null };
      reservas.push(linha.reservada_ate);
      await new Promise((r) => setTimeout(r, 1100));
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const inicio = Date.now();
    expect(await processarNotificacoes(db, cfgComEmail(), new Date(), fetchFn)).toBe(2);
    const [primeira, segunda] = reservas.map((r) => Date.parse(r ?? ''));
    expect(primeira).toBeGreaterThanOrEqual(inicio + 119_000);
    expect((segunda ?? 0) - (primeira ?? 0)).toBeGreaterThanOrEqual(1000);
    expect(id1).not.toBe(r2.id);
    db.close();
  });

  it('retomada após aceite não duplica entrega no provedor', async () => {
    const { db, id } = bancoComContato();
    const entregas = new Set<string>();
    const provedor = (async (_url: string, init: RequestInit) => {
      const chave = new Headers(init.headers).get('idempotency-key') ?? '';
      entregas.add(chave);
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    // Provedor já aceitou antes da queda; banco ficou sem enviada_em, reserva vencida.
    entregas.add(`contato-${id}`);
    const agora = new Date();
    db.prepare('UPDATE notificacoes_contato SET reservada_ate = ? WHERE contato_id = ?').run(
      new Date(agora.getTime() - 1000).toISOString(),
      id,
    );
    expect(await processarNotificacoes(db, cfgComEmail(), agora, provedor)).toBe(1);
    expect(entregas.size).toBe(1);
    db.close();
  });
});
