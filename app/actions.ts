"use server";
// Server actions: every button in the app ends up here.
import fs from "fs/promises";
import path from "path";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  ImportError, decideRecord, editField, importCsv, keepGroupSeparate, mergeDuplicateGroup, setImportStatus,
} from "@/lib/store";
import type { CleanRecord } from "@/lib/rules";

async function reviewer(): Promise<string> {
  const name = (await cookies()).get("reviewer")?.value?.trim();
  return name ? name.slice(0, 60) : "Reviewer";
}

function back(base: string, params: Record<string, string>): never {
  const q = new URLSearchParams(params).toString();
  redirect(q ? `${base}${base.includes("?") ? "&" : "?"}${q}` : base);
}

export async function setReviewer(form: FormData) {
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  (await cookies()).set("reviewer", name, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  revalidatePath("/", "layout");
}

async function runImport(filename: string, text: string) {
  let id: number;
  try {
    id = (await importCsv(filename, text)).id;
  } catch (e) {
    if (e instanceof ImportError) back("/", { err: e.message });
    throw e;
  }
  revalidatePath("/", "layout");
  back(`/?import=${id}`, { msg: `Imported ${filename}` });
}

export async function uploadCsv(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) back("/", { err: "Choose a CSV file first." });
  if (file.size > 9 * 1024 * 1024) back("/", { err: "File is larger than 9 MB." });
  await runImport(file.name, await file.text());
}

export async function loadSample() {
  const text = await fs.readFile(path.join(process.cwd(), "data", "messy-properties.csv"), "utf8");
  await runImport("messy-properties.csv (sample)", text);
}

export async function changeImportStatus(form: FormData) {
  const id = Number(form.get("id"));
  const status = String(form.get("status")) as "published" | "rolled_back";
  if (!["published", "rolled_back"].includes(status)) throw new Error("Bad status");
  const reason = String(form.get("reason") ?? "").trim() || (status === "published" ? "Published by reviewer" : "Rolled back by reviewer");
  await setImportStatus(id, status, await reviewer(), reason);
  revalidatePath("/", "layout");
  back(`/?import=${id}`, { msg: status === "published" ? "Import published" : "Import rolled back. The previous published import is now the trusted data." });
}

export async function saveEdit(form: FormData) {
  const id = Number(form.get("id"));
  const field = String(form.get("field")) as keyof CleanRecord;
  const res = await editField(id, field, String(form.get("value") ?? ""), await reviewer(), String(form.get("reason") ?? ""));
  revalidatePath(`/records/${id}`);
  back(`/records/${id}`, res.error ? { err: res.error } : { msg: "Saved. The change is in the history below." });
}

export async function decide(form: FormData) {
  const id = Number(form.get("id"));
  const decision = String(form.get("decision")) as "approved" | "rejected" | "none";
  const res = await decideRecord(id, decision, await reviewer(), String(form.get("reason") ?? ""));
  revalidatePath("/", "layout");
  if (res.error) back(`/records/${id}`, { err: res.error });
  const next = String(form.get("next") ?? "");
  if (next && decision !== "none") back(next, { msg: decision === "approved" ? "Approved" : "Rejected" });
  back(`/records/${id}`, { msg: decision === "none" ? "Reopened" : decision === "approved" ? "Approved" : "Rejected" });
}

export async function decideGroup(form: FormData) {
  const id = Number(form.get("id"));
  const choice = String(form.get("choice"));
  const reason = String(form.get("reason") ?? "");
  const who = await reviewer();
  const res = choice === "merge" ? await mergeDuplicateGroup(id, who, reason) : await keepGroupSeparate(id, who, reason);
  revalidatePath("/", "layout");
  back(`/groups/${id}`, res.error ? { err: res.error } : { msg: choice === "merge" ? "Merged into one house" : "Kept as separate houses" });
}
