// Plain-English names for problem codes, shown to managers and reviewers.
const LABELS: Record<string, string> = {
  missing_address: "No address", missing_city: "City missing", unknown_city: "Unknown city", bad_state: "Bad state code",
  missing_zip: "ZIP missing", bad_zip: "ZIP not 5 digits", zip_state_mismatch: "ZIP in wrong state",
  missing_beds: "Beds missing", missing_baths: "Baths missing", missing_sqft: "Square feet missing", missing_list_price: "Price missing",
  outlier_list_price: "Impossible price", placeholder_list_price: "Placeholder price (9,999,999)", outlier_sqft: "Impossible square feet",
  outlier_beds: "Impossible beds", outlier_baths: "Impossible baths", outlier_year_built: "Impossible year built",
  ambiguous_date: "Date could be day/month or month/day", date_in_future: "Listed date in the future", unreadable_date: "Unreadable date",
  missing_listed_date: "Listed date missing", unknown_property_type: "Unknown property type", unknown_status: "Unknown status",
  price_conflict: "Sources disagree on price by >10%", possible_duplicate: "Possible duplicate (different address)",
};
export function problemLabel(code: string): string {
  if (LABELS[code]) return LABELS[code];
  const [kind, ...rest] = code.split("_");
  const field = rest.join(" ");
  if (kind === "unreadable") return `Unreadable ${field}`;
  if (kind === "placeholder") return `Placeholder ${field}`;
  if (kind === "outlier") return `Impossible ${field}`;
  if (kind === "missing") return `${field[0]?.toUpperCase()}${field.slice(1)} missing`;
  return code.replace(/_/g, " ");
}

export const STATE_LABEL: Record<string, string> = {
  ready: "Ready", needs_review: "Needs review", approved: "Approved", rejected: "Rejected", merged: "Merged",
};

export function fmt(field: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number") {
    if (["list_price", "arv_estimate", "repair_estimate", "rent_estimate_monthly"].includes(field)) return `$${v.toLocaleString("en-US")}`;
    if (field === "year_built") return String(v);
    return v.toLocaleString("en-US");
  }
  return String(v);
}

export function when(d: Date | string): string {
  return new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
}
