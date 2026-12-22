import type { Response } from 'express';

/**
 * A streamed answer: server-sent events over the POST's own response.
 * Opened before the provider is called, because the tunnel in front of
 * Beuk drops a request that stays silent too long, and a model that thinks
 * first is silent. `signal` aborts when the writer's browser goes away or
 * presses Stop, so a call nobody is reading stops spending their key.
 */
export interface EventStream {
  send(event: string, data: unknown): void;
  end(): void;
}

const HEARTBEAT_MS = 15_000;

export function openEventStream(res: Response): EventStream {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const live = () => !res.writableEnded && !res.destroyed;
  const beat = setInterval(() => {
    if (live()) res.write(': still working\n\n');
  }, HEARTBEAT_MS);
  res.on('close', () => clearInterval(beat));
  return {
    send(event, data) {
      if (live()) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    end() {
      clearInterval(beat);
      if (live()) res.end();
    },
  };
}

/** Aborts when the response closes before it was finished: the reader has gone. */
export function readerGone(res: Response): AbortSignal {
  const gone = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) gone.abort();
  });
  return gone.signal;
}
