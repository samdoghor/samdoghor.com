import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createSpotifyService, listeningResult } from "./spotify-service.js";

const base = "/api/spotify";
const origin = "http://127.0.0.1:3000";
const redirect = origin + base + "/callback";
export function createSpotifyMiddleware({ clientId, clientSecret, root }) {
  const directory = resolve(root, ".spotify.local");
  const file = resolve(directory, "tokens.json");
  const states = new Map();
  let pending;
  let authorizing = false;
  const service = createSpotifyService({
    clientId,
    clientSecret,
    log(event) {
      if (event === "invalid_client") {
        console.warn("[spotify] Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env.local and restart Vite.");
      }
    },
    store: {
      async read() {
        return readFile(file, "utf8").then(JSON.parse).catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
      },
      async update(change) {
        const next = await change(await this.read());
        await save(next);
        return next;
      },
    },
  });

  async function save(next) {
    if (next) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temp = resolve(directory, randomBytes(16).toString("hex") + ".tmp");
      await writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      try {
        await rename(temp, file);
      } catch (error) {
        await unlink(temp).catch(() => {});
        throw error;
      }
    } else {
      await unlink(file).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
  }

  return async (req, res, next) => {
    const url = new URL(req.url, origin);
    if (![base, base + "/authorize", base + "/callback"].includes(url.pathname)) return next();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "GET") return send(405, { error: "Method not allowed." });
    const configured = clientId && clientSecret;
    if (url.pathname === base) {
      if (!configured) return send(200, listeningResult("unconfigured"));
      if (authorizing) return send(503, listeningResult("unavailable"));
      try {
        pending ??= service.listening().finally(() => { pending = null; });
        return send(200, await pending);
      } catch {
        return send(503, listeningResult("unavailable"));
      }
    }

    const loopback = ["127.0.0.1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
    if (!loopback || req.headers.host !== "127.0.0.1:3000") {
      return send(403, { error: "Open Spotify authorization at http://127.0.0.1:3000." });
    }
    if (!configured) return send(503, { error: "Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET first." });
    const cookieName = "spotify_oauth_state";
    const cookieOptions = "; HttpOnly; SameSite=Lax; Path=" + base + "; Max-Age=";
    if (url.pathname.endsWith("/authorize")) {
      const state = randomBytes(32).toString("hex");
      states.set(state, Date.now() + 600_000);
      setTimeout(() => states.delete(state), 600_000).unref();
      res.setHeader("Set-Cookie", cookieName + "=" + state + cookieOptions + "600");
      const query = new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        redirect_uri: redirect,
        scope: "user-read-currently-playing user-read-recently-played",
        state,
      });
      res.writeHead(302, { Location: "https://accounts.spotify.com/authorize?" + query });
      return res.end();
    }

    const cookie = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(cookieName + "="));
    const state = cookie?.slice(cookieName.length + 1);
    const expires = states.get(state);
    states.delete(state);
    res.setHeader("Set-Cookie", cookieName + "=" + cookieOptions + "0");
    if (!expires || Date.now() >= expires || state !== url.searchParams.get("state")) {
      return send(400, { error: "Invalid or expired OAuth state. Open the authorization URL again." });
    }
    const code = url.searchParams.get("code");
    if (!code || url.searchParams.has("error")) return send(400, { error: "Spotify authorization was declined or incomplete." });
    if (authorizing) return send(409, { error: "Spotify authorization is already in progress." });
    authorizing = true;
    try {
      await pending?.catch(() => {});
      await save(await service.exchange({ grant_type: "authorization_code", code, redirect_uri: redirect }));
      service.reset();
      res.writeHead(303, { Location: "/" });
      return res.end();
    } catch {
      return send(502, { error: "Spotify could not complete authorization. Check the credentials and redirect URI." });
    } finally {
      authorizing = false;
    }
  };
}
