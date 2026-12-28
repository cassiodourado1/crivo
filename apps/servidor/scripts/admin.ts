// Administração de contas e contatos (não há cadastro público).
// Uso: node scripts/admin.ts criar-usuario <email>   (a senha é lida da variável VALIDADOR_SENHA)
//      node scripts/admin.ts desativar <email>
//      node scripts/admin.ts listar
//      node scripts/admin.ts contatos [limite]   (pendentes primeiro, com contagem)
//      node scripts/admin.ts contato <id>
//      node scripts/admin.ts contato-resolvido <id>
//      node scripts/admin.ts notificacoes-reativar   (após corrigir token/provedor)
import { resolve } from 'node:path';
import { createUser } from '../lib/auth.ts';
import { loadConfig } from '../lib/config.ts';
import {
  ASSUNTOS_CONTATO,
  listarContatos,
  obterContato,
  resolverContato,
  resumoPendentes,
  textoSeguroTerminal,
  type ContatoRow,
} from '../lib/contato.ts';
import { openDb } from '../lib/db.ts';
import { reativarNotificacoes } from '../lib/notificacao.ts';

const [cmd, arg] = process.argv.slice(2);
const cfg = loadConfig();
const db = openDb(resolve(cfg.dataDir, 'servidor.db'));

const rotuloAssunto = (id: string) =>
  ASSUNTOS_CONTATO.find((assunto) => assunto.id === id)?.rotulo ?? id;
const linhaContato = (contato: ContatoRow) =>
  [
    contato.resolvido_em ? 'resolvido' : 'PENDENTE',
    contato.criada,
    contato.id,
    textoSeguroTerminal(contato.nome),
    textoSeguroTerminal(contato.email),
    rotuloAssunto(contato.assunto),
  ].join('\t');

try {
  if (cmd === 'criar-usuario' && arg) {
    const senha = process.env.VALIDADOR_SENHA;
    if (!senha) throw new Error('Informe a senha em VALIDADOR_SENHA (não pela linha de comando).');
    const id = await createUser(db, arg, senha);
    console.log(`Usuário criado (id ${id}).`);
  } else if (cmd === 'desativar' && arg) {
    const r = db
      .prepare('UPDATE usuarios SET ativo = 0 WHERE email = ?')
      .run(arg.trim().toLowerCase());
    db.prepare(
      'DELETE FROM sessoes WHERE user_id IN (SELECT id FROM usuarios WHERE email = ?)',
    ).run(arg.trim().toLowerCase());
    console.log(
      Number(r.changes) ? 'Usuário desativado e sessões encerradas.' : 'Usuário não encontrado.',
    );
  } else if (cmd === 'listar') {
    for (const u of db.prepare('SELECT id, email, ativo, criado FROM usuarios').all() as {
      id: number;
      email: string;
      ativo: number;
      criado: string;
    }[]) {
      console.log(`${u.id}\t${u.email}\t${u.ativo ? 'ativo' : 'desativado'}\t${u.criado}`);
    }
  } else if (cmd === 'contatos') {
    const { pendentes, maisAntigo } = resumoPendentes(db);
    console.log(
      pendentes
        ? `Contatos pendentes: ${pendentes} (mais antigo de ${maisAntigo}).`
        : 'Nenhum contato pendente.',
    );
    const limitePedido = arg === undefined ? 50 : Number(arg);
    if (!Number.isInteger(limitePedido) || limitePedido < 1)
      throw new Error('Uso: admin.ts contatos [limite inteiro positivo]');
    const limite = Math.min(500, limitePedido);
    for (const contato of listarContatos(db, limite)) console.log(linhaContato(contato));
  } else if (cmd === 'contato' && arg) {
    const contato = obterContato(db, arg);
    if (!contato) {
      console.error('Contato não encontrado.');
      process.exitCode = 1;
    } else {
      console.log(`Id: ${contato.id}`);
      console.log(`Recebido em: ${contato.criada}`);
      console.log(
        `Situação: ${contato.resolvido_em ? `resolvido em ${contato.resolvido_em}` : 'pendente'}`,
      );
      console.log(`Nome: ${textoSeguroTerminal(contato.nome)}`);
      console.log(`E-mail para resposta: ${textoSeguroTerminal(contato.email)}`);
      if (contato.empresa_site)
        console.log(`Empresa ou site: ${textoSeguroTerminal(contato.empresa_site)}`);
      console.log(`Assunto: ${rotuloAssunto(contato.assunto)}`);
      console.log('Mensagem:');
      console.log(textoSeguroTerminal(contato.mensagem));
    }
  } else if (cmd === 'contato-resolvido' && arg) {
    if (resolverContato(db, arg)) {
      console.log('Contato marcado como resolvido.');
    } else {
      const contato = obterContato(db, arg);
      console.error(contato ? 'Contato já estava resolvido.' : 'Contato não encontrado.');
      process.exitCode = 1;
    }
  } else if (cmd === 'notificacoes-reativar') {
    console.log(`Avisos reativados: ${reativarNotificacoes(db)}.`);
  } else {
    console.error(
      'Uso: admin.ts criar-usuario <email> | desativar <email> | listar | contatos | contato <id> | contato-resolvido <id> | notificacoes-reativar',
    );
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`Erro: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  db.close();
}
