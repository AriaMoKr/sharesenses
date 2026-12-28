// A small Nostr relay on this machine, enough for Trystero: it passes each event on to whoever asked
// for its kind and topic, and keeps nothing. For tools/e2e.mjs, so a test needs no server elsewhere.
import { WebSocketServer } from 'ws';

/** @returns {Promise<{ url: string, close(): Promise<void> }>} */
export function startRelay() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  /** @type {Map<import('ws').WebSocket, Map<string, any[]>>} each socket's subscriptions and their filters */
  const sockets = new Map();
  const matches = (filter, event) =>
    (!filter.kinds || filter.kinds.includes(event.kind)) &&
    (!filter['#x'] || event.tags.some(([name, value]) => name === 'x' && filter['#x'].includes(value)));

  server.on('connection', (socket) => {
    const wants = new Map();
    sockets.set(socket, wants);
    socket.on('close', () => sockets.delete(socket));
    socket.on('message', (data) => {
      const [type, a, ...rest] = JSON.parse(String(data));
      if (type === 'REQ') {
        wants.set(a, rest);
        socket.send(JSON.stringify(['EOSE', a]));
      } else if (type === 'CLOSE') wants.delete(a);
      else if (type === 'EVENT') {
        socket.send(JSON.stringify(['OK', a.id, true, '']));
        for (const [other, theirs] of sockets)
          for (const [id, filters] of theirs) if (filters.some((f) => matches(f, a))) other.send(JSON.stringify(['EVENT', id, a]));
      }
    });
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.once('listening', () =>
      ok({
        url: `ws://127.0.0.1:${/** @type {any} */ (server.address()).port}`,
        close: () =>
          new Promise((done) => {
            for (const socket of sockets.keys()) socket.terminate();
            server.close(() => done());
          }),
      }),
    );
  });
}
