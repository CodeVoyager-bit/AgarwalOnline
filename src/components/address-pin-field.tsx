import { Truck } from "lucide-react";

/** A switched-on delivery area and the PIN codes customers can pick for it. */
export type PinArea = { id: string; name: string; pincodes: string[] };

/** Every PIN code a customer can pick, in order. Each belongs to one area (the owner's and admins' list). */
export function servedPins(areas: PinArea[]) {
  return areas
    .flatMap((area) => area.pincodes.map((pin) => ({ pin, area: area.name })))
    .sort((a, b) => a.pin.localeCompare(b.pin));
}

/**
 * "Delivering in Nagothane", at the top of an address form, instead of asking for a service area: the
 * area follows from the PIN code the customer picks (addressAction).
 */
export function DeliveringNote({ areas }: { areas: PinArea[] }) {
  const names = areas.filter((area) => area.pincodes.length).map((area) => area.name);
  if (!names.length) return null;
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return (
    <p className="delivering-note">
      <Truck size={16} aria-hidden="true" />
      Delivering in {list}
    </p>
  );
}

/**
 * The PIN code as a dropdown of the PIN codes we deliver to (added on /admin/pin-codes). A saved
 * address whose PIN came off the list starts on "Choose your PIN code", with a line saying why.
 */
export function PinSelect({ areas, defaultPin }: { areas: PinArea[]; defaultPin?: string }) {
  const pins = servedPins(areas);
  // the area's name beside each PIN only when the list spans more than one area
  const several = new Set(pins.map((option) => option.area)).size > 1;
  const listed = Boolean(defaultPin && pins.some((option) => option.pin === defaultPin));
  return (
    <>
      <label>
        PIN code
        <select name="pin" defaultValue={listed ? defaultPin : ""} autoComplete="postal-code" required>
          <option value="" disabled>
            Choose your PIN code
          </option>
          {pins.map(({ pin, area }) => (
            <option key={pin} value={pin}>
              {several ? `${pin} · ${area}` : pin}
            </option>
          ))}
        </select>
      </label>
      {defaultPin && !listed && (
        <small className="muted pin-gone">We don’t deliver to {defaultPin} any more. Pick one from the list.</small>
      )}
    </>
  );
}
