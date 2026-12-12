// Counts Cloudflare KV operations made by the Worker, so changes that multiply reads or writes show up here.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.js";

const STATE_KEY = "app_state_v5";

function baseStore(extra = {}) {
  return {
    demo_purged: true,
    batches: [],
    orders: [],
    reports: [],
    patients: [],
    followups: [],
    users: [],
    crm_agents: [],
    notifications: { unread: 0, items: [] },
    settings: { session_minutes: 30 },
    identityReviews: [],
    audit: [],
    comments: {},
    workflows: {},
    ...extra,
  };
}

function createEnv(store, { failStateRead = false } = {}) {
  const kv = new Map([[STATE_KEY, JSON.stringify(store)]]);
  const ops = [];
  const CRTRACKER_DATA = {
    async get(k, type) {
      ops.push(["get", k]);
      if (failStateRead && k === STATE_KEY) throw new Error("KV unavailable");
      const v = kv.get(k);
      if (v === undefined) return null;
      return type === "json" ? JSON.parse(v) : v;
    },
    async put(k, v) {
      ops.push(["put", k]);
      kv.set(k, typeof v === "string" ? v : JSON.stringify(v));
    },
    async delete(k) {
      ops.push(["delete", k]);
      kv.delete(k);
    },
  };
  const env = { CRTRACKER_DATA, ADMIN_EMAIL: "admin@sm.com", ADMIN_PASSWORD: "AdminPassword123!" };
  const count = (op, key) => ops.filter(([o, k]) => o === op && (typeof key === "string" ? k === key : key.test(k))).length;
  return { env, kv, ops, count, reset: () => { ops.length = 0; } };
}

async function req(env, method, path, cookie, body) {
  const headers = { Origin: "http://localhost" };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request(`http://localhost${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
}

async function login(env) {
  const res = await req(env, "POST", "/api/v1/auth/login", null, { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie").split(";")[0];
}

describe("Worker KV usage", () => {
  it("polling notifications reads state and session only, and never writes", async () => {
    const t = createEnv(baseStore());
    const cookie = await login(t.env);
    await req(t.env, "GET", "/api/v1/notifications", cookie); // first read after migration may settle the shape
    t.reset();
    for (let i = 0; i < 3; i++) assert.equal((await req(t.env, "GET", "/api/v1/notifications", cookie)).status, 200);
    assert.equal(t.count("put", /.*/), 0);
    assert.equal(t.count("get", STATE_KEY), 3);
    assert.equal(t.count("get", /^session:/), 3);
  });

  it("writes the state at most once per request, even when a handler saves several times", async () => {
    const t = createEnv(baseStore());
    const cookie = await login(t.env);
    t.reset();
    const res = await req(t.env, "GET", "/api/v1/kpis/retesting", cookie); // records a view audit entry
    assert.equal(res.status, 200);
    assert.equal(t.count("put", STATE_KEY), 1);
    const saved = JSON.parse(t.kv.get(STATE_KEY));
    assert.equal(saved.audit[0].entity, "retest_kpis");
    assert.equal(Object.getOwnPropertySymbols(saved).length, 0);

    t.reset();
    const u = await req(t.env, "POST", "/api/v1/users", cookie, { name: "Cal", email: "cal@sm.com", password: "CallerPassword123!", role: "CALLER" });
    assert.ok(u.status < 300, `user create returned ${u.status}`);
    assert.ok(t.count("put", STATE_KEY) <= 1);
  });

  it("refuses the request instead of resetting data when the state read fails", async () => {
    const t = createEnv(baseStore({ patients: [{ id: 1, name: "Keep Me" }] }), { failStateRead: true });
    const before = t.kv.get(STATE_KEY);
    const res = await req(t.env, "GET", "/api/v1/auth/me");
    assert.equal(res.status, 503);
    assert.equal(t.count("put", STATE_KEY), 0);
    assert.equal(t.kv.get(STATE_KEY), before);
  });

  it("moves older audit entries to an archive key instead of growing the state forever", async () => {
    const audit = Array.from({ length: 1000 }, (_, i) => ({ id: 1000 - i, at: "2026-12-01T00:00:00Z", action: "view", entity: "x", entity_id: String(i) }));
    const t = createEnv(baseStore({ audit }));
    const cookie = await login(t.env);
    await req(t.env, "GET", "/api/v1/kpis/retesting", cookie); // pushes the log past the limit
    const saved = JSON.parse(t.kv.get(STATE_KEY));
    assert.equal(saved.audit.length, 500);
    const archiveKeys = [...t.kv.keys()].filter((k) => k.startsWith("audit_archive:"));
    assert.equal(archiveKeys.length, 1);
    const archived = JSON.parse(t.kv.get(archiveKeys[0]));
    // Every entry is kept exactly once: ids 1..N across the state and the archive, newest in the state.
    const ids = [...saved.audit, ...archived].map((a) => a.id).sort((a, b) => a - b);
    assert.ok(ids.length > 1000);
    assert.deepEqual(ids, Array.from({ length: ids.length }, (_, i) => i + 1));
    assert.equal(Math.min(...saved.audit.map((a) => a.id)), Math.max(...archived.map((a) => a.id)) + 1);
  });

  it("cron does not read report params for reports that are already extracted", async () => {
    const reports = [1, 2, 3].map((id) => ({ id, source: "labtrace", status: "READY", extract_status: "DONE", patient_id: id }));
    reports.push({ id: 4, source: "labtrace", status: "READY", extract_status: "FAILED", extract_attempts: 5, patient_id: 4 });
    const t = createEnv(baseStore({ reports }));
    const waits = [];
    await worker.scheduled({}, t.env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.equal(t.count("get", /^report_params:/), 0);
  });
});
