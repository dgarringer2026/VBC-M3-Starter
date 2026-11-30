import { readFile, writeFile } from "fs/promises";
import path from "path";
import { getStore } from "@netlify/blobs";

const DATA_DIR = path.join(process.cwd(), "data");
// The original starter data. Read-only; used to seed an empty store.
const SEED_CSV_PATH = path.join(DATA_DIR, "seed-requests.csv");
// Local stand-in for Netlify Blobs when running plain `npm run dev`
// (outside Netlify / `netlify dev`). Delete it to reset local data.
const LOCAL_STORE_PATH = path.join(DATA_DIR, "local-store.json");

// Site-wide Netlify Blobs store: persists across deploys and function instances.
const STORE_NAME = "service-requests";
// One blob per request, keyed by zero-padded id: "requests/000023".
const KEY_PREFIX = "requests/";
const keyFor = (id) => KEY_PREFIX + String(id).padStart(6, "0");

const COLUMNS = ["created_at", "requester_name", "location", "description", "priority", "status"];

export const LOCATIONS = ["Minneapolis", "Chicago", "Denver", "Austin"];
export const PRIORITIES = ["Low", "Medium", "High", "Urgent"];
export const STATUSES = ["New", "In Progress", "Complete"];
export const DESCRIPTION_MAX_LENGTH = 500;

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

// Writes to the local file are chained so parallel writes (e.g. seeding 22
// rows at once) don't each read the old file and overwrite one another.
let localWriteQueue = Promise.resolve();

// A file-backed store with the subset of the Netlify Blobs API used below.
// Only for local development without Netlify's environment.
function localFileStore() {
  async function load() {
    try {
      return JSON.parse(await readFile(LOCAL_STORE_PATH, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return {};
      throw error;
    }
  }
  return {
    async list({ prefix = "" } = {}) {
      const data = await load();
      return { blobs: Object.keys(data).filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
    async get(key) {
      const data = await load();
      return key in data ? data[key] : null;
    },
    setJSON(key, value, { onlyIfNew = false } = {}) {
      const write = localWriteQueue.then(async () => {
        const data = await load();
        if (onlyIfNew && key in data) return { modified: false };
        data[key] = value;
        await writeFile(LOCAL_STORE_PATH, JSON.stringify(data, null, 2) + "\n", "utf8");
        return { modified: true };
      });
      localWriteQueue = write.catch(() => {}); // keep the chain going after a failure
      return write;
    },
  };
}

function openStore() {
  try {
    // Strong consistency so a refresh right after a save or status change shows it.
    return getStore({ name: STORE_NAME, consistency: "strong" });
  } catch (error) {
    if (error?.name === "MissingBlobsEnvironmentError") {
      return localFileStore();
    }
    throw error;
  }
}

// Keep a stored or seeded record in the exact shape the front end expects.
function toRequest(record) {
  return {
    id: Number(record.id),
    created_at: record.created_at,
    requester_name: record.requester_name,
    location: record.location,
    description: record.description,
    priority: record.priority,
    status: record.status,
  };
}

// The 22 starter requests from the CSV, with ids in chronological order (oldest = 1).
async function readSeedRequests() {
  const text = await readFile(SEED_CSV_PATH, "utf8");
  const [header, ...dataRows] = parseCsv(text);
  const columns = header.map((name) => name.trim());

  return dataRows
    .map((values) => {
      const record = {};
      columns.forEach((column, index) => {
        record[column] = (values[index] ?? "").trim();
      });
      return record;
    })
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    .map((record, index) => toRequest({ ...record, id: index + 1 }));
}

// List stored request keys; if the store is empty, seed it from the CSV first.
// Seeding uses onlyIfNew, so concurrent first requests can't duplicate or clobber rows.
async function listKeys(store) {
  let { blobs } = await store.list({ prefix: KEY_PREFIX });
  if (blobs.length === 0) {
    const seed = await readSeedRequests();
    await Promise.all(seed.map((r) => store.setJSON(keyFor(r.id), r, { onlyIfNew: true })));
    ({ blobs } = await store.list({ prefix: KEY_PREFIX }));
  }
  return blobs.map((b) => b.key);
}

async function readAllFromStore(store) {
  const keys = await listKeys(store);
  const records = await Promise.all(keys.map((key) => store.get(key, { type: "json" })));
  return records.filter(Boolean).map(toRequest);
}

// ---------------------------------------------------------------------------
// Public data functions used by the API routes
// ---------------------------------------------------------------------------

// Every request, newest first.
export async function getAllRequests() {
  const requests = await readAllFromStore(openStore());
  return requests.sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at) || b.id - a.id
  );
}

// Save a new request with status "New" and return it with its id.
export async function createRequest({ requester_name, location, description, priority }) {
  const store = openStore();
  const existing = await readAllFromStore(store);
  let id = existing.reduce((max, r) => Math.max(max, r.id), 0) + 1;

  const base = {
    // Match the seed format: no milliseconds.
    created_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    requester_name,
    location,
    description,
    priority,
    status: "New",
  };

  // Claim the next free id atomically. If another save took it first, try the next one.
  for (let attempt = 0; attempt < 10; attempt++, id++) {
    const record = toRequest({ ...base, id });
    const { modified } = await store.setJSON(keyFor(id), record, { onlyIfNew: true });
    if (modified) return record;
  }
  throw new Error("Could not assign an id to the new request after 10 attempts.");
}

// Change one request's status. Returns the updated request, or null if no
// request has that id. The caller validates the status value.
export async function updateRequestStatus(id, status) {
  if (!Number.isInteger(id) || id < 1) return null;

  const store = openStore();
  // Lists (and seeds a brand-new store). Checking the key list first avoids
  // fetching a key that doesn't exist, which is slow in the local Blobs sandbox.
  const keys = await listKeys(store);
  if (!keys.includes(keyFor(id))) return null;

  const record = await store.get(keyFor(id), { type: "json" });
  if (!record) return null;

  const updated = toRequest({ ...record, status });
  await store.setJSON(keyFor(id), updated);
  return updated;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

// "A, B, C, or D"
function listWithOr(values) {
  return values.length <= 2
    ? values.join(" or ")
    : `${values.slice(0, -1).join(", ")}, or ${values[values.length - 1]}`;
}

// Check a new-request body against the server-side rules. The browser form is
// a convenience, not a guarantee, so every rule is enforced here.
// Returns { error } naming the first problem field, or { fields } trimmed and ready to save.
export function validateNewRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object." };
  }

  const labels = {
    requester_name: "Requester name",
    location: "Location",
    description: "Description",
    priority: "Priority",
  };

  const fields = {};
  for (const [key, label] of Object.entries(labels)) {
    const value = body[key];
    if (value !== undefined && value !== null && typeof value !== "string") {
      return { error: `${label} must be text.` };
    }
    fields[key] = (value ?? "").trim();
    if (!fields[key]) {
      return { error: `${label} is required.` };
    }
  }

  if (!LOCATIONS.includes(fields.location)) {
    return { error: `Location must be ${listWithOr(LOCATIONS)}.` };
  }
  if (fields.description.length > DESCRIPTION_MAX_LENGTH) {
    return {
      error: `Description must be ${DESCRIPTION_MAX_LENGTH} characters or fewer (it's ${fields.description.length}).`,
    };
  }
  if (!PRIORITIES.includes(fields.priority)) {
    return { error: `Priority must be ${listWithOr(PRIORITIES)}.` };
  }

  return { fields };
}

// ---------------------------------------------------------------------------
// CSV helpers
// ---------------------------------------------------------------------------

// Parse CSV text into an array of rows (arrays of strings).
// Handles quoted fields, commas inside quotes, and escaped quotes ("").
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Drop blank lines.
  return rows.filter((r) => r.some((value) => value.trim() !== ""));
}

// Quote a value if it contains a comma, quote, or line break.
function toCsvField(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const EXPORT_COLUMNS = ["id", ...COLUMNS];

// Build a downloadable CSV of the given requests (header row + one row each).
// Cells that start with = + - @ get a leading apostrophe so spreadsheet apps
// show them as text instead of running them as formulas.
export function requestsToCsv(requests) {
  const safeCell = (value) => {
    const text = String(value ?? "");
    return toCsvField(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);
  };
  const lines = [
    EXPORT_COLUMNS.join(","),
    ...requests.map((r) => EXPORT_COLUMNS.map((column) => safeCell(r[column])).join(",")),
  ];
  return lines.join("\r\n") + "\r\n";
}
