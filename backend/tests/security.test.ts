import jwt from "jsonwebtoken";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../src/db/pool.js";
import { adminToken, api, auth, login, resetDatabase } from "./helpers.js";

const SECRET = "test-secret-test-secret-test-secret";
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

let admin: string;
let adminId: string;
let sales: string;

beforeAll(async () => {
  await resetDatabase();
  admin = await adminToken();
  adminId = (await api().get("/api/v1/auth/me").set(auth(admin))).body.user.id;
  const village = await api()
    .post("/api/v1/villages")
    .set(auth(admin))
    .send({ marathiName: "पंढरपूर", englishName: "Pandharpur" });
  await api()
    .post("/api/v1/salespersons")
    .set(auth(admin))
    .send({
      name: "सुरेश",
      nameEn: "Suresh",
      email: "suresh@jain.com",
      mobile: "9822000001",
      password: "sales123",
      assignedVillageIds: [village.body.data.id],
    });
  sales = await login("suresh@jain.com", "sales123");
});

afterAll(async () => {
  await pool.end();
});

/** Every route that needs a signed-in user. Ids are syntactically valid but do not exist. */
const PROTECTED: [method: "get" | "post" | "patch" | "delete", path: string][] = [
  ["get", "/api/v1/auth/me"],
  ["post", "/api/v1/auth/change-password"],
  ["get", "/api/v1/villages"],
  ["get", `/api/v1/villages/${NIL_UUID}`],
  ["post", "/api/v1/villages"],
  ["patch", `/api/v1/villages/${NIL_UUID}`],
  ["delete", `/api/v1/villages/${NIL_UUID}`],
  ["get", "/api/v1/shops"],
  ["get", `/api/v1/shops/${NIL_UUID}`],
  ["post", "/api/v1/shops"],
  ["patch", `/api/v1/shops/${NIL_UUID}`],
  ["delete", `/api/v1/shops/${NIL_UUID}`],
  ["get", "/api/v1/items"],
  ["get", "/api/v1/items/suggest"],
  ["get", "/api/v1/items/export"],
  ["post", "/api/v1/items/parse"],
  ["post", "/api/v1/items/import"],
  ["get", "/api/v1/orders"],
  ["post", "/api/v1/orders"],
  ["get", `/api/v1/orders/${NIL_UUID}`],
  ["patch", `/api/v1/orders/${NIL_UUID}`],
  ["get", "/api/v1/visits"],
  ["post", "/api/v1/visits"],
  ["get", "/api/v1/notifications"],
  ["get", "/api/v1/salespersons"],
  ["post", "/api/v1/salespersons"],
  ["post", `/api/v1/salespersons/${NIL_UUID}/reset-password`],
  ["delete", `/api/v1/salespersons/${NIL_UUID}`],
  ["get", "/api/v1/dashboard/summary"],
  ["get", "/api/v1/dashboard/recent-orders"],
  ["get", "/api/v1/dashboard/reports"],
  ["get", "/api/v1/dashboard/export/full"],
  ["post", "/api/v1/dashboard/import/restore"],
];

/** Routes only an admin may use; a salesperson must get 403. */
const ADMIN_ONLY: [method: "get" | "post" | "patch" | "delete", path: string][] = [
  ["get", "/api/v1/salespersons"],
  ["post", "/api/v1/salespersons"],
  ["post", `/api/v1/salespersons/${NIL_UUID}/unlock`],
  ["get", "/api/v1/notifications"],
  ["get", "/api/v1/dashboard/summary"],
  ["get", "/api/v1/dashboard/reports"],
  ["get", "/api/v1/dashboard/export/full"],
  ["get", "/api/v1/dashboard/export/orders"],
  ["post", "/api/v1/dashboard/import/restore"],
  ["post", "/api/v1/villages"],
];

describe("authentication is required everywhere", () => {
  it.each(PROTECTED)("%s %s rejects anonymous requests", async (method, path) => {
    const res = await api()[method](path).send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBeTypeOf("string");
  });
});

describe("role checks", () => {
  it.each(ADMIN_ONLY)("%s %s is admin only", async (method, path) => {
    const res = await api()[method](path).set(auth(sales)).send({});
    expect(res.status).toBe(403);
  });
});

describe("JWT validation", () => {
  const sign = (payload: object, secret = SECRET, opts: jwt.SignOptions = {}) =>
    jwt.sign(payload, secret, { subject: adminId, ...opts });

  it("accepts a correctly signed token", async () => {
    expect((await api().get("/api/v1/auth/me").set(auth(sign({ role: "ADMIN" })))).status).toBe(200);
  });

  it("rejects a token signed with another secret", async () => {
    const res = await api().get("/api/v1/auth/me").set(auth(sign({ role: "ADMIN" }, "attacker-secret-attacker-secret!!")));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_TOKEN");
  });

  it("rejects an expired token", async () => {
    const res = await api().get("/api/v1/auth/me").set(auth(sign({ role: "ADMIN" }, SECRET, { expiresIn: -10 })));
    expect(res.status).toBe(401);
  });

  it("rejects unsigned (alg: none) tokens", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify({ role: "ADMIN", sub: adminId })).toString("base64url");
    const res = await api().get("/api/v1/auth/me").set(auth(`${header}.${body}.`));
    expect(res.status).toBe(401);
  });

  it("rejects a tampered payload (salesperson promoting themselves)", async () => {
    const [h, , s] = sales.split(".");
    const forged = Buffer.from(JSON.stringify({ role: "ADMIN", sub: adminId })).toString("base64url");
    const res = await api().get("/api/v1/salespersons").set(auth(`${h}.${forged}.${s}`));
    expect(res.status).toBe(401);
  });

  it("takes the role from the database, not from the token", async () => {
    const salesId = (jwt.decode(sales) as jwt.JwtPayload).sub as string;
    const claimsAdmin = jwt.sign({ role: "ADMIN" }, SECRET, { subject: salesId });
    expect((await api().get("/api/v1/salespersons").set(auth(claimsAdmin))).status).toBe(403);
  });

  it("rejects tokens for users that do not exist", async () => {
    const ghost = jwt.sign({ role: "ADMIN" }, SECRET, { subject: NIL_UUID });
    expect((await api().get("/api/v1/auth/me").set(auth(ghost))).status).toBe(401);
  });

  it("only accepts the Bearer scheme", async () => {
    const res = await api().get("/api/v1/auth/me").set("Authorization", `Basic ${admin}`);
    expect(res.status).toBe(401);
  });
});

describe("HTTP hardening", () => {
  it("sends security headers and hides the framework", async () => {
    const res = await api().get("/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers["strict-transport-security"]).toMatch(/max-age=\d+/);
    expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
  });

  it("allows CORS only for configured origins", async () => {
    const good = await api().options("/api/v1/auth/login").set("Origin", "http://localhost:3000").set("Access-Control-Request-Method", "POST");
    expect(good.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    const evil = await api().options("/api/v1/auth/login").set("Origin", "https://evil.example").set("Access-Control-Request-Method", "POST");
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers malformed JSON with 400, not a stack trace", async () => {
    const res = await api().post("/api/v1/auth/login").set("Content-Type", "application/json").send('{"login": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js:\d+/);
  });

  it("answers invalid ids with 400 instead of a database error", async () => {
    const res = await api().get("/api/v1/shops/not-a-uuid").set(auth(admin));
    expect([400, 404]).toContain(res.status);
    expect(JSON.stringify(res.body)).not.toMatch(/syntax|postgres|pg_/i);
  });

  it("treats SQL in search text as plain text", async () => {
    const res = await api().get("/api/v1/shops").query({ q: "' OR 1=1; DROP TABLE users; --" }).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    const still = await api().get("/api/v1/auth/me").set(auth(admin));
    expect(still.status).toBe(200);
  });

  it("never returns password hashes", async () => {
    const list = await api().get("/api/v1/salespersons").set(auth(admin));
    const me = await api().get("/api/v1/auth/me").set(auth(sales));
    for (const body of [list.body, me.body]) {
      expect(JSON.stringify(body)).not.toMatch(/password_hash|passwordHash|\$2[aby]\$/);
    }
  });

  it("does not reveal whether an account exists on failed login", async () => {
    const unknown = await api().post("/api/v1/auth/login").send({ login: "nobody@jain.com", password: "wrong-password" });
    const known = await api().post("/api/v1/auth/login").send({ login: "suresh@jain.com", password: "wrong-password" });
    expect(unknown.status).toBe(401);
    expect(known.status).toBe(401);
    expect(unknown.body.error.code).toBe(known.body.error.code);
  });
});
