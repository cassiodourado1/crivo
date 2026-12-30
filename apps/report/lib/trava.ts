import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Trava entre processos do mesmo host para a geração do relatório (pastas compartilhadas do app
 * Nuxt). Regras:
 * - Aquisição atômica: uma pasta preparada, que já contém o arquivo do dono, é renomeada para o
 *   caminho da trava. `rename` sobre uma pasta existente e não vazia falha, e a trava nunca
 *   existe sem dono.
 * - Uma trava ativa nunca é roubada, qualquer que seja a idade. Só é recuperada se o processo
 *   dono não existe mais (`kill(pid, 0)` com ESRCH) E houver evidência de que as mutações da
 *   geração anterior cessaram: todo escritor externo registrado (subprocesso em grupo próprio,
 *   ex.: o Nuxt e seus descendentes) precisa estar com o grupo extinto. A saída do dono, sozinha,
 *   não é evidência — o worker pode sair pelo prazo absoluto com um descendente ainda escrevendo
 *   em `.output`. Registro pendente (intenção ainda presente, mesmo coexistindo com o PID
 *   publicado), ilegível ou com grupo vivo bloqueia a recuperação: a espera falha fechada dentro
 *   do prazo, sem admitir a próxima geração. A confirmação do PID é publicada por `rename`
 *   atômico de um temporário no mesmo diretório e só então a intenção é baixada, de modo que o
 *   arquivo definitivo nunca aparece parcial — e, enquanto a intenção existir, ele não é aceito
 *   como evidência.
 * - A recuperação é eleita por slots numerados dentro da pasta da trava, derivados do token da
 *   trava órfã: cada candidato prepara uma pasta com o próprio PID e a renomeia para o primeiro
 *   slot livre (rename sobre slot ocupado e não vazio falha). Só o menor slot com recuperador
 *   vivo prossegue; os demais esperam. Se o vencedor morrer entre a eleição e o descarte, o slot
 *   dele fica com PID morto e o próximo slot assume — a eleição é recuperável sem remover slot
 *   alheio (quem desiste marca o próprio slot como abandonado, nunca o apaga, para um slot baixo
 *   não ser reutilizado por quem chegou depois de um slot alto já ter assumido). Sob essa
 *   exclusão, o vencedor reconfere token, morte do dono e cessação dos escritores antes de
 *   remover. Quem chega atrasado e encontra outra trava (outro token) não a remove.
 * - A liberação só remove a trava se o token for o do próprio dono. Com
 *   `settleBeforeRelease` pendente (mutação abandonada pelo prazo, ainda em
 *   curso), a liberação espera o assentamento em segundo plano: a próxima
 *   geração espera na trava e nenhum efeito tardio atinge as pastas dela.
 * - Espera longa demais falha fechada com erro e nunca toma a trava. Isso também cobre o PID
 *   reutilizado (do dono, do escritor ou do recuperador: um slot cujo PID foi reutilizado por
 *   processo vivo bloqueia a recuperação até o prazo, sem admitir a próxima geração). Vale
 *   também para a aquisição inicial recusada (`EPERM`/`EISDIR`/`ENOTDIR` no `rename`) sem dono
 *   legível — trava ausente ou destino que não é diretório: a retentativa aguarda `pollMs`
 *   (limitado ao restante) e falha com erro de aquisição no fim do prazo, em vez de repetir
 *   sem pausa além dele (parecer Codex 2026-12-30 sobre fb27411). O prazo é revalidado antes
 *   de cada retentativa — inclusive depois da última pausa e depois de uma recuperação que
 *   concluiu tarde — e logo após uma aquisição bem-sucedida, antes do corpo protegido: um
 *   sucesso que conclui depois de `maxWaitMs` libera a trava pelo token próprio e falha com
 *   erro de prazo, sem executar a geração (pareceres Codex/Copilot 2026-12-30 sobre a3b00c8).
 *   Token de dono fora do formato integral gravado pelo produtor — PID decimal canônico,
 *   `:`, UUID v4 completo, sem nenhum espaço — é incerteza e nunca é recuperável só pelo
 *   prefixo numérico de um PID morto (pareceres Codex/Copilot 2026-12-30 sobre 79afee0).
 *   A liberação reivindica um slot dentro da própria trava e só então reconfere o dono:
 *   se a trava foi liberada e readquirida entre a primeira leitura e a remoção, o slot
 *   cai na trava substituta, a reconferência diverge e nada dela é removido.
 * - Windows não tem grupo de processos POSIX: sondar ou matar só o PID do filho direto não
 *   prova que um descendente cessou de escrever nas pastas compartilhadas (parecer Codex
 *   2026-12-30 sobre 77eda88). Em vez de implementar cessação de árvore (Job Objects) sem
 *   prova, a escolha menor e segura é recusar o escritor externo no Windows com erro
 *   explícito antes de iniciá-lo (`garantirEscritorExternoSuportado`, chamado na geração,
 *   no spawn e no registro) e tratar qualquer registro confirmado preexistente como
 *   evidência indisponível: a recuperação falha fechada no prazo, nunca libera a trava com
 *   um descendente possivelmente ativo. Produção Linux/POSIX não muda; no Windows, a
 *   geração do relatório roda em WSL ou outro ambiente POSIX.
 */
export interface LockOptions {
  pollMs?: number;
  maxWaitMs?: number;
  /**
   * Graça para liberar a trava ao fim; liberação pendurada não segura quem
   * gerou. Função é avaliada ao liberar: a finalização passa a fatia do
   * restante do prazo absoluto, calculada naquele momento.
   */
  releaseGraceMs?: number | (() => number);
  /**
   * Assentamento de mutações que o prazo abandonou mas que ainda estão em
   * curso dentro da seção crítica (ex.: gravação em `.gerado` que venceu o
   * prazo por corrida, sem ser cancelada). Contrato do sinal: a promessa
   * devolvida só pode RESOLVER quando houver confirmação de que as mutações
   * cessaram — o produtor da finalização usa `allSettled` sobre as mutações
   * registradas, cuja resolução é exatamente esse sinal (cada mutação
   * assentou, com sucesso ou falha). REJEIÇÃO (ou exceção síncrona ao
   * consultar) significa incerteza sobre a cessação e NÃO libera a trava:
   * ela fica retida e só é recuperada depois que o processo dono sair e a
   * evidência dos escritores externos confirmar o fim. Avaliado ao sair da
   * seção: com promessa pendente, a trava só é liberada depois da resolução
   * — a próxima geração espera na trava em vez de recriar as pastas
   * compartilhadas antes do efeito tardio — mas quem chamou não fica preso
   * esperando: o prazo terminal dele já venceu e a liberação fica agendada
   * em segundo plano. `null` (nada pendente) libera na hora, como sempre.
   */
  settleBeforeRelease?: () => Promise<unknown> | null;
  /**
   * Rename da aquisição inicial, injetável só para regressão controlada
   * (ex.: `EPERM`/`EISDIR` persistente sem dono legível); produção usa o real.
   */
  renomearAquisicao?: (origem: string, destino: string) => Promise<void>;
  /**
   * Pausa entre tentativas de aquisição, injetável só para regressão
   * determinística do prazo (sincronizar o avanço do relógio com a entrada
   * efetiva na pausa, sem timer real); produção dorme `ms` de verdade.
   */
  pausarEntreTentativas?: (ms: number) => Promise<void>;
}

/**
 * Escritor externo da seção crítica: subprocesso em grupo de processos
 * próprio (o Nuxt) que pode sobreviver à saída do dono da trava e seguir
 * escrevendo nas pastas compartilhadas. O registro nasce como intenção
 * pendente ANTES do spawn (sem janela sem evidência), é confirmado com o
 * PID do líder do grupo logo após o spawn — temporário no mesmo diretório,
 * publicação por rename atômico e só então baixa da intenção — e só é
 * baixado depois que o grupo está extinto. Se o dono sair no meio (prazo
 * absoluto + exit do worker), o registro fica na trava e a recuperação da
 * próxima geração espera o grupo morrer — ou falha explícita dentro do
 * prazo dela. Intenção presente é sempre incerteza, mesmo com o PID já
 * publicado ao lado dela.
 */
export interface EscritorExterno {
  /** Confirma o PID do líder do grupo do escritor, logo após o spawn. */
  confirmar(pid: number): Promise<void>;
  /**
   * Baixa o registro. Só deve ser chamado com evidência de que o grupo do
   * escritor cessou (a promessa do subprocesso assentou após o kill e a
   * confirmação do grupo extinto).
   */
  baixar(): Promise<void>;
}

/** Alça da trava entregue à seção crítica. */
export interface LockHandle {
  /** Registra a intenção de um escritor externo, antes de spawná-lo. */
  registrarEscritorExterno(): Promise<EscritorExterno>;
}

const OWNER = 'dono';
const WRITER_PREFIX = 'escritor-';
const WRITER_PENDING_SUFFIX = '.pendente';
const isCode = (e: unknown, ...codes: string[]) =>
  codes.includes((e as NodeJS.ErrnoException).code ?? '');

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return isCode(error, 'EPERM');
  }
}

/**
 * Escritor externo exige grupo de processos POSIX para provar a cessação
 * da árvore inteira. No Windows, a saída do filho direto não prova que um
 * descendente parou de escrever: recusar com erro explícito antes de
 * iniciar o escritor, em vez de liberar a trava sobre uma sondagem só do
 * PID direto. A decisão é da plataforma real (`process.platform`);
 * `plataformaSimulada` é simulação de regressão e só pode endurecer a
 * recusa (simular 'win32' em Linux recusa), nunca relaxá-la: um consumidor
 * que passe 'linux' no Windows real continua recusado, antes de qualquer
 * mutação (parecer Copilot 2026-12-30 sobre 044ac24).
 */
export function garantirEscritorExternoSuportado(plataformaSimulada?: NodeJS.Platform): void {
  if (process.platform === 'win32' || plataformaSimulada === 'win32') {
    throw new Error(
      'Geração do relatório não é suportada no Windows: sem confirmação de cessação da árvore de processos do escritor (Nuxt), um descendente poderia seguir escrevendo nas pastas compartilhadas após a saída do filho direto. Execute em Linux/POSIX ou WSL.',
    );
  }
}

/**
 * Grupo de processos ainda existe? O líder pode ter morrido com um
 * descendente vivo no grupo: `kill(-pid, 0)` só dá ESRCH quando o grupo
 * inteiro cessou. Erro desconhecido conta como vivo (falha fechada). No
 * Windows não há essa sondagem: a cessação da árvore é improvável por este
 * protocolo, então conta sempre como vivo — um registro de escritor
 * confirmado preexistente nunca vira evidência de cessação e a recuperação
 * falha fechada no prazo. Como em `garantirEscritorExternoSuportado`, a
 * plataforma real decide e `plataformaSimulada` só endurece: simular
 * 'linux' no Windows real não finge cessação de grupo.
 */
export function grupoAlive(pid: number, plataformaSimulada?: NodeJS.Platform): boolean {
  if (process.platform === 'win32' || plataformaSimulada === 'win32') return true;
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return !isCode(error, 'ESRCH');
  }
}

/**
 * Conteúdo bruto do arquivo do dono, sem normalização: o produtor grava
 * exatamente `pid:uuid`, sem espaços nem quebra de linha, e qualquer
 * desvio é registro incerto — aparar espaços aqui transformaria um token
 * malformado (`" 123:uuid "`, `"123 :uuid"`) em evidência de dono morto
 * (pareceres Codex/Copilot 2026-12-30 sobre 79afee0).
 */
export async function readOwner(lockDir: string): Promise<string | null> {
  try {
    return await readFile(join(lockDir, OWNER), 'utf8');
  } catch (error) {
    if (isCode(error, 'ENOENT', 'ENOTDIR')) return null;
    throw error;
  }
}

/**
 * PID em forma decimal canônica e faixa válida (`pid_t` positivo). Prefixo
 * decimal de uma escrita interrompida, sinal, zeros à esquerda, fração ou
 * valor fora da faixa não são PID: quem lê trata como registro incerto.
 * Vale para os registros de escritor externo e de recuperador, gravados
 * com quebra de linha final — por isso o `trim`. O token do dono NÃO passa
 * por aqui: ele é validado no formato integral, sem aparar nada
 * (`ownerPid`, abaixo).
 */
const PID_MAX = 2_147_483_647;
export function parsePid(texto: string): number | null {
  const limpo = texto.trim();
  if (!/^[1-9][0-9]*$/.test(limpo)) return null;
  const pid = Number(limpo);
  return Number.isSafeInteger(pid) && pid <= PID_MAX ? pid : null;
}

/**
 * PID do dono somente do token no formato integral gravado pelo produtor:
 * PID decimal canônico (sem sinal, sem zero à esquerda, dentro da faixa),
 * `:`, UUID v4 completo em minúsculas — e nada mais, nenhum espaço antes
 * ou depois do separador nem nas bordas. Token incompleto (só o PID,
 * sufixo vazio ou truncado, fragmento como `abc`), com separador extra ou
 * fora da forma é registro incerto: devolve null e a trava nunca é
 * recuperada só porque o prefixo numérico corresponde a um PID morto
 * (pareceres Codex/Copilot 2026-12-30 sobre a3b00c8 e 79afee0). O UUID não
 * autentica ninguém; a validação é de forma, para uma escrita interrompida
 * ou corrupção não virar evidência de dono morto.
 */
const TOKEN_DONO =
  /^([1-9][0-9]*):[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ownerPid = (token: string): number | null => {
  const casamento = TOKEN_DONO.exec(token);
  if (casamento === null) return null;
  const pid = Number(casamento[1]);
  return Number.isSafeInteger(pid) && pid <= PID_MAX ? pid : null;
};

/** Prefixo dos slots de eleição de recuperação de um token de trava órfã. */
const slotPrefix = (token: string) =>
  `recuperando-${createHash('sha256').update(token).digest('hex').slice(0, 16)}-`;
const RECUPERADOR = 'recuperador';

/**
 * Evidência de que as mutações da geração dona desta trava cessaram:
 * nenhum registro de escritor externo pendente, ilegível ou com grupo
 * vivo. Intenção ainda presente é evidência indisponível (o dono pode ter
 * saído entre a intenção e o spawn, ou no meio da confirmação do PID) e
 * bloqueia a recuperação mesmo se o arquivo definitivo coexistir, assim
 * como PID fora da forma decimal/faixa ou leitura que falha. Sem
 * registros, as mutações eram do próprio processo dono e morreram com ele.
 */
export async function mutacoesAnterioresCessaram(lockDir: string): Promise<boolean> {
  let entradas: string[];
  try {
    entradas = await readdir(lockDir);
  } catch (error) {
    // Trava sumiu: nada a recuperar nem escritor registrado nela.
    if (isCode(error, 'ENOENT', 'ENOTDIR')) return true;
    return false;
  }
  const escritores = new Map<string, { pendente: boolean; confirmado: boolean }>();
  for (const entrada of entradas) {
    if (!entrada.startsWith(WRITER_PREFIX)) continue;
    const pendente = entrada.endsWith(WRITER_PENDING_SUFFIX);
    const id = entrada.slice(
      WRITER_PREFIX.length,
      pendente ? -WRITER_PENDING_SUFFIX.length : undefined,
    );
    const registro = escritores.get(id) ?? { pendente: false, confirmado: false };
    if (pendente) registro.pendente = true;
    else registro.confirmado = true;
    escritores.set(id, registro);
  }
  for (const [id, registro] of escritores) {
    // Intenção presente é registro incerto, mesmo coexistindo com o arquivo
    // definitivo: a confirmação só baixa a intenção depois de publicar o PID
    // por rename atômico, então intenção + definitivo significa interrupção
    // no meio da confirmação — o definitivo pode ser prefixo de outro PID e
    // não é evidência de cessação.
    if (registro.pendente || !registro.confirmado) return false;
    let pid: number | null;
    try {
      pid = parsePid(await readFile(join(lockDir, `${WRITER_PREFIX}${id}`), 'utf8'));
    } catch {
      return false;
    }
    if (pid === null) return false;
    if (pidAlive(pid) || grupoAlive(pid)) return false;
  }
  return true;
}

async function registrarEscritorExterno(lockDir: string, token: string): Promise<EscritorExterno> {
  // Antes da intenção e do spawn: no Windows, nenhum escritor externo
  // começa sob este protocolo (cessação da árvore improvável).
  garantirEscritorExternoSuportado();
  if ((await readOwner(lockDir)) !== token) {
    throw new Error('Trava não pertence mais a esta geração: escritor externo não registrado.');
  }
  const id = randomUUID();
  const pendente = join(lockDir, `${WRITER_PREFIX}${id}${WRITER_PENDING_SUFFIX}`);
  const confirmado = join(lockDir, `${WRITER_PREFIX}${id}`);
  await writeFile(pendente, token, { flag: 'wx' });
  // Temporário da confirmação, no mesmo diretório do definitivo para o
  // rename ser atômico. O nome não começa com o prefixo de escritor: um
  // temporário órfão (interrupção antes da publicação) não é registro e é
  // ignorado pela evidência — quem bloqueia nesse estado é a intenção.
  const temporario = join(lockDir, `.${WRITER_PREFIX}${id}.tmp-${randomUUID()}`);
  let confirmacao: Promise<void> | null = null;
  return {
    confirmar(pid: number): Promise<void> {
      confirmacao ??= (async () => {
        if (parsePid(String(pid)) !== pid) {
          throw new Error(`PID de escritor externo inválido: ${pid}.`);
        }
        try {
          await writeFile(temporario, `${pid}\n`, { flag: 'wx' });
          // Publicação atômica: o definitivo só aparece completo. Só depois
          // dele a intenção é baixada; interrupção entre os dois deixa
          // intenção + definitivo, tratado como incerto pela evidência.
          await rename(temporario, confirmado);
        } catch (error) {
          await rm(temporario, { force: true }).catch(() => undefined);
          throw error;
        }
        await rm(pendente, { force: true });
      })();
      return confirmacao;
    },
    async baixar(): Promise<void> {
      // Espera a confirmação assentar para não recriar o registro depois
      // da baixa; confirmação que falhou deixa a intenção, removida aqui —
      // a baixa só acontece com o grupo já extinto.
      await confirmacao?.catch(() => undefined);
      await rm(confirmado, { force: true });
      await rm(temporario, { force: true });
      await rm(pendente, { force: true });
    },
  };
}

async function discard(lockDir: string): Promise<void> {
  const trash = `${lockDir}.lixo-${randomUUID()}`;
  try {
    await rename(lockDir, trash);
  } catch (error) {
    if (isCode(error, 'ENOENT')) return;
    throw error;
  }
  await rm(trash, { recursive: true, force: true });
}

async function tryAcquire(
  lockDir: string,
  token: string,
  renomear: (origem: string, destino: string) => Promise<void> = rename,
): Promise<boolean> {
  const prep = `${lockDir}.prep-${randomUUID()}`;
  await mkdir(prep);
  try {
    await writeFile(join(prep, OWNER), token);
    await renomear(prep, lockDir);
    return true;
  } catch (error) {
    if (isCode(error, 'EEXIST', 'ENOTEMPTY', 'EPERM', 'EISDIR', 'ENOTDIR')) return false;
    throw error;
  } finally {
    await rm(prep, { recursive: true, force: true });
  }
}

export interface RecoverOptions {
  /** Prazo para esperar um recuperador anterior vivo concluir ou morrer. */
  maxWaitMs?: number;
  pollMs?: number;
  /**
   * Rename de alocação do slot, injetável só para regressão controlada
   * (ex.: `EPERM` persistente em destino livre); produção usa o real.
   */
  renomearSlot?: (origem: string, destino: string) => Promise<void>;
  /**
   * Sondagem de existência do slot (`lstat`), injetável só para regressão
   * controlada (ex.: erro de sondagem persistente); produção usa a real.
   */
  sondarSlot?: (candidato: string) => Promise<void>;
}

/** Eleição vencida de recuperação: exclusão até o descarte ou o abandono. */
export interface EleicaoRecuperador {
  /**
   * Marca o próprio slot como abandonado (PID 0), sem apagá-lo: um slot
   * baixo apagado poderia ser reutilizado por quem chegou depois de um
   * slot alto já ter assumido, e os dois recuperariam ao mesmo tempo.
   */
  abandonar(): Promise<void>;
}

/**
 * Eleição de recuperador de `staleToken` por slots numerados dentro da
 * trava. Cada candidato prepara uma pasta já contendo o próprio PID e a
 * renomeia para o primeiro slot livre — o slot nunca aparece sem PID, e
 * rename sobre slot ocupado (não vazio) falha, então cada slot tem um só
 * dono. Vence o menor slot com recuperador vivo; os demais esperam até o
 * prazo. Se o vencedor morrer entre a eleição e o descarte, o slot dele
 * fica com PID morto e o próximo slot assume: nenhum slot alheio é
 * removido, e a exclusão se mantém porque um slot alto só assume quando
 * todos os baixos estão mortos ou abandonados, e quem chega depois pega
 * slot mais alto que todos os existentes. Devolve null se a trava deixou
 * de pertencer a `staleToken` (recuperada ou substituída) ou se um
 * recuperador anterior vivo não concluiu dentro do prazo. O prazo também
 * limita o laço de alocação do slot (parecer Codex 2026-12-30 sobre
 * 77eda88): colisão comprovada (slot ocupado) avança para o próximo
 * número, mas `EPERM`/`EISDIR` com o destino ainda livre não é colisão —
 * é falha transitória ou persistente, retentada no mesmo slot a cada
 * `pollMs` até o prazo, sem avançar números indefinidamente. Só existência
 * confirmada (`EEXIST`/`ENOTEMPTY` do rename ou `lstat` com sucesso) conta
 * como slot ocupado: erro de sondagem diferente de ausência
 * (`ENOENT`/`ENOTDIR`) não comprova colisão e também aguarda o `pollMs`
 * no mesmo slot, limitado pelo prazo, em vez de avançar slots sem pausa
 * (parecer Copilot 2026-12-30 sobre 044ac24).
 */
export async function elegerRecuperador(
  lockDir: string,
  staleToken: string,
  options: RecoverOptions = {},
): Promise<EleicaoRecuperador | null> {
  const pollMs = options.pollMs ?? 25;
  const deadline = Date.now() + (options.maxWaitMs ?? 30_000);
  const prefixo = slotPrefix(staleToken);
  const id = randomUUID();
  const prep = join(lockDir, `.recuperando-prep-${id}`);
  try {
    await mkdir(prep);
  } catch (error) {
    // ENOENT/ENOTDIR: a trava sumiu antes da eleição.
    if (isCode(error, 'ENOENT', 'ENOTDIR')) return null;
    throw error;
  }
  let slot: string | null = null;
  let meuSlot = -1;
  const renomearSlot = options.renomearSlot ?? rename;
  const sondarSlot =
    options.sondarSlot ?? (async (candidato: string) => void (await lstat(candidato)));
  // Existência do slot: só `lstat` com sucesso comprova ocupação. Ausência
  // (`ENOENT`/`ENOTDIR`) é destino livre; qualquer outro erro de sondagem
  // é incerteza — não comprova colisão e não avança o slot.
  const sondarExistencia = async (candidato: string): Promise<'ocupado' | 'livre' | 'incerto'> => {
    try {
      await sondarSlot(candidato);
      return 'ocupado';
    } catch (error) {
      return isCode(error, 'ENOENT', 'ENOTDIR') ? 'livre' : 'incerto';
    }
  };
  try {
    await writeFile(join(prep, RECUPERADOR), `${process.pid}:${id}\n`);
    for (let n = 0; slot === null;) {
      const candidato = join(lockDir, `${prefixo}${n}`);
      try {
        await renomearSlot(prep, candidato);
        slot = candidato;
        meuSlot = n;
      } catch (error) {
        // ENOENT/ENOTDIR: a trava foi descartada no meio da eleição (o prep
        // foi junto ou a pasta sumiu); nada a recuperar por este candidato.
        if (isCode(error, 'ENOENT', 'ENOTDIR')) return null;
        if (!isCode(error, 'EEXIST', 'ENOTEMPTY', 'EPERM', 'EISDIR')) throw error;
        // O prazo limita também a alocação: nenhuma colisão nem falha
        // persistente avança números além dele.
        const restante = deadline - Date.now();
        if (restante <= 0) return null;
        // Colisão só com existência confirmada: EEXIST/ENOTEMPTY do próprio
        // rename ou lstat com sucesso. Erro de sondagem é incerteza.
        const sonda = isCode(error, 'EEXIST', 'ENOTEMPTY')
          ? 'ocupado'
          : await sondarExistencia(candidato);
        if (sonda === 'ocupado') {
          n += 1;
          continue;
        }
        // EPERM/EISDIR com o destino livre, ou sondagem incerta: não é
        // colisão comprovada (permissão, antivírus, FS). Aguarda o poll e
        // retenta o MESMO slot, até o prazo — nunca avança sem pausa.
        const restanteAposSonda = deadline - Date.now();
        if (restanteAposSonda <= 0) return null;
        await new Promise((r) => setTimeout(r, Math.min(pollMs, restanteAposSonda)));
      }
    }
  } finally {
    await rm(prep, { recursive: true, force: true }).catch(() => undefined);
  }
  const eleicao: EleicaoRecuperador = {
    async abandonar(): Promise<void> {
      // Só o próprio slot é marcado; se a trava já foi descartada, o slot
      // foi junto e a escrita falha sem efeito.
      await writeFile(join(slot as string, RECUPERADOR), `0:${id}\n`).catch(() => undefined);
    },
  };
  try {
    for (;;) {
      if ((await readOwner(lockDir)) !== staleToken) {
        // A trava foi recuperada por outro ou substituída por uma ativa:
        // este candidato não toca nela.
        await eleicao.abandonar();
        return null;
      }
      let entradas: string[];
      try {
        entradas = await readdir(lockDir);
      } catch (error) {
        if (isCode(error, 'ENOENT', 'ENOTDIR')) return null;
        throw error;
      }
      let bloqueado = false;
      for (const entrada of entradas) {
        if (!entrada.startsWith(prefixo)) continue;
        const n = Number(entrada.slice(prefixo.length));
        if (!Number.isInteger(n) || n >= meuSlot) continue;
        let conteudo: string;
        try {
          conteudo = await readFile(join(lockDir, entrada, RECUPERADOR), 'utf8');
        } catch (error) {
          // Slot sem leitura: incerteza transitória (trava sendo
          // descartada); espera e reconfere o dono no próximo ciclo.
          if (isCode(error, 'ENOENT', 'ENOTDIR')) {
            bloqueado = true;
            continue;
          }
          throw error;
        }
        // Slot abandonado (PID 0 ou marcação interrompida no meio da
        // escrita do abandono, que só acontece depois da decisão de não
        // recuperar) e slot de recuperador morto não bloqueiam: é assim
        // que a morte do vencedor devolve a eleição ao próximo slot.
        const pid = parsePid(conteudo.split(':')[0] ?? '');
        if (pid !== null && pidAlive(pid)) bloqueado = true;
      }
      if (!bloqueado) return eleicao;
      const restante = deadline - Date.now();
      if (restante <= 0) {
        await eleicao.abandonar();
        return null;
      }
      await new Promise((r) => setTimeout(r, Math.min(pollMs, restante)));
    }
  } catch (error) {
    await eleicao.abandonar();
    throw error;
  }
}

/**
 * Remove a trava somente se ela ainda pertence a `staleToken`, o dono está
 * morto, este processo venceu a eleição de recuperação desse token e há
 * evidência de que as mutações da geração anterior cessaram (nenhum
 * escritor externo pendente ou com grupo vivo) — token, morte do dono e
 * cessação reconferidos sob a exclusão da eleição, antes do descarte.
 * Devolve true se removeu.
 */
export async function recoverStale(
  lockDir: string,
  staleToken: string,
  options: RecoverOptions = {},
): Promise<boolean> {
  // Pré-checagens sem eleição: sem evidência ou com dono vivo/outra trava,
  // nem slot é criado — tentativas repetidas enquanto o escritor vive não
  // acumulam slots na trava órfã. A decisão final é a reconferência sob
  // exclusão, abaixo.
  if ((await readOwner(lockDir)) !== staleToken) return false;
  const pidDono = ownerPid(staleToken);
  if (pidDono === null || pidAlive(pidDono)) return false;
  if (!(await mutacoesAnterioresCessaram(lockDir))) return false;
  const eleicao = await elegerRecuperador(lockDir, staleToken, options);
  if (eleicao === null) return false;
  try {
    if ((await readOwner(lockDir)) !== staleToken) {
      await eleicao.abandonar();
      return false;
    }
    const pid = ownerPid(staleToken);
    if (pid === null || pidAlive(pid)) {
      await eleicao.abandonar();
      return false;
    }
    if (!(await mutacoesAnterioresCessaram(lockDir))) {
      // Dono saiu, mas um escritor da geração anterior pode ainda mutar as
      // pastas compartilhadas (ou o registro é incerto): não recupera.
      await eleicao.abandonar();
      return false;
    }
    // Somos o único recuperador deste token, o dono está morto e as
    // mutações dele cessaram: ninguém mais remove esta pasta. Se este
    // processo morrer antes do descarte, o slot fica com PID morto e o
    // próximo candidato assume a eleição.
    await discard(lockDir);
    return true;
  } catch (error) {
    await eleicao.abandonar();
    throw error;
  }
}

export interface ReleaseOptions {
  /**
   * Gancho logo após a primeira leitura do dono, injetável só para
   * regressão controlada da corrida leitura→remoção (substituir a trava
   * entre as duas); produção não passa nada.
   */
  aposLeituraToken?: () => Promise<void>;
}

/**
 * Libera somente se a trava pertence a `token`. Devolve true se liberou.
 *
 * A leitura do dono e o descarte não são atômicos: entre os dois, a trava
 * pode ser liberada e readquirida por outra geração, e um descarte cego
 * removeria a trava substituta (parecer Copilot 2026-12-30 sobre 79afee0,
 * liberação tardia da aquisição após o prazo). Por isso a liberação
 * reivindica antes um slot dentro da própria trava — pasta preparada com
 * o token, renomeada para `liberando-<hash do token>`, rename sobre slot
 * ocupado falha — e só então reconfere o dono sob essa reivindicação:
 *
 * - se a trava foi substituída, o slot cai dentro da substituta, a
 *   reconferência diverge, o slot próprio é removido e a substituta fica
 *   intacta (o caminho da trava nunca fica livre no meio, então nenhuma
 *   terceira geração entra durante a conferência);
 * - se o dono ainda é `token`, ninguém mais remove esta pasta: outra
 *   liberação do mesmo token esbarra no slot, recuperador só age com dono
 *   morto (quem libera está vivo) e quem espera não adquire pasta
 *   existente. O descarte então remove a trava certa;
 * - se este processo morrer entre o slot e o descarte, a trava fica
 *   intacta, com o dono legível e um slot a mais que o protocolo ignora:
 *   a recuperação pelo PID morto continua possível.
 */
export async function releaseLock(
  lockDir: string,
  token: string,
  options: ReleaseOptions = {},
): Promise<boolean> {
  if ((await readOwner(lockDir)) !== token) return false;
  await options.aposLeituraToken?.();
  const slot = join(
    lockDir,
    `liberando-${createHash('sha256').update(token).digest('hex').slice(0, 16)}`,
  );
  const prep = join(lockDir, `.liberando-prep-${randomUUID()}`);
  try {
    await mkdir(prep);
  } catch (error) {
    // ENOENT/ENOTDIR: a trava sumiu (ou deixou de ser diretório) entre a
    // leitura e a reivindicação; nada nosso para liberar.
    if (isCode(error, 'ENOENT', 'ENOTDIR')) return false;
    throw error;
  }
  try {
    await writeFile(join(prep, 'token'), token);
    await rename(prep, slot);
  } catch (error) {
    await rm(prep, { recursive: true, force: true }).catch(() => undefined);
    if (isCode(error, 'ENOENT', 'ENOTDIR')) return false;
    // EEXIST/ENOTEMPTY do próprio rename já provam o slot reivindicado por
    // outra liberação do mesmo token naquele instante: só ela descarta.
    // (Sondar depois não serve: a vencedora pode já ter descartado a trava
    // inteira, slot junto, e a sondagem veria ausência.)
    if (isCode(error, 'EEXIST', 'ENOTEMPTY')) return false;
    if (isCode(error, 'EPERM', 'EISDIR')) {
      // EPERM/EISDIR com slot presente também é reivindicação alheia; sem
      // slot, é falha do sistema de arquivos — propaga como o descarte
      // propagaria.
      const ocupado = await lstat(slot).then(
        () => true,
        () => false,
      );
      if (ocupado) return false;
    }
    throw error;
  }
  try {
    if ((await readOwner(lockDir)) !== token) {
      // Trava substituída entre a leitura e a reivindicação: remove só o
      // slot próprio e deixa a substituta intacta. Se a remoção do slot
      // falhar, ele fica dentro da substituta como resíduo que o protocolo
      // ignora e o descarte dela remove — não é motivo para a liberação
      // desta geração falhar.
      await rm(slot, { recursive: true, force: true }).catch(() => undefined);
      return false;
    }
    await discard(lockDir);
    return true;
  } catch (error) {
    // Falha no descarte não pode deixar o slot reivindicado para trás:
    // ele bloquearia uma nova tentativa de liberação do mesmo token.
    await rm(slot, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

export async function withLock<T>(
  lockDir: string,
  fn: (trava: LockHandle) => Promise<T>,
  options: LockOptions = {},
): Promise<T> {
  const pollMs = options.pollMs ?? 200;
  const maxWaitMs = options.maxWaitMs ?? 30 * 60_000;
  const token = `${process.pid}:${randomUUID()}`;
  const start = Date.now();
  const restanteMs = () => maxWaitMs - (Date.now() - start);
  // Estado da última tentativa recusada, para o erro de prazo dizer por que
  // a geração não foi admitida.
  let owner: string | null = null;
  let semEvidencia = false;
  let recuperacaoBloqueada = false;
  let donoMalformado = false;
  let recuperada = false;
  const erroPrazo = (): Error =>
    new Error(
      owner === null
        ? `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir}. A trava não foi adquirida: a aquisição foi recusada repetidamente sem dono legível (a trava estava ausente ou o destino não era um diretório legível).`
        : recuperada
          ? `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir} (dono anterior ${owner}). A trava órfã foi recuperada, mas o prazo venceu antes de uma nova tentativa de aquisição: a geração não foi admitida.`
          : donoMalformado
            ? `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir} (dono ${owner}). A trava não foi removida: o token do dono está incompleto ou malformado, sem PID válido para provar que o dono saiu.`
            : semEvidencia
              ? `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir} (dono ${owner}). A trava não foi removida: o dono saiu, mas não há evidência de que as mutações da geração anterior cessaram (escritor externo ativo ou registro incerto).`
              : recuperacaoBloqueada
                ? `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir} (dono ${owner}). A trava não foi removida: o dono saiu e as mutações cessaram, mas a recuperação não foi concluída (outro recuperador ativo, registro incerto ou prazo vencido antes da recuperação).`
                : `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir} (dono ${owner}). A trava não foi removida: confira se o processo dono ainda existe.`,
    );
  // Primeira tentativa imediata; retentativa só dentro do prazo. A checagem
  // no topo de cada volta depois da primeira cobre o fim da última pausa e
  // o retorno de uma recuperação que concluiu tarde: sem ela, uma tentativa
  // começava com o prazo já vencido e, tendo sucesso, executava o corpo
  // protegido depois de `maxWaitMs` — inclusive com o chamador já tendo
  // recebido timeout pela corrida externa (pareceres Codex/Copilot
  // 2026-12-30 sobre a3b00c8).
  for (let primeira = true; ; primeira = false) {
    if (!primeira && restanteMs() <= 0) throw erroPrazo();
    if (await tryAcquire(lockDir, token, options.renomearAquisicao)) break;
    owner = await readOwner(lockDir);
    semEvidencia = false;
    recuperacaoBloqueada = false;
    donoMalformado = false;
    recuperada = false;
    // `owner === null` não é só "liberada entre as duas operações": também é
    // aquisição recusada (`EPERM`/`EISDIR`/`ENOTDIR` no rename) com a trava
    // ausente ou o destino sem ser um diretório legível, sem dono legível.
    // Sem dono não há recuperação a eleger, mas a retentativa passa pelo
    // mesmo orçamento e pela mesma pausa do laço abaixo — nunca `continue`
    // imediato, que repetiria mkdir/gravação/rename/limpeza sem pausa e além
    // de `maxWaitMs` (parecer Codex 2026-12-30 sobre fb27411).
    if (owner !== null) {
      const pid = ownerPid(owner);
      if (pid === null) {
        // Token incompleto/malformado é incerteza: sem PID válido não há
        // prova de dono morto, e o prefixo numérico sozinho não recupera.
        donoMalformado = true;
      } else if (!pidAlive(pid)) {
        // Dono morto não basta: a recuperação depende da evidência de que as
        // mutações da geração anterior cessaram, inclusive escritores que
        // sobreviveram à saída do worker. Sem evidência, espera — e falha
        // explícita no fim do prazo, sem admitir esta geração. Com evidência,
        // a eleição de recuperador espera um vencedor anterior vivo concluir
        // ou morrer dentro do restante do prazo; se ele morreu, este
        // candidato assume pelo próximo slot.
        semEvidencia = !(await mutacoesAnterioresCessaram(lockDir));
        if (!semEvidencia) {
          const restanteEleicao = restanteMs();
          // Sem orçamento, nem a recuperação começa: descartar a trava órfã
          // depois do prazo não admitiria esta geração de qualquer forma. A
          // recuperação que começa dentro do prazo mas conclui tarde cai na
          // checagem do topo da próxima volta, antes de retentar.
          if (
            restanteEleicao > 0 &&
            (await recoverStale(lockDir, owner, { maxWaitMs: restanteEleicao, pollMs }))
          ) {
            recuperada = true;
            continue;
          }
          recuperacaoBloqueada = true;
        }
      }
    }
    const restante = restanteMs();
    if (restante <= 0) throw erroPrazo();
    // Espera limitada ao restante: o prazo de espera não estoura pelo poll.
    const pausaMs = Math.min(pollMs, restante);
    if (options.pausarEntreTentativas) await options.pausarEntreTentativas(pausaMs);
    else await new Promise((r) => setTimeout(r, pausaMs));
  }
  // Aquisição bem-sucedida que concluiu depois do prazo (rename lento
  // iniciado dentro dele, ou primeira tentativa com orçamento já vencido):
  // libera somente a própria trava, pelo token, e falha com erro de prazo
  // sem executar o corpo protegido.
  if (restanteMs() <= 0) {
    const liberada = await releaseLock(lockDir, token).catch(() => false);
    throw new Error(
      `Geração do relatório aguardou mais de ${maxWaitMs} ms pela trava ${lockDir}. A trava foi adquirida após o prazo e ${liberada ? 'foi liberada pelo token próprio' : 'a liberação pelo token próprio não foi confirmada'}, sem executar a geração.`,
    );
  }
  try {
    return await fn({
      registrarEscritorExterno: () => registrarEscritorExterno(lockDir, token),
    });
  } finally {
    // Liberação com graça: sistema de arquivos pendurado não segura o
    // terminal de quem já gerou (a trava órfã é recuperada pelo próximo,
    // com a evidência dos escritores externos).
    let graca = 5_000;
    try {
      graca =
        typeof options.releaseGraceMs === 'function'
          ? options.releaseGraceMs()
          : (options.releaseGraceMs ?? 5_000);
    } catch {
      graca = 0;
    }
    const liberar = async (): Promise<void> => {
      await Promise.race([
        releaseLock(lockDir, token).catch(() => false),
        new Promise((r) => setTimeout(r, Math.max(0, graca))),
      ]);
    };
    let assentamento: Promise<unknown> | null;
    try {
      assentamento = options.settleBeforeRelease?.() ?? null;
    } catch {
      // Sem saber se há mutação viva, falha fechada: a trava não é liberada
      // (recuperada quando o processo morrer, com a evidência dos
      // escritores), em vez de arriscar o efeito tardio na próxima geração.
      assentamento = new Promise<never>(() => undefined);
    }
    if (assentamento) {
      // Mutação tardia ainda em curso: a trava continua nossa até o sinal
      // de cessação (resolução da promessa). Quem chamou já estourou o
      // prazo dele e sai agora; a liberação acontece em segundo plano, só
      // pelo dono (token). Rejeição é incerteza sobre a cessação e retém
      // a trava, como a exceção síncrona acima.
      void Promise.resolve(assentamento).then(liberar, () => undefined);
    } else {
      await liberar();
    }
  }
}
