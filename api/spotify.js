import { createSpotifyService, listeningResult } from "../server/spotify-service.js";

function json(status, body, headers = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export function createSpotifyHandler(env) {
  const {
    SPOTIFY_CLIENT_ID: clientId,
    SPOTIFY_CLIENT_SECRET: clientSecret,
    SPOTIFY_REFRESH_TOKEN: refreshToken,
  } = env;
  const configured = clientId && clientSecret && refreshToken;
  let tokens = configured ? { refreshToken, refreshUntil: null } : null;
  const service = configured && createSpotifyService({
    clientId,
    clientSecret,
    store: {
      read: () => tokens,
      async update(change) {
        const next = await change(tokens);
        if (next && next.refreshToken !== tokens?.refreshToken) {
          console.warn("[spotify] refresh_token_rotated; reauthorize locally and update SPOTIFY_REFRESH_TOKEN");
        }
        tokens = next;
        return tokens;
      },
    },
    log(event, status) {
      console.warn("[spotify]", event, Number.isInteger(status) ? status : "");
    },
  });

  return async function handler(request) {
    if (request.method !== "GET") {
      return json(405, listeningResult("method_not_allowed"), { Allow: "GET" });
    }
    if (!service) return json(200, listeningResult("unconfigured"));

    try {
      const body = await service.listening();
      return json(body.status === "unavailable" ? 503 : 200, body);
    } catch {
      console.error("[spotify] unexpected_listening_failure");
      return json(503, listeningResult("unavailable"));
    }
  };
}

export default createSpotifyHandler(process.env);
