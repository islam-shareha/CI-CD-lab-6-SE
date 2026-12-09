const assert = require("assert");
const http = require("http");
const { server } = require("./server");

function request(port, method, path) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: "127.0.0.1", port, path, method },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          resolve({ status: res.statusCode, body: JSON.parse(data || "{}") });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

async function run() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const health = await request(port, "GET", "/health");
    assert.strictEqual(health.status, 200, "GET /health should return 200");
    console.log("PASS: GET /health returned 200 OK");

    const cancel = await request(port, "POST", "/api/cancel");
    assert.strictEqual(
      cancel.status,
      200,
      `Expected POST /api/cancel to return 200, got ${cancel.status} (${cancel.body.cause || "unknown"})`
    );
    assert.strictEqual(
      cancel.body.status,
      "cancelled",
      "Expected response status 'cancelled'"
    );
    console.log("PASS: POST /api/cancel returned 200 cancelled");
    server.close();
  } catch (err) {
    console.error("FAIL:", err.message);
    server.close();
    process.exit(1);
  }
}

run();
