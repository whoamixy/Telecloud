"use client";
import { memo } from "react";
import { Artwork, I, useLongPress } from "./ui";
import { useApp } from "./app-context";
import { usePlayer } from "@/player/PlayerProvider";
import { haptic } from "@/lib/haptics";
import { fmtTime, type Track } from "@/services/api";

export const TrackRow = memo(function TrackRow({ track, onPlay, index, showAlbum = true }: { track: Track; onPlay: () => void; index?: number; showAlbum?: boolean }) {
  const { openTrack } = useApp();
  const { current, playing } = usePlayer();
  const active = current?.id === track.id;
  // Long-press (and desktop right-click) opens the same "…" action sheet.
  const longPress = useLongPress(() => {
    haptic("medium");
    openTrack(track);
  });
  return (
    <div
      {...longPress.handlers}
      onClickCapture={(e) => {
        if (longPress.wasLongPress()) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openTrack(track);
      }}
      className="flex items-center gap-3.5 border-b border-[var(--sep)] px-5 py-[8px] [content-visibility:auto] [contain-intrinsic-size:auto_64px] last:border-b-0"
    >
      <button onClick={onPlay} className="flex min-w-0 flex-1 items-center gap-3.5 text-left active:opacity-70">
        {index != null ? (
          <span className={`w-6 shrink-0 text-center text-[13px] tabular-nums ${active ? "text-[var(--accent)]" : "text-[var(--mute)]"}`}>{active && playing ? "▮▮" : index}</span>
        ) : (
          <Artwork trackId={track.id} hasArt={track.hasArtwork} size={48} />
        )}
        <span className="min-w-0 flex-1">
          {/* Two lines are free — never cut a title at one (§5.3). */}
          <span className={`line-clamp-2 text-[15.5px] font-medium leading-snug ${active ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>{track.title}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-[var(--mute)]">
            {track.status !== "ready" && track.status !== "processing" && <I.Warn width={12} height={12} className="shrink-0 text-[var(--accent)]" />}
            {track.status === "processing" && <span className="shrink-0 text-[var(--accent)]">Backing up · </span>}
            {/* "Unknown Album" is metadata absence, not information — show the artist only. */}
            <span className="truncate">{showAlbum && track.album && track.album !== "Unknown Album" ? `${track.artist} · ${track.album}` : track.artist}</span>
            {track.language && track.language !== "unknown" && (
              <span className="shrink-0 rounded bg-[var(--fill)] px-1 py-px text-[9.5px] font-semibold uppercase tracking-wide text-[var(--mute)]" title="Detected language">
                {track.language === "other" ? "?" : track.language}
              </span>
            )}
            <span className="shrink-0 rounded bg-[var(--fill)] px-1 py-px text-[9.5px] font-semibold uppercase tracking-wide text-[var(--mute)]" title={track.source}>
              {track.sourceLossless ? "Lossless" : "Lossy"}
            </span>
          </span>
        </span>
        <span className="shrink-0 text-[12.5px] tabular-nums text-[var(--mute)]">{fmtTime(track.durationSec)}</span>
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
      <button
        onClick={() => {
          haptic("light");
          playQueue(tracks, 0, { shuffle: false });
        }}
        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--accent)] text-[14px] font-semibold tracking-wide text-white active:opacity-80"
      >
        <I.Play width={16} height={16} /> Play
      </button>
      <button
        onClick={() => {
          haptic("light");
          playQueue(tracks, 0, { shuffle: true });
        }}
        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-[14px] font-medium tracking-wide text-[var(--accent)] ring-1 ring-[var(--accent)]/40 active:bg-[var(--fill)]"
      >
        <I.Shuffle width={16} height={16} /> Shuffle
      </button>
    </div>
  );
};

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
