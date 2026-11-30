/**
 * GET /dashboard/csp-map — read-only CSP coordinates for an external map
 * integration. No user login: a static shared key instead. No dc_name/dc_phone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildServer } from "../src/server.js";
import { MemoryRepos } from "../src/repos/memory.js";
import { seedFixtures } from "./support/fixtures.js";

const KEY = "test-csp-map-key";

async function makeApp(apiKey: string | undefined = KEY) {
  const repos = new MemoryRepos();
  const now = new Date();
  await seedFixtures(repos, { now });
  return { app: buildServer({ repos, clock: () => now, cspMapApiKey: apiKey }), repos };
}

test("GET /dashboard/csp-map: valid key returns every CSP's coordinates, no dc_name/dc_phone", async () => {
  const { app, repos } = await makeApp();
  const res = await app.inject({ method: "GET", url: "/api/v1/dashboard/csp-map", headers: { "x-api-key": KEY } });
  assert.equal(res.statusCode, 200);
  const items = (res.json() as { items: Array<Record<string, unknown>> }).items;
  const csps = (await repos.listAllLocations("eko")).filter((l) => l.type === "CSP");
  assert.equal(items.length, csps.length);
  for (const i of items) {
    assert.equal(typeof i.code, "string");
    assert.equal(typeof i.lat, "number");
    assert.equal(typeof i.lng, "number");
    assert.equal(typeof i.coordinates_verified, "boolean");
    assert.equal("dc_name" in i, false);
    assert.equal("dc_phone" in i, false);
    assert.equal("name" in i, false);
  }
});

test("GET /dashboard/csp-map: missing or wrong key is 401", async () => {
  const { app } = await makeApp();
  const noKey = await app.inject({ method: "GET", url: "/api/v1/dashboard/csp-map" });
  assert.equal(noKey.statusCode, 401);
  const wrongKey = await app.inject({ method: "GET", url: "/api/v1/dashboard/csp-map", headers: { "x-api-key": "nope" } });
  assert.equal(wrongKey.statusCode, 401);
});

test("GET /dashboard/csp-map: 503 when no key is configured", async () => {
  const { app } = await makeApp("");
  const res = await app.inject({ method: "GET", url: "/api/v1/dashboard/csp-map", headers: { "x-api-key": "anything" } });
  assert.equal(res.statusCode, 503);
});
