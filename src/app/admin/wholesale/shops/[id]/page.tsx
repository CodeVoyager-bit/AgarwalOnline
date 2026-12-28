import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { MoneyInput } from "@/components/money-input";
import { PageHeading } from "@/components/page-heading";
import { StatTiles } from "@/components/stat-tiles";
import { StatusPill } from "@/components/status-pill";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { KhataLines } from "@/components/wholesale/khata";
import { Crumbs, TestMark } from "@/components/wholesale/parts";
import { PaymentForm } from "@/components/wholesale/payment-form";
import { ShopForm } from "@/components/wholesale/shop-form";
import { formatIst, formatPrice } from "@/lib/display";
import { User } from "@/lib/db/models";
import { addEntryAction, addPersonAction, decideShopAction, makeInviteAction, removePersonAction, saveShopRateAction, saveTermsAction } from "@/lib/wholesale/actions";
import { billsOfShop } from "@/lib/wholesale/bills";
import { inviteList } from "@/lib/wholesale/invites";
import { itemList } from "@/lib/wholesale/items";
import { khataOf } from "@/lib/wholesale/khata-service";
import { requireWholesale } from "@/lib/wholesale/page";
import { peopleOf, ratesOf, shopById } from "@/lib/wholesale/shops";
import { SHOP_STATE_LABELS, shopKindLabel } from "@/lib/wholesale/words";

export const metadata = { title: "Wholesale shop", robots: { index: false } };

const DAY = { day: "numeric", month: "short", year: "numeric" } as const;

export default async function WholesaleShopPage({ params }: { params: Promise<{ id: string }> }) {
  // whoever bills may see a khata and take a payment; the rest of the page is for managers and owners
  const { owner, manager } = await requireWholesale();
  const { id } = await params;
  const shop = await shopById(id);
  if (!shop) notFound();
  const [{ entries, state }, bills, people, rates, items, invites, asking] = await Promise.all([
    khataOf(id),
    billsOfShop(id),
    manager ? peopleOf(shop) : [],
    manager ? ratesOf(id) : ({} as Record<string, number>),
    manager ? itemList() : [],
    owner ? inviteList(id) : [],
    owner && shop.asking ? User.findById(shop.asking).select("name phone").lean<{ name: string; phone?: string }>() : null,
  ]);
  const numbers = Object.fromEntries(bills.map((bill) => [bill.id, bill.number]));
  const names = new Map(items.map((item) => [item.id, item]));
  const left = Math.max(0, shop.creditLimitPaise - Math.max(0, state.owedPaise));
  const opened = entries.some((entry) => entry.kind === "opening");
  const waiting = invites.filter((invite) => invite.state === "waiting");
  const reminder = `Namaste. ${formatPrice(state.owedPaise)} is to be paid to Agarwal Stores${state.latePaise ? `, and ${formatPrice(state.latePaise)} of it is late` : ""}. Thank you.`;
  return (
    <section className="page-container">
      <Crumbs trail={manager ? [["Shops & khata", "/admin/wholesale/shops"]] : [["New bill", "/admin/wholesale/bill"]]} here={shop.name} />
      <PageHeading
        eyebrow="Wholesale shop"
        title={shop.name}
        lead={
          <>
            {[shop.ownerName, shop.town, shopKindLabel(shop.kind)].filter(Boolean).join(" · ")}{" "}
            {shop.phones[0] && <a href={`tel:+91${shop.phones[0]}`}>{shop.phones[0]}</a>} <StatusPill value={shop.status}>{SHOP_STATE_LABELS[shop.status]}</StatusPill> <TestMark test={shop.test} />
          </>
        }
        aside={
          shop.status === "approved" || shop.status === "paused" ? (
            <Link className="primary-button" href={`/admin/wholesale/bill?shop=${id}`}>
              New bill
            </Link>
          ) : null
        }
      />

      {owner && shop.status === "pending" && (
        <section className="panel wa-ask" aria-labelledby="decide-title">
          <h2 id="decide-title">Does {shop.name} get wholesale rates?</h2>
          <dl className="ws-facts">
            <div>
              <dt>Address</dt>
              <dd>{[shop.address, shop.town, shop.pin].filter(Boolean).join(", ") || "Not given"}</dd>
            </div>
            <div>
              <dt>GSTIN</dt>
              <dd>{shop.gstin ?? "Not given"}</dd>
            </div>
          </dl>
          {shop.photoId && (
            <a className="ws-shop-photo" href={`/api/evidence/${shop.photoId}`} target="_blank">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private photo: only staff's own login opens it */}
              <img src={`/api/evidence/${shop.photoId}`} alt={`${shop.name} from outside`} />
            </a>
          )}
          <div className="ws-decide">
            <ActionForm action={decideShopAction} submit="Approve">
              <input type="hidden" name="shopId" value={id} />
              <input type="hidden" name="decision" value="approve" />
            </ActionForm>
            <ActionForm action={decideShopAction} submit="Decline" buttonClassName="secondary-button">
              <input type="hidden" name="shopId" value={id} />
              <input type="hidden" name="decision" value="decline" />
              <label>
                <span>
                  Reason <small>the shop sees it and can correct it</small>
                </span>
                <input name="reason" required minLength={3} maxLength={300} />
              </label>
            </ActionForm>
          </div>
        </section>
      )}
      {asking && (
        <section className="panel wa-ask" aria-labelledby="asking-title">
          <h2 id="asking-title">{asking.name} asks to buy for this shop</h2>
          <p>
            Their number, {asking.phone}, is this shop’s own and was checked with a code. If you say yes they see this khata and its rates on their phone.
          </p>
          <ActionForm action={addPersonAction} submit="Yes, let them in">
            <input type="hidden" name="shopId" value={id} />
            <input type="hidden" name="phone" value={asking.phone} />
          </ActionForm>
        </section>
      )}
      {shop.reason && (shop.status === "paused" || shop.status === "declined") && <p className="notice">{SHOP_STATE_LABELS[shop.status]}: {shop.reason}</p>}

      <StatTiles
        variant="cards"
        items={[
          { label: state.owedPaise < 0 ? "In advance" : "Owes now", value: formatPrice(Math.abs(state.owedPaise)) },
          { label: "Late", value: <span className={state.latePaise ? "wa-late" : undefined}>{formatPrice(state.latePaise)}</span> },
          { label: "Pay by", value: state.nextDue ? formatIst(state.nextDue, DAY) : "–" },
          { label: "Udhaar left", value: shop.creditLimitPaise ? formatPrice(left) : "None given" },
        ]}
      />

      <div className="wa-two">
        <section className="panel" aria-labelledby="khata-title" id="khata">
          <h2 id="khata-title">Khata</h2>
          {entries.length ? <KhataLines entries={entries} numbers={numbers} billHref="/admin/wholesale/bills" staff /> : <p className="muted">Nothing yet. It starts with the first bill, or with an old balance.</p>}
        </section>
        <div className="wa-side">
          <section className="panel" aria-labelledby="pay-title" id="payment">
            <h2 id="pay-title">Take a payment</h2>
            <PaymentForm shopId={id} owedPaise={state.owedPaise} />
            {state.owedPaise > 0 && shop.phones[0] && (
              <WhatsAppButton to={shop.phones[0]} text={reminder} className="secondary-button">
                Remind on WhatsApp
              </WhatsAppButton>
            )}
          </section>
          {owner && (
            <section className="panel" aria-labelledby="terms-title" id="terms">
              <h2 id="terms-title">Udhaar and discount</h2>
              <ActionForm action={saveTermsAction} submit="Save">
                <input type="hidden" name="shopId" value={id} />
                <div className="wa-row">
                  <label>
                    <span>
                      Limit <small>0 for none</small>
                    </span>
                    <MoneyInput name="creditLimitRupees" defaultValue={shop.creditLimitPaise / 100} />
                  </label>
                  <label>
                    Days to pay
                    <input name="creditDays" defaultValue={shop.creditDays} inputMode="numeric" pattern="[0-9]*" required />
                  </label>
                </div>
                <label>
                  <span>
                    Off every normal rate, % <small>not on items with their own rate</small>
                  </span>
                  <input name="discountPercent" defaultValue={shop.discountPercent} inputMode="decimal" pattern="[0-9]*\.?[0-9]*" required />
                </label>
                <label className="checkbox-label">
                  <input type="checkbox" name="allowNext" defaultChecked={shop.allowNext} />
                  <span>
                    Allow the next udhaar bill even if it is late or over the limit <small>used up by that bill</small>
                  </span>
                </label>
              </ActionForm>
              <details className="wa-more">
                <summary>Old balance or a correction</summary>
                <ActionForm action={addEntryAction} submit="Save entry" confirmMessage="It goes into the khata for good. A mistake is put right with another entry.">
                  <input type="hidden" name="shopId" value={id} />
                  <input type="hidden" name="requestId" value={randomUUID()} />
                  <label>
                    What it is
                    <select name="kind" defaultValue={opened ? "less" : "opening"}>
                      {!opened && <option value="opening">Old balance from your book</option>}
                      <option value="less">Take off what they owe</option>
                      <option value="more">Add to what they owe</option>
                    </select>
                  </label>
                  <label>
                    Amount
                    <MoneyInput name="amountRupees" />
                  </label>
                  <label>
                    Why
                    <input name="note" maxLength={200} autoComplete="off" />
                  </label>
                </ActionForm>
              </details>
            </section>
          )}
        </div>
      </div>

      {manager && (
        <section className="panel" aria-labelledby="rates-title" id="rates">
          <h2 id="rates-title">Its own rates</h2>
          {Object.keys(rates).length ? (
            <ul className="wa-lines">
              {Object.entries(rates).map(([itemId, ratePaise]) => (
                <li key={itemId}>
                  <span>
                    {names.get(itemId)?.name ?? "An item"}
                    {owner && names.get(itemId)?.slabs[0] && <small>normal {formatPrice(names.get(itemId)!.slabs[0].pricePaise)}</small>}
                  </span>
                  <strong>{formatPrice(ratePaise)}</strong>
                  {owner && (
                    <ActionForm action={saveShopRateAction} submit="Remove" buttonClassName="text-button" className="wa-inline">
                      <input type="hidden" name="shopId" value={id} />
                      <input type="hidden" name="itemId" value={itemId} />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">None. It gets the normal rates{shop.discountPercent ? ` less ${shop.discountPercent}%` : ""}.</p>
          )}
          {owner && items.length > 0 && (
            <details className="wa-more">
              <summary>Give it a rate for an item</summary>
              <ActionForm action={saveShopRateAction} submit="Save rate">
                <input type="hidden" name="shopId" value={id} />
                <label>
                  Item
                  <select name="itemId" required defaultValue="">
                    <option value="" disabled>
                      Choose an item
                    </option>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                        {item.unitNote ? ` ${item.unitNote}` : ""}
                        {item.slabs[0] ? ` (normal ${formatPrice(item.slabs[0].pricePaise)})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Rate for one, with GST
                  <MoneyInput name="rateRupees" />
                </label>
              </ActionForm>
            </details>
          )}
        </section>
      )}

      {manager && (
        <section className="panel" aria-labelledby="people-title" id="people">
          <h2 id="people-title">Who orders from their phone</h2>
          {people.length ? (
            <ul className="wa-lines">
              {people.map((person) => (
                <li key={person.id}>
                  <span>
                    {person.name}
                    <small>{person.phone ? `${person.phone}${person.confirmed ? "" : ", not checked yet"}` : "No number yet: they are asked for it when they open the site"}</small>
                  </span>
                  {owner && (
                    <ActionForm action={removePersonAction} submit="Remove" buttonClassName="text-button" className="wa-inline" confirmMessage={`${person.name} stops seeing this shop’s rates and khata at once. Their Agarwal Online account stays.`}>
                      <input type="hidden" name="shopId" value={id} />
                      <input type="hidden" name="userId" value={person.id} />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nobody yet. You can still bill it here.</p>
          )}
          {waiting.map((invite) => (
            <p key={invite.id}>
              Invited {invite.phone}. <Link href={`/admin/wholesale/shops/invite?made=${invite.id}`}>Send the link again</Link>
            </p>
          ))}
          {owner && (
            <div className="wa-two">
              <ActionForm action={makeInviteAction} submit="Invite">
                <input type="hidden" name="shopId" value={id} />
                <label>
                  <span>
                    Invite a mobile number <small>only that number can register</small>
                  </span>
                  <input name="phone" defaultValue={people.length || waiting.length ? "" : shop.phones[0]} inputMode="tel" required autoComplete="off" />
                </label>
              </ActionForm>
              <ActionForm action={addPersonAction} submit="Make them a wholesaler" buttonClassName="secondary-button">
                <input type="hidden" name="shopId" value={id} />
                <label>
                  <span>
                    Or their Agarwal Online number <small>if they have an account</small>
                  </span>
                  <input name="phone" inputMode="tel" required autoComplete="off" />
                </label>
              </ActionForm>
            </div>
          )}
        </section>
      )}

      {manager && (
        <details className="wa-more wa-details" id="details">
          <summary>Shop’s details</summary>
          <ShopForm shop={shop} owner={owner} />
        </details>
      )}
      {owner && shop.status === "approved" && (
        <details className="wa-more">
          <summary>Pause this shop</summary>
          <ActionForm action={decideShopAction} submit="Pause" buttonClassName="secondary-button">
            <input type="hidden" name="shopId" value={id} />
            <input type="hidden" name="decision" value="pause" />
            <label>
              <span>
                Reason <small>the shop sees it</small>
              </span>
              <input name="reason" required minLength={3} maxLength={300} />
            </label>
            <p className="muted">It can’t order or take udhaar until you open it again. It can still pay, and buy at the counter in full.</p>
          </ActionForm>
        </details>
      )}
      {owner && (shop.status === "paused" || shop.status === "declined") && (
        <ActionForm action={decideShopAction} submit={shop.status === "paused" ? "Open it again" : "Approve after all"} className="wa-inline">
          <input type="hidden" name="shopId" value={id} />
          <input type="hidden" name="decision" value={shop.status === "paused" ? "resume" : "approve"} />
        </ActionForm>
      )}
    </section>
  );
}
