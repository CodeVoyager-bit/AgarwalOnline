import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Clock3, PauseCircle, XCircle } from "lucide-react";
import { AgainButton } from "@/components/wholesale/my-list";
import { Register } from "@/components/wholesale/register";
import { ShopItemRow } from "@/components/wholesale/shop-items";
import { formatIst, formatPrice } from "@/lib/display";
import { taxProfile } from "@/lib/tax/profile";
import { inviteForPhone, isAsking } from "@/lib/wholesale/invites";
import { khataOf } from "@/lib/wholesale/khata-service";
import { orderList, orderTotal } from "@/lib/wholesale/orders";
import { shopItems } from "@/lib/wholesale/shop-items";
import type { Shop } from "@/lib/wholesale/shops";
import { wholesalePage } from "@/lib/wholesale/viewer";
import { ORDER_WORDS } from "@/lib/wholesale/words";

export const metadata: Metadata = { alternates: { canonical: "/" } };
const DAY = { day: "numeric", month: "short" } as const;

/** What the shop owes, first thing it sees: the reason many open the site. */
async function KhataCard({ shop }: { shop: Shop }) {
  const { state, entries } = await khataOf(shop.id);
  if (!entries.length && !shop.creditLimitPaise) return null;
  return (
    <Link href="/khata" className={`ws-khata-card${state.latePaise ? " is-late" : ""}`}>
      <span>
        <small>{state.owedPaise > 0 ? "To pay in your khata" : "Your khata"}</small>
        <strong>{state.owedPaise > 0 ? formatPrice(state.owedPaise) : state.owedPaise < 0 ? `${formatPrice(-state.owedPaise)} in advance` : "Clear"}</strong>
      </span>
      <span className="ws-khata-side">
        {state.latePaise > 0 ? <b>{formatPrice(state.latePaise)} is late</b> : state.nextDue && <span>Pay by {formatIst(state.nextDue, DAY)}</span>}
        {shop.creditLimitPaise > 0 && <span>{formatPrice(Math.max(0, shop.creditLimitPaise - state.owedPaise))} udhaar left</span>}
      </span>
      <ArrowRight size={18} aria-hidden="true" />
    </Link>
  );
}

function Status({ icon, title, body, phone, children }: { icon: "wait" | "no" | "pause"; title: string; body?: string; phone?: string; children?: React.ReactNode }) {
  const Icon = { wait: Clock3, no: XCircle, pause: PauseCircle }[icon];
  return (
    <section className="ws-status">
      <Icon size={26} aria-hidden="true" />
      <div>
        <h1>{title}</h1>
        {body && <p>{body}</p>}
        <p className="ws-status-actions">
          {children}
          {phone && (
            <a className="secondary-button" href={`tel:+91${phone}`}>
              Call us
            </a>
          )}
        </p>
      </div>
    </section>
  );
}

export default async function WholesaleHome() {
  const viewer = await wholesalePage("/");
  const { user, shop, buys, staff, letIn, confirmed } = viewer;
  const phone = viewer.phone || (await taxProfile()).phone;
  let body: React.ReactNode;
  if (buys && shop) body = <ShopHome shop={shop} viewer={viewer} />;
  else if (staff)
    body = (
      <section className="ws-hero">
        <h1>Agarwal Wholesale</h1>
        <p>This is where shops order. You work here, so you see the items and the normal rates, but no basket or khata.</p>
        <p className="ws-hero-actions">
          <Link className="primary-button" href="/items">
            See items
          </Link>
        </p>
      </section>
    );
  else if (!letIn)
    body = (
      <Status icon="wait" title="We are opening soon" body="Shops will be able to order wholesale from Agarwal here. If you have an invitation, keep the link: it will work once we open." phone={phone} />
    );
  else if (shop?.status === "pending") body = <Status icon="wait" title={`We’re checking ${shop.name}`} body="You’ll see your rates here as soon as we approve it. We’ll tell you." phone={phone} />;
  else if (shop?.status === "paused") body = <Status icon="pause" title="Your wholesale account is paused" body={shop.reason} phone={phone} />;
  else if (shop?.status === "declined")
    body = (
      <Status icon="no" title="We couldn’t approve your shop yet" body={shop.reason} phone={phone}>
        <Link className="primary-button" href="/join">
          Correct the details
        </Link>
      </Status>
    );
  else if (shop && !confirmed)
    body = (
      <section className="ws-join">
        <h1>One last step for {shop.name}</h1>
        <p>Confirm your mobile number to see your rates and your khata.</p>
        <Register submit="Start" mock={process.env.MOCK_OTP === "true"} />
      </section>
    );
  else {
    const [asking, invitation] = user ? await Promise.all([isAsking(user.id), confirmed ? inviteForPhone(user.phone) : null]) : [false, null];
    body = asking ? (
      <Status icon="wait" title="We’re checking your request" body="We already know this shop, so the owner will confirm that you buy for it. We’ll tell you." phone={phone} />
    ) : (
      <section className="ws-hero">
        <h1>Stock your shop from Agarwal</h1>
        <p>Your own wholesale rates, your khata and your bills on your phone. Send us your list and we tell you what we have.</p>
        <p className="ws-hero-actions">
          <Link className="primary-button" href={invitation ? `/invite/${invitation}` : "/join"}>
            {invitation ? "Use your invitation" : "Ask for an account"}
          </Link>
          {!user && (
            <Link className="secondary-button" href="/login">
              Sign in
            </Link>
          )}
        </p>
      </section>
    );
  }
  return <div className="page-container ws-home">{body}</div>;
}

async function ShopHome({ shop, viewer }: { shop: Shop; viewer: Awaited<ReturnType<typeof wholesalePage>> }) {
  const [orders, items] = await Promise.all([orderList({ shopId: shop.id, limit: 20 }), shopItems(viewer)]);
  const byId = new Map(items.map((item) => [item.id, item]));
  const toCheck = orders.filter((order) => order.status === "answered");
  const [last] = orders.filter((order) => order.status !== "answered");
  const again = Object.fromEntries((last?.lines ?? []).flatMap((line) => (line.itemId && byId.get(line.itemId)?.available ? [[line.itemId, line.quantity]] : [])));
  // a record's id begins with when it was made
  const newest = items.length > 12 ? items.filter((item) => item.available).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 6) : [];
  return (
    <>
      <h1 className="ws-hello">{shop.name}</h1>
      {toCheck.map((order) => (
        <Link key={order.id} href={`/orders/${order.id}`} className="ws-khata-card is-asking">
          <span>
            <small>Order {order.number}</small>
            <strong>Please check and say OK</strong>
          </span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      ))}
      <KhataCard shop={shop} />
      {last && (
        <section className="ws-last" aria-labelledby="last-title">
          <div>
            <h2 id="last-title">Your last order</h2>
            <p>
              <Link href={`/orders/${last.id}`}>{last.number}</Link> · {formatIst(last.createdAt, DAY)}
              {orderTotal(last) > 0 && ` · ${formatPrice(orderTotal(last))}`}
              <br />
              <span className="muted">{ORDER_WORDS[last.status].shop}</span>
            </p>
          </div>
          {Object.keys(again).length > 0 && <AgainButton lines={again} />}
        </section>
      )}
      <p className="ws-hero-actions">
        <Link className="primary-button" href="/items">
          {items.length ? `Order from ${items.length} ${items.length === 1 ? "item" : "items"}` : "See items"}
        </Link>
        <Link className="secondary-button" href="/order">
          Write or photograph a list
        </Link>
      </p>
      {newest.length > 0 && (
        <section aria-labelledby="new-title">
          <h2 id="new-title">New in our list</h2>
          <ul className="ws-items">
            {newest.map((item) => (
              <ShopItemRow key={item.id} item={item} canOrder />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
