import { currentUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { istDate } from "@/lib/commerce/delivery";
import { toCsv } from "@/lib/inventory/csv";
import { SHEETS, sheetOf, type SheetKind } from "@/lib/wholesale/sheets";

/** Wholesale items or shops as a spreadsheet, for the owner to fill in and bring back. */
export async function GET(_request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const [{ kind }, user] = await Promise.all([params, currentUser()]);
  if (!user || !hasPermission(user.roles, "settings:write") || !SHEETS.includes(kind as SheetKind)) return new Response("Not found", { status: 404 });
  const rows = await sheetOf(user.id, kind as SheetKind).catch(() => null);
  if (!rows) return new Response("Not found", { status: 404 });
  // the mark in front lets Excel read ₹ and Marathi letters right
  return new Response(`\uFEFF${toCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="wholesale-${kind}-${istDate(new Date())}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
