import { Server } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serveDirectory } from '../lib/static-server.ts';

afterEach(() => vi.restoreAllMocks());

describe('servidor estático do relatório', () => {
  it('rejeita imediatamente a abertura quando o bind emite erro assíncrono', async () => {
    const erro = Object.assign(new Error('listen EPERM'), { code: 'EPERM' });
    vi.spyOn(Server.prototype, 'listen').mockImplementation(function (this: Server) {
      // Captura o defeito sem disparar uma exceção não tratada no runner.
      expect(this.listenerCount('error')).toBeGreaterThan(0);
      queueMicrotask(() => this.emit('error', erro));
      return this;
    });
    await expect(serveDirectory('.')).rejects.toBe(erro);
  });
});
