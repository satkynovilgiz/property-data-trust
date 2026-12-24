import { NextRequest } from "next/server";
import { currentImport, exportCsv, getImport } from "@/lib/store";

export const dynamic = "force-dynamic";

// GET /api/export?import=ID[&all=1]  → CSV of trusted houses (ready + approved), or every house with its state.
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("import");
  const imp = id ? await getImport(Number(id)) : await currentImport();
  if (!imp) return new Response("No import found", { status: 404 });
  const all = req.nextUrl.searchParams.get("all") === "1";
  const csv = await exportCsv(imp.id, all);
  const name = `properties-import-${imp.id}-${all ? "all" : "trusted"}.csv`;
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });
}
