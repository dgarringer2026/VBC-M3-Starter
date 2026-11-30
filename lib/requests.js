import { readFile, writeFile, access } from "fs/promises";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "data");
// The original starter data. Never modified.
const SEED_CSV_PATH = path.join(DATA_DIR, "seed-requests.csv");
// The working copy that saves new requests. Created from the seed on the
// first write. Delete it to reset the app back to the seed data.
const STORE_CSV_PATH = path.join(DATA_DIR, "requests.csv");

const COLUMNS = ["created_at", "requester_name", "location", "description", "priority", "status"];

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
