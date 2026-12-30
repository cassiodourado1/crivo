import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { rename as renomearReal } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  elegerRecuperador,
  garantirEscritorExternoSuportado,
  grupoAlive,
  mutacoesAnterioresCessaram,
  pidAlive,
  readOwner,
  recoverStale,
  releaseLock,
  withLock,
} from '../lib/trava.ts';

const base = mkdtempSync(join(tmpdir(), 'trava-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** Trava criada à mão, como se um processo a tivesse adquirido. */
function lockOf(dir: string, token: string, idadeMs = 0): void {
  mkdirSync(dir);
  writeFileSync(join(dir, 'dono'), token);
  if (idadeMs) {
    const t = (Date.now() - idadeMs) / 1000;
    utimesSync(dir, t, t);
    utimesSync(join(dir, 'dono'), t, t);
  }
}

/**
 * Token de dono no formato integral do produtor (`pid:uuid` v4, sem
 * espaços): fixture de dono válido usa sempre este formato — sufixo
 * qualquer (`:morto`) é token malformado e não recupera mais.
 */
function tokenDe(pid: number): string {
  return `${pid}:${randomUUID()}`;
}

/** PID que certamente não existe: de um processo filho já encerrado. */
async function deadPid(): Promise<number> {
  const c = spawn(process.execPath, ['-e', '']);
  await new Promise((r) => c.on('exit', r));
  return c.pid as number;
}

describe('trava da geração do relatório', () => {
  it('serializa gerações simultâneas no mesmo processo', async () => {
    const lock = join(base, 'a');
    let ativos = 0;
    let max = 0;
    const tarefa = () =>
      withLock(
        lock,
        async () => {
          ativos += 1;
          max = Math.max(max, ativos);
          await new Promise((r) => setTimeout(r, 30));
          ativos -= 1;
        },
        { pollMs: 5 },
      );
    await Promise.all([tarefa(), tarefa(), tarefa(), tarefa()]);
    expect(max).toBe(1);
    expect(existsSync(lock)).toBe(false);
  });

  it('dono vivo com trava antiga (1 hora): não é roubada; a espera falha fechada', async () => {
    const lock = join(base, 'b');
    const vivo: ChildProcess = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    try {
      const token = tokenDe(vivo.pid as number);
      lockOf(lock, token, 60 * 60_000);
      let entrou = false;
      await expect(
        withLock(lock, async () => void (entrou = true), { pollMs: 10, maxWaitMs: 300 }),
      ).rejects.toThrow(/A trava não foi removida/);
      expect(entrou).toBe(false);
      expect(await readOwner(lock)).toBe(token);
      // Encerrado o dono, a trava é recuperada.
      vivo.kill();
      await new Promise((r) => vivo.on('exit', r));
      await expect(withLock(lock, async () => 'ok', { pollMs: 10 })).resolves.toBe('ok');
    } finally {
      vivo.kill();
    }
  });

  it('trava de processo encerrado é recuperada', async () => {
    const lock = join(base, 'c');
    lockOf(lock, tokenDe(await deadPid()));
    await expect(withLock(lock, async () => 'ok', { pollMs: 10 })).resolves.toBe('ok');
    expect(existsSync(lock)).toBe(false);
  });

  it('recuperador atrasado não apaga a trava que outro acabou de adquirir', async () => {
    const lock = join(base, 'd');
    const morto = tokenDe(await deadPid());
    // Dois processos viram a trava órfã. O primeiro recupera...
    lockOf(lock, morto);
    expect(await recoverStale(lock, morto)).toBe(true);
    // ...e um terceiro adquire uma trava nova, ativa.
    const ativo = tokenDe(process.pid);
    lockOf(lock, ativo);
    // O segundo chega atrasado com o token antigo: não remove a trava ativa.
    expect(await recoverStale(lock, morto)).toBe(false);
    expect(await readOwner(lock)).toBe(ativo);
    // Dois recuperadores do mesmo token: só um vence.
    rmSync(lock, { recursive: true });
    lockOf(lock, morto);
    const r = await Promise.all([recoverStale(lock, morto), recoverStale(lock, morto)]);
    expect(r.filter(Boolean)).toHaveLength(1);
  });

  it('liberação só pelo dono', async () => {
    const lock = join(base, 'e');
    const outro = tokenDe(process.pid);
    lockOf(lock, outro);
    expect(await releaseLock(lock, tokenDe(process.pid))).toBe(false);
    expect(await readOwner(lock)).toBe(outro);
  });

  it('liberação com substituição entre leitura e remoção não descarta a trava substituta', async () => {
    // Média Copilot 2026-12-30 sobre 79afee0: `releaseLock` lia o token e
    // depois descartava sem revalidar; se a trava fosse liberada e
    // readquirida entre as duas operações (ex.: liberação tardia da
    // aquisição após o prazo), o descarte removia a trava substituta.
    // Agora a liberação reivindica um slot dentro da trava e reconfere o
    // dono sob a reivindicação antes de descartar.
    const lock = join(base, 'e-substituida');
    const meu = tokenDe(process.pid);
    const substituta = tokenDe(process.pid);
    lockOf(lock, meu);
    const liberou = await releaseLock(lock, meu, {
      // Substituição controlada exatamente entre a leitura e a remoção:
      // nossa trava some e outra geração adquire uma nova no mesmo caminho.
      aposLeituraToken: async () => {
        rmSync(lock, { recursive: true });
        lockOf(lock, substituta);
      },
    });
    expect(liberou).toBe(false);
    // Substituta intacta: mesmo dono, sem resíduo do slot de liberação.
    expect(existsSync(lock)).toBe(true);
    expect(readFileSync(join(lock, 'dono'), 'utf8')).toBe(substituta);
    expect(readdirSync(lock)).toEqual(['dono']);
    // E a substituta continua liberável pelo dono dela.
    expect(await releaseLock(lock, substituta)).toBe(true);
    expect(existsSync(lock)).toBe(false);

    // Liberações concorrentes do mesmo token: só uma descarta.
    const lockConcorrente = join(base, 'e-concorrente');
    const token = tokenDe(process.pid);
    lockOf(lockConcorrente, token);
    const resultados = await Promise.all([
      releaseLock(lockConcorrente, token),
      releaseLock(lockConcorrente, token),
    ]);
    expect(resultados.filter(Boolean)).toHaveLength(1);
    expect(existsSync(lockConcorrente)).toBe(false);
  });

  it('libera a trava mesmo quando a geração falha', async () => {
    const lock = join(base, 'f');
    await expect(
      withLock(lock, async () => {
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(existsSync(lock)).toBe(false);
  });

  it('disputa entre processos sobre trava órfã: exclusão mútua e todos concluem', async () => {
    const lock = join(base, 'g');
    const log = join(base, 'g.log');
    lockOf(lock, tokenDe(await deadPid()));
    const filho = new URL('./trava-filho.ts', import.meta.url).pathname;
    const n = 6;
    const codes = await Promise.all(
      Array.from({ length: n }, (_, i) => {
        const c = spawn(process.execPath, [filho, lock, log, String(i)], { stdio: 'inherit' });
        return new Promise<number | null>((r) => c.on('exit', r));
      }),
    );
    expect(codes).toEqual(Array(n).fill(0));
    const linhas = readFileSync(log, 'utf8').trim().split('\n');
    expect(linhas).toHaveLength(2 * n);
    // Seção crítica nunca sobreposta: cada "entra" é seguido do "sai" do mesmo processo.
    for (let i = 0; i < linhas.length; i += 2) {
      const id = linhas[i]!.split(' ')[1];
      expect(linhas[i]).toBe(`entra ${id}`);
      expect(linhas[i + 1]).toBe(`sai ${id}`);
    }
    expect(existsSync(lock)).toBe(false);
  }, 60_000);

  it('registro de escritor incerto ou vivo bloqueia a recuperação até a evidência cessar', async () => {
    const lock = join(base, 'h');
    const morto = tokenDe(await deadPid());
    lockOf(lock, morto);
    // Intenção sem PID confirmado: evidência indisponível, não recupera e a
    // espera falha explícita dentro do prazo, sem admitir a geração.
    writeFileSync(join(lock, 'escritor-teste.pendente'), morto);
    expect(await recoverStale(lock, morto)).toBe(false);
    const t0 = Date.now();
    await expect(
      withLock(lock, async () => 'cedo demais', { pollMs: 10, maxWaitMs: 300 }),
    ).rejects.toThrow(/não há evidência de que as mutações da geração anterior cessaram/);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(await readOwner(lock)).toBe(morto);
    // Escritor confirmado e vivo no grupo próprio: continua bloqueando.
    rmSync(join(lock, 'escritor-teste.pendente'));
    const escritor: ChildProcess = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      detached: true,
      stdio: 'ignore',
    });
    try {
      writeFileSync(join(lock, 'escritor-teste'), `${escritor.pid}\n`);
      expect(await recoverStale(lock, morto)).toBe(false);
      await expect(
        withLock(lock, async () => 'cedo demais', { pollMs: 10, maxWaitMs: 300 }),
      ).rejects.toThrow(/não há evidência/);
      // Grupo do escritor extinto: a evidência aparece e a recuperação volta
      // a ser possível (o marcador das tentativas bloqueadas foi desfeito).
      process.kill(-(escritor.pid as number), 'SIGKILL');
      await new Promise((r) => escritor.on('exit', r));
      expect(await recoverStale(lock, morto)).toBe(true);
      await expect(withLock(lock, async () => 'ok', { pollMs: 10 })).resolves.toBe('ok');
    } finally {
      try {
        process.kill(-(escritor.pid as number), 'SIGKILL');
      } catch {
        escritor.kill();
      }
    }
    // Registro malformado também é incerteza: falha fechada.
    const lockMalformada = join(base, 'h-malformada');
    const morto2 = tokenDe(await deadPid());
    lockOf(lockMalformada, morto2);
    writeFileSync(join(lockMalformada, 'escritor-x'), 'não-é-pid\n');
    await expect(
      withLock(lockMalformada, async () => 'cedo demais', { pollMs: 10, maxWaitMs: 300 }),
    ).rejects.toThrow(/não há evidência/);
    expect(await readOwner(lockMalformada)).toBe(morto2);
  });

  it('saída do worker com escritor ativo: segunda geração só entra após o escritor cessar', async () => {
    const lock = join(base, 'i');
    const log = join(base, 'i.log');
    const compartilhado = join(base, 'i-compartilhado.txt');
    writeFileSync(compartilhado, 'ANTIGO\n');
    const filho = new URL('./trava-escritor-filho.ts', import.meta.url).pathname;
    // Worker real: registra o escritor, falha pelo prazo e sai na hora com
    // o escritor ainda ativo em grupo próprio.
    const t0 = Date.now();
    const worker = spawn(process.execPath, [filho, lock, log, compartilhado], {
      stdio: 'inherit',
    });
    const codigo = await new Promise<number | null>((r) => worker.on('exit', r));
    expect(codigo).toBe(1);
    // Teto de resposta do worker: ele não espera o escritor (3 s) para sair.
    expect(Date.now() - t0).toBeLessThan(2_000);
    let linhas = readFileSync(log, 'utf8').trim().split('\n');
    expect(linhas).toContain('worker-saiu');
    expect(linhas).not.toContain('escritor-fim');
    // O PID do dono sumiu, mas isso não admite a segunda geração: com prazo
    // curto ela falha explícita dentro do teto, sem tocar nos dados.
    const t1 = Date.now();
    await expect(
      withLock(
        lock,
        async () => {
          appendFileSync(log, 'segunda-entrou-cedo\n');
          return 'cedo demais';
        },
        { pollMs: 10, maxWaitMs: 300 },
      ),
    ).rejects.toThrow(/não há evidência de que as mutações da geração anterior cessaram/);
    expect(Date.now() - t1).toBeLessThan(2_000);
    expect(readFileSync(compartilhado, 'utf8')).toBe('PRIMEIRA-PARCIAL\n');
    // Com prazo suficiente, a segunda espera o escritor cessar e só então é
    // admitida: ordem provada no log e dados dela íntegros ao fim.
    await expect(
      withLock(
        lock,
        async () => {
          appendFileSync(log, 'segunda-entrou\n');
          writeFileSync(compartilhado, 'SEGUNDA\n');
          return 'ok';
        },
        { pollMs: 10, maxWaitMs: 8_000 },
      ),
    ).resolves.toBe('ok');
    linhas = readFileSync(log, 'utf8').trim().split('\n');
    expect(linhas).not.toContain('segunda-entrou-cedo');
    expect(linhas.indexOf('worker-saiu')).toBeLessThan(linhas.indexOf('escritor-fim'));
    expect(linhas.indexOf('escritor-fim')).toBeLessThan(linhas.indexOf('segunda-entrou'));
    expect(readFileSync(compartilhado, 'utf8')).toBe('SEGUNDA\n');
    expect(existsSync(lock)).toBe(false);
  }, 30_000);

  it('recuperador morto entre eleição e descarte: dois concorrentes disputam a mesma trava órfã e só um recupera', async () => {
    const lock = join(base, 'j');
    const log = join(base, 'j.log');
    const morto = tokenDe(await deadPid());
    lockOf(lock, morto);
    // Recuperador real vence a eleição e é encerrado antes do descarte: o
    // slot dele fica na trava órfã com PID morto.
    const recuperadorFilho = new URL('./trava-recuperador-filho.ts', import.meta.url).pathname;
    const recuperador = spawn(process.execPath, [recuperadorFilho, lock, log, morto], {
      stdio: 'inherit',
    });
    try {
      const limite = Date.now() + 10_000;
      while (!existsSync(log) || !readFileSync(log, 'utf8').includes('eleito')) {
        if (Date.now() > limite) throw new Error('recuperador não venceu a eleição');
        await new Promise((r) => setTimeout(r, 10));
      }
      recuperador.kill('SIGKILL');
      await new Promise((r) => recuperador.on('exit', r));
      expect(await readOwner(lock)).toBe(morto);
      // Dois concorrentes sincronizados por barreira antes da disputa: os
      // dois sinalizam prontos com a trava ainda órfã (só o slot do
      // recuperador morto existe) e só então o teste libera os dois juntos.
      // Quem vence a eleição segura a exclusão até o slot do outro existir
      // na trava órfã e registra os PIDs dos slots: a linha `disputa` com os
      // PIDs dos dois concorrentes prova que ambos disputaram a mesma trava
      // órfã ao mesmo tempo, não um depois de o outro já ter recuperado.
      const barreira = join(base, 'j-barreira');
      mkdirSync(barreira);
      const filho = new URL('./trava-concorrente-filho.ts', import.meta.url).pathname;
      const concorrentes = [0, 1].map((i) =>
        spawn(process.execPath, [filho, lock, log, String(i), morto, barreira], {
          stdio: 'inherit',
        }),
      );
      try {
        const limiteProntos = Date.now() + 10_000;
        for (;;) {
          const conteudo = existsSync(log) ? readFileSync(log, 'utf8') : '';
          if (conteudo.includes('pronto 0') && conteudo.includes('pronto 1')) break;
          if (Date.now() > limiteProntos) throw new Error('concorrentes não ficaram prontos');
          await new Promise((r) => setTimeout(r, 10));
        }
        // Antes da liberação ninguém disputou: a trava segue órfã, com um
        // único slot de eleição, o do recuperador morto.
        expect(await readOwner(lock)).toBe(morto);
        expect(readdirSync(lock).filter((e) => e.startsWith('recuperando-'))).toHaveLength(1);
        writeFileSync(join(barreira, 'vai'), '');
        const codes = await Promise.all(
          concorrentes.map((c) => new Promise<number | null>((r) => c.on('exit', r))),
        );
        expect(codes).toEqual([0, 0]);
      } finally {
        for (const c of concorrentes) c.kill('SIGKILL');
      }
      const registro = readFileSync(log, 'utf8').trim().split('\n');
      // Prova da disputa simultânea pela mesma trava órfã: uma linha
      // `disputa` registrada sob a exclusão da eleição contém os PIDs dos
      // dois concorrentes (slots criados na trava órfã antes do descarte).
      const disputas = registro.filter((linha) => linha.startsWith('disputa '));
      expect(disputas.length).toBeGreaterThan(0);
      expect(
        disputas.some((linha) => {
          const pids = linha.split('pids=')[1]?.split(',') ?? [];
          return concorrentes.every((c) => pids.includes(String(c.pid)));
        }),
      ).toBe(true);
      // Só um dos dois recuperou a trava órfã.
      const recuperacoes = registro.filter((linha) => linha.startsWith('recuperou '));
      expect(recuperacoes).toHaveLength(2);
      expect(recuperacoes.filter((linha) => linha.endsWith(' true'))).toHaveLength(1);
      expect(recuperacoes.filter((linha) => linha.endsWith(' false'))).toHaveLength(1);
      // E as seções críticas ficam serializadas (se os dois descartassem, o
      // segundo apagaria a trava ativa do primeiro e as seções se
      // sobreporiam).
      const linhas = registro.filter(
        (linha) => linha.startsWith('entra ') || linha.startsWith('sai '),
      );
      expect(linhas).toHaveLength(4);
      for (let i = 0; i < linhas.length; i += 2) {
        const id = linhas[i]!.split(' ')[1];
        expect(linhas[i]).toBe(`entra ${id}`);
        expect(linhas[i + 1]).toBe(`sai ${id}`);
      }
      expect(existsSync(lock)).toBe(false);
    } finally {
      recuperador.kill('SIGKILL');
    }
  }, 30_000);

  it('confirmação do PID interrompida: intenção presente é incerteza mesmo com definitivo ao lado', async () => {
    // Interrupção antes da publicação: intenção + temporário com PID morto.
    // O temporário não é registro; quem bloqueia é a intenção.
    const antes = join(base, 'k-antes');
    const mortoAntes = tokenDe(await deadPid());
    lockOf(antes, mortoAntes);
    writeFileSync(join(antes, 'escritor-teste.pendente'), mortoAntes);
    writeFileSync(join(antes, '.escritor-teste.tmp-orfao'), `${await deadPid()}\n`);
    expect(await mutacoesAnterioresCessaram(antes)).toBe(false);
    expect(await recoverStale(antes, mortoAntes)).toBe(false);
    expect(await readOwner(antes)).toBe(mortoAntes);

    // Interrupção depois da publicação e antes de baixar a intenção:
    // definitivo completo com PID morto ao lado da intenção continua
    // incerto e não admite a próxima geração.
    const depois = join(base, 'k-depois');
    const mortoDepois = tokenDe(await deadPid());
    lockOf(depois, mortoDepois);
    writeFileSync(join(depois, 'escritor-teste.pendente'), mortoDepois);
    writeFileSync(join(depois, 'escritor-teste'), `${await deadPid()}\n`);
    expect(await mutacoesAnterioresCessaram(depois)).toBe(false);
    await expect(
      withLock(depois, async () => 'cedo demais', { pollMs: 10, maxWaitMs: 300 }),
    ).rejects.toThrow(/não há evidência/);
    expect(await readOwner(depois)).toBe(mortoDepois);

    // Intenção acompanhada de prefixo decimal do PID de um escritor vivo,
    // com o prefixo correspondendo a PID/grupo ausentes: sem a precedência
    // da intenção, o prefixo passaria como evidência de cessação com o
    // escritor real ainda ativo.
    const prefixo = join(base, 'k-prefixo');
    const mortoPrefixo = tokenDe(await deadPid());
    lockOf(prefixo, mortoPrefixo);
    const escritor: ChildProcess = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      detached: true,
      stdio: 'ignore',
    });
    try {
      const pidEscritor = String(escritor.pid);
      let prefixoAusente: string | null = null;
      for (let corte = pidEscritor.length - 1; corte >= 2; corte -= 1) {
        const candidato = pidEscritor.slice(0, corte);
        if (!pidAlive(Number(candidato)) && !grupoAlive(Number(candidato))) {
          prefixoAusente = candidato;
          break;
        }
      }
      // Sem prefixo ausente do PID real (raro), um PID ausente qualquer
      // representa o mesmo estado: definitivo com PID/grupo ausentes ao
      // lado da intenção, com escritor vivo.
      prefixoAusente ??= String(await deadPid());
      writeFileSync(join(prefixo, 'escritor-teste.pendente'), mortoPrefixo);
      writeFileSync(join(prefixo, 'escritor-teste'), `${prefixoAusente}\n`);
      expect(await mutacoesAnterioresCessaram(prefixo)).toBe(false);
      expect(await recoverStale(prefixo, mortoPrefixo)).toBe(false);
      expect(await readOwner(prefixo)).toBe(mortoPrefixo);
    } finally {
      try {
        process.kill(-(escritor.pid as number), 'SIGKILL');
      } catch {
        escritor.kill();
      }
    }

    // Definitivo sozinho fora da forma decimal canônica ou da faixa de PID
    // também é incerteza, nunca evidência de cessação.
    for (const [indice, conteudo] of [
      '0123\n',
      '+123\n',
      '123.0\n',
      '12 3\n',
      '0\n',
      '-5\n',
      '2147483648\n',
      '999999999999999999999\n',
      '\n',
    ].entries()) {
      const lock = join(base, `k-forma-${indice}`);
      const morto = tokenDe(await deadPid());
      lockOf(lock, morto);
      writeFileSync(join(lock, 'escritor-teste'), conteudo);
      expect(await mutacoesAnterioresCessaram(lock)).toBe(false);
      expect(await recoverStale(lock, morto)).toBe(false);
      expect(await readOwner(lock)).toBe(morto);
    }
  });

  it('confirmar publica o PID e só então baixa a intenção; PID inválido mantém a intenção', async () => {
    const lock = join(base, 'l');
    const pidMorto = await deadPid();
    await withLock(
      lock,
      async (trava) => {
        const escritor = await trava.registrarEscritorExterno();
        const pendentes = () =>
          readdirSync(lock).filter((entrada) => entrada.endsWith('.pendente'));
        const temporarios = () => readdirSync(lock).filter((entrada) => entrada.includes('.tmp-'));
        expect(pendentes()).toHaveLength(1);
        // PID inválido: nada é publicado e a intenção continua presente.
        await expect(escritor.confirmar(0)).rejects.toThrow(/PID de escritor externo inválido/);
        expect(pendentes()).toHaveLength(1);
        expect(temporarios()).toHaveLength(0);
        await escritor.baixar();
        expect(readdirSync(lock).filter((e) => e.startsWith('escritor-'))).toHaveLength(0);

        const outro = await trava.registrarEscritorExterno();
        await outro.confirmar(pidMorto);
        // Publicado o definitivo, a intenção já baixou e não sobra
        // temporário: o estado final é só o registro confirmado.
        expect(pendentes()).toHaveLength(0);
        expect(temporarios()).toHaveLength(0);
        const confirmados = readdirSync(lock).filter((e) => e.startsWith('escritor-'));
        expect(confirmados).toHaveLength(1);
        expect(readFileSync(join(lock, confirmados[0] as string), 'utf8')).toBe(`${pidMorto}\n`);
        await outro.baixar();
        expect(readdirSync(lock).filter((e) => e.startsWith('escritor-'))).toHaveLength(0);
      },
      { pollMs: 10 },
    );
    expect(existsSync(lock)).toBe(false);
  });

  it('Windows: escritor externo recusado e cessação de árvore nunca presumida', async () => {
    // Erro explícito antes de iniciar o escritor: sem grupo POSIX, a saída
    // do filho direto não prova que um descendente parou de escrever.
    expect(() => garantirEscritorExternoSuportado('win32')).toThrow(/não é suportada no Windows/);
    if (process.platform !== 'win32') {
      expect(() => garantirEscritorExternoSuportado('linux')).not.toThrow();
    }
    // Registro confirmado preexistente no Windows nunca é evidência de
    // cessação, nem com o PID direto morto: a recuperação falha fechada.
    const pidMorto = await deadPid();
    expect(grupoAlive(pidMorto, 'win32')).toBe(true);
    expect(grupoAlive(process.pid, 'win32')).toBe(true);
    if (process.platform !== 'win32') expect(grupoAlive(pidMorto, 'linux')).toBe(false);
    // A simulação só endurece: com a plataforma REAL win32, um consumidor
    // que simule 'linux' não contorna a recusa nem finge grupo cessado
    // (parecer Copilot 2026-12-30 sobre 044ac24).
    const plataformaReal = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      expect(() => garantirEscritorExternoSuportado('linux')).toThrow(/não é suportada no Windows/);
      expect(() => garantirEscritorExternoSuportado()).toThrow(/não é suportada no Windows/);
      expect(grupoAlive(pidMorto, 'linux')).toBe(true);
    } finally {
      Object.defineProperty(process, 'platform', { value: plataformaReal });
    }
  });

  it('alocação do slot: EPERM persistente em destino livre não avança e respeita o prazo', async () => {
    const lock = join(base, 'm-eperm-livre');
    const token = tokenDe(await deadPid());
    lockOf(lock, token);
    const destinos: string[] = [];
    const t0 = Date.now();
    const eleicao = await elegerRecuperador(lock, token, {
      maxWaitMs: 200,
      pollMs: 25,
      renomearSlot: async (_origem, destino) => {
        destinos.push(destino);
        throw Object.assign(new Error('EPERM simulado'), { code: 'EPERM' });
      },
    });
    const decorrido = Date.now() - t0;
    expect(eleicao).toBeNull();
    // Prazo aplicado ao laço: esperou o orçamento, sem pendurar além dele.
    expect(decorrido).toBeGreaterThan(100);
    expect(decorrido).toBeLessThan(2_000);
    // Falha persistente não é colisão: retentou o mesmo slot, sem avançar
    // números, e nenhum slot/prep ficou para trás.
    expect(destinos.length).toBeGreaterThan(1);
    expect(destinos.length).toBeLessThan(50);
    expect(new Set(destinos).size).toBe(1);
    expect(destinos[0]).toMatch(/-0$/);
    expect(readdirSync(lock).filter((e) => e.startsWith('recuperando-'))).toHaveLength(0);
    expect(await readOwner(lock)).toBe(token);
  });

  it('alocação do slot: EPERM com destino ocupado é colisão e avança', async () => {
    const lock = join(base, 'm-eperm-ocupado');
    const token = tokenDe(await deadPid());
    const pidMorto = await deadPid();
    lockOf(lock, token);
    const destinos: string[] = [];
    const eleicao = await elegerRecuperador(lock, token, {
      maxWaitMs: 2_000,
      pollMs: 10,
      renomearSlot: async (origem, destino) => {
        destinos.push(destino);
        if (destino.endsWith('-0')) {
          // Slot 0 ocupado por recuperador morto: EPERM aqui é colisão.
          mkdirSync(destino);
          writeFileSync(join(destino, 'recuperador'), `${tokenDe(pidMorto)}\n`);
          throw Object.assign(new Error('EPERM simulado'), { code: 'EPERM' });
        }
        await renomearReal(origem, destino);
      },
    });
    expect(eleicao).not.toBeNull();
    expect(destinos).toHaveLength(2);
    expect(destinos[0]).toMatch(/-0$/);
    expect(destinos[1]).toMatch(/-1$/);
    await eleicao?.abandonar();
  });

  it('alocação do slot: colisões sem fim também respeitam o prazo', async () => {
    const lock = join(base, 'm-colisoes');
    const token = tokenDe(await deadPid());
    lockOf(lock, token);
    let tentativas = 0;
    const t0 = Date.now();
    const eleicao = await elegerRecuperador(lock, token, {
      maxWaitMs: 200,
      pollMs: 25,
      renomearSlot: async () => {
        tentativas += 1;
        throw Object.assign(new Error('EEXIST simulado'), { code: 'EEXIST' });
      },
    });
    expect(eleicao).toBeNull();
    expect(tentativas).toBeGreaterThan(1);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(await readOwner(lock)).toBe(token);
  });

  it('alocação do slot: erro de sondagem não comprova colisão, aguarda no mesmo slot até o prazo', async () => {
    // Parecer Copilot 2026-12-30 sobre 044ac24: lstat com erro diferente
    // de ENOENT/ENOTDIR era tratado como slot ocupado e avançava números
    // sem pausa. Só existência confirmada é ocupação; erro de sondagem
    // aguarda o poll no mesmo slot, limitado pelo prazo.
    const lock = join(base, 'm-sonda-incerta');
    const token = tokenDe(await deadPid());
    lockOf(lock, token);
    const destinos: string[] = [];
    const sondas: string[] = [];
    const t0 = Date.now();
    const eleicao = await elegerRecuperador(lock, token, {
      maxWaitMs: 200,
      pollMs: 25,
      renomearSlot: async (_origem, destino) => {
        destinos.push(destino);
        throw Object.assign(new Error('EPERM simulado'), { code: 'EPERM' });
      },
      sondarSlot: async (candidato) => {
        sondas.push(candidato);
        throw Object.assign(new Error('EACCES simulado'), { code: 'EACCES' });
      },
    });
    const decorrido = Date.now() - t0;
    expect(eleicao).toBeNull();
    expect(decorrido).toBeGreaterThan(100);
    expect(decorrido).toBeLessThan(2_000);
    // Nunca avançou de slot e a cadência foi a do poll, sem rajada de
    // rename/lstat: poucas tentativas no orçamento de 200 ms.
    expect(destinos.length).toBeGreaterThan(1);
    expect(destinos.length).toBeLessThan(50);
    expect(new Set(destinos).size).toBe(1);
    expect(destinos[0]).toMatch(/-0$/);
    // A última tentativa pode cair no fim do prazo antes da sondagem.
    expect(new Set(sondas).size).toBe(1);
    expect(sondas.length).toBeGreaterThanOrEqual(destinos.length - 1);
    expect(readdirSync(lock).filter((e) => e.startsWith('recuperando-'))).toHaveLength(0);
    expect(await readOwner(lock)).toBe(token);
  });

  it('alocação do slot: sondagem incerta transitória retenta o mesmo slot e vence', async () => {
    const lock = join(base, 'm-sonda-transitoria');
    const token = tokenDe(await deadPid());
    lockOf(lock, token);
    const destinos: string[] = [];
    let sondagens = 0;
    const eleicao = await elegerRecuperador(lock, token, {
      maxWaitMs: 2_000,
      pollMs: 10,
      renomearSlot: async (origem, destino) => {
        destinos.push(destino);
        if (destinos.length === 1) {
          throw Object.assign(new Error('EPERM simulado'), { code: 'EPERM' });
        }
        await renomearReal(origem, destino);
      },
      sondarSlot: async () => {
        sondagens += 1;
        throw Object.assign(new Error('EIO simulado'), { code: 'EIO' });
      },
    });
    expect(eleicao).not.toBeNull();
    expect(sondagens).toBe(1);
    // Retentou o slot 0 após a pausa, sem pular para o slot 1.
    expect(destinos).toHaveLength(2);
    expect(destinos[0]).toMatch(/-0$/);
    expect(destinos[1]).toBe(destinos[0]);
    await eleicao?.abandonar();
  });

  it('aquisição inicial: rename persistentemente recusado sem dono legível respeita prazo e cadência', async () => {
    // Parecer Codex 2026-12-30 sobre fb27411: `tryAcquire` devolve false em
    // EPERM/EISDIR e `readOwner` devolve null sem trava/dono legível; o
    // `continue` imediato repetia mkdir/gravação/rename/limpeza sem pausa e
    // além de `maxWaitMs`, com a aquisição seguindo em segundo plano após o
    // prazo externo. A retentativa agora aguarda `pollMs` limitado ao
    // restante e falha com erro de aquisição no fim do prazo.
    for (const codigo of ['EPERM', 'EISDIR'] as const) {
      const lock = join(base, `n-aquisicao-${codigo.toLowerCase()}`);
      const destinos: string[] = [];
      let entrou = false;
      const t0 = Date.now();
      await expect(
        withLock(lock, async () => void (entrou = true), {
          pollMs: 25,
          maxWaitMs: 200,
          renomearAquisicao: async (_origem, destino) => {
            destinos.push(destino);
            throw Object.assign(new Error(`${codigo} simulado`), { code: codigo });
          },
        }),
      ).rejects.toThrow(/não foi adquirida.*sem dono legível/);
      const decorrido = Date.now() - t0;
      // Corpo protegido nunca chamado.
      expect(entrou).toBe(false);
      // Prazo aplicado ao laço: esperou o orçamento, sem pendurar além dele.
      expect(decorrido).toBeGreaterThan(100);
      expect(decorrido).toBeLessThan(2_000);
      // Cadência do poll, sem rajada: poucas tentativas em 200 ms, todas
      // para o mesmo destino, e nenhum prep/trava ficou para trás.
      expect(destinos.length).toBeGreaterThan(1);
      expect(destinos.length).toBeLessThan(50);
      expect(new Set(destinos)).toEqual(new Set([lock]));
      expect(existsSync(lock)).toBe(false);
      expect(
        readdirSync(base).filter((e) => e.startsWith(`n-aquisicao-${codigo.toLowerCase()}.prep-`)),
      ).toHaveLength(0);
    }
  });

  it('aquisição inicial: recusa transitória sem dono legível retenta após a pausa e entra', async () => {
    const lock = join(base, 'n-aquisicao-transitoria');
    let tentativas = 0;
    let entrou = 0;
    const t0 = Date.now();
    await expect(
      withLock(
        lock,
        async () => {
          entrou += 1;
          return 'ok';
        },
        {
          pollMs: 50,
          maxWaitMs: 2_000,
          renomearAquisicao: async (origem, destino) => {
            tentativas += 1;
            if (tentativas === 1) {
              throw Object.assign(new Error('EPERM simulado'), { code: 'EPERM' });
            }
            await renomearReal(origem, destino);
          },
        },
      ),
    ).resolves.toBe('ok');
    expect(tentativas).toBe(2);
    expect(entrou).toBe(1);
    // A retentativa aguardou a pausa em vez de repetir na hora.
    expect(Date.now() - t0).toBeGreaterThanOrEqual(40);
    expect(existsSync(lock)).toBe(false);
  });

  it('aquisição inicial: prazo vencido durante a última pausa não retenta nem entra', async () => {
    // Pareceres Codex/Copilot 2026-12-30 sobre a3b00c8: `tryAcquire` na
    // condição do `while` retentava depois da última pausa com o prazo já
    // vencido e, tendo sucesso, executava o corpo protegido. Baixa
    // Codex/Copilot sobre 79afee0: o avanço do relógio era por timer real
    // iniciado antes do I/O e podia disparar antes da pausa, passando sem
    // provar a rechecagem. Agora a pausa é injetada e o relógio avança
    // dentro dela — sincronizado com a entrada efetiva na pausa, sem
    // timer real: a volta seguinte tem de falhar antes de nova tentativa.
    const lock = join(base, 'n-prazo-ultima-pausa');
    let tentativas = 0;
    let entrou = false;
    const pausas: number[] = [];
    let agora = Date.now();
    const relogio = vi.spyOn(Date, 'now').mockImplementation(() => agora);
    try {
      await expect(
        withLock(lock, async () => void (entrou = true), {
          pollMs: 50,
          maxWaitMs: 200,
          renomearAquisicao: async () => {
            tentativas += 1;
            throw Object.assign(new Error('EPERM simulado'), { code: 'EPERM' });
          },
          pausarEntreTentativas: async (ms) => {
            pausas.push(ms);
            // O prazo vence durante esta pausa.
            agora += 1_000;
          },
        }),
      ).rejects.toThrow(/não foi adquirida.*sem dono legível/);
    } finally {
      relogio.mockRestore();
    }
    // Entrou na pausa uma vez, com o poll limitado ao restante...
    expect(pausas).toEqual([50]);
    // ...e nenhuma retentativa depois da pausa em que o prazo venceu.
    expect(tentativas).toBe(1);
    expect(entrou).toBe(false);
    expect(existsSync(lock)).toBe(false);
    expect(
      readdirSync(base).filter((e) => e.startsWith('n-prazo-ultima-pausa.prep-')),
    ).toHaveLength(0);
  });

  it('aquisição inicial: rename que conclui após o prazo libera a trava e não entra', async () => {
    // Pareceres Codex/Copilot 2026-12-30 sobre a3b00c8: tentativa iniciada
    // dentro do prazo mas com o `rename` concluindo depois dele devolvia
    // sucesso e o corpo protegido rodava fora do orçamento. Agora a trava
    // adquirida tarde é liberada pelo token próprio e a geração falha com
    // erro de prazo, sem executar o corpo. Baixa Codex sobre 79afee0: sem
    // atraso real — o relógio controlado avança dentro do callback de
    // `rename`, mantendo o rename real e a verificação de limpeza.
    const lock = join(base, 'n-aquisicao-tardia');
    let tentativas = 0;
    let entrou = false;
    let agora = Date.now();
    const relogio = vi.spyOn(Date, 'now').mockImplementation(() => agora);
    try {
      await expect(
        withLock(lock, async () => void (entrou = true), {
          pollMs: 10,
          maxWaitMs: 100,
          renomearAquisicao: async (origem, destino) => {
            tentativas += 1;
            // O rename conclui depois do prazo.
            agora += 1_000;
            await renomearReal(origem, destino);
          },
        }),
      ).rejects.toThrow(/adquirida após o prazo e foi liberada pelo token próprio.*sem executar/);
    } finally {
      relogio.mockRestore();
    }
    expect(tentativas).toBe(1);
    expect(entrou).toBe(false);
    // A trava adquirida tarde foi liberada: nada ficou para trás.
    expect(existsSync(lock)).toBe(false);
    expect(readdirSync(base).filter((e) => e.startsWith('n-aquisicao-tardia.prep-'))).toHaveLength(
      0,
    );
  });

  it('aquisição inicial: destino que é arquivo (ENOTDIR) aguarda no orçamento sem tocar no arquivo', async () => {
    // Baixa Copilot 2026-12-30 sobre a3b00c8: destino existente que não é
    // diretório faz `readOwner` receber ENOTDIR e o rename da aquisição
    // também falha com ENOTDIR. A recusa passa pelo mesmo orçamento/pausa
    // das demais sem dono legível, sem remover nem alterar o arquivo.
    const lock = join(base, 'n-destino-arquivo');
    writeFileSync(lock, 'não é uma trava\n');
    let entrou = false;
    const t0 = Date.now();
    await expect(
      withLock(lock, async () => void (entrou = true), { pollMs: 25, maxWaitMs: 200 }),
    ).rejects.toThrow(/não foi adquirida.*sem dono legível/);
    const decorrido = Date.now() - t0;
    expect(entrou).toBe(false);
    expect(decorrido).toBeGreaterThan(100);
    expect(decorrido).toBeLessThan(2_000);
    expect(readFileSync(lock, 'utf8')).toBe('não é uma trava\n');
    expect(readdirSync(base).filter((e) => e.startsWith('n-destino-arquivo.prep-'))).toHaveLength(
      0,
    );
  });

  it('dono corrompido/incompleto: token fora do formato integral nunca é recuperável pelo PID', async () => {
    // Baixa Copilot 2026-12-30 sobre a3b00c8 e média Codex/Copilot sobre
    // 79afee0: a leitura aparava espaços e o parser aceitava fragmento
    // alfanumérico como sufixo, então `123 :abc`, `123:a` e ` 123:uuid `
    // com PID morto ainda recuperavam. Só o formato integral do produtor
    // — PID canônico, `:`, UUID v4 completo, sem nenhum espaço — é
    // evidência de dono; todo o resto é incerteza: falha fechada no
    // prazo, trava intacta, corpo protegido sem executar, nos dois
    // caminhos (`recoverStale` direto e `withLock`).
    const morto = await deadPid();
    const uuid = randomUUID();
    const casos = [
      `${morto}`,
      `${morto}:`,
      `${morto}:sufixo:extra`,
      `${morto}:sufixo com espaço`,
      `${morto} :${uuid}`,
      `${morto}: ${uuid}`,
      ` ${morto}:${uuid}`,
      `${morto}:${uuid} `,
      `\n${morto}:${uuid}\n`,
      `0${morto}:${uuid}`,
      `${morto}:${uuid.slice(0, -1)}`,
      `${morto}:abc`,
      `${morto}:a`,
      'lixo-sem-pid',
      '',
    ];
    for (const [i, token] of casos.entries()) {
      const lock = join(base, `n-dono-malformado-${i}`);
      lockOf(lock, token);
      expect(await recoverStale(lock, token)).toBe(false);
      let entrou = false;
      await expect(
        withLock(lock, async () => void (entrou = true), { pollMs: 10, maxWaitMs: 120 }),
      ).rejects.toThrow(/token do dono está incompleto ou malformado/);
      expect(entrou).toBe(false);
      // Intacta, byte a byte: nem recuperação nem resíduo de eleição.
      expect(existsSync(lock)).toBe(true);
      expect(readFileSync(join(lock, 'dono'), 'utf8')).toBe(token);
      expect(readdirSync(lock)).toEqual(['dono']);
    }
    // Positivo: UUID v4 completo com PID morto continua recuperável, nos
    // dois caminhos.
    const lockRecuperada = join(base, 'n-dono-valido-recuperada');
    const tokenValido = tokenDe(morto);
    lockOf(lockRecuperada, tokenValido);
    expect(await recoverStale(lockRecuperada, tokenValido)).toBe(true);
    expect(existsSync(lockRecuperada)).toBe(false);
    const lockAdquirida = join(base, 'n-dono-valido-adquirida');
    lockOf(lockAdquirida, tokenDe(morto));
    await expect(withLock(lockAdquirida, async () => 'ok', { pollMs: 10 })).resolves.toBe('ok');
    expect(existsSync(lockAdquirida)).toBe(false);
  });
});
