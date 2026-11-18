// Administração de contas (não há cadastro público).
// Uso: node scripts/admin.ts criar-usuario <email>   (a senha é lida da variável VALIDADOR_SENHA)
//      node scripts/admin.ts desativar <email>
//      node scripts/admin.ts listar
import { resolve } from 'node:path';
import { createUser } from '../lib/auth.ts';
import { loadConfig } from '../lib/config.ts';
import { openDb } from '../lib/db.ts';

const [cmd, email] = process.argv.slice(2);
const cfg = loadConfig();
const db = openDb(resolve(cfg.dataDir, 'servidor.db'));
try {
  if (cmd === 'criar-usuario' && email) {
    const senha = process.env.VALIDADOR_SENHA;
    if (!senha) throw new Error('Informe a senha em VALIDADOR_SENHA (não pela linha de comando).');
    const id = await createUser(db, email, senha);
    console.log(`Usuário criado (id ${id}).`);
  } else if (cmd === 'desativar' && email) {
    const r = db
      .prepare('UPDATE usuarios SET ativo = 0 WHERE email = ?')
      .run(email.trim().toLowerCase());
    db.prepare(
      'DELETE FROM sessoes WHERE user_id IN (SELECT id FROM usuarios WHERE email = ?)',
    ).run(email.trim().toLowerCase());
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
  } else {
    console.error('Uso: admin.ts criar-usuario <email> | desativar <email> | listar');
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`Erro: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  db.close();
}
