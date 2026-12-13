import { promises as fs } from "node:fs";
import path from "node:path";

import { hydratePremarket } from "./premarket";
import {
  collectScreenshotNames,
  decodedByteLength,
  MAX_SCREENSHOT_BYTES,
  ScreenshotTooLargeError,
} from "./screenshots";
import { seedNotes } from "./seed";
import { DEFAULT_SETTINGS } from "./taxonomy";
import type {
  Biometrics,
  Focus,
  Note,
  Premarket,
  Settings,
  Trade,
  WeekNote,
} from "./types";

/**
 * One process-wide queue for journal writes. Next.js can overlap a save from
 * two tabs; without this, both read the file and the slower write drops the
 * other change. The queue is in-process, which matches a single local server.
 */
let tail: Promise<void> = Promise.resolve();
let ready: Promise<void> | null = null;

const BACKUPS_KEPT = 30;
const SHOT_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

export type JournalError = { error?: string; errors?: string[] };

export type WriteResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; body: JournalError };

interface MigrationMarker {
  /** Sequence numbers were backfilled once. Reads do not write the journal. */
  tradeSeq?: boolean;
}

function dataDir(): string {
  const override = process.env.JOURNAL_DATA_DIR;
  return override ? path.resolve(override) : path.join(process.cwd(), "data");
}

function tradesFile(): string {
  return path.join(dataDir(), "trades.json");
}
function notesFile(): string {
  return path.join(dataDir(), "notes.json");
}
function settingsFile(): string {
  return path.join(dataDir(), "settings.json");
}
function focusFile(): string {
  return path.join(dataDir(), "focus.json");
}
function weekNotesFile(): string {
  return path.join(dataDir(), "week-notes.json");
}
function premarketFile(): string {
  return path.join(dataDir(), "premarket.json");
}
function biometricsFile(): string {
  return path.join(dataDir(), "biometrics.json");
}
function migrationsFile(): string {
  return path.join(dataDir(), "migrations.json");
}
function backupDir(): string {
  return path.join(dataDir(), "backups");
}
function shotsDir(): string {
  return path.join(dataDir(), "screenshots");
}

function withLock<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task, task);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Clears the one-time startup flag so tests can point at a fresh directory. */
export function resetJournalStateForTests(): void {
  ready = null;
}

function ensureReady(): Promise<void> {
  if (!ready) {
    ready = withLock(prepareJournal).catch((error: unknown) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

async function prepareJournal(): Promise<void> {
  await fs.mkdir(dataDir(), { recursive: true });
  await createIfMissing(tradesFile(), [] as Trade[]);
  await createIfMissing(notesFile(), seedNotes());
  await createIfMissing(settingsFile(), DEFAULT_SETTINGS);
  await createIfMissing(focusFile(), [] as Focus[]);
  await createIfMissing(weekNotesFile(), [] as WeekNote[]);
  await createIfMissing(premarketFile(), [] as Premarket[]);
  await createIfMissing(biometricsFile(), [] as Biometrics[]);
  await migrateTradeSequences();
}

async function createIfMissing(file: string, value: unknown): Promise<void> {
  try {
    await fs.access(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
    await writeJson(file, value);
  }
}

/**
 * Older journals stored trades before sequence numbers existed. Assign them
 * once, record that in migrations.json, and leave later reads alone.
 */
async function migrateTradeSequences(): Promise<void> {
  const marker = await readJson<MigrationMarker>(migrationsFile(), {});
  if (marker.tradeSeq) return;

  const trades = await readJson<Trade[]>(tradesFile(), []);
  let highest = trades.reduce((max, trade) => Math.max(max, trade.seq ?? 0), 0);
  let changed = false;
  for (const trade of trades) {
    if (typeof trade.seq !== "number" || trade.seq <= 0) {
      highest += 1;
      trade.seq = highest;
      trade.id = String(highest);
      changed = true;
    }
  }
  if (changed) {
    await backup(tradesFile());
    await writeJson(tradesFile(), trades);
  }
  await writeJson(migrationsFile(), { ...marker, tradeSeq: true });
}

async function backup(file: string): Promise<void> {
  let existing: string;
  try {
    existing = await fs.readFile(file, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return;
    throw error;
  }

  await fs.mkdir(backupDir(), { recursive: true });
  const base = path.basename(file, ".json");
  const at = `${new Date().toISOString().replace(/[:.]/g, "-")}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
  await fs.writeFile(path.join(backupDir(), `${base}-${at}.json`), existing, "utf8");

  const stale = (await fs.readdir(backupDir()))
    .filter((name) => name.startsWith(`${base}-`) && name.endsWith(".json"))
    .sort()
    .slice(0, -BACKUPS_KEPT);
  await Promise.all(stale.map((name) => fs.rm(path.join(backupDir(), name), { force: true })));
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(file, "utf8");
    return JSON.parse(raw) as T;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return fallback;
    throw error;
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const serialized = `${JSON.stringify(value, null, 2)}\n`;
  // A per-process temp name so two servers cannot clobber one shared .tmp.
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, serialized, "utf8");
  try {
    await fs.rename(temp, file);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
}

async function updateStored<T>(
  file: string,
  fallback: T,
  mutate: (current: T) => WriteResult<T> | Promise<WriteResult<T>>,
): Promise<WriteResult<T>> {
  await ensureReady();
  return withLock(async () => {
    const current = await readJson(file, fallback);
    const outcome = await mutate(current);
    if (!outcome.ok) return outcome;
    await backup(file);
    await writeJson(file, outcome.value);
    return outcome;
  });
}

async function readTradeRecords(): Promise<Trade[]> {
  return readJson<Trade[]>(tradesFile(), []);
}

async function readPremarketRecords(): Promise<Premarket[]> {
  const records = await readJson<unknown[]>(premarketFile(), []);
  return records
    .map((record) => hydratePremarket(record))
    .filter((record) => record.date);
}

async function releaseScreenshots(before: Set<string>, after: Set<string>): Promise<void> {
  const dropped = [...before].filter((name) => !after.has(name));
  await Promise.all(
    dropped.map((name) => fs.rm(path.join(shotsDir(), name), { force: true })),
  );
}

export async function getTrades(): Promise<Trade[]> {
  await ensureReady();
  return readTradeRecords();
}

/** Sequence numbers are never reused, so a gap means a deleted trade. */
export function nextSeq(trades: Trade[]): number {
  return trades.reduce((max, trade) => Math.max(max, trade.seq ?? 0), 0) + 1;
}

/**
 * Read-modify-write under the journal lock. Screenshot files that this change
 * stops referencing are removed, unless a premarket plan still uses them.
 */
export async function updateTrades(
  mutate: (trades: Trade[]) => WriteResult<Trade[]> | Promise<WriteResult<Trade[]>>,
): Promise<WriteResult<Trade[]>> {
  await ensureReady();
  return withLock(async () => {
    const current = await readTradeRecords();
    const plans = await readPremarketRecords();
    const before = collectScreenshotNames(current, plans);
    const outcome = await mutate(current);
    if (!outcome.ok) return outcome;
    await backup(tradesFile());
    await writeJson(tradesFile(), outcome.value);
    const after = collectScreenshotNames(outcome.value, plans);
    await releaseScreenshots(before, after);
    return outcome;
  });
}

export async function saveTrades(trades: Trade[]): Promise<void> {
  const outcome = await updateTrades(() => ({ ok: true, value: trades }));
  if (!outcome.ok) throw new Error("Could not save trades.");
}

export async function getTrade(id: string): Promise<Trade | undefined> {
  const trades = await getTrades();
  return trades.find((trade) => trade.id === id);
}

export async function getNotes(): Promise<Note[]> {
  await ensureReady();
  return readJson<Note[]>(notesFile(), seedNotes());
}

export async function updateNotes(
  mutate: (notes: Note[]) => WriteResult<Note[]> | Promise<WriteResult<Note[]>>,
): Promise<WriteResult<Note[]>> {
  return updateStored(notesFile(), seedNotes(), mutate);
}

export async function saveNotes(notes: Note[]): Promise<void> {
  const outcome = await updateNotes(() => ({ ok: true, value: notes }));
  if (!outcome.ok) throw new Error("Could not save notes.");
}

export async function getNote(slug: string): Promise<Note | undefined> {
  const notes = await getNotes();
  return notes.find((note) => note.slug === slug);
}

export async function getSettings(): Promise<Settings> {
  await ensureReady();
  const stored = await readJson<Partial<Settings>>(settingsFile(), DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(settings: Settings): Promise<void> {
  const outcome = await updateStored(settingsFile(), DEFAULT_SETTINGS, () => ({
    ok: true,
    value: settings,
  }));
  if (!outcome.ok) throw new Error("Could not save settings.");
}

export async function getFocuses(): Promise<Focus[]> {
  await ensureReady();
  return readJson<Focus[]>(focusFile(), []);
}

export async function updateFocuses(
  mutate: (focuses: Focus[]) => WriteResult<Focus[]> | Promise<WriteResult<Focus[]>>,
): Promise<WriteResult<Focus[]>> {
  return updateStored(focusFile(), [] as Focus[], mutate);
}

export async function saveFocuses(focuses: Focus[]): Promise<void> {
  const outcome = await updateFocuses(() => ({ ok: true, value: focuses }));
  if (!outcome.ok) throw new Error("Could not save focus.");
}

export async function getWeekNotes(): Promise<WeekNote[]> {
  await ensureReady();
  return readJson<WeekNote[]>(weekNotesFile(), []);
}

export async function updateWeekNotes(
  mutate: (notes: WeekNote[]) => WriteResult<WeekNote[]> | Promise<WriteResult<WeekNote[]>>,
): Promise<WriteResult<WeekNote[]>> {
  return updateStored(weekNotesFile(), [] as WeekNote[], mutate);
}

export async function saveWeekNotes(notes: WeekNote[]): Promise<void> {
  const outcome = await updateWeekNotes(() => ({ ok: true, value: notes }));
  if (!outcome.ok) throw new Error("Could not save week notes.");
}

/** Newest first, so the most recent plan is always at the top of a list. */
export async function getPremarkets(): Promise<Premarket[]> {
  await ensureReady();
  const records = await readPremarketRecords();
  return records.sort((a, b) => b.date.localeCompare(a.date));
}

export async function getPremarket(date: string): Promise<Premarket | undefined> {
  return (await getPremarkets()).find((record) => record.date === date);
}

export async function updatePremarkets(
  mutate: (records: Premarket[]) => WriteResult<Premarket[]> | Promise<WriteResult<Premarket[]>>,
): Promise<WriteResult<Premarket[]>> {
  await ensureReady();
  return withLock(async () => {
    const current = await readPremarketRecords();
    const trades = await readTradeRecords();
    const before = collectScreenshotNames(trades, current);
    const outcome = await mutate(current);
    if (!outcome.ok) return outcome;
    await backup(premarketFile());
    await writeJson(premarketFile(), outcome.value);
    const after = collectScreenshotNames(trades, outcome.value);
    await releaseScreenshots(before, after);
    return outcome;
  });
}

export async function savePremarkets(records: Premarket[]): Promise<void> {
  const outcome = await updatePremarkets(() => ({ ok: true, value: records }));
  if (!outcome.ok) throw new Error("Could not save premarket plans.");
}

/** Newest first. */
export async function getBiometrics(): Promise<Biometrics[]> {
  await ensureReady();
  const records = await readJson<Biometrics[]>(biometricsFile(), []);
  return [...records].sort((a, b) => b.date.localeCompare(a.date));
}

export async function updateBiometrics(
  mutate: (
    records: Biometrics[],
  ) => WriteResult<Biometrics[]> | Promise<WriteResult<Biometrics[]>>,
): Promise<WriteResult<Biometrics[]>> {
  return updateStored(biometricsFile(), [] as Biometrics[], mutate);
}

export async function saveBiometrics(records: Biometrics[]): Promise<void> {
  const outcome = await updateBiometrics(() => ({ ok: true, value: records }));
  if (!outcome.ok) throw new Error("Could not save biometrics.");
}

export async function saveScreenshot(base64: string, extension: string): Promise<string> {
  const normalized = extension.toLowerCase().replace(/^\./, "");
  if (!SHOT_EXTENSIONS.has(normalized)) {
    throw new Error(`Unsupported image type: ${normalized}`);
  }

  const payload = base64.replace(/\s/g, "");
  if (decodedByteLength(payload) > MAX_SCREENSHOT_BYTES) {
    throw new ScreenshotTooLargeError();
  }
  const bytes = Buffer.from(payload, "base64");
  if (bytes.length > MAX_SCREENSHOT_BYTES) {
    throw new ScreenshotTooLargeError();
  }

  await fs.mkdir(shotsDir(), { recursive: true });
  const name = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${normalized}`;
  await fs.writeFile(path.join(shotsDir(), name), bytes);
  return `/api/screenshots/${name}`;
}

export async function readScreenshot(name: string): Promise<Buffer | null> {
  if (!/^[a-z0-9]+\.(png|jpg|jpeg|webp|gif)$/i.test(name)) return null;
  try {
    return await fs.readFile(path.join(shotsDir(), name));
  } catch {
    return null;
  }
}
