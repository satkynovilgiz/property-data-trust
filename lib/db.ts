// One Postgres connection pool for the app (Neon in production, PGlite locally and in tests).
import postgres from "postgres";

declare global {
  // eslint-disable-next-line no-var
  var __sql: postgres.Sql | undefined;
  // eslint-disable-next-line no-var
  var __schemaReady: Promise<void> | undefined;
}

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Add Neon Postgres in Vercel → Storage, or run `npm run db:local`.");
  return url;
}

export function sql(): postgres.Sql {
  if (!globalThis.__sql) {
    const url = databaseUrl();
    const local = /localhost|127\.0\.0\.1/.test(url);
    globalThis.__sql = postgres(url, {
      ssl: local ? false : "require",
      prepare: false, // Neon's pooled endpoint (PgBouncer) does not keep prepared statements
      max: local ? 1 : 5,
      idle_timeout: 20,
      onnotice: () => {},
    });
  }
  return globalThis.__sql;
}

// Tables. Created on first use so a fresh Neon database works with no manual step.
const SCHEMA = `
create table if not exists imports (
  id serial primary key,
  filename text not null,
  created_at timestamptz not null default now(),
  status text not null check (status in ('published','quarantined','rolled_back')),
  status_reason text,
  summary jsonb not null
);
create table if not exists raw_records (
  id serial primary key,
  import_id int not null references imports(id) on delete cascade,
  row_num int not null,
  raw jsonb not null,
  cleaned jsonb not null,
  problems jsonb not null,
  dedupe_key text
);
create table if not exists records (
  id serial primary key,
  import_id int not null references imports(id) on delete cascade,
  dedupe_key text not null,
  data jsonb not null,
  provenance jsonb not null,
  member_ids jsonb not null,
  open_problems jsonb not null,
  merge_notes jsonb not null,
  decision text not null default 'none' check (decision in ('none','approved','rejected','merged_away')),
  merged_into int references records(id),
  group_id int,
  updated_at timestamptz not null default now()
);
create table if not exists dup_groups (
  id serial primary key,
  import_id int not null references imports(id) on delete cascade,
  decision text not null default 'pending' check (decision in ('pending','merged','separate')),
  kept_record_id int
);
create table if not exists audit (
  id serial primary key,
  at timestamptz not null default now(),
  import_id int references imports(id) on delete cascade,
  record_id int,
  group_id int,
  actor text not null,
  action text not null,
  field text,
  old_value jsonb,
  new_value jsonb,
  reason text
);
create index if not exists records_import on records(import_id);
create index if not exists raw_import on raw_records(import_id);
create index if not exists audit_record on audit(record_id);
`;

export function ensureSchema(): Promise<void> {
  if (!globalThis.__schemaReady) {
    globalThis.__schemaReady = (async () => {
      const db = sql();
      for (const stmt of SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) await db.unsafe(stmt);
    })().catch((e) => { globalThis.__schemaReady = undefined; throw e; });
  }
  return globalThis.__schemaReady;
}
