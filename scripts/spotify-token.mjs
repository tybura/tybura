// One-time helper: get a Spotify refresh token for /api/now-playing.
//
// 1. https://developer.spotify.com/dashboard → Create app
//    Redirect URI: http://127.0.0.1:8888/callback   (APIs used: Web API)
// 2. Run (Client ID / Secret from the app's Settings page):
//      SPOTIFY_CLIENT_ID=xxx SPOTIFY_CLIENT_SECRET=yyy node scripts/spotify-token.mjs
// 3. Log in with your Spotify account in the browser that opens, accept.
// 4. Copy the printed SPOTIFY_REFRESH_TOKEN into Vercel → Project → Settings →
//    Environment Variables (with the client id + secret), then redeploy.
// Nothing is written to disk; keep the token out of the repo.
import http from "node:http";
import { exec } from "node:child_process";

const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret } = process.env;
if (!id || !secret) {
  console.error("Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET first.");
  process.exit(1);
}
const REDIRECT = "http://127.0.0.1:8888/callback";
const state = Math.random().toString(36).slice(2);
const auth =
  "https://accounts.spotify.com/authorize?" +
  new URLSearchParams({
    client_id: id,
    response_type: "code",
    redirect_uri: REDIRECT,
    scope: "user-read-currently-playing user-read-recently-played",
    state,
  });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT);
  if (url.pathname !== "/callback") return res.writeHead(404).end();
  if (url.searchParams.get("state") !== state || !url.searchParams.get("code")) {
    res.writeHead(400).end("Authorization failed: " + (url.searchParams.get("error") || "bad state"));
    return;
  }
  const r = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code: url.searchParams.get("code"), redirect_uri: REDIRECT }),
  });
  const json = await r.json();
  if (!json.refresh_token) {
    res.writeHead(500).end("Token exchange failed, see terminal.");
    console.error(json);
  } else {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end("Done. Go back to the terminal.");
    console.log("\nSPOTIFY_REFRESH_TOKEN=" + json.refresh_token + "\n");
  }
  server.close();
});

server.listen(8888, "127.0.0.1", () => {
  console.log("Opening Spotify login… If nothing opens, visit:\n" + auth);
  exec(`${process.platform === "darwin" ? "open" : "xdg-open"} "${auth}"`);
});
