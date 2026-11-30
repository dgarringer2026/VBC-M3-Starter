import { readFile, writeFile, access } from "fs/promises";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "data");
// The original starter data. Never modified.
const SEED_CSV_PATH = path.join(DATA_DIR, "seed-requests.csv");
// The working copy that saves new requests. Created from the seed on the
// first write. Delete it to reset the app back to the seed data.
const STORE_CSV_PATH = path.join(DATA_DIR, "requests.csv");

const COLUMNS = ["created_at", "requester_name", "location", "description", "priority", "status"];

export const LOCATIONS = ["Minneapolis", "Chicago", "Denver", "Austin"];
export const PRIORITIES = ["Low", "Medium", "High", "Urgent"];
export const STATUSES = ["New", "In Progress", "Complete"];
export const DESCRIPTION_MAX_LENGTH = 500;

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

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

// Read the stored records (no ids), in file order.
async function readRecords() {
  const source = (await fileExists(STORE_CSV_PATH)) ? STORE_CSV_PATH : SEED_CSV_PATH;
  const text = await readFile(source, "utf8");
  const [header, ...dataRows] = parseCsv(text);
  const columns = header.map((name) => name.trim());

  return dataRows.map((values) => {
    const record = {};
    columns.forEach((column, index) => {
      record[column] = (values[index] ?? "").trim();
    });
    return record;
  });
}

async function writeRecords(records) {
  const lines = [
    COLUMNS.join(","),
    ...records.map((record) => COLUMNS.map((column) => toCsvField(record[column])).join(",")),
  ];
  await writeFile(STORE_CSV_PATH, lines.join("\n") + "\n", "utf8");
}

// The CSV has no id column, so ids are assigned in chronological order
// (oldest = 1). New requests are always the newest, so existing ids never shift.
function withIds(records) {
  return [...records]
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    .map((record, index) => ({
      id: index + 1,
      created_at: record.created_at,
      requester_name: record.requester_name,
      location: record.location,
      description: record.description,
      priority: record.priority,
      status: record.status,
    }));
}

// Change one request's status. Returns the updated request, or null if no
// request has that id. The caller validates the status value.
export async function updateRequestStatus(id, status) {
  const records = await readRecords();
  // Same chronological order withIds() uses, so position + 1 is the id.
  records.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  const record = records[id - 1];
  if (!Number.isInteger(id) || id < 1 || !record) {
    return null;
  }

  record.status = status;
  await writeRecords(records);
  return withIds(records)[id - 1];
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

// Every request, newest first.
export async function getAllRequests() {
  return withIds(await readRecords()).reverse();
}

// Save a new request with status "New" and return it with its id.
export async function createRequest({ requester_name, location, description, priority }) {
  const records = await readRecords();
  const record = {
    // Match the seed format: no milliseconds.
    created_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    requester_name,
    location,
    description,
    priority,
    status: "New",
  };
  records.push(record);
  await writeRecords(records);

  const saved = withIds(records);
  return saved[saved.length - 1];
}
