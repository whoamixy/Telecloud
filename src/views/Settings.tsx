"use client";
import { useCallback, useEffect, useState } from "react";
import { I, Spinner, Toggle } from "@/components/ui";
import { QualityOptions } from "@/components/QualityOptions";
import { useApp } from "@/components/app-context";
import { api, fmtBytes } from "@/services/api";

type BackupStatus = {
  tracks: number;
  versionsByStatus: { status: string; n: number; bytes: number }[];
  versionsByQuality: { quality: string; n: number; bytes: number }[];
  jobs: { status: string; n: number }[];
  tracksWithoutOriginal: number;
  lastVerification: { at: string; checked: number; ok: number; missing: number } | null;
  lastReindex: { at: string; snapshot: string; snapshotTracks: number; scanned: number; indexed: number; totalTracks: number; notes: string[] } | null;
  snapshotAt: string | null;
  failedJobs: { id: number; kind: string; trackId: string | null; quality: string | null; error: string | null }[];
  reindexing: boolean;
  config: Record<string, boolean>;
  ffmpeg: boolean;
};
type SettingsData = { library: { tracks: number; durationSec: number; storedFiles: number; storedBytes: number } };

function Group({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="mt-9 px-5">
      <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.07em] text-[var(--mute)]">{title}</h2>
      {children}
      {note && <p className="mt-3 text-[12px] leading-relaxed text-[var(--mute)]">{note}</p>}
    </section>
  );
}

function Row({ k, v, tone }: { k: string; v: React.ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[var(--sep)] py-3 text-[14.5px] last:border-0">
      <span className="text-[var(--mute)]">{k}</span>
      <span className={`text-right ${tone === "bad" ? "text-red-500" : tone === "good" ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>{v}</span>
    </div>
  );
}

const Card = ({ children }: { children: React.ReactNode }) => <div className="overflow-hidden rounded-[16px] bg-[var(--card)] px-4 ring-1 ring-[var(--sep)]">{children}</div>;

export default function Settings() {
  const { prefs, setPrefs, toast, settingsBack } = useApp();
  const [lib, setLib] = useState<SettingsData["library"] | null>(null);
  const [bk, setBk] = useState<BackupStatus | null>(null);

  const refresh = useCallback(async () => {
    const [s, b] = await Promise.all([api<SettingsData>("/api/settings"), api<BackupStatus>("/api/backup/status")]);
    setLib(s.library);
    setBk(b);
    return b;
  }, []);

  useEffect(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  useEffect(() => {
    if (!bk?.reindexing) return;
    const i = setInterval(() => refresh().catch(() => undefined), 2500);
    return () => clearInterval(i);
  }, [bk?.reindexing, refresh]);

  const reindex = async () => {
    try {
      await api("/api/recovery/reindex", { method: "POST" });
      toast("Recovery started");
      await refresh();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const st = (k: string) => bk?.versionsByStatus.find((x) => x.status === k)?.n ?? 0;
  const jb = (k: string) => bk?.jobs.find((x) => x.status === k)?.n ?? 0;
  const missing = st("missing") + st("failed");
  const cfgOk = bk ? Object.entries(bk.config).filter(([k]) => k !== "localBotApi").every(([, v]) => v) : false;
  // §5.10: turn "Incomplete" into an actionable checklist — names only, never values.
  const CFG_ENV: Record<string, string> = {
    botToken: "TELEGRAM_BOT_TOKEN",
    ownerId: "OWNER_TELEGRAM_ID",
    storageChannel: "STORAGE_CHAT_ID",
    webhookSecret: "TELEGRAM_WEBHOOK_SECRET",
    sessionSecret: "SESSION_SECRET",
    adminPasscode: "ADMIN_PASSCODE",
    publicUrl: "PUBLIC_BASE_URL",
  };
  const missingCfg = bk
    ? Object.entries(bk.config)
        .filter(([k, v]) => k !== "localBotApi" && !v)
        .map(([k]) => CFG_ENV[k] ?? k)
    : [];

  return (
    // Grouped background: in Light, white cards must sit on iOS grouped grey
    // (#f2f2f7) — never white-on-white (E3 washed-out cards). Dark themes use
    // the same variable as their base colour, so nothing changes there.
    <div className="min-h-dvh bg-[var(--grouped)] pb-8">
      <header className="px-5 pt-[calc(env(safe-area-inset-top)+28px)]">
        <button onClick={settingsBack} aria-label="Back" className="-ml-2 -mt-1 mb-1 grid h-9 w-9 place-items-center rounded-full text-[var(--accent)] active:bg-[var(--fill)]">
          <I.Back width={24} height={24} />
        </button>
        <h1 className="text-[34px] font-bold leading-none tracking-tight text-[var(--ink)]">Settings</h1>
      </header>

      <Group title="Audio quality" note="Your original is always kept. Other qualities are generated as separate files and stored as their own Telegram messages. Converting lossy audio to FLAC never restores lost detail — such results are clearly marked.">
        <QualityOptions selected={prefs.quality} onSelect={(q) => setPrefs({ quality: q })} />
      </Group>

      <Group title="Playback">
        <Card>
          <Toggle on={prefs.autoplayNext} onChange={(v) => setPrefs({ autoplayNext: v })} label="Autoplay next track" hint="Continue through the queue when a song ends." />
          <div className="border-t border-[var(--sep)]" />
          <Toggle on={prefs.resume} onChange={(v) => setPrefs({ resume: v })} label="Resume where I left off" hint="Restore your queue and position when you reopen the app." />
        </Card>
      </Group>

      <Group title="Theme" note="Automatic follows your Telegram theme, or your system light/dark setting outside Telegram.">
        <div className="grid grid-cols-2 gap-3">
          {([
            ["auto", "Automatic", "linear-gradient(135deg,#ffffff 50%,#000000 50%)", "Telegram or system"],
            ["light", "Light", "#ffffff", "Clean white"],
            ["obsidian", "True Black", "#000000", "OLED black"],
            ["graphite", "Charcoal", "#121214", "Soft dark"],
          ] as const).map(([id, label, color, desc]) => (
            <button key={id} onClick={() => setPrefs({ theme: id })} className={`rounded-[16px] bg-[var(--card)] p-3 text-left ring-1 transition-shadow ${prefs.theme === id ? "ring-2 ring-[var(--accent)]" : "ring-[var(--sep)]"}`}>
              <span className="block h-10 rounded-[8px] ring-1 ring-[var(--sep)]" style={{ background: color }} />
              <span className="mt-2.5 block text-[15px] font-semibold text-[var(--ink)]">{label}</span>
              <span className="block text-[11.5px] text-[var(--mute)]">{desc}</span>
            </button>
          ))}
        </div>
      </Group>

      <Group title="Library">
        {!lib ? <Spinner /> : (
          <Card>
            <Row k="Tracks" v={lib.tracks.toLocaleString()} />
            <Row k="Total playing time" v={`${Math.floor(lib.durationSec / 3600)}h ${Math.round((lib.durationSec % 3600) / 60)}m`} />
            <Row k="Files stored in Telegram" v={`${lib.storedFiles.toLocaleString()} · ${fmtBytes(lib.storedBytes)}`} />
            <Row k="Permanent storage" v="Private Telegram channel" />
          </Card>
        )}
        <p className="mt-3 text-[12px] leading-relaxed text-[var(--mute)]/80">This app sets no storage quota. Telegram’s own file-size limits, rate limits and account policies still apply, and hosting your server has its own cost.</p>
      </Group>

      <Group title="Backup status">
        {!bk ? <Spinner /> : (
          <>
            <Card>
              <Row k="Verified copies" v={st("verified")} tone="good" />
              <Row k="Stored · read-check pending" v={st("stored")} />
              <Row k="Missing or inaccessible" v={missing} tone={missing ? "bad" : undefined} />
              <Row k="Tracks without an original" v={bk.tracksWithoutOriginal} tone={bk.tracksWithoutOriginal ? "bad" : undefined} />
              <Row k="Jobs · queued / running / failed" v={`${jb("queued")} / ${jb("processing")} / ${jb("failed")}`} tone={jb("failed") ? "bad" : undefined} />
              <Row k="Last verification" v={bk.lastVerification ? `${bk.lastVerification.at.slice(0, 16).replace("T", " ")} · ${bk.lastVerification.ok}/${bk.lastVerification.checked}` : "Not yet"} />
              <Row k="Catalog snapshot (pinned)" v={bk.snapshotAt ? bk.snapshotAt.slice(0, 16).replace("T", " ") : "Not saved yet"} />
            </Card>
            {bk.failedJobs.length > 0 && (
              <div className="mt-3 space-y-2">
                {bk.failedJobs.map((j) => (
                  <div key={j.id} className="flex gap-2 rounded-xl bg-red-500/10 p-3 text-[12.5px] text-red-500 ring-1 ring-red-500/30">
                    <I.Warn width={15} height={15} className="mt-px shrink-0" />
                    <span>{j.kind}{j.quality ? ` · ${j.quality}` : ""}{j.trackId ? ` · ${j.trackId}` : ""}: {j.error}<br /><span className="text-red-500/70">Retry from the bot: /backup → Retry failed</span></span>
                  </div>
                ))}
              </div>
            )}
            <Card>
              <Row k="Server configuration" v={cfgOk ? "Complete" : "Incomplete"} tone={cfgOk ? "good" : "bad"} />
              <Row k="FFmpeg (quality engine)" v={bk.ffmpeg ? "Available" : "Not installed"} tone={bk.ffmpeg ? "good" : "bad"} />
              <Row k="Bot API server" v={bk.config.localBotApi ? "Local (large files)" : "Cloud (20 MB read limit)"} />
            </Card>
            {!cfgOk && missingCfg.length > 0 && (
              <div className="mt-3 rounded-[14px] bg-[var(--fill)] p-3.5 text-[12.5px] leading-relaxed text-[var(--mute)]">
                <span className="font-semibold text-[var(--ink)]">Set these in Railway → Variables:</span>
                <br />
                {missingCfg.join(" · ")}
                <br />
                <span className="opacity-80">Names only — this app never displays secret values.</span>
              </div>
            )}
          </>
        )}
      </Group>

      <Group title="Recovery" note="The database is only an index; Telegram is the source of truth. Recovery restores the pinned catalog snapshot and scans the storage channel for new messages. It never deletes anything, and files removed from Telegram cannot be recovered.">
        <Card>
          <Row k="Status" v={bk?.reindexing ? "Re-indexing…" : bk?.lastReindex ? `Last run ${bk.lastReindex.at.slice(0, 16).replace("T", " ")}` : "Never run"} />
          {bk?.lastReindex && (
            <>
              <Row k="Snapshot" v={bk.lastReindex.snapshot === "restored" ? `Restored · ${bk.lastReindex.snapshotTracks} tracks` : bk.lastReindex.snapshot} />
              <Row k="Messages scanned / indexed" v={`${bk.lastReindex.scanned} / ${bk.lastReindex.indexed}`} />
            </>
          )}
        </Card>
        <button onClick={reindex} disabled={bk?.reindexing} className="mt-4 h-12 w-full rounded-full text-[14.5px] font-medium tracking-wide text-[var(--gold)] ring-1 ring-[var(--gold)]/50 active:bg-[var(--gold)]/10 disabled:opacity-40">
          {bk?.reindexing ? "Re-indexing…" : "Rebuild index from Telegram"}
        </button>
      </Group>

      <Group title="Privacy" note="Private to your Telegram account. Removing music is only possible through the owner-only /delete_track bot command — never from this app. That protection is application-level; it cannot stop the account or channel owner, or anyone with their credentials, from deleting content on Telegram itself.">
        <Card>
          <Row k="Access" v="Owner Telegram ID only" />
          <Row k="Streaming" v="Authenticated proxy · no public links" />
        </Card>
      </Group>
    </div>
  );
}
