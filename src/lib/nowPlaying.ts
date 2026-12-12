// Shared "now playing" source for the navbar, /teletext and the homepage (Shop radio).
//
// Since 1 Dec 2026 Last.fm answers every read call (user.getRecentTracks too)
// with error 33 "Pro Required" unless the API key's owner pays for Last.fm Pro.
// ListenBrainz is free, keyless, CORS-open and can record Spotify listens
// natively (listenbrainz.org → Settings → Connect services → Spotify).
//
// "spotify" reads Emil's account directly through our own /api/now-playing
// (Vercel function, api/now-playing.js). Until its env vars are set, or where
// /api doesn't exist (astro dev/preview), it falls back to ListenBrainz.
//
// Switch sources here: set SOURCE and the matching user name.
export const SOURCE = "spotify" as "spotify" | "lastfm" | "listenbrainz";
const LASTFM_USER = "tybura";
const LASTFM_KEY = "2b8dffb034a59af8058573c8e0d5b2d0";
const LISTENBRAINZ_USER = "tybura";

export interface Track {
  name: string;
  artist: string;
  album: string;
  now: boolean;
  uts?: number;
}

/** Permanent failure (paywall, missing user): callers should stop polling. */
export class Unavailable extends Error {}

async function lastfm(limit: number): Promise<Track[]> {
  const res = await fetch(
    `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${LASTFM_USER}&api_key=${LASTFM_KEY}&format=json&limit=${limit}`,
  );
  const json = await res.json().catch(() => ({}));
  // 33 = Pro Required, 6 = user not found, 10/26 = bad or suspended key
  if ([6, 10, 26, 33].includes(json.error)) throw new Unavailable(json.message);
  if (!res.ok || json.error) throw new Error(json.message || String(res.status));
  const list = json.recenttracks?.track ?? [];
  return (Array.isArray(list) ? list : [list]).slice(0, limit).map((t: any) => ({
    name: t.name ?? "",
    artist: t.artist?.["#text"] ?? t.artist ?? "",
    album: t.album?.["#text"] ?? "",
    now: t["@attr"]?.nowplaying === "true",
    uts: t.date?.uts ? +t.date.uts : undefined,
  }));
}

const lbTrack = (l: any, now: boolean): Track => ({
  name: l.track_metadata?.track_name ?? "",
  artist: l.track_metadata?.artist_name ?? "",
  album: l.track_metadata?.release_name ?? "",
  now,
  uts: l.listened_at || undefined,
});

async function listenbrainz(limit: number): Promise<Track[]> {
  const base = `https://api.listenbrainz.org/1/user/${encodeURIComponent(LISTENBRAINZ_USER)}`;
  const [nowRes, recentRes] = await Promise.all([
    fetch(`${base}/playing-now`),
    fetch(`${base}/listens?count=${limit}`),
  ]);
  if (nowRes.status === 404 || recentRes.status === 404) throw new Unavailable("ListenBrainz user not found");
  if (!recentRes.ok) throw new Error(String(recentRes.status));
  const nowJson = nowRes.ok ? await nowRes.json() : null;
  const recent = ((await recentRes.json()).payload?.listens ?? []).map((l: any) => lbTrack(l, false));
  const playing = nowJson?.payload?.listens?.[0];
  return (playing ? [lbTrack(playing, true), ...recent] : recent).slice(0, limit);
}

let spotifyOff = false;
/** Track from /api/now-playing; undefined when that endpoint isn't set up here. */
async function spotify(): Promise<Track | null | undefined> {
  if (spotifyOff) return undefined;
  const res = await fetch("/api/now-playing").catch(() => null);
  const json = res && (await res.json().catch(() => null));
  if (!res || !json || json.configured === false || res.status === 404) {
    spotifyOff = true;
    return undefined;
  }
  if (!res.ok) throw new Error(json.error || String(res.status));
  if (json.empty) return null;
  return { name: json.name, artist: json.artist, album: json.album, now: !!json.now, uts: json.uts };
}

/** Most recent tracks, newest first; the first one has now=true while it plays. */
export async function fetchRecent(limit = 1): Promise<Track[]> {
  if (SOURCE === "lastfm") return lastfm(limit);
  if (SOURCE === "spotify") {
    const t = await spotify();
    if (t !== undefined) {
      if (limit === 1) return t ? [t] : [];
      // longer history (/teletext) still comes from ListenBrainz, headed by Spotify's live track
      const rest = await listenbrainz(limit).catch(() => []);
      return t ? [t, ...rest.filter((r) => !(r.name === t.name && r.artist === t.artist))].slice(0, limit) : rest;
    }
  }
  return listenbrainz(limit);
}

/**
 * Poll the source and hand the latest track to `onTrack` whenever it changes
 * (null while the history is still empty, e.g. right after connecting Spotify).
 * Calls `onUnavailable` once and stops polling if the source is permanently down,
 * so widgets can hide themselves instead of showing "Loading..." forever.
 */
export function watchNowPlaying(
  onTrack: (t: Track | null) => void,
  onUnavailable: () => void,
  everyMs = 10000,
) {
  let last: string | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = async () => {
    try {
      const [t = null] = await fetchRecent(1);
      const id = t ? `${t.now}|${t.artist}|${t.name}` : "empty";
      if (id === last) return;
      last = id;
      onTrack(t);
    } catch (e) {
      if (e instanceof Unavailable) {
        clearInterval(timer);
        onUnavailable();
      }
    }
  };
  tick();
  timer = setInterval(tick, everyMs);
}
