const http = require("http");
const os = require("os");

const PORT = Number(process.env.PORT || 8080);
const APP_VARIANT = process.env.APP_VARIANT || "healthy";
const APP_BUILD = process.env.APP_BUILD || "local";

let currentMode = "healthy"; // "healthy" | "errors" | "delay"
let seq = 0;

let state = {
  requests: 0,
  errors: 0,
  durations: [],
  recentRequests: [],
};

function resetState() {
  state = {
    requests: 0,
    errors: 0,
    durations: [],
    recentRequests: [],
  };
}

function calcP95(durations) {
  if (durations.length === 0) return 0;
  const sorted = [...durations].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1);
  return sorted[idx];
}

function getMetrics() {
  const errPct =
    state.requests === 0
      ? 0
      : Number(((state.errors / state.requests) * 100).toFixed(1));
  return {
    mode: currentMode,
    variant: APP_VARIANT,
    build: APP_BUILD,
    hostname: os.hostname(),
    requests: state.requests,
    errors: state.errors,
    errorPercentage: errPct,
    p95Ms: calcP95(state.durations),
    recentRequests: state.recentRequests.slice(0, 25),
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const HTML_PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Lab 6 — Talabat-Inspired Cancellation Probe</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 880px; margin: 24px auto; padding: 0 16px; color: #111; }
    .note { background: #fff8e1; border: 1px solid #ffe082; padding: 10px 14px; border-radius: 6px; margin-bottom: 16px; }
    .controls { display: flex; gap: 8px; flex-wrap: wrap; margin: 14px 0; align-items: center; }
    button { padding: 8px 14px; border: 1px solid #ccc; border-radius: 6px; background: #f8f9fa; cursor: pointer; font-weight: 600; }
    button.active { background: #1a73e8; color: #fff; border-color: #1a73e8; }
    button.primary { background: #0b8043; color: #fff; border-color: #0b8043; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 16px 0; }
    .card { border: 1px solid #ddd; border-radius: 8px; padding: 12px; background: #fafafa; }
    .card .label { font-size: 12px; color: #555; }
    .card .val { font-size: 24px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
    th, td { border: 1px solid #ddd; padding: 6px 8px; text-align: left; }
    th { background: #f1f3f4; }
    .err { color: #c5221f; font-weight: 600; }
  </style>
</head>
<body>
  <h2>Talabat-Inspired Cancellation Probe (Lab 6)</h2>
  <div class="note">
    This service is a cancellation probe with in-memory measurements only. It has no real orders, accounts, or database.
  </div>
  <div id="meta">Container: <strong id="hostname">-</strong> | Build: <strong id="build">-</strong> | Mode: <strong id="mode">-</strong></div>

  <div class="controls">
    <span>Fault mode:</span>
    <button id="btn-healthy" onclick="setMode('healthy')">Healthy</button>
    <button id="btn-errors" onclick="setMode('errors')">Inject errors</button>
    <button id="btn-delay" onclick="setMode('delay')">Inject delay</button>
    <span style="margin-left: 12px;">|</span>
    <button id="btn-reset" onclick="resetMeasurements()">Reset measurements</button>
    <button id="btn-send" class="primary" onclick="sendBatch()">Send 20 requests</button>
  </div>
  <div id="batch-status" style="font-size: 13px; color: #444; min-height: 18px;"></div>

  <div class="cards">
    <div class="card"><div class="label">Requests</div><div class="val" id="m-req">0</div></div>
    <div class="card"><div class="label">Errors</div><div class="val" id="m-err">0</div></div>
    <div class="card"><div class="label">Error %</div><div class="val" id="m-pct">0%</div></div>
    <div class="card"><div class="label">p95 Duration (ms)</div><div class="val" id="m-p95">0</div></div>
  </div>

  <h3>Recent Requests</h3>
  <table>
    <thead>
      <tr><th>Request ID</th><th>Status</th><th>Duration (ms)</th><th>Build</th><th>Cause</th></tr>
    </thead>
    <tbody id="req-rows"></tbody>
  </table>

  <script>
    async function refresh() {
      const res = await fetch('/api/metrics');
      const m = await res.json();
      document.getElementById('hostname').textContent = m.hostname;
      document.getElementById('build').textContent = m.build;
      document.getElementById('mode').textContent = m.mode;
      document.getElementById('m-req').textContent = m.requests;
      document.getElementById('m-err').textContent = m.errors;
      document.getElementById('m-pct').textContent = m.errorPercentage + '%';
      document.getElementById('m-p95').textContent = m.p95Ms;

      ['healthy', 'errors', 'delay'].forEach(mode => {
        document.getElementById('btn-' + mode).classList.toggle('active', m.mode === mode);
      });

      const tbody = document.getElementById('req-rows');
      tbody.innerHTML = m.recentRequests.map(r => \`
        <tr>
          <td><code>\${r.requestId}</code></td>
          <td class="\${r.status >= 400 ? 'err' : ''}">\${r.status}</td>
          <td>\${r.durationMs}</td>
          <td>\${r.build}</td>
          <td>\${r.cause || '-'}</td>
        </tr>
      \`).join('');
    }

    async function setMode(mode) {
      await fetch('/api/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode })
      });
      await refresh();
    }

    async function resetMeasurements() {
      await fetch('/api/reset', { method: 'POST' });
      await refresh();
    }

    async function sendBatch() {
      const btn = document.getElementById('btn-send');
      const status = document.getElementById('batch-status');
      btn.disabled = true;
      status.textContent = 'Sending 20 requests...';
      for (let i = 0; i < 20; i++) {
        await fetch('/api/cancel', { method: 'POST' });
      }
      await refresh();
      status.textContent = 'Completed 20 requests.';
      btn.disabled = false;
    }

    refresh();
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const url = req.url.split("?")[0];

  if (req.method === "GET" && url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(HTML_PAGE);
  }

  if (req.method === "GET" && url === "/health") {
    return sendJson(res, 200, {
      status: "ok",
      build: APP_BUILD,
      hostname: os.hostname(),
    });
  }

  if (req.method === "GET" && url === "/api/metrics") {
    return sendJson(res, 200, getMetrics());
  }

  if (req.method === "POST" && url === "/api/mode") {
    const body = await readBody(req);
    if (["healthy", "errors", "delay"].includes(body.mode)) {
      currentMode = body.mode;
    }
    return sendJson(res, 200, { mode: currentMode });
  }

  if (req.method === "POST" && url === "/api/reset") {
    resetState();
    return sendJson(res, 200, getMetrics());
  }

  if (req.method === "POST" && url === "/api/cancel") {
    seq += 1;
    const requestId = `req-${Date.now().toString(36)}-${seq}`;
    const start = Date.now();

    let delayMs = 8 + (seq % 7);
    if (currentMode === "delay") {
      delayMs = 450 + (seq % 40);
    }

    await new Promise((r) => setTimeout(r, delayMs));

    let status = 200;
    let cause = "none";

    if (APP_VARIANT === "broken") {
      status = 500;
      cause = "CANCELLATION_HANDLER_BROKEN";
    } else if (currentMode === "errors" && seq % 2 === 0) {
      status = 500;
      cause = "INJECTED_UPSTREAM_FAILURE";
    }

    const durationMs = Date.now() - start;
    state.requests += 1;
    if (status >= 400) state.errors += 1;
    state.durations.push(durationMs);
    state.recentRequests.unshift({
      requestId,
      status,
      durationMs,
      build: APP_BUILD,
      cause,
    });
    if (state.recentRequests.length > 50) state.recentRequests.pop();

    const logEntry = {
      ts: new Date().toISOString(),
      level: status >= 400 ? "error" : "info",
      requestId,
      method: "POST",
      path: "/api/cancel",
      status,
      durationMs,
      build: APP_BUILD,
      mode: currentMode,
      cause,
    };
    console.log(JSON.stringify(logEntry));

    if (status >= 400) {
      return sendJson(res, status, {
        status: "error",
        requestId,
        cause,
        build: APP_BUILD,
      });
    }
    return sendJson(res, 200, {
      status: "cancelled",
      requestId,
      build: APP_BUILD,
    });
  }

  sendJson(res, 404, { error: "Not found" });
});

if (require.main === module) {
  server.listen(PORT, "0.0.0.0", () => {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "info",
        event: "server_started",
        port: PORT,
        build: APP_BUILD,
        variant: APP_VARIANT,
      })
    );
  });
}

module.exports = { server };
