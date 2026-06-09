const SETTINGS_KEY = "monthly-breakdown-settings";
const PEOPLE = new Set(["Cyrus", "Fariba", "Zahra", "Unassigned"]);
const ACCOUNT_OWNERS = new Set(["Cyrus", "Fariba", "Unassigned"]);

const emptySettings = () => ({ transactionPeople: {}, accountOwners: {} });

function json(body, init = {}) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...(init.headers ?? {}),
    },
  });
}

function cleanMap(value, allowedValues) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, entry]) =>
        typeof key === "string" &&
        key.length > 0 &&
        typeof entry === "string" &&
        allowedValues.has(entry)
    )
  );
}

function normalizeSettings(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return emptySettings();
  }

  return {
    transactionPeople: cleanMap(value.transactionPeople, PEOPLE),
    accountOwners: cleanMap(value.accountOwners, ACCOUNT_OWNERS),
  };
}

async function ensureSettingsTable(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS dashboard_settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`
  ).run();
}

async function handleSettings(request, env) {
  if (!env.DB) {
    return json({ settings: emptySettings(), source: "local" });
  }

  await ensureSettingsTable(env);

  if (request.method === "GET") {
    const row = await env.DB.prepare(
      "SELECT value, updated_at FROM dashboard_settings WHERE key = ?"
    )
      .bind(SETTINGS_KEY)
      .first();

    if (!row) {
      return json({ settings: emptySettings(), source: "empty" });
    }

    return json({
      settings: normalizeSettings(JSON.parse(row.value)),
      source: "d1",
      updatedAt: row.updated_at,
    });
  }

  if (request.method === "POST") {
    const payload = await request.json().catch(() => ({}));
    const settings = normalizeSettings(payload.settings);
    const now = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO dashboard_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`
    )
      .bind(SETTINGS_KEY, JSON.stringify(settings), now)
      .run();

    return json({ settings, source: "d1", updatedAt: now });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
}

async function serveAsset(request, env) {
  if (!env.ASSETS) {
    return new Response("Asset binding unavailable", { status: 404 });
  }

  const url = new URL(request.url);
  if (url.pathname === "/") {
    url.pathname = "/index.html";
  }

  return env.ASSETS.fetch(new Request(url, request));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/settings") {
      return handleSettings(request, env);
    }

    return serveAsset(request, env);
  },
};
