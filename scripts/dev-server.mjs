import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const settingsFile = join(root, ".local-settings.json");
const port = Number(process.env.PORT || 4173);
const host = "127.0.0.1";

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".svg": "image/svg+xml",
};

function send(response, status, body, headers = {}) {
  response.writeHead(status, headers);
  response.end(body);
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function handleSettings(request, response) {
  if (request.method === "GET") {
    const settings = existsSync(settingsFile)
      ? JSON.parse(await readFile(settingsFile, "utf8"))
      : { transactionPeople: {}, accountOwners: {} };
    send(response, 200, JSON.stringify({ settings, source: "d1" }), {
      "content-type": "application/json",
    });
    return;
  }

  if (request.method === "POST") {
    const payload = await readJsonBody(request);
    const settings = payload.settings ?? {
      transactionPeople: {},
      accountOwners: {},
    };
    await writeFile(settingsFile, JSON.stringify(settings, null, 2));
    send(response, 200, JSON.stringify({ settings, source: "d1" }), {
      "content-type": "application/json",
    });
    return;
  }

  send(response, 405, "Method not allowed");
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://${host}:${port}`);

    if (url.pathname === "/api/settings") {
      await handleSettings(request, response);
      return;
    }

    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const sourceRoot = pathname === "/transactions.csv" ? "public" : "src";
    const filePath = normalize(join(root, sourceRoot, pathname));

    if (!filePath.startsWith(join(root, sourceRoot))) {
      send(response, 403, "Forbidden");
      return;
    }

    const body = await readFile(filePath);
    send(response, 200, body, {
      "content-type": contentTypes[extname(filePath)] ?? "application/octet-stream",
    });
  } catch {
    send(response, 404, "Not found");
  }
});

server.listen(port, host, () => {
  console.log(`Local preview: http://${host}:${port}`);
});
