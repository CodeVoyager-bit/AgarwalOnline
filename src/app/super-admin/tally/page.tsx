import { redirect } from "next/navigation";
import { tallyUrl } from "@/lib/tally/host";

/** Tally used to be a page here; an old bookmark opens the portal, which checks who may come in. */
export default function OldTallyPage() {
  redirect(tallyUrl());
}
