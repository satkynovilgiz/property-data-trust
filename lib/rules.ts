// Cleaning and validation rules for one raw property record.
// Every rule is a small pure function so it can be tested and explained.

export type Severity = "fixed" | "flag" | "invalid";

export interface Problem {
  field: string;
  code: string;
  severity: Severity; // fixed = auto-corrected, flag = needs a look, invalid = value rejected
  message: string;
  from?: string | number | null;
  to?: string | number | null;
}

export interface CleanRecord {
  record_id: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  property_type: string | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  year_built: number | null;
  lot_sqft: number | null;
  list_price: number | null;
  arv_estimate: number | null;
  repair_estimate: number | null;
  rent_estimate_monthly: number | null;
  days_listed: number | null;
  status: string | null;
  source: string;
  listed_date: string | null; // ISO yyyy-mm-dd
}

export const FIELDS: (keyof CleanRecord)[] = [
  "address", "city", "state", "zip", "property_type", "beds", "baths", "sqft",
  "year_built", "lot_sqft", "list_price", "arv_estimate", "repair_estimate",
  "rent_estimate_monthly", "days_listed", "status", "listed_date",
];

export const REQUIRED_COLUMNS = [
  "address", "city", "state", "zip", "beds", "baths", "sqft", "list_price", "source",
];

// ---------- Sources and trust ----------

// Lower rank = more trusted. County records are official; manual entry is typed by hand.
export const SOURCE_TRUST: Record<string, number> = {
  "County Records": 1,
  "Partner Feed": 2,
  "Agent Spreadsheet": 3,
  "Legacy System": 4,
  "Manual Entry": 5,
};
export const UNKNOWN_SOURCE_RANK = 9;

const SOURCE_ALIASES: Record<string, string> = {
  "county records": "County Records", "county_records": "County Records", county: "County Records",
  "partner feed": "Partner Feed", "partner_feed": "Partner Feed",
  "agent spreadsheet": "Agent Spreadsheet", "agent_spreadsheet": "Agent Spreadsheet",
  legacy: "Legacy System", "legacy system": "Legacy System",
  "manual entry": "Manual Entry", "manual_entry": "Manual Entry", manual: "Manual Entry",
};

export function normalizeSource(raw: string | undefined): string {
  const k = (raw ?? "").trim().toLowerCase();
  return SOURCE_ALIASES[k] ?? (k ? titleCase(k) : "Unknown");
}

export function sourceRank(source: string): number {
  return SOURCE_TRUST[source] ?? UNKNOWN_SOURCE_RANK;
}

// ---------- Text helpers ----------

export function collapse(s: string | undefined | null): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}

export function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

const SUFFIXES: Record<string, string> = {
  lane: "Ln", ln: "Ln", street: "St", st: "St", avenue: "Ave", ave: "Ave",
  drive: "Dr", dr: "Dr", boulevard: "Blvd", blvd: "Blvd", court: "Ct", ct: "Ct",
  road: "Rd", rd: "Rd", place: "Pl", pl: "Pl", circle: "Cir", cir: "Cir",
};

/** "696 Poplar Lane" -> "696 Poplar Ln", "8302 ASH AVE" -> "8302 Ash Ave" */
export function normalizeAddress(raw: string | undefined): string | null {
  const s = collapse(raw).replace(/[.,]+$/g, "");
  if (!s) return null;
  const words = s.split(" ").map((w, i, arr) => {
    const lw = w.toLowerCase().replace(/\.$/, "");
    if (i === arr.length - 1 && SUFFIXES[lw]) return SUFFIXES[lw];
    return /^\d/.test(w) ? w.toUpperCase() : titleCase(w);
  });
  return words.join(" ");
}

/** Key used to decide "same house": normalized address + state, lower case. */
export function dedupeKey(r: Pick<CleanRecord, "address" | "state">): string | null {
  if (!r.address || !r.state) return null;
  return `${r.address.toLowerCase()}|${r.state.toUpperCase()}`;
}

export const KNOWN_CITIES = [
  "Atlanta", "Dallas", "Fort Worth", "Houston", "Indianapolis", "Kansas City", "Memphis",
];
const CITY_ALIASES: Record<string, string> = {
  "ft worth": "Fort Worth", "ft. worth": "Fort Worth", "kansas cty": "Kansas City", "kc": "Kansas City",
};

export function normalizeCity(raw: string | undefined): { value: string | null; known: boolean } {
  const s = collapse(raw);
  if (!s) return { value: null, known: false };
  const alias = CITY_ALIASES[s.toLowerCase()];
  const value = alias ?? titleCase(s);
  return { value, known: KNOWN_CITIES.includes(value) };
}

// First digits of ZIP codes by state, used to catch a ZIP that belongs to another state.
export const ZIP_PREFIX_BY_STATE: Record<string, string[]> = {
  TX: ["75", "76", "77", "78", "79"],
  GA: ["30", "31", "39"],
  MO: ["63", "64", "65"],
  TN: ["37", "38"],
  IN: ["46", "47"],
};

// ---------- Number helpers ----------

/** "$144,000.0" -> 144000, "2,630 sqft" -> 2630, "" -> null, "abc" -> NaN */
export function parseNumber(raw: string | undefined | null): number | null {
  const s = collapse(raw);
  if (!s) return null;
  const cleaned = s.replace(/[$,]/g, "").replace(/\s*(sq\.?\s*ft|sqft|ft2)$/i, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return NaN;
  return Number(cleaned);
}

// Plausible ranges. Outside the range is invalid, not just suspicious.
export const RANGES = {
  list_price: { min: 10_000, max: 5_000_000 },
  sqft: { min: 300, max: 15_000 },
  beds: { min: 0, max: 12 },
  baths: { min: 0, max: 10 },
  year_built: { min: 1800, max: new Date().getFullYear() + 1 },
} as const;

export const PLACEHOLDER_VALUES = new Set([9_999_999, 999_999, 99_999_999]);

// ---------- Dates ----------

export type DateResult =
  | { kind: "ok"; iso: string; assumed?: string }
  | { kind: "ambiguous"; options: string[] }
  | { kind: "invalid" }
  | { kind: "empty" };

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // e.g. Feb 30
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Year-first dates are unambiguous. For day/month dates we only decide when one
 * part is > 12. "02-04-2026" could be Feb 4 or Apr 2, so it goes to a human.
 */
export function parseDate(raw: string | undefined): DateResult {
  const s = collapse(raw);
  if (!s) return { kind: "empty" };
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const r = iso(+m[1], +m[2], +m[3]);
    return r ? { kind: "ok", iso: r } : { kind: "invalid" };
  }
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const a = +m[1], b = +m[2], y = +m[3];
    if (a > 12 && b <= 12) { const r = iso(y, b, a); return r ? { kind: "ok", iso: r, assumed: "day-month" } : { kind: "invalid" }; }
    if (b > 12 && a <= 12) { const r = iso(y, a, b); return r ? { kind: "ok", iso: r, assumed: "month-day" } : { kind: "invalid" }; }
    if (a <= 12 && b <= 12) {
      if (a === b) { const r = iso(y, a, b); return r ? { kind: "ok", iso: r } : { kind: "invalid" }; }
      const opts = [iso(y, a, b), iso(y, b, a)].filter(Boolean) as string[];
      return { kind: "ambiguous", options: opts };
    }
  }
  return { kind: "invalid" };
}

// "Today" in the company's main market time zone, so a listing dated today is not
// called future just because UTC has already rolled over to tomorrow.
export const BUSINESS_TIME_ZONE = "America/Chicago";
export function businessDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

// ---------- The record cleaner ----------

const PROPERTY_TYPES = ["Single Family", "Duplex", "Townhouse"];
const STATUSES = ["New", "Active", "Pending"];

export interface CleanResult {
  record: CleanRecord;
  problems: Problem[];
}

export function cleanRecord(raw: Record<string, string>, today = new Date()): CleanResult {
  const problems: Problem[] = [];
  const fix = (field: string, code: string, from: unknown, to: unknown, message: string) => {
    if (String(from ?? "") !== String(to ?? "")) {
      problems.push({ field, code, severity: "fixed", message, from: from as string, to: to as string });
    }
  };

  const source = normalizeSource(raw.source);
  fix("source", "source_name_normalized", raw.source, source, "Standardized source name");

  // Address
  const address = normalizeAddress(raw.address);
  if (!address) problems.push({ field: "address", code: "missing_address", severity: "invalid", message: "No address: cannot identify the house" });
  else fix("address", "address_formatted", raw.address, address, "Fixed casing, spacing and street suffix");

  // City
  const city = normalizeCity(raw.city);
  if (!city.value) problems.push({ field: "city", code: "missing_city", severity: "flag", message: "City is missing" });
  else {
    fix("city", "city_spelling", raw.city, city.value, "Standardized city spelling");
    if (!city.known) problems.push({ field: "city", code: "unknown_city", severity: "flag", message: `"${city.value}" is not a known market`, from: city.value });
  }

  // State
  const stateRaw = collapse(raw.state).toUpperCase();
  const state = /^[A-Z]{2}$/.test(stateRaw) ? stateRaw : null;
  if (!state) problems.push({ field: "state", code: "bad_state", severity: "invalid", message: "State is not a 2-letter code", from: raw.state ?? "" });
  else fix("state", "state_casing", raw.state, state, "Upper-cased state");

  // ZIP
  let zip: string | null = null;
  const zipRaw = collapse(raw.zip);
  if (!zipRaw) problems.push({ field: "zip", code: "missing_zip", severity: "flag", message: "ZIP is missing" });
  else if (/^\d{5}$/.test(zipRaw)) zip = zipRaw;
  else if (/^\d{5}-\d{4}$/.test(zipRaw)) { zip = zipRaw.slice(0, 5); fix("zip", "zip_plus4_trimmed", zipRaw, zip, "Trimmed ZIP+4 to 5 digits"); }
  else problems.push({ field: "zip", code: "bad_zip", severity: "invalid", message: `ZIP "${zipRaw}" is not 5 digits (looks truncated)`, from: zipRaw });
  if (zip && state && ZIP_PREFIX_BY_STATE[state] && !ZIP_PREFIX_BY_STATE[state].some((p) => zip!.startsWith(p))) {
    problems.push({ field: "zip", code: "zip_state_mismatch", severity: "invalid", message: `ZIP ${zip} does not belong to ${state}`, from: zip });
    zip = null;
  }

  // Numbers
  const num = (field: keyof typeof RANGES | "lot_sqft" | "arv_estimate" | "repair_estimate" | "rent_estimate_monthly" | "days_listed", required: boolean): number | null => {
    const rawVal = raw[field];
    const n = parseNumber(rawVal);
    if (n === null) {
      if (required) problems.push({ field, code: `missing_${field}`, severity: "flag", message: `${label(field)} is missing` });
      return null;
    }
    if (Number.isNaN(n)) {
      problems.push({ field, code: `unreadable_${field}`, severity: "invalid", message: `${label(field)} "${rawVal}" is not a number`, from: rawVal });
      return null;
    }
    if (String(n) !== collapse(rawVal)) fix(field, "number_format", rawVal, n, "Removed $, commas or units");
    if (PLACEHOLDER_VALUES.has(n)) {
      problems.push({ field, code: `placeholder_${field}`, severity: "invalid", message: `${label(field)} ${n.toLocaleString()} is a placeholder, not a real value`, from: n });
      return null;
    }
    const range = (RANGES as Record<string, { min: number; max: number }>)[field];
    if (range && (n < range.min || n > range.max)) {
      problems.push({ field, code: `outlier_${field}`, severity: "invalid", message: `${label(field)} ${n.toLocaleString()} is outside ${range.min.toLocaleString()}–${range.max.toLocaleString()}`, from: n });
      return null;
    }
    if (n < 0) {
      problems.push({ field, code: `negative_${field}`, severity: "invalid", message: `${label(field)} is negative`, from: n });
      return null;
    }
    return n;
  };

  const record: CleanRecord = {
    record_id: collapse(raw.record_id) || collapse(raw.id),
    address, city: city.value, state, zip,
    property_type: null,
    beds: num("beds", true),
    baths: num("baths", true),
    sqft: num("sqft", true),
    year_built: num("year_built", false),
    lot_sqft: num("lot_sqft", false),
    list_price: num("list_price", true),
    arv_estimate: num("arv_estimate", false),
    repair_estimate: num("repair_estimate", false),
    rent_estimate_monthly: num("rent_estimate_monthly", false),
    days_listed: num("days_listed", false),
    status: null,
    source,
    listed_date: null,
  };

  // Property type and status: fix casing, flag unknowns
  const pt = titleCase(collapse(raw.property_type));
  if (pt && PROPERTY_TYPES.includes(pt)) { record.property_type = pt; fix("property_type", "casing", raw.property_type, pt, "Fixed casing"); }
  else if (pt) problems.push({ field: "property_type", code: "unknown_property_type", severity: "flag", message: `Unknown property type "${pt}"`, from: pt });
  const st = titleCase(collapse(raw.status));
  if (st && STATUSES.includes(st)) { record.status = st; fix("status", "casing", raw.status, st, "Fixed casing"); }
  else if (st) problems.push({ field: "status", code: "unknown_status", severity: "flag", message: `Unknown status "${st}"`, from: st });

  // Listing date
  const d = parseDate(raw.listed_date);
  if (d.kind === "ok") {
    record.listed_date = d.iso;
    fix("listed_date", "date_format", raw.listed_date, d.iso, d.assumed ? `Converted to yyyy-mm-dd (read as ${d.assumed} because one part is > 12)` : "Converted to yyyy-mm-dd");
    const todayIso = businessDate(today);
    if (d.iso > todayIso) {
      problems.push({ field: "listed_date", code: "date_in_future", severity: "invalid", message: `Listed date ${d.iso} is in the future`, from: raw.listed_date });
      record.listed_date = null;
    }
  } else if (d.kind === "ambiguous") {
    problems.push({ field: "listed_date", code: "ambiguous_date", severity: "flag", message: `"${raw.listed_date}" could be ${d.options.join(" or ")}`, from: raw.listed_date });
  } else if (d.kind === "invalid") {
    problems.push({ field: "listed_date", code: "unreadable_date", severity: "invalid", message: `"${raw.listed_date}" is not a date`, from: raw.listed_date });
  }

  return { record, problems };
}

export function label(field: string): string {
  const map: Record<string, string> = {
    list_price: "Price", sqft: "Square feet", beds: "Beds", baths: "Baths", year_built: "Year built",
    lot_sqft: "Lot size", arv_estimate: "ARV", repair_estimate: "Repair estimate",
    rent_estimate_monthly: "Rent", days_listed: "Days listed", listed_date: "Listed date", zip: "ZIP",
  };
  return map[field] ?? titleCase(field.replace(/_/g, " "));
}

/**
 * Validate one value a human typed in the review screen, using the exact same
 * rules as the importer, so a person cannot save a $12 price either.
 */
export function validateField(
  field: keyof CleanRecord,
  input: string,
  context: { state?: string | null } = {},
  today = new Date(),
): { value: CleanRecord[keyof CleanRecord] | null; error: string | null } {
  const raw: Record<string, string> = { source: "Manual Entry", address: "1 Check St", state: context.state ?? "TX", [field]: input };
  const { record, problems } = cleanRecord(raw, today);
  const issue = problems.find((p) => p.field === field && (p.severity === "invalid" || p.code === "ambiguous_date"));
  if (issue) return { value: null, error: issue.code === "ambiguous_date" ? `${issue.message}. Type it as yyyy-mm-dd.` : issue.message };
  const value = record[field];
  if (input.trim() && (value === null || value === undefined)) return { value: null, error: `"${input}" is not an accepted ${label(field).toLowerCase()}` };
  return { value: value ?? null, error: null };
}
