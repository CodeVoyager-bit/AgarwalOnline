import { currentUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { isAllowedOrigin } from "@/lib/auth/origin";
import { basketFor } from "@/lib/commerce/service";
import { guestBasket } from "@/lib/commerce/guest-cart";
import { quickAddAction } from "@/lib/commerce/actions";

export const dynamic = "force-dynamic";

/**
 * The basket for the app's saved screen (public/shell.html), which is plain HTML and can't call a
 * server action: GET gives each pack's quantity, POST {variantId, quantity} sets one, the same
 * way the shop's own Add button does (quickAddAction), for a signed-in shopper or a guest.
 */
export async function GET() {
  const user = await currentUser();
  const { lines } = user ? await basketFor(user.id) : await guestBasket();
  return Response.json(
    { quantities: Object.fromEntries(lines.map((line) => [String(line.variantId), line.quantity])) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  if (!isAllowedOrigin(request.headers.get("origin"), getEnv().APP_ORIGIN))
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { variantId?: unknown; quantity?: unknown };
  const form = new FormData();
  form.set("variantId", String(body.variantId ?? ""));
  form.set("quantity", String(body.quantity ?? ""));
  const result = await quickAddAction({}, form);
  return Response.json(result, { status: result.error ? 400 : 200 });
}
