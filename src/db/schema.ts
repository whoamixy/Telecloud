import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * The database is ONLY a rebuildable index. The permanent source of truth is the
 * private Telegram storage channel (message ids + file ids are tracked here).
 */

export const tracks = pgTable(
  "tracks",
  {
    id: text("id").primaryKey(), // Track ID, e.g. MC-7F3K9Q2A
    title: text("title").notNull(),
    artist: text("artist").notNull().default("Unknown Artist"),
    album: text("album").notNull().default("Unknown Album"),
    albumArtist: text("album_artist"),
    trackNo: integer("track_no"),
    year: integer("year"),
    genre: text("genre"),
    // bn | hi | en | other — script-detected at ingest, used by the language sections.
    language: text("language"),
    durationSec: real("duration_sec").notNull().default(0),
    originalFilename: text("original_filename").notNull(),
    sha256: text("sha256"),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
    sourceCodec: text("source_codec"),
    sourceContainer: text("source_container"),
    sourceBitrateKbps: integer("source_bitrate_kbps"),
    sourceSampleRate: integer("source_sample_rate"),
    sourceBitDepth: integer("source_bit_depth"),
    sourceChannels: integer("source_channels"),
    sourceLossless: boolean("source_lossless").notNull().default(false),
    hasArtwork: boolean("has_artwork").notNull().default(false),
    artworkFileId: text("artwork_file_id"),
    artworkMessageId: bigint("artwork_message_id", { mode: "number" }),
    favorite: boolean("favorite").notNull().default(false),
    playCount: integer("play_count").notNull().default(0),
    lastPlayedAt: timestamp("last_played_at", { withTimezone: true }),
    // processing | ready | partial | failed | missing
    status: text("status").notNull().default("processing"),
    // Soft-delete (Trash): when set the track is hidden from the library but its
    // Telegram messages stay untouched until an explicit, passcode-gated /purge.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tracks_sha256_uq").on(t.sha256),
    index("tracks_added_idx").on(t.addedAt),
    index("tracks_artist_idx").on(t.artist),
    index("tracks_album_idx").on(t.album),
    index("tracks_played_idx").on(t.lastPlayedAt),
    index("tracks_language_idx").on(t.language),
  ],
);

export const trackVersions = pgTable(
  "track_versions",
  {
    id: serial("id").primaryKey(),
    trackId: text("track_id")
      .notNull()
      .references(() => tracks.id),
    // original | low | high | lossless | hifi
    quality: text("quality").notNull(),
    codec: text("codec"),
    ext: text("ext").notNull().default("bin"),
    mime: text("mime").notNull().default("application/octet-stream"),
    bitrateKbps: integer("bitrate_kbps"),
    sampleRate: integer("sample_rate"),
    bitDepth: integer("bit_depth"),
    channels: integer("channels"),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
    telegramMessageId: bigint("telegram_message_id", { mode: "number" }).notNull(),
    telegramFileId: text("telegram_file_id").notNull(),
    telegramFileUniqueId: text("telegram_file_unique_id"),
    // original | genuine-lossless | lossy-source | source-limited | transcoded-lossy
    authenticity: text("authenticity").notNull().default("original"),
    note: text("note"),
    // stored (Telegram confirmed message) | verified (round-trip read OK) | missing | failed
    status: text("status").notNull().default("stored"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("versions_track_quality_uq").on(t.trackId, t.quality),
    index("versions_verified_idx").on(t.verifiedAt),
  ],
);

export const jobs = pgTable(
  "jobs",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull(), // ingest | convert
    trackId: text("track_id"),
    quality: text("quality"),
    // queued | processing | done | failed
    status: text("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("jobs_status_idx").on(t.status)],
);

export const playlists = pgTable("playlists", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const playlistTracks = pgTable(
  "playlist_tracks",
  {
    playlistId: integer("playlist_id")
      .notNull()
      .references(() => playlists.id),
    trackId: text("track_id")
      .notNull()
      .references(() => tracks.id),
    position: integer("position").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.playlistId, t.trackId] })],
);

export const plays = pgTable(
  "plays",
  {
    id: serial("id").primaryKey(),
    trackId: text("track_id")
      .notNull()
      .references(() => tracks.id),
    playedAt: timestamp("played_at", { withTimezone: true }).notNull().defaultNow(),
    positionSec: real("position_sec").notNull().default(0),
    completed: boolean("completed").notNull().default(false),
  },
  (t) => [index("plays_played_idx").on(t.playedAt)],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const botState = pgTable("bot_state", {
  chatId: text("chat_id").primaryKey(),
  state: text("state").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    targetId: text("target_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index("audit_at_idx").on(t.at)],
);
