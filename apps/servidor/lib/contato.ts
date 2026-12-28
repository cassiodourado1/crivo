import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/**
 * Contato da landing: a mensagem fica no banco do servidor (mesmo volume e mesma
 * proteção 0600 das auditorias) e o especialista lê pelo admin CLI. O aviso de
 * chegada vai por e-mail só com o ID (notificacao.ts); sem mailto e sem endereço
 * exposto na página, para não virar alvo de spam.
 * A mensagem não é ligada ao usuário nem ao histórico de auditorias: para o
 * limite por sessão guardamos só um hash do CSRF da sessão. Enquanto a sessão
 * existir, quem tem acesso ao banco consegue correlacionar; por isso a sessão de
 * contato é temporária e separada da conta e das auditorias.
 */
export const CONTATO_RETENCAO_DIAS = 90;

export const ASSUNTOS_CONTATO = [
  { id: 'consultoria', rotulo: 'Consultoria em acessibilidade' },
  { id: 'testar', rotulo: 'Testar o Crivo' },
  { id: 'correcoes', rotulo: 'Correções no meu site' },
  { id: 'outro', rotulo: 'Outro assunto' },
] as const;

export type AssuntoContato = (typeof ASSUNTOS_CONTATO)[number]['id'];

export function assuntoValido(valor: string): valor is AssuntoContato {
  return ASSUNTOS_CONTATO.some((assunto) => assunto.id === valor);
}

export interface ValoresContato {
  nome: string;
  email: string;
  empresaSite: string;
  assunto: string;
  mensagem: string;
}

export type ErrosContato = Partial<Record<keyof ValoresContato, string>>;

export interface ContatoRow {
  id: string;
  nome: string;
  email: string;
  empresa_site: string;
  assunto: string;
  mensagem: string;
  criada: string;
  resolvido_em: string | null;
}

export interface LimitesContato {
  porSessaoHora: number;
  globalHora: number;
  intervaloSegundos: number;
}

/** Remove caracteres de controle (inclusive ESC) mantendo quebras de linha e tabulação. */
function semControles(texto: string): string {
  // eslint-disable-next-line no-control-regex
  return texto.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}

const linhaUnica = (texto: string) => semControles(texto).replace(/\s+/g, ' ').trim();

/** Validação do servidor: normaliza os valores e devolve erro por campo, em português direto. */
export function validarContato(brutos: ValoresContato): {
  valores: ValoresContato;
  erros: ErrosContato;
} {
  const valores: ValoresContato = {
    nome: linhaUnica(brutos.nome),
    email: linhaUnica(brutos.email).toLowerCase(),
    empresaSite: linhaUnica(brutos.empresaSite),
    assunto: brutos.assunto.trim(),
    mensagem: semControles(brutos.mensagem.replace(/\r\n?/g, '\n')).trim(),
  };
  const erros: ErrosContato = {};
  if (valores.nome.length < 2) erros.nome = 'Informe seu nome.';
  else if (valores.nome.length > 100) erros.nome = 'O nome pode ter até 100 caracteres.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valores.email) || valores.email.length > 254)
    erros.email = 'Informe um e-mail válido para a resposta.';
  if (valores.empresaSite.length > 200)
    erros.empresaSite = 'Empresa ou site pode ter até 200 caracteres.';
  if (!assuntoValido(valores.assunto)) erros.assunto = 'Escolha um assunto.';
  if (valores.mensagem.length < 10)
    erros.mensagem = 'Escreva uma mensagem com pelo menos 10 caracteres.';
  else if (valores.mensagem.length > 2000)
    erros.mensagem = 'A mensagem pode ter até 2.000 caracteres.';
  return { valores, erros };
}

/** Chave do limite por sessão: hash do token CSRF da sessão, sem guardar a sessão em si. */
export function chaveSessaoContato(csrf: string): string {
  return createHash('sha256').update(`contato:${csrf}`).digest('hex');
}

export type ResultadoContato =
  | { ok: true; id: string; duplicado: boolean }
  | {
      ok: false;
      motivo: 'limite-sessao' | 'limite-global' | 'intervalo' | 'envio-divergente';
      tentarEmSegundos: number;
    };

/**
 * Grava o contato aplicando os limites na mesma transação imediata, para envios
 * simultâneos não furarem o teto. O envio_id único torna o clique duplo inofensivo:
 * a segunda vez devolve o mesmo contato, sem gravar de novo e sem erro para a pessoa.
 */
export function registrarContato(
  db: DatabaseSync,
  entrada: {
    valores: ValoresContato;
    envioId: string;
    chaveSessao: string;
    limites: LimitesContato;
    /** Enfileira o aviso por e-mail na mesma transação. */
    notificar?: boolean;
    agora?: Date;
  },
): ResultadoContato {
  const agora = entrada.agora ?? new Date();
  const desdeHora = new Date(agora.getTime() - 3_600_000).toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    const existente = db
      .prepare(
        'SELECT id, chave_sessao, nome, email, empresa_site, assunto, mensagem FROM contatos WHERE envio_id = ?',
      )
      .get(entrada.envioId) as
      | {
          id: string;
          chave_sessao: string;
          nome: string;
          email: string;
          empresa_site: string;
          assunto: string;
          mensagem: string;
        }
      | undefined;
    if (existente) {
      // Duplicado só quando é a mesma sessão repetindo o mesmo conteúdo. Mesmo
      // identificador com conteúdo diferente nunca confirma o que não foi gravado.
      const mesmoConteudo =
        existente.chave_sessao === entrada.chaveSessao &&
        existente.nome === entrada.valores.nome &&
        existente.email === entrada.valores.email &&
        existente.empresa_site === entrada.valores.empresaSite &&
        existente.assunto === entrada.valores.assunto &&
        existente.mensagem === entrada.valores.mensagem;
      db.exec(mesmoConteudo ? 'COMMIT' : 'ROLLBACK');
      return mesmoConteudo
        ? { ok: true, id: existente.id, duplicado: true }
        : { ok: false, motivo: 'envio-divergente', tentarEmSegundos: 0 };
    }
    const daSessao = db
      .prepare(
        'SELECT COUNT(*) AS n, MIN(criada) AS mais_antiga, MAX(criada) AS ultima FROM contatos WHERE chave_sessao = ? AND criada >= ?',
      )
      .get(entrada.chaveSessao, desdeHora) as {
      n: number;
      mais_antiga: string | null;
      ultima: string | null;
    };
    const tentarAposJanela = (maisAntiga: string | null) =>
      Math.max(
        1,
        Math.ceil(
          ((maisAntiga ? Date.parse(maisAntiga) : agora.getTime()) + 3_600_000 - agora.getTime()) /
            1000,
        ),
      );
    if (daSessao.n >= entrada.limites.porSessaoHora) {
      db.exec('ROLLBACK');
      return {
        ok: false,
        motivo: 'limite-sessao',
        tentarEmSegundos: tentarAposJanela(daSessao.mais_antiga),
      };
    }
    if (daSessao.ultima) {
      const espera =
        entrada.limites.intervaloSegundos -
        Math.floor((agora.getTime() - Date.parse(daSessao.ultima)) / 1000);
      if (espera > 0) {
        db.exec('ROLLBACK');
        return { ok: false, motivo: 'intervalo', tentarEmSegundos: espera };
      }
    }
    const global = db
      .prepare('SELECT COUNT(*) AS n, MIN(criada) AS mais_antiga FROM contatos WHERE criada >= ?')
      .get(desdeHora) as { n: number; mais_antiga: string | null };
    if (global.n >= entrada.limites.globalHora) {
      db.exec('ROLLBACK');
      return {
        ok: false,
        motivo: 'limite-global',
        tentarEmSegundos: tentarAposJanela(global.mais_antiga),
      };
    }
    const id = randomUUID();
    db.prepare(
      `INSERT INTO contatos (id, envio_id, chave_sessao, nome, email, empresa_site, assunto, mensagem, criada)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      entrada.envioId,
      entrada.chaveSessao,
      entrada.valores.nome,
      entrada.valores.email,
      entrada.valores.empresaSite,
      entrada.valores.assunto,
      entrada.valores.mensagem,
      agora.toISOString(),
    );
    if (entrada.notificar) {
      db.prepare(
        'INSERT INTO notificacoes_contato (contato_id, proxima_tentativa) VALUES (?, ?)',
      ).run(id, agora.toISOString());
    }
    db.exec('COMMIT');
    return { ok: true, id, duplicado: false };
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Transação já encerrada: o erro original é o que importa.
    }
    throw error;
  }
}

/** Recentes primeiro dentro de cada grupo, pendentes antes dos resolvidos. */
export function listarContatos(db: DatabaseSync, limite = 50): ContatoRow[] {
  return db
    .prepare(
      `SELECT id, nome, email, empresa_site, assunto, mensagem, criada, resolvido_em
       FROM contatos ORDER BY resolvido_em IS NOT NULL, criada DESC LIMIT ?`,
    )
    .all(limite) as unknown as ContatoRow[];
}

export function obterContato(db: DatabaseSync, id: string): ContatoRow | null {
  const row = db
    .prepare(
      `SELECT id, nome, email, empresa_site, assunto, mensagem, criada, resolvido_em
       FROM contatos WHERE id = ?`,
    )
    .get(id) as ContatoRow | undefined;
  return row ?? null;
}

/** Marca como atendido. Retorna false se não existe ou se já estava resolvido. */
export function resolverContato(db: DatabaseSync, id: string, agora = new Date()): boolean {
  const r = db
    .prepare('UPDATE contatos SET resolvido_em = ? WHERE id = ? AND resolvido_em IS NULL')
    .run(agora.toISOString(), id);
  return Number(r.changes) > 0;
}

export function resumoPendentes(db: DatabaseSync): {
  pendentes: number;
  maisAntigo: string | null;
} {
  const row = db
    .prepare(
      'SELECT COUNT(*) AS n, MIN(criada) AS mais_antigo FROM contatos WHERE resolvido_em IS NULL',
    )
    .get() as { n: number; mais_antigo: string | null };
  return { pendentes: row.n, maisAntigo: row.mais_antigo };
}

/** Retenção: contato some do banco após o prazo, resolvido ou não. */
export function limparContatosAntigos(
  db: DatabaseSync,
  agora = new Date(),
  dias = CONTATO_RETENCAO_DIAS,
): number {
  const limite = new Date(agora.getTime() - dias * 86_400_000).toISOString();
  const r = db.prepare('DELETE FROM contatos WHERE criada < ?').run(limite);
  return Number(r.changes);
}

/** Texto seguro para o terminal do admin: sem sequências de escape vindas da mensagem. */
export function textoSeguroTerminal(texto: string): string {
  // eslint-disable-next-line no-control-regex
  return semControles(texto.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, ''));
}
