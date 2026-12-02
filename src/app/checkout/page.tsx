import { paymentsEnabled } from "@/lib/payments/provider";
import { PageHeading } from "@/components/page-heading";
import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { randomUUID } from "node:crypto";
import { currentUser, requirePage } from "@/lib/auth/session";
import { currentLocale } from "@/lib/i18n";
import { SignInGate } from "@/components/sign-in-prompt";
import { AddressPopup } from "@/components/address-popup";
import { basketFor, deliveryRules } from "@/lib/commerce/service";
import { deliveryPromise } from "@/lib/commerce/delivery";
import { Address } from "@/lib/commerce/models";
import { ServiceArea, User } from "@/lib/db/models";
import { CheckoutForm } from "@/components/checkout-form";
import { cookies } from "next/headers";
import { codeProblem, quoteCart, shopOffers } from "@/lib/promotions/service";
import { CouponPicker } from "@/components/coupon-picker";
import { familyPeople } from "@/lib/family/service";
export const metadata = { title: "Checkout", robots: { index: false } };
export default async function Checkout({ searchParams }: { searchParams: Promise<{ for?: string; kit?: string }> }) {
  // no account yet: offer sign-in or sign-up in a popup, and come back here afterwards
  if (!(await currentUser()))
    return (
      <section className="page-container">
        <PageHeading eyebrow="Almost there" title="Checkout" />
        <SignInGate mr={(await currentLocale()) === "mr"} />
      </section>
    );
  const user = await requirePage("order:own");
  const profile = await User.findById(user.id).select("preferredPaymentMethod");
  const { lines: cart, unavailable } = await basketFor(user.id);
  // the order would be refused over these, so send the customer to fix them first
  const needsAttention = [
    ...unavailable.map((line) => `${line.name} is no longer sold.`),
    ...cart
      .filter((line) => line.quantity > line.available)
      .map((line) =>
        line.available
          ? `Only ${line.available} of ${line.name} left.`
          : `${line.name} is sold out.`,
      ),
  ];
  const addresses = await Address.find({ customerId: user.id });
  const areas = await ServiceArea.find({ enabled: true });
  const rules = await deliveryRules();
  // when it arrives, or nothing while the shop has no delivery day open
  let delivery: ReturnType<typeof deliveryPromise> | undefined;
  try {
    delivery = deliveryPromise(new Date(), rules);
  } catch {
    delivery = undefined;
  }
  const options = addresses.flatMap((a) => {
    const area = areas.find(
      (s) => String(s._id) === String(a.areaId) && s.pincodes.includes(a.pin),
    );
    return area
      ? [
          {
            id: String(a._id),
            areaId: String(a.areaId),
            label: `${a.name} — ${a.line}, ${a.pin}`,
            fee: area.feePaise,
            codLimit: area.codLimitPaise,
            codEnabled: area.codEnabled,
          },
        ]
      : [];
  });
  const defaultAddress = addresses.find((address) => address.isDefault) ?? addresses[0];
  const defaultOption = options.find((option) => option.id === String(defaultAddress?._id));
  const subtotal = cart.reduce((n, line) => n + line.pricePaise * line.quantity, 0);
  // in a family, the order is tagged with who it is for; "Buy kit" arrives with the child picked
  const people = await familyPeople(user.id);
  const { for: wanted, kit } = await searchParams;
  const defaultFor = people?.some((person) => person.id === wanted) ? wanted : user.id;
  // "Buy kit" with other things already in the basket: the order isn't marked as the child's
  const kitChild = people?.find((person) => person.id === kit)?.label.split(" · ")[0];
  const promotionCode = (await cookies()).get("ags_promotion")?.value;
  const quote = await quoteCart(cart, {
    code: promotionCode,
    customerId: user.id,
    deliveryPaise:
      subtotal >= rules.freeThresholdPaise ? 0 : (defaultOption?.fee ?? 0),
  });
  // the same coupons as the basket, folded into one line in the order summary
  const offers = await shopOffers(subtotal, { customerId: user.id, appliedId: quote.appliedPromotion?.id });
  const codeIssue =
    promotionCode && quote.rejectedCodeReason
      ? ((await codeProblem(promotionCode, subtotal, user.id)) ?? quote.rejectedCodeReason)
      : undefined;
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Almost there"
        title="Checkout"
        aside={
          <p className="muted secure-note">
            <LockKeyhole size={16} aria-hidden="true" /> Secure checkout
          </p>
        }
      />
      {needsAttention.length > 0 ? (
        <div className="panel empty-state">
          <h2>Some items in your basket need a change</h2>
          <ul className="attention-list">
            {needsAttention.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          {/* back to the basket for the same person, so checkout still knows who it's for */}
          <Link href={defaultFor !== user.id ? `/cart?for=${defaultFor}` : "/cart"} className="primary-button">
            Review basket
          </Link>
        </div>
      ) : !cart.length ? (
        <div className="panel empty-state">
          <h2>Your basket is empty.</h2>
          <p>Add a few items before checking out.</p>
          <Link href="/catalog" className="primary-button">
            Continue shopping
          </Link>
        </div>
      ) : !options.length ? (
        <AddressPopup
          areas={areas.map((area) => ({
            id: String(area._id),
            name: area.name,
            pincodes: [...area.pincodes],
          }))}
          phone={user.phone}
          hasAddresses={addresses.length > 0}
          // a first address used to come back to plain /checkout: "Who is it for?" fell back to "Me"
          forId={defaultFor !== user.id ? defaultFor : undefined}
        />
      ) : (
        <>
          {kitChild && (
            <p className="notice">
              Your basket has other things besides {kitChild}’s kit, so this order isn’t marked as {kitChild}’s. Pick who it’s
              for below: it counts for one person.
            </p>
          )}
          <CheckoutForm
            onlineEnabled={paymentsEnabled()}
            addresses={options}
            delivery={delivery}
            cutoffHour={rules.cutoffHour}
            subtotal={subtotal}
            promotionDiscount={quote.promotionDiscountPaise}
            promotionName={quote.appliedPromotion?.name}
            coupons={
              <CouponPicker
                compact
                offers={offers}
                applied={
                  quote.appliedPromotion
                    ? { ...quote.appliedPromotion, savePaise: quote.promotionDiscountPaise }
                    : undefined
                }
                typedCode={promotionCode}
                codeIssue={codeIssue}
              />
            }
            defaultAddressId={defaultOption?.id}
            defaultMethod={profile?.preferredPaymentMethod ?? "cod"}
            threshold={rules.freeThresholdPaise}
            idempotencyKey={randomUUID()}
            people={people}
            defaultFor={defaultFor}
          />
        </>
      )}
    </section>
  );
}
