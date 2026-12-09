# Booking service replica for Lab 6 checks

This is a small, dependency-free local replica built from the acceptance criteria recorded in Linear. It is not a clone of the original Booking.com project repository, which was not available in the session, and it does not use MySQL. Its in-memory lock lets the integration tests exercise the HTTP contract and the concurrent overlap case within one Node.js process.

## Run

Requires Node.js 20 or newer.

```powershell
npm test
npm start
```

The service listens on port 8080 by default. Set `PORT` to change it.

## Endpoints

- `GET /health` returns `200 {"status":"ok"}`.
- `POST /bookings` accepts `{ "roomId": "room-1", "startAt": "2026-12-10T14:00:00Z", "endAt": "2026-12-10T15:00:00Z" }`. It returns `201` with a confirmed booking or `409` when the same room has an overlapping interval. Adjacent intervals are allowed.
- `GET /metrics` reports the latest 20 booking requests, 5xx error percentage, p95 duration, and the most recent structured booking log.

The test suite injects a temporary failure through the in-process service control, restores healthy mode, and verifies a successful smoke booking and a healthy 20-request window. It does not test deployment rollback, MySQL row locks across multiple processes, authentication, payments, or the original application.
