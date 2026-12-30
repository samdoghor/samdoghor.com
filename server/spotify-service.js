const refreshLifetime = 180 * 86_400_000;

async function request(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw Object.assign(new Error("Spotify request failed"), {
      status: response.status,
      code: data?.error,
      retryMs: Math.max(0, Number(response.headers.get("retry-after")) || 0) * 1000,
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

export function listeningResult(status, current = null, recent = []) {
  return { status, current, recent };
}

export function createSpotifyService({ clientId, clientSecret, store, log = () => {} }) {
  let current, recent, retryAt, retryStatus, pending;
  function reset() {
    current = { value: null, until: 0 };
    recent = { value: [], until: 0, staleUntil: 0 };
    retryAt = 0;
  }
  reset();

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
    return {
      refreshToken,
      accessToken: data.access_token,
      accessUntil: Date.now() + data.expires_in * 1000,
      refreshUntil: previous ? previous.refreshUntil : Date.now() + refreshLifetime,
    };
  }

  async function access(rejectedToken) {
    const usable = (tokens) => tokens?.accessToken && tokens.accessToken !== rejectedToken &&
      Date.now() + 30_000 < tokens.accessUntil;
    const expired = (tokens) => tokens?.refreshUntil != null && Date.now() >= tokens.refreshUntil;
    const stored = await store.read();
    if (!stored) return null;
    if (!expired(stored) && usable(stored)) return stored.accessToken;

    const fresh = await store.update(async (tokens) => {
      if (!tokens || expired(tokens)) return null;
      if (usable(tokens)) return tokens;
      try {
        return await exchange({ grant_type: "refresh_token", refresh_token: tokens.refreshToken }, tokens);
      } catch (error) {
        if (error.code !== "invalid_grant") throw error;
        log("authorization_expired");
        return null;
      }
    });
    return fresh?.accessToken ?? null;
  }

  const recentTracks = () => Date.now() < recent.staleUntil ? recent.value : [];
  const partial = () => listeningResult("partial", null, recentTracks());

  function backOff(error, status = "partial") {
    retryStatus = status;
    retryAt = Date.now() + Math.max(15_000, error.retryMs || 0);
  }

  async function load() {
    const now = Date.now();
    if (now < retryAt) return listeningResult(retryStatus, null, recentTracks());
    if (now < current.until && now < recent.until) {
      return listeningResult(current.failed || recent.failed ? "partial" : "ok", current.value, recentTracks());
    }

    let token;
    try {
      token = await access();
    } catch (error) {
      log(error.code === "invalid_client" ? "invalid_client" : "token_unavailable", error.status);
      const status = error.status === 429 || recentTracks().length ? "partial" : "unavailable";
      backOff(error, status);
      return listeningResult(status, null, recentTracks());
    }
    if (!token) {
      reset();
      return listeningResult("authorization_required");
    }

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
          token = await access(token);
          return token ? read() : null;
        });
        if (!token) {
          reset();
          return listeningResult("authorization_required");
        }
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
          entry.staleUntil = Date.now() + 5 * 60_000;
        }
        entry.until = Date.now() + ttl;
        entry.failed = false;
      } catch (error) {
        log(entry === current ? "playback_unavailable" : "history_unavailable", error.status);
        entry.failed = true;
        entry.until = Date.now() + 15_000;
        if (entry === current) entry.value = null;
        if (error.status === 429) {
          current.value = null;
          current.until = 0;
          backOff(error);
          return partial();
        }
      }
    }
    return listeningResult(current.failed || recent.failed ? "partial" : "ok", current.value, recentTracks());
  }

  return {
    exchange,
    reset,
    listening() {
      pending ??= load().finally(() => { pending = null; });
      return pending;
    },
  };
}
