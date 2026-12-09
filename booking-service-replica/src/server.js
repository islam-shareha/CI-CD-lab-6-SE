import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';

const WINDOW_SIZE = 20;

function json(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 16_384) throw Object.assign(new Error('Request body too large'), { status: 413 });
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Request body must be valid JSON'), { status: 400 });
  }
}

function overlaps(first, second) {
  return first.start < second.end && first.end > second.start;
}

export function createBookingServer({ log = (line) => console.log(line), build = 'local' } = {}) {
  const bookings = [];
  const samples = [];
  const logs = [];
  let mode = 'healthy';
  let lock = Promise.resolve();

  const service = {
    setMode(nextMode) {
      if (!['healthy', 'broken'].includes(nextMode)) throw new TypeError('Mode must be healthy or broken');
      mode = nextMode;
    },
  };

  function record(entry) {
    logs.push(entry);
    if (logs.length > WINDOW_SIZE) logs.shift();
    samples.push({ status: entry.status, durationMs: entry.durationMs });
    if (samples.length > WINDOW_SIZE) samples.shift();
    log(JSON.stringify(entry));
  }

  function metrics() {
    const sorted = samples.map((sample) => sample.durationMs).sort((a, b) => a - b);
    const errors = samples.filter((sample) => sample.status >= 500).length;
    const p95Index = sorted.length ? Math.ceil(sorted.length * 0.95) - 1 : 0;
    return {
      window: {
        requests: samples.length,
        errors,
        errorRatePercent: samples.length ? Number(((errors / samples.length) * 100).toFixed(2)) : 0,
        p95DurationMs: sorted.length ? sorted[p95Index] : 0,
      },
      lastLog: logs.at(-1) ?? null,
    };
  }

  const server = createServer(async (request, response) => {
    const startedAt = performance.now();
    const requestId = request.headers['x-request-id'] || randomUUID();
    let status = 500;
    let bookingId;
    let roomId;
    let cause;

    try {
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && url.pathname === '/health') {
        status = 200;
        json(response, status, { status: 'ok' });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/metrics') {
        status = 200;
        json(response, status, metrics());
        return;
      }
      if (request.method !== 'POST' || url.pathname !== '/bookings') {
        status = 404;
        json(response, status, { error: 'Not found' });
        return;
      }

      const payload = await readJson(request);
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        status = 400;
        json(response, status, { error: 'roomId, startAt, and endAt are required' });
        return;
      }
      roomId = typeof payload.roomId === 'string' ? payload.roomId.trim() : '';
      const start = Date.parse(payload.startAt);
      const end = Date.parse(payload.endAt);
      if (!roomId || !Number.isFinite(start) || !Number.isFinite(end)) {
        status = 400;
        json(response, status, { error: 'roomId, startAt, and endAt are required' });
        return;
      }
      if (end <= start) {
        status = 400;
        json(response, status, { error: 'endAt must be later than startAt' });
        return;
      }
      if (mode === 'broken') {
        status = 503;
        cause = 'INJECTED_SERVICE_FAILURE';
        json(response, status, { error: 'Booking service unavailable', cause });
        return;
      }

      const booking = await serialize(async () => {
        const candidate = { roomId, start, end };
        if (bookings.some((existing) => existing.roomId === roomId && overlaps(existing, candidate))) return null;
        const created = { bookingId: randomUUID(), roomId, startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(), status: 'Confirmed' };
        bookings.push({ ...candidate, bookingId: created.bookingId });
        return created;
      });

      if (!booking) {
        status = 409;
        json(response, status, { error: 'Room fully booked' });
        return;
      }
      bookingId = booking.bookingId;
      status = 201;
      json(response, status, booking);
    } catch (error) {
      status = error.status ?? 500;
      cause = status >= 500 ? 'BOOKING_SERVICE_ERROR' : undefined;
      if (!response.headersSent) json(response, status, { error: error.message, ...(cause ? { cause } : {}) });
    } finally {
      if (request.method === 'POST' && new URL(request.url, 'http://localhost').pathname === '/bookings') {
        record({
          ts: new Date().toISOString(),
          level: status >= 500 ? 'error' : 'info',
          requestId,
          method: request.method,
          path: '/bookings',
          status,
          durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
          build,
          mode,
          ...(bookingId ? { bookingId } : {}),
          ...(roomId ? { roomId } : {}),
          ...(cause ? { cause } : {}),
        });
      }
    }
  });

  function serialize(operation) {
    const result = lock.then(operation, operation);
    lock = result.then(() => undefined, () => undefined);
    return result;
  }

  return { server, service };
}
