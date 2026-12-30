import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm as removerReal, writeFile as gravarReal } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  abrirServidorComPrazo,
  etapaComPrazo,
  executarComPrazo,
  fecharComGraca,
  generateReport,
  gracaLimpezaMs,
  lancarComPrazo,
  PrazoRelatorioError,
  printPdf,
  printSlides,
  reservaLimpezaMs,
} from '../lib/generate.ts';
import { withLock } from '../lib/trava.ts';

/**
 * Regressões do caso 03 na finalização: launch, subprocesso (Nuxt), PDF e
 * fechamentos têm prazo efetivo; a espera pela trava é limitada pelo
 * orçamento passado a generateReport (ver trava.test.ts para a trava em si).
 * Parecer Codex 2026-12-29 (PR #104): prazo absoluto compartilhado com
 * reserva explícita de limpeza cobrindo mkdir/writeFile/leitura do HTML
 * dentro da trava, graças de página/servidor/navegador e liberação da trava
 * dividindo o restante, e servidor tardio de serveDirectory fechado.
 * Rodada 2: a corrida de prazo não cancela a mutação em .gerado/.output; a
 * trava só libera depois que a mutação tardia assenta, a segunda geração
 * espera e os dados dela ficam íntegros, sem a primeira passar do teto.
 * Rodada 3: a saída do worker com o subprocesso pendente não admite a
 * próxima geração — a recuperação da trava exige evidência de que o grupo
 * do escritor cessou (trava.test.ts, entre processos), o Nuxt roda em
 * grupo próprio morto no prazo e promessa de assentamento rejeitada é
 * incerteza que retém a trava.
 */

const pendente = <T>() => new Promise<T>(() => undefined);
const work = mkdtempSync(join(tmpdir(), 'caso03-relatorio-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe('prazos da finalização do relatório (caso 03)', () => {
  it('etapa pendurada rejeita no prazo; fechamento pendurado não segura', async () => {
    await expect(etapaComPrazo('etapa', 50, pendente())).rejects.toBeInstanceOf(
      PrazoRelatorioError,
    );
    const t0 = Date.now();
    await expect(fecharComGraca(() => pendente(), 50)).resolves.toBe(false);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });

  it('launch pendurado rejeita; navegador tardio é fechado e nunca usado', async () => {
    let liberar!: (b: Browser) => void;
    const fechar = vi.fn(async () => undefined);
    const abertura = new Promise<Browser>((ok) => {
      liberar = ok;
    });
    await expect(lancarComPrazo(() => abertura, 50)).rejects.toBeInstanceOf(PrazoRelatorioError);
    liberar({ close: fechar } as unknown as Browser);
    await new Promise((r) => setTimeout(r, 20));
    expect(fechar).toHaveBeenCalled();
  });

  it('subprocesso pendurado é morto no prazo (execFile do Nuxt)', async () => {
    const t0 = Date.now();
    await expect(
      executarComPrazo(
        process.execPath,
        ['-e', 'setTimeout(() => {}, 30000)'],
        { cwd: work, env: process.env, maxBuffer: 1024 * 1024 },
        200,
      ),
    ).rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(5_000);
  });

  it('PDF pendurado rejeita no prazo e fecha a página com graça', async () => {
    const fecharPagina = vi.fn(async () => undefined);
    const browser = {
      newPage: async () => ({
        goto: async () => undefined,
        evaluate: async () => undefined,
        emulateMedia: async () => undefined,
        pdf: () => pendente(),
        close: fecharPagina,
      }),
    } as unknown as Browser;
    const t0 = Date.now();
    await expect(
      printPdf(browser, 'http://127.0.0.1/', 'executivo', join(work, 'x.pdf'), 200),
    ).rejects.toBeInstanceOf(PrazoRelatorioError);
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(fecharPagina).toHaveBeenCalled();
  });

  it('carga da página dos slides pendurada rejeita no prazo', async () => {
    const browser = {
      newPage: async () => ({
        goto: () => pendente(),
        emulateMedia: async () => undefined,
        pdf: async () => undefined,
        close: async () => undefined,
      }),
    } as unknown as Browser;
    await expect(
      printSlides(browser, 'http://127.0.0.1/', join(work, 'y.pdf'), 200),
    ).rejects.toBeInstanceOf(PrazoRelatorioError);
  });

  it('Windows: escritor recusado antes do spawn e geração recusada antes de qualquer etapa', async () => {
    // Sem grupo POSIX, sondar só o filho direto liberaria a trava com um
    // descendente ainda escrevendo: erro explícito e nenhum processo nasce.
    const marcador = join(work, 'windows-nao-spawnou.txt');
    const aoIniciar = vi.fn();
    await expect(
      executarComPrazo(
        process.execPath,
        ['-e', `require('node:fs').writeFileSync(${JSON.stringify(marcador)}, 'spawnou')`],
        { cwd: work, env: process.env, maxBuffer: 1024, aoIniciar, plataforma: 'win32' },
        5_000,
      ),
    ).rejects.toThrow(/não é suportada no Windows/);
    expect(aoIniciar).not.toHaveBeenCalled();
    expect(existsSync(marcador)).toBe(false);
    // generateReport falha antes de ler findings, abrir navegador ou criar
    // a pasta de saída — nenhuma mutação precede a recusa.
    const lancarNavegador = vi.fn(async () => {
      throw new Error('não deveria abrir');
    });
    const saida = join(work, 'windows-saida');
    await expect(
      generateReport({
        findingsPath: join(work, 'inexistente.json'),
        outDir: saida,
        dependencias: { plataforma: 'win32', lancarNavegador },
      }),
    ).rejects.toThrow(/não é suportada no Windows/);
    expect(lancarNavegador).not.toHaveBeenCalled();
    expect(existsSync(saida)).toBe(false);
  });

  it('Windows real: simular linux não contorna a guarda nem muta antes da recusa', async () => {
    // Parecer Copilot 2026-12-30 sobre 044ac24: o override público de
    // plataforma contornava a recusa e as mutações em .gerado/.output
    // precediam a rejeição no registro do escritor. A simulação só pode
    // endurecer; com a plataforma real win32, 'linux' simulado continua
    // recusado antes do spawn e antes de qualquer leitura/mutação.
    const plataformaReal = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const marcador = join(work, 'windows-linux-simulado-nao-spawnou.txt');
      const aoIniciar = vi.fn();
      await expect(
        executarComPrazo(
          process.execPath,
          ['-e', `require('node:fs').writeFileSync(${JSON.stringify(marcador)}, 'spawnou')`],
          { cwd: work, env: process.env, maxBuffer: 1024, aoIniciar, plataforma: 'linux' },
          5_000,
        ),
      ).rejects.toThrow(/não é suportada no Windows/);
      expect(aoIniciar).not.toHaveBeenCalled();
      expect(existsSync(marcador)).toBe(false);

      const lancarNavegador = vi.fn(async () => {
        throw new Error('não deveria abrir');
      });
      const readFile = vi.fn(async () => {
        throw new Error('não deveria ler');
      });
      const writeFile = vi.fn(async () => undefined);
      const mkdir = vi.fn(async () => undefined);
      const rm = vi.fn(async () => undefined);
      const saida = join(work, 'windows-linux-simulado-saida');
      await expect(
        generateReport({
          findingsPath: join(work, 'inexistente.json'),
          outDir: saida,
          dependencias: {
            plataforma: 'linux',
            lancarNavegador,
            readFile,
            writeFile,
            mkdir,
            rm,
          },
        }),
      ).rejects.toThrow(/não é suportada no Windows/);
      expect(lancarNavegador).not.toHaveBeenCalled();
      expect(readFile).not.toHaveBeenCalled();
      expect(writeFile).not.toHaveBeenCalled();
      expect(mkdir).not.toHaveBeenCalled();
      expect(rm).not.toHaveBeenCalled();
      expect(existsSync(saida)).toBe(false);
    } finally {
      Object.defineProperty(process, 'platform', { value: plataformaReal });
    }
  });

  it('generateReport com orçamento vencido falha explícito antes de gerar', async () => {
    const findings = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url)
      .pathname;
    await expect(
      generateReport({ findingsPath: findings, outDir: join(work, 'sem-prazo'), prazoMs: 0 }),
    ).rejects.toBeInstanceOf(PrazoRelatorioError);
  });

  it('reserva de limpeza é explícita e as graças dividem o restante do prazo absoluto', () => {
    expect(reservaLimpezaMs(10 * 60_000)).toBe(15_000);
    expect(reservaLimpezaMs(3_000)).toBe(750);
    expect(reservaLimpezaMs(0)).toBe(0);
    // Dois fechamentos restantes dividem o que sobra; nenhum soma graça além do prazo.
    expect(gracaLimpezaMs(1_000, 2)).toBe(500);
    expect(gracaLimpezaMs(60_000, 2)).toBe(5_000);
    expect(gracaLimpezaMs(0, 1)).toBe(0);
    expect(gracaLimpezaMs(-100, 1)).toBe(0);
  });

  it('servidor local tardio tem o fechamento registrado e nunca é usado', async () => {
    let liberar!: (s: { url: string; close(): Promise<void> }) => void;
    const fechar = vi.fn(async () => undefined);
    const abertura = new Promise<{ url: string; close(): Promise<void> }>((ok) => {
      liberar = ok;
    });
    await expect(abrirServidorComPrazo(() => abertura, 50, 50)).rejects.toBeInstanceOf(
      PrazoRelatorioError,
    );
    liberar({ url: 'http://127.0.0.1/', close: fechar });
    await new Promise((r) => setTimeout(r, 20));
    expect(fechar).toHaveBeenCalledTimes(1);
  });

  it('fechamento da página pendurado consome só a reserva dentro do prazo do PDF', async () => {
    const fecharPagina = vi.fn(() => pendente<undefined>());
    const browser = {
      newPage: async () => ({
        goto: async () => undefined,
        emulateMedia: async () => undefined,
        pdf: async () => undefined,
        close: fecharPagina,
      }),
    } as unknown as Browser;
    const t0 = Date.now();
    await printSlides(browser, 'http://127.0.0.1/', join(work, 'slides.pdf'), 400);
    // Sem reserva compartilhada, a graça fixa de 5 s estouraria o prazo de 400 ms.
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(fecharPagina).toHaveBeenCalledTimes(1);
  });

  it('liberação da trava usa a graça calculada ao liberar (fatia do prazo absoluto)', async () => {
    const graca = vi.fn(() => 50);
    await expect(
      withLock(join(work, 'trava-graca'), async () => 42, { releaseGraceMs: graca }),
    ).resolves.toBe(42);
    expect(graca).toHaveBeenCalledTimes(1);
  });

  it('generateReport ponta a ponta: writeFile pendurado dentro da trava respeita o orçamento curto', async () => {
    const findings = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url)
      .pathname;
    const appDir = join(work, 'app-e2e');
    mkdirSync(appDir, { recursive: true });
    const fecharNavegador = vi.fn(async () => undefined);
    const browser = {
      newPage: async () => {
        throw new Error('sem recorte neste teste');
      },
      close: fecharNavegador,
    } as unknown as Browser;
    let gravacoes = 0;
    const t0 = Date.now();
    await expect(
      generateReport({
        findingsPath: findings,
        outDir: join(work, 'e2e-pendurado'),
        prazoMs: 3_000,
        dependencias: {
          appDir,
          lancarNavegador: async () => browser,
          // Primeira gravação é relatorio.json dentro da trava: pendurada,
          // a finalização falha explícita no fim do orçamento de trabalho
          // (prazo absoluto menos a reserva), fecha o navegador e libera a
          // trava, em vez de pendurar até o kill externo.
          writeFile: async () => {
            gravacoes += 1;
            return pendente<undefined>();
          },
        },
      }),
    ).rejects.toThrow(/gravação dos dados da geração/);
    const decorrido = Date.now() - t0;
    expect(gravacoes).toBeGreaterThan(0);
    // Teto anunciado é o orçamento de 3 s, sem folga indevida: a falha sai
    // no fim do orçamento de trabalho (2,25 s) e nunca passa do prazo
    // absoluto além da tolerância de escalonamento do timer.
    expect(decorrido).toBeLessThanOrEqual(3_250);
    expect(fecharNavegador).toHaveBeenCalledTimes(1);
    // A gravação abandonada segue viva: a trava NÃO é liberada com a
    // mutação em curso (senão a próxima geração recriaria .gerado antes do
    // efeito tardio). Outra aquisição espera e falha fechada, sem roubar.
    await expect(
      withLock(join(appDir, '.gerando'), async () => 'livre', { maxWaitMs: 500, pollMs: 25 }),
    ).rejects.toThrow(/A trava não foi removida/);
  });

  it('trava com assentamento pendente: quem chamou sai, a próxima espera a liberação', async () => {
    let assentar!: () => void;
    const assentamento = new Promise<void>((ok) => {
      assentar = ok;
    });
    const trava = join(work, 'trava-assentamento');
    await expect(
      withLock(trava, async () => 42, { settleBeforeRelease: () => assentamento }),
    ).resolves.toBe(42);
    // Retornou sem esperar o assentamento, mas a trava continua retida.
    expect(existsSync(trava)).toBe(true);
    await expect(
      withLock(trava, async () => 'cedo demais', { maxWaitMs: 300, pollMs: 25 }),
    ).rejects.toThrow(/A trava não foi removida/);
    assentar();
    await expect(
      withLock(trava, async () => 'depois', { maxWaitMs: 2_000, pollMs: 25 }),
    ).resolves.toBe('depois');
    expect(existsSync(trava)).toBe(false);
    // Assentamento que nem pode ser consultado falha fechado: trava retida.
    const travaIncerta = join(work, 'trava-assentamento-incerto');
    await expect(
      withLock(travaIncerta, async () => 7, {
        settleBeforeRelease: () => {
          throw new Error('não sei');
        },
      }),
    ).resolves.toBe(7);
    expect(existsSync(travaIncerta)).toBe(true);
    // Promessa de assentamento REJEITADA também é incerteza sobre a
    // cessação das mutações: não libera a trava (só a resolução é o sinal
    // de que cessaram) e a próxima aquisição falha fechada no prazo dela.
    const travaRejeitada = join(work, 'trava-assentamento-rejeitado');
    await expect(
      withLock(travaRejeitada, async () => 9, {
        settleBeforeRelease: () => Promise.reject(new Error('cessação incerta')),
      }),
    ).resolves.toBe(9);
    expect(existsSync(travaRejeitada)).toBe(true);
    await expect(
      withLock(travaRejeitada, async () => 'cedo demais', { maxWaitMs: 300, pollMs: 25 }),
    ).rejects.toThrow(/A trava não foi removida/);
    expect(existsSync(travaRejeitada)).toBe(true);
  });

  it('efeito tardio da gravação: segunda geração espera e os dados dela ficam íntegros', async () => {
    const findings = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url)
      .pathname;
    const appDir = join(work, 'app-efeito-tardio');
    mkdirSync(appDir, { recursive: true });
    const marca = (nome: string) => {
      const path = join(work, `marca-${nome}.json`);
      writeFileSync(path, JSON.stringify({ nome }));
      return path;
    };
    const browser = {
      newPage: async () => {
        throw new Error('sem recorte neste teste');
      },
      close: async () => undefined,
    } as unknown as Browser;
    const eventos: string[] = [];
    let liberarGravacao!: () => void;
    const gravacaoTardia = new Promise<void>((ok) => {
      liberarGravacao = ok;
    });
    let primeiraGravacao = true;
    const dependencias = {
      appDir,
      lancarNavegador: async () => browser,
      writeFile: async (path: string, data: string) => {
        const rotulo = data.includes('SEGUNDA')
          ? 'segunda'
          : data.includes('PRIMEIRA')
            ? 'primeira'
            : 'outra';
        if (path.endsWith('relatorio.json') && primeiraGravacao) {
          primeiraGravacao = false;
          // A gravação só produz efeito quando o teste libera, depois do
          // timeout da primeira geração.
          await gravacaoTardia;
          eventos.push('efeito-tardio');
          await gravarReal(path, data);
          return;
        }
        eventos.push(`gravou:${path.split('/').pop()}:${rotulo}`);
        await gravarReal(path, data);
      },
    };
    const t0 = Date.now();
    await expect(
      generateReport({
        findingsPath: findings,
        brandingPath: marca('PRIMEIRA'),
        outDir: join(work, 'tardia-primeira'),
        prazoMs: 3_000,
        dependencias,
      }),
    ).rejects.toThrow(/gravação dos dados da geração/);
    // Teto de 3 s respeitado mesmo com a mutação ainda viva.
    expect(Date.now() - t0).toBeLessThanOrEqual(3_250);
    expect(eventos).not.toContain('efeito-tardio');

    // Segunda geração no mesmo appDir, antes do efeito tardio: ela espera
    // na trava e não grava nada enquanto a mutação da primeira não assenta.
    const segunda = generateReport({
      findingsPath: findings,
      brandingPath: marca('SEGUNDA'),
      outDir: join(work, 'tardia-segunda'),
      prazoMs: 8_000,
      dependencias,
    }).then(
      () => null,
      (error: unknown) => error,
    );
    await new Promise((r) => setTimeout(r, 400));
    expect(eventos).not.toContain('gravou:relatorio.json:segunda');
    liberarGravacao();
    const erroSegunda = await segunda;
    // A segunda só falha no Nuxt ausente do appDir falso, depois de gravar
    // os dados dela: não foi barrada pela trava nem pelo prazo.
    expect(erroSegunda).toBeInstanceOf(Error);
    expect(String(erroSegunda)).not.toMatch(/trava|Tempo esgotado/);
    // Ordem provada: efeito tardio assentou antes da gravação da segunda.
    expect(eventos.indexOf('efeito-tardio')).toBeGreaterThanOrEqual(0);
    expect(eventos.indexOf('efeito-tardio')).toBeLessThan(
      eventos.indexOf('gravou:relatorio.json:segunda'),
    );
    // Dados da segunda íntegros em .gerado: nada da primeira por cima.
    const relatorio = readFileSync(join(appDir, '.gerado/relatorio.json'), 'utf8');
    expect(relatorio).toContain('SEGUNDA');
    expect(relatorio).not.toContain('PRIMEIRA');
    expect(existsSync(join(appDir, '.gerado/correcao.json'))).toBe(true);
    // Trava liberada ao fim: aquisição imediata.
    await expect(
      withLock(join(appDir, '.gerando'), async () => 'livre', { maxWaitMs: 2_000, pollMs: 25 }),
    ).resolves.toBe('livre');
  });

  it('efeito tardio da remoção de .gerado: segunda geração espera e fica íntegra', async () => {
    const findings = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url)
      .pathname;
    const appDir = join(work, 'app-remocao-tardia');
    mkdirSync(join(appDir, '.gerado'), { recursive: true });
    writeFileSync(join(appDir, '.gerado/relatorio.json'), 'ANTIGO');
    const marca = (nome: string) => {
      const path = join(work, `marca-remocao-${nome}.json`);
      writeFileSync(path, JSON.stringify({ nome }));
      return path;
    };
    const browser = {
      newPage: async () => {
        throw new Error('sem recorte neste teste');
      },
      close: async () => undefined,
    } as unknown as Browser;
    const eventos: string[] = [];
    let liberarRemocao!: () => void;
    const remocaoTardia = new Promise<void>((ok) => {
      liberarRemocao = ok;
    });
    let primeiraRemocao = true;
    const dependencias = {
      appDir,
      lancarNavegador: async () => browser,
      rm: async (path: string) => {
        if (path.endsWith('.gerado') && primeiraRemocao) {
          primeiraRemocao = false;
          // A remoção só produz efeito depois do timeout da primeira
          // geração: sem o isolamento, ela apagaria o .gerado da segunda.
          await remocaoTardia;
          eventos.push('efeito-tardio-remocao');
          await removerReal(path, { recursive: true, force: true });
          return;
        }
        await removerReal(path, { recursive: true, force: true });
      },
      writeFile: async (path: string, data: string) => {
        if (path.endsWith('relatorio.json')) {
          eventos.push(data.includes('SEGUNDA') ? 'gravou-segunda' : 'gravou-outra');
        }
        await gravarReal(path, data);
      },
    };
    const t0 = Date.now();
    await expect(
      generateReport({
        findingsPath: findings,
        brandingPath: marca('PRIMEIRA'),
        outDir: join(work, 'remocao-primeira'),
        prazoMs: 2_000,
        dependencias,
      }),
    ).rejects.toThrow(/preparação da geração/);
    expect(Date.now() - t0).toBeLessThanOrEqual(2_250);
    expect(eventos).not.toContain('efeito-tardio-remocao');

    const segunda = generateReport({
      findingsPath: findings,
      brandingPath: marca('SEGUNDA'),
      outDir: join(work, 'remocao-segunda'),
      prazoMs: 8_000,
      dependencias,
    }).then(
      () => null,
      (error: unknown) => error,
    );
    await new Promise((r) => setTimeout(r, 300));
    expect(eventos).not.toContain('gravou-segunda');
    liberarRemocao();
    const erroSegunda = await segunda;
    expect(erroSegunda).toBeInstanceOf(Error);
    expect(String(erroSegunda)).not.toMatch(/trava|Tempo esgotado/);
    expect(eventos.indexOf('efeito-tardio-remocao')).toBeGreaterThanOrEqual(0);
    expect(eventos.indexOf('efeito-tardio-remocao')).toBeLessThan(
      eventos.indexOf('gravou-segunda'),
    );
    // A remoção tardia não apagou os dados da segunda geração.
    const relatorio = readFileSync(join(appDir, '.gerado/relatorio.json'), 'utf8');
    expect(relatorio).toContain('SEGUNDA');
    expect(relatorio).not.toContain('ANTIGO');
  });

  it('Nuxt pendurado: kill do grupo mata o descendente escritor e baixa o registro', async () => {
    const findings = new URL('../../../docs/exemplos/findings-fixture.json', import.meta.url)
      .pathname;
    const appDir = join(work, 'app-nuxt-grupo');
    mkdirSync(join(appDir, 'node_modules/nuxt/bin'), { recursive: true });
    // Nuxt falso: spawna um descendente escritor (mesmo grupo) que só
    // produziria efeito depois do prazo e pendura. Matar só o filho direto
    // deixaria o descendente escrevendo em .output.
    writeFileSync(
      join(appDir, 'escritor.mjs'),
      [
        "import { writeFileSync } from 'node:fs';",
        "import { join } from 'node:path';",
        'setTimeout(() => {',
        "  writeFileSync(join(process.cwd(), 'efeito-descendente.txt'), 'tarde demais\\n');",
        '}, 2_000);',
      ].join('\n'),
    );
    writeFileSync(
      join(appDir, 'node_modules/nuxt/bin/nuxt.mjs'),
      [
        "import { spawn } from 'node:child_process';",
        "import { appendFileSync } from 'node:fs';",
        "import { join } from 'node:path';",
        "appendFileSync(join(process.cwd(), 'nuxt.log'), 'nuxt-ativo\\n');",
        "spawn(process.execPath, [join(process.cwd(), 'escritor.mjs')], { stdio: 'ignore' });",
        'setInterval(() => {}, 1_000);',
      ].join('\n'),
    );
    const browser = {
      newPage: async () => {
        throw new Error('sem recorte neste teste');
      },
      close: async () => undefined,
    } as unknown as Browser;
    const t0 = Date.now();
    await expect(
      generateReport({
        findingsPath: findings,
        outDir: join(work, 'nuxt-grupo-saida'),
        prazoMs: 3_000,
        dependencias: { appDir, lancarNavegador: async () => browser },
      }),
    ).rejects.toThrow(/subprocesso/);
    // Teto do orçamento respeitado mesmo esperando o grupo extinguir.
    expect(Date.now() - t0).toBeLessThanOrEqual(3_250);
    expect(readFileSync(join(appDir, 'nuxt.log'), 'utf8')).toContain('nuxt-ativo');
    // Registro do escritor baixado com o grupo extinto: trava livre.
    await expect(
      withLock(join(appDir, '.gerando'), async () => 'livre', { maxWaitMs: 2_000, pollMs: 25 }),
    ).resolves.toBe('livre');
    // Passado o momento do efeito do descendente, nada foi escrito: o kill
    // foi do grupo, não só do Nuxt.
    await new Promise((r) => setTimeout(r, 1_200));
    expect(existsSync(join(appDir, 'efeito-descendente.txt'))).toBe(false);
  });
});
