import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createBookingServer } from '../src/server.js';

let server;
let service;
let baseUrl;

beforeEach(async () => {
  ({ server, service } = createBookingServer({ log: () => {} }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

async function book({ roomId = 'room-1', startAt = '2026-12-10T14:00:00.000Z', endAt = '2026-12-10T15:00:00.000Z' } = {}) {
  const response = await fetch(`${baseUrl}/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ roomId, startAt, endAt }),
  });
  return { response, body: await response.json() };
}

test('health check reports the service is ready and a valid booking is confirmed', async () => {
  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  const { response, body } = await book();
  assert.equal(response.status, 201);
  assert.equal(body.status, 'Confirmed');
  assert.equal(body.roomId, 'room-1');
  assert.ok(body.bookingId);
});

test('simultaneous overlapping bookings allow one confirmation and reject the other', async () => {
  const results = await Promise.all([book(), book()]);

  assert.deepEqual(results.map(({ response }) => response.status).sort(), [201, 409]);
  const conflict = results.find(({ response }) => response.status === 409);
  assert.equal(conflict.body.error, 'Room fully booked');
});

test('adjacent bookings for the same room do not overlap', async () => {
  const first = await book({ startAt: '2026-12-10T14:00:00.000Z', endAt: '2026-12-10T15:00:00.000Z' });
  const next = await book({ startAt: '2026-12-10T15:00:00.000Z', endAt: '2026-12-10T16:00:00.000Z' });

  assert.equal(first.response.status, 201);
  assert.equal(next.response.status, 201);
});

test('invalid booking intervals are rejected without creating a booking', async () => {
  const { response, body } = await book({
    startAt: '2026-12-10T15:00:00.000Z',
    endAt: '2026-12-10T14:00:00.000Z',
  });

  assert.equal(response.status, 400);
  assert.equal(body.error, 'endAt must be later than startAt');
});

test('null JSON payload is rejected as a client error', async () => {
  const response = await fetch(`${baseUrl}/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: 'null',
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'roomId, startAt, and endAt are required');
});

test('service recovers after an injected failure and stays within the 20-request stop thresholds', async () => {
  service.setMode('broken');
  const failed = await book({ roomId: 'recovery-room' });
  assert.equal(failed.response.status, 503);

  service.setMode('healthy');
  const smoke = await book({ roomId: 'recovery-smoke-room' });
  assert.equal(smoke.response.status, 201);

  const results = [];
  for (let index = 0; index < 20; index += 1) {
    results.push(await book({
      roomId: `recovery-room-${index}`,
      startAt: `2026-12-${String(11 + Math.floor(index / 10)).padStart(2, '0')}T${String(index % 10).padStart(2, '0')}:00:00.000Z`,
      endAt: `2026-12-${String(11 + Math.floor(index / 10)).padStart(2, '0')}T${String(index % 10).padStart(2, '0')}:30:00.000Z`,
    }));
  }

  assert.ok(results.every(({ response }) => response.status === 201));
  const metrics = await fetch(`${baseUrl}/metrics`).then((response) => response.json());
  assert.equal(metrics.window.requests, 20);
  assert.equal(metrics.window.errors, 0);
  assert.ok(metrics.window.errorRatePercent <= 5);
  assert.ok(metrics.window.p95DurationMs <= 3000);
  assert.equal(metrics.lastLog.path, '/bookings');
  assert.equal(metrics.lastLog.status, 201);
  assert.equal(metrics.lastLog.roomId, 'recovery-room-19');
});
