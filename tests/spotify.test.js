import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServer } from "node:http";
import spotify, { createSpotifyHandler } from "../api/spotify.js";
import { createSpotifyMiddleware } from "../server/spotify.js";

const env = {
  SPOTIFY_CLIENT_ID: "fake-id",
  SPOTIFY_CLIENT_SECRET: "fake-secret",
  SPOTIFY_REFRESH_TOKEN: "fake-seed",
};
const request = () => new Request("https://example.test/api/spotify");

test("Vercel default export finishes the Node HTTP response", async (t) => {
  const server = createServer(spotify);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/spotify`, {
    method: "POST",
    signal: AbortSignal.timeout(2000),
  });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET");
  assert.equal((await response.json()).status, "method_not_allowed");
});

test("invalid app credentials are diagnosed only in server logs", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: "invalid_client" }, { status: 400 }));
  const handler = createSpotifyHandler(env);
  const response = await handler(request());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable", current: null, recent: [] });
  const retry = await handler(request());
  assert.equal(retry.status, 503);
  assert.equal((await retry.json()).status, "unavailable");
  assert.equal(warnings.mock.calls.length, 1);
  assert.deepEqual(warnings.mock.calls[0].arguments, ["[spotify]", "invalid_client", 400]);
});

test("production route gates methods and requires server configuration", async () => {
  const handler = createSpotifyHandler({});
  const response = await handler(request());
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "unconfigured", current: null, recent: [] });
  const post = await handler(new Request(request(), { method: "POST" }));
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET");
});

test("production shares warm requests and handles rotation and revocation in memory", async (t) => {
  const refreshes = [];
  const now = Date.now();
  let time = now;
  let calls = 0;
  t.mock.method(Date, "now", () => time);
  const warnings = t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    if (url.endsWith("/api/token")) {
      refreshes.push(options.body.get("refresh_token"));
      if (refreshes.length > 1) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      return Response.json({ access_token: "fake-access", expires_in: 60, refresh_token: "fake-rotated" });
    }
    assert.equal(options.headers.Authorization, "Bearer fake-access");
    if (url.endsWith("/currently-playing")) return new Response(null, { status: 204 });
    return Response.json({ items: [{
      track: {
        type: "track", name: "Example", external_urls: { spotify: "https://open.spotify.com/track/example" },
      },
      played_at: "2026-12-28T00:00:00Z",
    }] });
  });

  const handler = createSpotifyHandler(env);
  const [response, concurrent] = await Promise.all([handler(request()), handler(request())]);
  const body = await response.json();
  assert.deepEqual(await concurrent.json(), body);
  assert.equal(body.status, "ok");
  assert.equal(body.current, null);
  assert.equal(body.recent[0].name, "Example");
  assert.doesNotMatch(JSON.stringify(body), /fake-(?:seed|access|rotated|secret)/);
  assert.deepEqual(refreshes, ["fake-seed"]);
  assert.deepEqual(await (await handler(request())).json(), body);
  assert.equal(calls, 3);
  assert.match(JSON.stringify(warnings.mock.calls[0].arguments), /refresh_token_rotated/);
  assert.doesNotMatch(JSON.stringify(warnings.mock.calls[0].arguments), /fake-/);

  time = now + 61_000;
  assert.equal((await (await handler(request())).json()).status, "authorization_required");
  assert.equal((await (await handler(request())).json()).status, "authorization_required");
  assert.deepEqual(refreshes, ["fake-seed", "fake-rotated"]);
  const cold = createSpotifyHandler(env);
  assert.equal((await (await cold(request())).json()).status, "authorization_required");
  assert.deepEqual(refreshes, ["fake-seed", "fake-rotated", "fake-seed"]);
});

test("Spotify Retry-After suppresses upstream calls during the cooldown", async (t) => {
  let calls = 0;
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json({ error: "rate limited" }, { status: 429, headers: { "Retry-After": "45" } });
  });
  const handler = createSpotifyHandler(env);
  const response = await handler(request());
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await response.json()).status, "partial");
  assert.equal((await (await handler(request())).json()).status, "partial");
  assert.equal(calls, 1);
});

test("local authorization still validates state and saves tokens for playback", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "spotify-oauth-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const middleware = createSpotifyMiddleware({ clientId: "local-id", clientSecret: "local-secret", root });
  function get(url, cookie) {
    return new Promise((resolve, reject) => {
      const headers = {};
      let status;
      middleware({
        url, method: "GET", socket: { remoteAddress: "127.0.0.1" },
        headers: { host: "127.0.0.1:3000", cookie },
      }, {
        setHeader(key, value) { headers[key] = value; },
        writeHead(code, values) { status = code; Object.assign(headers, values); },
        end(body) { resolve({ status, headers, body: body && JSON.parse(body) }); },
      }, reject).catch(reject);
    });
  }
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/api/token")) {
      assert.equal(options.body.get("grant_type"), "authorization_code");
      assert.equal(options.body.get("redirect_uri"), "http://127.0.0.1:3000/api/spotify/callback");
      return Response.json({ access_token: "local-access", expires_in: 3600, refresh_token: "local-refresh" });
    }
    return new Response(null, { status: 204 });
  });
  const authorize = await get("/api/spotify/authorize");
  const cookie = authorize.headers["Set-Cookie"].split(";")[0];
  const state = new URL(authorize.headers.Location).searchParams.get("state");
  const callback = "/api/spotify/callback?code=local-code&state=" + state;
  assert.equal((await get(callback)).status, 400);
  assert.equal((await get(callback, cookie)).status, 303);
  assert.equal((await get(callback, cookie)).status, 400);
  assert.equal((await get("/api/spotify")).body.status, "ok");
});
