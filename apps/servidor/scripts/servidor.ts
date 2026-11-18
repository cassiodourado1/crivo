// Inicia o servidor do M7: proxy de saída, fila de auditorias e HTTP.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig } from '../lib/config.ts';
import { openDb } from '../lib/db.ts';
import { childRunner, Fila } from '../lib/fila.ts';
import { createApp } from '../lib/http.ts';
import { log } from '../lib/log.ts';
import { startEgressProxy } from '../lib/proxy.ts';
import { DEFAULT_POLICY } from '../lib/ssrf.ts';

const cfg = loadConfig();
if (process.getuid?.() === 0 && !cfg.permitirRoot) {
  console.error('Recusado: não execute o servidor como root (use um usuário sem privilégios).');
  process.exit(1);
}
await mkdir(resolve(cfg.dataDir, 'auditorias'), { recursive: true, mode: 0o700 });
const db = openDb(resolve(cfg.dataDir, 'servidor.db'));
const policy = { ...DEFAULT_POLICY, allowPrivate: cfg.permitirRedePrivada };
if (cfg.permitirRedePrivada)
  console.error('ATENÇÃO: rede privada permitida (somente para testes locais).');
const proxy = await startEgressProxy(policy);
const fila = new Fila(db, cfg, childRunner(cfg, proxy.url));
fila.start();
const app = createApp({ db, cfg, policy });
app.listen(cfg.port, cfg.host, () => {
  log('servidor_iniciado', { status: 'ok' });
  console.error(`Servidor em http://${cfg.host}:${cfg.port}/ (use HTTPS na frente em produção).`);
});
const stop = () => {
  fila.stop();
  app.close();
  void proxy.close();
  db.close();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
