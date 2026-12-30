import { useEffect, useState } from "react";
import PropTypes from "prop-types";

function time(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function Track({ track, featured = false }) {
  return (
    <a href={track.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-4">
      <img className={featured ? "h-20 w-20 object-contain" : "h-11 w-11 object-contain"} src={track.artwork || "/img/doghs.jpg"} alt="" />
      <span className="min-w-0">
        <span className="block truncate font-semibold text-slate-900 dark:text-white">{track.name}</span>
        <span className="block truncate text-sm text-slate-500 dark:text-slate-400">
          {[track.artist, track.album].filter(Boolean).join(" · ")}
        </span>
      </span>
    </a>
  );
}

Track.propTypes = {
  track: PropTypes.shape({
    url: PropTypes.string.isRequired,
    artwork: PropTypes.string,
    name: PropTypes.string.isRequired,
    artist: PropTypes.string,
    album: PropTypes.string,
  }).isRequired,
  featured: PropTypes.bool,
};

const SpotifySection = () => {
  const [data, setData] = useState({ status: "loading", current: null, recent: [] });
  const [now, setNow] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function load() {
      try {
        if (!document.hidden) {
          const response = await fetch("/api/spotify", { signal: controller.signal });
          if (!response.ok) throw new Error("Spotify request failed");
          const next = await response.json();
          setNow(Date.now());
          setData(next);
        }
      } catch {
        if (!controller.signal.aborted) {
          setData((previous) => ({ ...previous, status: "unavailable", current: null }));
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(load, 15_000);
      }
    }
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  const playing = data.current;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [playing]);

  const featured = playing || data.recent[0];
  const progress = playing && Math.min(
    playing.durationMs,
    playing.progressMs + Math.max(0, now - playing.sampledAt),
  );
  const messages = {
    loading: "Loading listening history…",
    unconfigured: "Listening data is not configured yet.",
    authorization_required: "Spotify authorization is required.",
    unavailable: "Spotify listening data is temporarily unavailable.",
    partial: featured
      ? "Some Spotify listening data is temporarily unavailable."
      : "Spotify listening data is temporarily unavailable.",
  };
  const message = messages[data.status] || (!featured ? "No recent tracks available." : "");

  return (
    <section className="pt-24" aria-labelledby="listening-heading">
      <div className="rounded-3xl border border-slate-200 bg-slate-50 p-8 dark:border-white/10 dark:bg-slate-900/60 md:p-12">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-cyan-600 dark:text-cyan-300">Spotify</p>
        <h2 id="listening-heading" className="mt-4 text-4xl font-black text-slate-900 dark:text-white md:text-5xl">
          What I&apos;m listening to
        </h2>
        {message && <p className="mt-8 text-slate-500 dark:text-slate-400">{message}</p>}
        {featured && (
          <div className="mt-8 rounded-2xl border border-cyan-500/30 bg-white p-5 dark:border-cyan-300/30 dark:bg-slate-950/70">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.25em] text-cyan-600 dark:text-cyan-300">
              {playing ? "Currently playing" : "Last played"}
            </p>
            <Track track={featured} featured />
            {playing?.durationMs > 0 && (
              <div className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                <progress aria-label="Playback progress" className="block h-2 w-full accent-cyan-500" max={playing.durationMs} value={progress} />
                <span className="mt-2 block">{time(progress)} / {time(playing.durationMs)}</span>
              </div>
            )}
          </div>
        )}
        {data.recent.length > 0 && (
          <div className="mt-8">
            <h3 className="mb-5 text-xl font-bold text-slate-900 dark:text-white">Recently played</h3>
            <ol className="grid gap-4 md:grid-cols-2">
              {data.recent.map((track, index) => (
                <li key={track.playedAt + "-" + index}><Track track={track} /></li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
};

export default SpotifySection;
