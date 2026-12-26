import type { Socket } from 'socket.io-client';

/**
 * Runs when a lost connection is back: events sent meanwhile are gone, so
 * whoever lives off them has to ask again. Not on the first connection.
 * Returns how to stop.
 */
export function onReconnect(socket: Pick<Socket, 'on' | 'off'>, run: () => void): () => void {
  let lost = false;
  const down = () => {
    lost = true;
  };
  const up = () => {
    if (lost) run();
    lost = false;
  };
  socket.on('disconnect', down);
  socket.on('connect', up);
  return () => {
    socket.off('disconnect', down);
    socket.off('connect', up);
  };
}
