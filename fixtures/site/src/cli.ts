import { startFixtureServer } from './server.js';

const port = Number(process.argv[2] ?? 4173);
const server = await startFixtureServer(Number.isInteger(port) ? port : 4173);
console.log(`Site fixture disponível em ${server.url}`);
console.log('Pressione Ctrl+C para encerrar.');
const stop = () => void server.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
