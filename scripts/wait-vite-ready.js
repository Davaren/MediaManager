/**
 * Block until the Vite dev server can serve the app entry and pre-bundled deps.
 * Avoids Electron opening while optimizeDeps is still running (504/404 on module loads).
 */
const http = require('node:http');

const host = process.env.VITE_DEV_HOST ?? '127.0.0.1';
const port = Number(process.env.VITE_DEV_PORT ?? 2958);
const timeoutMs = Number(process.env.VITE_READY_TIMEOUT_MS ?? 120_000);
const stablePasses = Number(process.env.VITE_READY_STABLE_PASSES ?? 3);
const probes = [
  { path: '/', minBytes: 100 },
  { path: '/src/main.tsx', minBytes: 100 },
  { path: '/node_modules/.vite/deps/react.js', minBytes: 500 },
  { path: '/node_modules/.vite/deps/react-dom_client.js', minBytes: 500 },
];

function probe(path) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host, port, path, timeout: 30_000 }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode ?? 0,
          bytes: Buffer.concat(chunks).length,
        });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`timeout: ${path}`));
    });
  });
}

async function probeAll() {
  const results = await Promise.all(
    probes.map(async ({ path, minBytes }) => {
      const { status, bytes } = await probe(path);
      const ok = status === 200 && bytes >= minBytes;
      return { path, status, bytes, minBytes, ok };
    }),
  );
  return {
    ok: results.every((result) => result.ok),
    results,
  };
}

async function waitForReady() {
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;
  let consecutiveOk = 0;

  while (Date.now() < deadline) {
    attempt += 1;
    try {
      const { ok, results } = await probeAll();
      if (ok) {
        consecutiveOk += 1;
        if (consecutiveOk >= stablePasses) {
          console.log(
            `[vite-ready] dev server ready (${attempt} attempt${attempt === 1 ? '' : 's'}, ${stablePasses} stable passes)`,
          );
          return;
        }
      } else {
        consecutiveOk = 0;
        if (attempt === 1 || attempt % 10 === 0) {
          console.log(
            `[vite-ready] waiting… ${results
              .map((result) => `${result.path}→${result.status} (${result.bytes}B)`)
              .join(', ')}`,
          );
        }
      }
    } catch {
      consecutiveOk = 0;
      if (attempt === 1 || attempt % 10 === 0) {
        console.log('[vite-ready] waiting for Vite…');
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out after ${timeoutMs}ms waiting for Vite at http://${host}:${port}`);
}

waitForReady().catch((err) => {
  console.error(`[vite-ready] ${err.message}`);
  process.exit(1);
});
