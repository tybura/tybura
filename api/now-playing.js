// Spotify "now playing" for the Shop radio / navbar widgets.
//
// GET /api/now-playing → { configured, now, name, artist, album, url, image, progress, duration, uts }
// Reads Emil's own Spotify account through the Web API (Development Mode app,
// owner must have Premium), using a long-lived refresh token kept in Vercel env:
//   SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN
// Get the refresh token once with `node scripts/spotify-token.mjs` (see that file).
// The CDN caches each answer for a few seconds, so Spotify sees ~1 request per
// few seconds no matter how many people have the page open.

let token = { value: "", exp: 0 };

async function accessToken() {
  if (token.value && Date.now() < token.exp - 30_000) return token.value;
  const basic = Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`).toString("base64");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: process.env.SPOTIFY_REFRESH_TOKEN }),
  });
  if (!res.ok) throw new Error(`token ${res.status} ${await res.text()}`);
  const json = await res.json();
  token = { value: json.access_token, exp: Date.now() + json.expires_in * 1000 };
  return token.value;
}

const spotify = async (path) => {
  const res = await fetch(`https://api.spotify.com/v1${path}`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  if (res.status === 204) return null;
  if (res.status === 401) token = { value: "", exp: 0 };
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
};

const shape = (item, extra) =>
  item && {
    name: item.name ?? "",
    artist: item.artists ? item.artists.map((a) => a.name).join(", ") : item.show?.publisher ?? "",
    album: item.album?.name ?? item.show?.name ?? "",
    url: item.external_urls?.spotify ?? "",
    image: (item.album?.images ?? item.images ?? [])[0]?.url ?? "",
    duration: item.duration_ms ?? 0,
    ...extra,
  };

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (!process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_CLIENT_SECRET || !process.env.SPOTIFY_REFRESH_TOKEN) {
    res.setHeader("Cache-Control", "s-maxage=60");
    return res.status(503).json({ configured: false });
  }
  try {
    const cur = await spotify("/me/player/currently-playing?additional_types=episode");
    let out = cur?.item && cur.is_playing ? shape(cur.item, { now: true, progress: cur.progress_ms ?? 0 }) : null;
    if (!out) {
      const recent = await spotify("/me/player/recently-played?limit=1");
      const last = recent?.items?.[0];
      // paused track counts as the last spin, stamped now
      out = cur?.item
        ? shape(cur.item, { now: false, uts: Math.floor(Date.now() / 1000) })
        : last && shape(last.track, { now: false, uts: Math.floor(new Date(last.played_at).getTime() / 1000) });
    }
    res.setHeader("Cache-Control", "public, s-maxage=5, stale-while-revalidate=25");
    return res.status(200).json({ configured: true, ...(out || { empty: true }) });
  } catch (e) {
    console.error(e);
    res.setHeader("Cache-Control", "s-maxage=10");
    return res.status(502).json({ configured: true, error: String(e.message || e) });
  }
}
