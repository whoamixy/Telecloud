"use client";
import { memo } from "react";
import { Artwork, I } from "./ui";
import { useApp } from "./app-context";
import { usePlayer } from "@/player/PlayerProvider";
import { fmtTime, type Track } from "@/services/api";

export const TrackRow = memo(function TrackRow({ track, onPlay, index, showAlbum = true }: { track: Track; onPlay: () => void; index?: number; showAlbum?: boolean }) {
  const { openTrack } = useApp();
  const { current, playing } = usePlayer();
  const active = current?.id === track.id;
  return (
    <div className="flex items-center gap-3.5 px-5 py-[7px] [content-visibility:auto] [contain-intrinsic-size:auto_62px]">
      <button onClick={onPlay} className="flex min-w-0 flex-1 items-center gap-3.5 text-left active:opacity-70">
        {index != null ? (
          <span className={`w-6 shrink-0 text-center text-[13px] tabular-nums ${active ? "text-[var(--gold)]" : "text-[var(--mute)]"}`}>{active && playing ? "▮▮" : index}</span>
        ) : (
          <Artwork trackId={track.id} hasArt={track.hasArtwork} size={48} />
        )}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15.5px] ${active ? "text-[var(--gold)]" : "text-[var(--ink)]"}`}>{track.title}</span>
          <span className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-[var(--mute)]">
            {track.status !== "ready" && track.status !== "processing" && <I.Warn width={12} height={12} className="shrink-0 text-[var(--gold)]" />}
            {track.status === "processing" && <span className="text-[var(--gold)]">Backing up · </span>}
            <span className="truncate">{showAlbum ? `${track.artist} · ${track.album}` : track.artist}</span>
          </span>
        </span>
        <span className="text-[12.5px] tabular-nums text-[var(--mute)]">{fmtTime(track.durationSec)}</span>
      </button>
      <button aria-label="Track options" onClick={() => openTrack(track)} className="-mr-2 grid h-9 w-9 shrink-0 place-items-center text-[var(--mute)] active:text-[var(--ink)]">
        <I.More width={20} height={20} />
      </button>
    </div>
  );
});

export function PlayShuffleBar({ tracks }: { tracks: Track[] }) {
  const { playQueue } = usePlayer();
  if (!tracks.length) return null;
  return (
    <div className="flex gap-3 px-5 pb-3">
      <button onClick={() => playQueue(tracks, 0, { shuffle: false })} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--gold)] text-[14px] font-medium tracking-wide text-black active:opacity-80">
        <I.Play width={16} height={16} /> Play
      </button>
      <button onClick={() => playQueue(tracks, 0, { shuffle: true })} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-[14px] tracking-wide text-[var(--gold)] ring-1 ring-[var(--gold)]/50 active:bg-[var(--gold)]/10">
        <I.Shuffle width={16} height={16} /> Shuffle
      </button>
    </div>
  );
}

export function TrackList({ tracks, showAlbum = true }: { tracks: Track[]; showAlbum?: boolean }) {
  const { playQueue } = usePlayer();
  return (
    <div>
      {tracks.map((t, i) => (
        <TrackRow key={t.id} track={t} showAlbum={showAlbum} onPlay={() => playQueue(tracks, i)} />
      ))}
    </div>
  );
}
