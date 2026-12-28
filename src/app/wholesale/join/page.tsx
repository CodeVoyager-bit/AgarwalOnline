import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PhotoInput } from "@/components/photo-input";
import { Register } from "@/components/wholesale/register";
import { isAsking } from "@/lib/wholesale/invites";
import { askForShopAction } from "@/lib/wholesale/shop-actions";
import { wholesalePage } from "@/lib/wholesale/viewer";
import { SHOP_KINDS } from "@/lib/wholesale/words";

export const metadata: Metadata = { title: "Ask for an account" };

export default async function WholesaleJoin() {
  const { user, shop, staff, open, confirmed } = await wholesalePage("/join");
  if (!open || staff || (shop && shop.status !== "declined")) redirect("/");
  if (user && (await isAsking(user.id))) redirect("/");
  if (!user || !confirmed)
    return (
      <section className="page-container ws-join">
        <h1>Ask for a wholesale account</h1>
        <p>For shops, schools and offices that buy to sell or in bulk. First your mobile number, then a few words about your shop.</p>
        <Register submit="Go on" mock={process.env.MOCK_OTP === "true"} />
        {!user && (
          <p>
            Already have an Agarwal Online account? <Link href="/login?then=/join">Sign in first</Link>
          </p>
        )}
      </section>
    );
  return (
    <section className="page-container ws-join">
      <h1>{shop ? "Correct the details" : "Tell us about your shop"}</h1>
      {shop?.reason && <p className="notice">{shop.reason}</p>}
      <p>We look at it and answer on your phone. Your rates show once we approve it.</p>
      <ActionForm action={askForShopAction} submit={shop ? "Send again" : "Ask for an account"}>
        <label>
          Shop’s name
          <input name="name" defaultValue={shop?.name} autoComplete="organization" minLength={2} maxLength={80} required />
        </label>
        <label>
          What kind of shop
          <select name="kind" defaultValue={shop?.kind ?? ""}>
            <option value="">Choose</option>
            {SHOP_KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Your name
          <input name="ownerName" defaultValue={shop?.ownerName ?? user.name} autoComplete="name" minLength={2} maxLength={80} required />
        </label>
        <label>
          Shop’s address
          <textarea name="address" defaultValue={shop?.address} autoComplete="street-address" rows={2} minLength={5} maxLength={300} required />
        </label>
        <label>
          Town or village
          <input name="town" defaultValue={shop?.town} autoComplete="address-level2" minLength={2} maxLength={60} required />
        </label>
        <fieldset className="ws-proof">
          <legend>One of these two</legend>
          <label>
            GSTIN
            <input name="gstin" defaultValue={shop?.gstin} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={15} placeholder="15 letters and numbers" />
          </label>
          <label>
            Or a photo of your shop from outside
            <PhotoInput name="photoFile" required={false} />
          </label>
          {shop?.photoId && <small className="muted">We still have the photo you sent.</small>}
        </fieldset>
      </ActionForm>
    </section>
  );
}
