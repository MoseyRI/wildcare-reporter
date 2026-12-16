// On-device SQLite database: cached reference lists and the report outbox.
// It lives in the app's private sandbox. Every query uses bound parameters.
import * as SQLite from 'expo-sqlite';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

const MIGRATIONS: string[] = [
  // 1: initial schema
  `
  CREATE TABLE kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  CREATE TABLE beaches (
    id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, town TEXT, ownership TEXT NOT NULL,
    refuge TEXT, center_lat REAL NOT NULL, center_lng REAL NOT NULL);
  CREATE TABLE species (
    id TEXT PRIMARY KEY NOT NULL, common_name TEXT NOT NULL, scientific_name TEXT, alpha_code TEXT,
    family TEXT, foot_type TEXT, alt_names TEXT NOT NULL DEFAULT '[]', is_group INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 1000);
  CREATE TABLE form_fields (
    protocol_version_id TEXT NOT NULL, form TEXT NOT NULL, key TEXT NOT NULL, json TEXT NOT NULL,
    PRIMARY KEY (protocol_version_id, form, key));
  CREATE TABLE species_usage (
    species_id TEXT PRIMARY KEY NOT NULL, uses INTEGER NOT NULL, last_used_at TEXT NOT NULL);
  CREATE TABLE surveys (
    id TEXT PRIMARY KEY NOT NULL, beach_id TEXT, protocol_version_id TEXT NOT NULL,
    survey_date TEXT NOT NULL, started_at TEXT NOT NULL, turnaround_at TEXT, ended_at TEXT,
    participant_names TEXT NOT NULL DEFAULT '[]', data TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'draft', attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT, last_error TEXT, client_created_at TEXT NOT NULL,
    submitted_at TEXT, uploaded_at TEXT);
  CREATE TABLE birds (
    id TEXT PRIMARY KEY NOT NULL, survey_id TEXT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
    bird_number INTEGER NOT NULL, refound INTEGER NOT NULL DEFAULT 0, tag_number TEXT, tag_body_part TEXT,
    gps_lat REAL, gps_lng REAL, gps_accuracy_m REAL, gps_captured_at TEXT, lat REAL, lng REAL,
    species_id TEXT, species_confident INTEGER NOT NULL DEFAULT 0, photo_only INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
  CREATE INDEX birds_survey ON birds (survey_id, bird_number);
  CREATE TABLE photos (
    id TEXT PRIMARY KEY NOT NULL, bird_id TEXT NOT NULL REFERENCES birds(id) ON DELETE CASCADE,
    view TEXT NOT NULL, file_uri TEXT NOT NULL, original_uri TEXT, uploaded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL);
  CREATE INDEX photos_bird ON photos (bird_id);
  `,
  // 2: reason when the usual back + belly photos can't be taken
  `ALTER TABLE birds ADD COLUMN photo_exception TEXT;`,
];

async function open(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('wildcare-reporter.db');
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    const next = version + 1;
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(sql);
      await txn.execAsync(`PRAGMA user_version = ${next}`);
    });
    version = next;
  }
  return db;
}

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = open().catch((e) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

export async function getKv(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setKv(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

/** Remove everything stored for the signed-in volunteer (used at sign-out). */
export async function wipeLocalData(): Promise<void> {
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(
      'DELETE FROM photos; DELETE FROM birds; DELETE FROM surveys; DELETE FROM species_usage; DELETE FROM kv; DELETE FROM form_fields; DELETE FROM beaches; DELETE FROM species;',
    );
  });
}
