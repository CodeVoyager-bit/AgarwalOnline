import { hasPermission } from "@/lib/auth/permissions";
import { currentUser } from "@/lib/auth/session";
import { lastRates } from "@/lib/wholesale/bills";
import { toCounterShop, type CounterTerms } from "@/lib/wholesale/counter";
import { khataOf } from "@/lib/wholesale/khata-service";
import { ratesOf, shopById } from "@/lib/wholesale/shops";
import { wholesaleOn } from "@/lib/wholesale/switches";

/** One shop's own rates, the last it paid, and what it owes now: read when it is picked on the New bill page. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user || !hasPermission(user.roles, "wholesale:bill") || !(await wholesaleOn())) return Response.json({ error: "Not allowed" }, { status: 403 });
  const { id } = await params;
  const shop = await shopById(id);
  if (!shop) return Response.json({ error: "Shop not found" }, { status: 404 });
  const [rates, last, { state }] = await Promise.all([ratesOf(id), lastRates(id), khataOf(id)]);
  const terms: CounterTerms = { shop: toCounterShop(shop), rates, last, owedPaise: state.owedPaise, latePaise: state.latePaise };
  return Response.json(terms, { headers: { "Cache-Control": "private, no-store" } });
}
