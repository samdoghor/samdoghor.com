import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const base = "/api/spotify";
const origin = "http://127.0.0.1:3000";
const redirect = origin + base + "/callback";
const lifetime = 180 * 86_400_000;

async function request(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw Object.assign(new Error("Spotify request failed"), {
      status: response.status,
      code: data?.error,
      retryMs: (Number(response.headers.get("retry-after")) || 0) * 1000,
    });
  }
  return data;
}

function trackDetails(track) {
  if (track?.type !== "track" || !track.external_urls?.spotify) return null;
  return {
    name: track.name,
    url: track.external_urls.spotify,
    artist: track.artists?.map(({ name }) => name).join(", "),
    album: track.album?.name,
    artwork: track.album?.images?.[0]?.url,
    durationMs: track.duration_ms,
  };
}

export function createSpotifyMiddleware({ clientId, clientSecret, root }) {
  const directory = resolve(root, ".spotify.local");
  const file = resolve(directory, "tokens.json");
  const states = new Map();
  let tokens;
  let pending;
  let authorizing = false;
  let retryAt = 0;
  const current = { value: null, until: 0 };
  const recent = { value: [], until: 0 };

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
    tokens = next;
  }

  async function exchange(params, previous) {
    const data = await request("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(params),
    });
    const refreshToken = data?.refresh_token || previous?.refreshToken;
    if (!refreshToken || !data?.access_token || !data.expires_in) throw new Error("Incomplete token response");
    await save({
      refreshToken,
      accessToken: data.access_token,
      accessUntil: Date.now() + data.expires_in * 1000,
      refreshUntil: previous?.refreshUntil ?? Date.now() + lifetime,
    });
  }

  async function access(force = false) {
    if (tokens === undefined) {
      tokens = await readFile(file, "utf8").then(JSON.parse).catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
    }
    if (tokens && Date.now() >= tokens.refreshUntil) await save(null);
    if (!tokens) return null;
    if (force || Date.now() + 30_000 >= tokens.accessUntil) {
      try {
        await exchange({ grant_type: "refresh_token", refresh_token: tokens.refreshToken }, tokens);
      } catch (error) {
        if (error.code !== "invalid_grant") throw error;
        await save(null);
        return null;
      }
    }
    return tokens.accessToken;
  }

  async function listening() {
    const unauthorized = { status: "authorization_required", current: null, recent: [] };
    if (Date.now() < retryAt) return { status: "partial", current: null, recent: recent.value };
    let token = await access();
    if (!token) return unauthorized;
    let renewed = false;
    for (const [entry, endpoint, ttl] of [
      [current, "currently-playing", 15_000],
      [recent, "recently-played?limit=10", 60_000],
    ]) {
      if (Date.now() < entry.until) continue;
      const read = () => request("https://api.spotify.com/v1/me/player/" + endpoint, {
        headers: { Authorization: "Bearer " + token },
      });
      try {
        const data = await read().catch(async (error) => {
          if (error.status !== 401 || renewed) throw error;
          renewed = true;
          token = await access(true);
          if (!token) throw error;
          return read();
        });
        if (entry === current) {
          const track = trackDetails(data?.item);
          entry.value = data?.is_playing && track
            ? { ...track, progressMs: data.progress_ms ?? 0, sampledAt: Date.now() }
            : null;
        } else {
          entry.value = (data?.items ?? []).flatMap(({ track, played_at }) => {
            const details = trackDetails(track);
            return details ? [{ ...details, playedAt: played_at }] : [];
          });
        }
        entry.until = Date.now() + ttl;
        entry.failed = false;
      } catch (error) {
        if (!tokens) return unauthorized;
        entry.failed = true;
        entry.until = Date.now() + 15_000;
        if (entry === current) entry.value = null;
        if (error.status === 429) {
          retryAt = Date.now() + Math.max(15_000, error.retryMs);
          return { status: "partial", current: null, recent: recent.value };
        }
      }
    }
    return {
      status: current.failed || recent.failed ? "partial" : "ok",
      current: current.value,
      recent: recent.value,
    };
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
      if (!configured) return send(200, { status: "unconfigured", current: null, recent: [] });
      if (authorizing) return send(503, { status: "unavailable" });
      try {
        pending ??= listening().finally(() => { pending = null; });
        return send(200, await pending);
      } catch (error) {
        if (error.status === 429) retryAt = Date.now() + Math.max(15_000, error.retryMs);
        return send(503, { status: "unavailable" });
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
      await exchange({ grant_type: "authorization_code", code, redirect_uri: redirect });
      Object.assign(current, { value: null, until: 0, failed: false });
      Object.assign(recent, { value: [], until: 0, failed: false });
      retryAt = 0;
      res.writeHead(303, { Location: "/" });
      return res.end();
    } catch {
      return send(502, { error: "Spotify could not complete authorization. Check the credentials and redirect URI." });
    } finally {
      authorizing = false;
    }
  };
}
