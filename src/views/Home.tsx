"use client";
import { useEffect, useState } from "react";
import { Artwork, Empty, I, SectionTitle, Spinner } from "@/components/ui";
import { TrackRow } from "@/components/TrackRow";
import { useApp } from "@/components/app-context";
import { usePlayer } from "@/player/PlayerProvider";
import { api, fmtTime, type Track } from "@/services/api";

type HomeData = {
  total: number;
  recentlyAdded: Track[];
  recentlyPlayed: Track[];
  continueListening: { track: Track; positionSec: number } | null;
  quickPlay: Track[];
  featuredAlbums: { album: string; artist: string; tracks: number; coverTrackId: string | null }[];
};

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Shelf({ children }: { children: React.ReactNode }) {
  return <div className="no-scrollbar -mx-0 flex gap-4 overflow-x-auto px-5 pb-1 [scroll-snap-type:x_proximity]">{children}</div>;
}

function Card({ track, onClick }: { track: Track; onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-[138px] shrink-0 text-left [scroll-snap-align:start] active:opacity-70">
      <Artwork trackId={track.id} hasArt={track.hasArtwork} className="aspect-square w-full" rounded="rounded-xl" />
      <div className="mt-2 truncate text-[14px] text-[var(--ink)]">{track.title}</div>
      <div className="truncate text-[12.5px] text-[var(--mute)]">{track.artist}</div>
    </button>
  );
}

export default function Home() {
  const { revision, open } = useApp();
  const { playQueue } = usePlayer();
  const [d, setD] = useState<HomeData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<HomeData>("/api/home").then(setD).catch((e) => setErr((e as Error).message));
  }, [revision]);

  if (err) return <Empty title="Couldn’t load your library">{err}</Empty>;
  if (!d) return <Spinner />;

  return (
    <div className="pb-6">
      <header className="px-5 pt-[calc(env(safe-area-inset-top)+28px)]">
        <div className="text-[11px] uppercase tracking-[0.3em] text-[var(--gold)]/80">Personal Music Cloud</div>
        <h1 className="mt-2 font-serif text-[34px] leading-[1.05] tracking-tight text-[var(--ink)]">{greeting()}</h1>
        <p className="mt-1.5 text-[14px] text-[var(--mute)]">{d.total ? `${d.total.toLocaleString()} ${d.total === 1 ? "track" : "tracks"} · stored privately in Telegram` : "Your private collection"}</p>
      </header>

      {d.total === 0 ? (
        <Empty title="Your library awaits">
          Send or forward a song to your bot. The original is saved untouched in your private Telegram storage channel, and it appears here moments later.
        </Empty>
      ) : (
        <>
          {d.continueListening && (
            <section className="mt-7 px-5">
              <button onClick={() => playQueue([d.continueListening!.track], 0, { seek: d.continueListening!.positionSec })} className="flex w-full items-center gap-4 rounded-2xl bg-white/[0.035] p-3 text-left ring-1 ring-[var(--gold)]/25 active:opacity-70">
                <Artwork trackId={d.continueListening.track.id} hasArt={d.continueListening.track.hasArtwork} size={64} rounded="rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] uppercase tracking-[0.24em] text-[var(--gold)]">Continue listening</span>
                  <span className="mt-1 block truncate font-serif text-[18px] text-[var(--ink)]">{d.continueListening.track.title}</span>
                  <span className="block truncate text-[13px] text-[var(--mute)]">
                    {d.continueListening.track.artist} · resume at {fmtTime(d.continueListening.positionSec)}
                  </span>
                </span>
                <span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--gold)] text-black">
                  <I.Play width={18} height={18} className="translate-x-px" />
                </span>
              </button>
            </section>
          )}

          <SectionTitle
            action={
              <button onClick={() => playQueue(d.quickPlay, 0, { shuffle: true })} className="flex items-center gap-1.5 text-[13px] text-[var(--gold)]">
                <I.Shuffle width={15} height={15} /> Quick play
              </button>
            }
          >
            For you
          </SectionTitle>
          <Shelf>
            {d.quickPlay.map((t, i) => (
              <Card key={t.id} track={t} onClick={() => playQueue(d.quickPlay, i)} />
            ))}
          </Shelf>

          <SectionTitle>Recently added</SectionTitle>
          <Shelf>
            {d.recentlyAdded.map((t, i) => (
              <Card key={t.id} track={t} onClick={() => playQueue(d.recentlyAdded, i)} />
            ))}
          </Shelf>

          {d.featuredAlbums.length > 0 && (
            <>
              <SectionTitle>Featured albums</SectionTitle>
              <Shelf>
                {d.featuredAlbums.map((a) => (
                  <button key={`${a.album}-${a.artist}`} onClick={() => open({ kind: "album", album: a.album, artist: a.artist })} className="w-[158px] shrink-0 text-left [scroll-snap-align:start] active:opacity-70">
                    <Artwork trackId={a.coverTrackId} hasArt={!!a.coverTrackId} className="aspect-square w-full" rounded="rounded-xl" />
                    <div className="mt-2 truncate font-serif text-[16px] text-[var(--ink)]">{a.album}</div>
                    <div className="truncate text-[12.5px] text-[var(--mute)]">{a.artist}</div>
                  </button>
                ))}
              </Shelf>
            </>
          )}

          {d.recentlyPlayed.length > 0 && (
            <>
              <SectionTitle>Recently played</SectionTitle>
              {d.recentlyPlayed.slice(0, 6).map((t, i) => (
                <TrackRow key={t.id} track={t} onPlay={() => playQueue(d.recentlyPlayed, i)} />
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
