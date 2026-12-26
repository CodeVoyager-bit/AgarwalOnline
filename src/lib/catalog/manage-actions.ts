"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "../auth/session";
import type { MutationState } from "../commerce/actions";
import {
  saveCategory,
  setProductAudience,
  setProductVisibility,
  setAlertLevel,
  setPackCost,
  setSchoolPrice,
  setTallyName,
  sortIntoCategories,
  updateProductMetadata,
  updateVariant,
} from "./manage";
import { formWithPaise } from "../display";
import { plainMessage } from "../form-errors";
import { log } from "../logger";

const SAVED = {
  category: "Saved.",
  sort: "",
  product: "Product details saved.",
  visibility: "",
  pack: "Pack saved.",
  audience: "",
  "school-price": "School price saved.",
  alert: "Alert level saved.",
  cost: "Purchase price saved.",
  "tally-name": "Name in Tally saved.",
};
/** After saving who sees a product, say plainly where it now shows. */
function audienceSaved(customers: boolean, schools: boolean) {
  if (customers && schools) return "Shoppers and schools can both see it.";
  return customers ? "Shoppers can see it; schools can’t." : "Schools only: shoppers can’t see it.";
}
export async function catalogManagementAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("catalog:write");
    // new pack sizes go through governanceAction (operation "variant"), like other price changes
    const operation = z
      .enum(["category", "sort", "product", "visibility", "pack", "audience", "school-price", "alert", "cost", "tally-name"])
      .parse(form.get("operation"));
    // only an owner prices for schools, sees purchase prices or keeps the Tally names; the services check again
    if (operation === "school-price" || operation === "cost" || operation === "tally-name") await requirePermission("settings:write");
    const raw = formWithPaise(form);
    if (operation === "sort") {
      const { moves } = await sortIntoCategories(user.id);
      revalidatePath("/admin/categories");
      revalidatePath("/", "layout");
      return { success: moves ? `Sorted: ${moves} ${moves === 1 ? "subcategory is" : "subcategories are"} now inside a category.` : "Everything was already sorted." };
    }
    // tick boxes send one value each, and `raw` keeps only the last of a repeated name
    if (operation === "category") {
      // a new subcategory names its category: one added loose would read as a category of its own
      if (form.get("kind") === "subcategory" && !form.getAll("parentIds").length) return { error: "Tick the category it sits in." };
      await saveCategory(user.id, { ...raw, parentIds: form.getAll("parentIds") });
    }
    else if (operation === "product")
      await updateProductMetadata(user.id, {
        ...raw,
        alsoOn: form.getAll("alsoOn"),
        featured: form.get("featured") === "on",
        bestseller: form.get("bestseller") === "on",
      });
    else if (operation === "visibility") await setProductVisibility(user.id, raw);
    else if (operation === "audience")
      await setProductAudience(user.id, {
        productId: raw.productId,
        showToCustomers: form.get("showToCustomers") === "on",
        showToSchools: form.get("showToSchools") === "on",
      });
    else if (operation === "school-price") await setSchoolPrice(user.id, raw);
    else if (operation === "alert") await setAlertLevel(user.id, raw);
    else if (operation === "cost") await setPackCost(user.id, raw);
    else if (operation === "tally-name") await setTallyName(user.id, raw);
    else await updateVariant(user.id, { ...raw, active: form.get("active") === "on" });
    revalidatePath("/admin/products", "layout");
    revalidatePath("/admin/categories");
    revalidatePath("/admin/inventory");
    revalidatePath("/", "layout");
    return {
      success:
        operation === "visibility"
          ? form.get("visible") === "show"
            ? "The product is in the shop again."
            : "The product is hidden from the shop. You can show it again any time."
          : operation === "audience"
            ? audienceSaved(form.get("showToCustomers") === "on", form.get("showToSchools") === "on")
            : SAVED[operation],
    };
  } catch (error) {
    if (error instanceof z.ZodError) return { error: plainMessage(error) };
    const message = error instanceof Error ? error.message : "";
    if (/^(A category|Parent|Category|Product|Pack not found|Price|Tick|That provider|The provider)/.test(message)) return { error: message };
    if (message === "FORBIDDEN")
      return { error: form.get("operation") === "alert" ? "Your account can’t change stock alerts." : "Only an owner can set school prices, purchase prices or Tally names." };
    if (/duplicate key/i.test(message))
      return { error: "That web address or SKU is already in use. Pick another one." };
    log("error", "catalog.unexpected-error", { error });
    return { error: "Unable to save the catalog change." };
  }
}
