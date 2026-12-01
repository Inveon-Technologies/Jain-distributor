// Regression test for "Could not export report": the report and backup pages
// built their download URL with a hard-coded http://localhost:4000 fallback,
// which in production (NEXT_PUBLIC_API_URL unset, API on the same origin)
// pointed at the user's own device. Downloads must go through apiDownload,
// which uses the same base URL as every other API call.
//   node --experimental-strip-types --test tests/web/
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

delete process.env.NEXT_PUBLIC_API_URL;
const { apiDownload, API_BASE_URL } = await import("../../lib/api.ts");

function setupBrowser(response) {
  const calls = [];
  const clicked = [];
  globalThis.window = { localStorage: { getItem: () => "tok123" } };
  globalThis.document = {
    createElement: () => ({ click() { clicked.push(this.download); }, remove() {} }),
    body: { appendChild() {} },
  };
  globalThis.URL.createObjectURL = () => "blob:x";
  globalThis.URL.revokeObjectURL = () => {};
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return response;
  };
  return { calls, clicked };
}

describe("apiDownload", () => {
  it("calls the API on the same origin with the bearer token", async () => {
    assert.equal(API_BASE_URL, "/api/v1");
    const { calls, clicked } = setupBrowser(
      new Response("a,b\r\n", {
        headers: { "Content-Disposition": 'attachment; filename="analytics-report-day-2026-12-01.csv"' },
      })
    );
    await apiDownload("/dashboard/reports/export?period=day&date=2026-12-01", "fallback.csv");
    assert.equal(calls[0].url, "/api/v1/dashboard/reports/export?period=day&date=2026-12-01");
    assert.equal(calls[0].init.headers.Authorization, "Bearer tok123");
    assert.deepEqual(clicked, ["analytics-report-day-2026-12-01.csv"]);
  });

  it("throws the server's error message on failure", async () => {
    setupBrowser(new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "Admins only" } }), { status: 403 }));
    await assert.rejects(apiDownload("/x", "x.csv"), /Admins only/);
  });
});

describe("app pages", () => {
  it("never hard-code the localhost API address", () => {
    const files = [];
    const walk = (dir) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f)) files.push(p);
      }
    };
    for (const d of ["app", "components", "context", "lib"]) walk(new URL(`../../${d}`, import.meta.url).pathname);
    const offenders = files.filter((f) => readFileSync(f, "utf8").includes("localhost:4000"));
    assert.deepEqual(offenders, []);
  });
});
