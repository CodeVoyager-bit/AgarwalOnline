import { z } from "zod";
import { currentUser } from "@/lib/auth/session";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import { rateLimit } from "@/lib/auth/rate-limit";
import { connectDB } from "@/lib/db/connect";
import { Order } from "@/lib/commerce/models";
import { lowStockRows, lowStockWorkbook } from "@/lib/inventory/low-stock";
import { log } from "@/lib/logger";
import { tallyFile } from "@/lib/tally/service";
import { xlsx, xlsxName } from "@/lib/xlsx";
import { shopSettings } from "@/lib/settings/shop";
import { providerBillsFile } from "@/lib/commerce/provider-bills-report";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store" };
const rupees = (paise?: number | null) => (paise == null ? null : paise / 100);
const ist = (date: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(date);

/** Every order in the dates chosen (by default the days set in Customize → Form defaults): one tab of orders, one of the lines in them. */
async function ordersFile(params: URLSearchParams) {
  const dates = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() }).catch({}).parse(Object.fromEntries(params));
  const end = dates.to ? new Date(`${dates.to}T23:59:59.999+05:30`) : new Date();
  const start = dates.from ? new Date(`${dates.from}T00:00:00+05:30`) : new Date(end.getTime() - ((await shopSettings("defaults")).analyticsDays - 1) * 86400 * 1000);
  const orders = await Order.find({ createdAt: { $gte: start, $lte: end } })
    .sort({ createdAt: 1 })
    .select("number createdAt address orderStatus paymentMethod paymentStatus deliveryStatus deliveryDate subtotalPaise promotionDiscountPaise deliveryPaise totalPaise items")
    .lean()
    .limit(20000);
  return xlsx([
    {
      name: "Orders",
      rows: [
        ["Order", "Placed", "Customer", "Phone", "Area", "Order status", "Payment", "Paid?", "Delivery", "Delivery date", "Items (₹)", "Offer discount (₹)", "Delivery charge (₹)", "Total (₹)"],
        ...orders.map((order) => [
          order.number,
          ist(order.createdAt),
          order.address?.name,
          order.address?.phone,
          order.address?.areaName,
          order.orderStatus,
          order.paymentMethod,
          order.paymentStatus,
          order.deliveryStatus,
          order.deliveryDate,
          rupees(order.subtotalPaise),
          rupees(order.promotionDiscountPaise ?? 0),
          rupees(order.deliveryPaise ?? 0),
          rupees(order.totalPaise),
        ]),
      ],
    },
    {
      name: "Order lines",
      rows: [
        ["Order", "Placed", "Product", "Pack", "Provided by", "Quantity", "Price (₹)", "Line total (₹)", "Order status"],
        ...orders.flatMap((order) =>
          order.items.map(
            (item: {
              name: string;
              label: string;
              quantity: number;
              pricePaise: number;
              linePaise: number;
              providerName?: string;
              providerTown?: string;
            }) => [
            order.number,
            ist(order.createdAt),
            item.name,
            item.label,
            // settling with other shops: blank for our own stock
            item.providerName ? [item.providerName, item.providerTown].filter(Boolean).join(", ") : "",
            item.quantity,
            rupees(item.pricePaise),
            rupees(item.linePaise),
            order.orderStatus,
          ],
          ),
        ),
      ],
    },
  ]);
}

/** A Tally file made before (?file=<when it was made>), as XML; a page to read instead when it can't be drawn whole. */
async function tallyDownload(params: URLSearchParams, userId: string) {
  const at = z.iso.datetime().safeParse(params.get("file"));
  if (!at.success) return new Response("Not found", { status: 404, headers: noStore });
  try {
    const file = await tallyFile(userId, new Date(at.data));
    if (!file) return new Response("Not found", { status: 404, headers: noStore });
    return new Response(file.xml, {
      headers: { ...noStore, "Content-Type": "application/xml", "Content-Disposition": `attachment; filename="${file.name}"` },
    });
  } catch (error) {
    const known = error instanceof Error && error.message.startsWith("This file");
    if (!known) log("error", "tally.download-error", { error });
    const message = known ? error.message : "The file couldn’t be made. Please try again.";
    return new Response(message, { status: 409, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
  }
}

/** Each report builds an Excel file, or answers for itself when its file is another kind. */
/** `tally`: also for whoever has the Tally portal. */
type Report = { permission: Permission; tally?: true; title: string; build: (params: URLSearchParams, owner: boolean, userId: string) => Promise<Uint8Array | Response> };
const REPORTS: Record<string, Report> = {
  // purchase prices only in an owner's copy
  "low-stock": { permission: "inventory:adjust", title: "Low stock", build: async (_, owner) => lowStockWorkbook(await lowStockRows({ withCost: owner }), owner) },
  orders: { permission: "analytics:read", title: "Orders", build: ordersFile },
  // the bills providers gave in their own name in a month (?month=2026-11), for the CA
  "provider-bills": { permission: "analytics:read", tally: true, title: "Provider bills", build: providerBillsFile },
  tally: { permission: "settings:write", tally: true, title: "Tally", build: (params, _, userId) => tallyDownload(params, userId) },
};

/** Downloads for staff: the low-stock report, the orders in a date range, a month's provider bills, and the Tally files. */
export async function GET(request: Request, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  const spec = Object.hasOwn(REPORTS, report) ? REPORTS[report] : undefined;
  if (!spec) return new Response("Not found", { status: 404, headers: noStore });
  const user = await currentUser();
  if (!user) return new Response("Please sign in.", { status: 401, headers: noStore });
  if (!hasPermission(user.roles, spec.permission) && !(spec.tally && user.tally)) return new Response("Not allowed.", { status: 403, headers: noStore });
  try {
    await rateLimit(`staff-export:${user.id}`, 20, 60_000);
  } catch {
    return new Response("Too many downloads. Wait a minute.", { status: 429, headers: noStore });
  }
  await connectDB();
  const file = await spec.build(new URL(request.url).searchParams, hasPermission(user.roles, "settings:write"), user.id);
  if (file instanceof Response) return file;
  return new Response(new Uint8Array(file), {
    headers: {
      ...noStore,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${xlsxName(spec.title)}"`,
    },
  });
}
