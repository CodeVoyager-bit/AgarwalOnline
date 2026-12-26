import Link from "next/link";
import mongoose from "mongoose";
import {
  BellRing,
  Code2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Hash,
  MapPin,
  Package,
  Palette,
  Plus,
  QrCode,
  ReceiptText,
  School,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  TriangleAlert,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { requirePage } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { Product, ServiceArea, SearchSynonym } from "@/lib/db/models";
import { SystemSetting } from "@/lib/commerce/models";
import { deliveryRules } from "@/lib/commerce/service";
import { istDate } from "@/lib/commerce/delivery";
import { WEEKDAYS } from "@/lib/commerce/slots";
import { paymentsEnabled } from "@/lib/payments/provider";
import { formatPrice } from "@/lib/display";
import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { StatusPill } from "@/components/status-pill";
import { RecordHistory } from "@/components/record-history";
import {
  serviceAreaAction,
  rulesAction,
  synonymAction,
  stockThresholdAction,
  stockReportAction,
  taxDetailsAction,
} from "@/lib/admin/actions";
import { hourLabel, reportSettings } from "@/lib/inventory/low-stock";
import { MoneyInput } from "@/components/money-input";
import { taxProfile } from "@/lib/tax/profile";
import { settingsHub } from "@/lib/admin/settings-summary";
import { SettingsShell } from "./_settings/settings-shell";
import { CUSTOMIZE_TITLES, CustomizeSections, billStyleName } from "./_settings/customize-sections";
import { GST_RATES, GST_STATES } from "@/lib/tax/gst";
import { tallySettings } from "@/lib/tally/settings";
import { tallySettingsAction } from "@/lib/tally/actions";
import { PhoneInput } from "@/components/phone-input";
import { SECTION_KEYS, shopSettings, type SectionKey } from "@/lib/settings/shop";
import { themeOf } from "@/lib/settings/themes";
export const metadata = { title: "Settings", robots: { index: false } };

type MenuRow = { id: string; title: string; Icon: LucideIcon; line?: string; warnings?: string[] };

/** The list of settings: what each is set to now, and anything that stops shoppers checking out. */
function SettingsMenu({ groups }: { groups: { title: string; rows: MenuRow[] }[] }) {
  return (
    <nav className="settings-menu" aria-label="Settings sections">
      {groups.map((group) => (
        <div key={group.title} className="settings-menu-group">
          <h2 className="settings-menu-label">{group.title}</h2>
          <ul>
            {group.rows.map(({ id, title, Icon, line, warnings = [] }) => (
              <li key={id}>
                <a href={`#${id}`}>
                  <Icon size={20} aria-hidden="true" />
                  <span className="settings-menu-text">
                    <strong>{title}</strong>
                    {line ? <small>{line}</small> : null}
                    {warnings.map((warning) => (
                      <small key={warning} className="settings-menu-warning">
                        <TriangleAlert size={13} aria-hidden="true" />
                        {warning}
                      </small>
                    ))}
                  </span>
                  <ChevronRight className="settings-menu-chevron" size={18} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export default async function StoreSettings({
  searchParams,
}: {
  searchParams: Promise<{ area?: string }>;
}) {
  const user = await requirePage("settings:write");
  // the developer credits are Tech's alone
  const tech = hasPermission(user.roles, "tech:write");
  const params = await searchParams;
  const today = istDate(new Date());
  const [areas, rules, synonyms, stockThreshold, business, report, starts, tally, topRate] = await Promise.all([
    ServiceArea.find({}).sort({ name: 1 }),
    deliveryRules(),
    SearchSynonym.find({}).limit(100),
    SystemSetting.findOne({ key: "large-stock-threshold" }).select("value"),
    taxProfile(),
    reportSettings(),
    // where a new area starts (Customize → Form defaults)
    shopSettings("defaults"),
    tallySettings(),
    Product.exists({ gstRatePercent: 40 }),
  ]);
  // 40% is for luxury goods: its ledgers are asked for only once something here is sold at it
  const tallyRates = GST_RATES.filter((rate) => rate !== 40 || topRate || tally?.sales40);
  // straight from the database: the shop cache could still hold what was there before a save
  const saved = Object.fromEntries(
    await Promise.all(SECTION_KEYS.map(async (key) => [key, await shopSettings(key, true)] as const)),
  ) as Record<SectionKey, Record<string, unknown>>;
  const live = areas.filter((area) => area.enabled);
  const editingArea =
    params.area === "new"
      ? "new"
      : params.area && mongoose.isValidObjectId(params.area)
        ? areas.find((area) => String(area._id) === params.area)
        : undefined;
  const hub = Object.fromEntries(
    settingsHub({
      rules,
      areas,
      business: {
        legalName: business.legalName,
        gstin: business.gstin,
        stateName: GST_STATES.find((state) => state.code === business.stateCode)?.name,
        grievanceName: business.grievanceName,
      },
      stockThreshold: Number(stockThreshold?.value ?? 100),
      stockReport: report.hour === null ? null : hourLabel(report.hour),
      synonymGroups: synonyms.length,
      services: {
        payments: paymentsEnabled(),
        photos: Boolean(process.env.CLOUDINARY_CLOUD_NAME),
        sms: Boolean(process.env.MINIMOTH_HOOK_URL),
      },
      today,
      weekdays: WEEKDAYS,
    }).map((card) => [card.id, card]),
  );
  const menu = [
    {
      title: "Delivery",
      rows: [
        {
          id: "delivery",
          title: "Delivery rules",
          Icon: Truck,
          line: hub["delivery-rules"].lines.slice(0, 2).join(" · "),
        },
        { id: "areas", title: "Service areas", Icon: MapPin, line: hub.areas.lines[0], warnings: hub.areas.warnings },
        {
          id: "payments",
          title: CUSTOMIZE_TITLES.payments,
          Icon: QrCode,
          line: saved.payments.upiAtDoor && saved.quotation.upiId ? `Cash or UPI to ${saved.quotation.upiId}` : "Cash only",
          warnings: saved.payments.upiAtDoor && !saved.quotation.upiId ? ["UPI is switched on, but there’s no UPI ID yet"] : undefined,
        },
      ],
    },
    {
      title: "The shop",
      rows: [
        {
          id: "storefront",
          title: CUSTOMIZE_TITLES.storefront,
          Icon: Palette,
          line: `${themeOf(String(saved.storefront.theme ?? "")).name.split(":")[0]} colours`,
        },
        { id: "messages", title: CUSTOMIZE_TITLES.messages, Icon: BellRing, line: "What customers are told as an order moves" },
      ],
    },
    {
      title: "Bills and papers",
      rows: [
        { id: "tax", title: "Business and tax", Icon: ReceiptText, line: hub.tax.lines.join(" · "), warnings: hub.tax.warnings },
        { id: "bill", title: CUSTOMIZE_TITLES.bill, Icon: FileText, line: `Style: ${billStyleName(saved.bill.style).replace(/, as now$/, "")}` },
        { id: "slip", title: CUSTOMIZE_TITLES.slip, Icon: Package, line: "What packers print" },
        { id: "quotation", title: CUSTOMIZE_TITLES.quotation, Icon: School, line: "How long they last, bank details" },
        { id: "numbers", title: CUSTOMIZE_TITLES.numbers, Icon: Hash, line: "The letters before each number" },
      ],
    },
    {
      title: "Staff",
      rows: [
        {
          id: "checks",
          title: "Checks and search",
          Icon: ShieldCheck,
          line: `Approval from ${Number(stockThreshold?.value ?? 100)} units · low-stock email ${report.hour === null ? "off" : hourLabel(report.hour)}`,
        },
        { id: "defaults", title: CUSTOMIZE_TITLES.defaults, Icon: SlidersHorizontal, line: "What new packs, areas and offers start with, and pay per delivery" },
        { id: "queues", title: CUSTOMIZE_TITLES.queues, Icon: Timer, line: "When a job counts as late" },
      ],
    },
    ...(tech
      ? [
          {
            title: "Tech",
            rows: [{ id: "team", title: CUSTOMIZE_TITLES.team, Icon: Code2, line: `${saved.team.devName} · ${saved.team.devRole}` }],
          },
        ]
      : []),
  ];
  // an edit panel in the address opens its section
  const initial = params.area ? "areas" : undefined;
  return (
    <section className="page-container settings-page">
      <PageHeading
        eyebrow="Owner"
        title="Settings"
        lead="Delivery, the shop front, bills and the defaults staff start from. Each change applies as soon as it’s saved."
      />
      <SettingsShell initial={initial}>
        <SettingsMenu groups={menu} />
        <div className="settings-panes">
          <a className="settings-back" href="#settings">
            <ChevronLeft size={18} aria-hidden="true" />
            All settings
          </a>
      <section className="settings-section" aria-labelledby="delivery-heading" id="delivery" tabIndex={-1} data-settings-section data-default>
        <div className="settings-intro">
          <h2 id="delivery-heading">Delivery</h2>
          <p>
            When orders still go out the same day, when delivery is free and the days the store is closed.
            Shoppers don’t pick a time: orders are delivered as soon as possible.
          </p>
          <p className={live.length ? "muted" : "notice"}>
            {live.length
              ? `Delivering to ${live.map((area) => area.name).join(", ")}.`
              : "No area is switched on yet, so checkout cannot deliver anywhere."}
          </p>
        </div>
        <div className="settings-cards">
          <div className="panel" id="delivery-rules" tabIndex={-1}>
            <h2>Delivery rules</h2>
            <ActionForm action={rulesAction} submit="Save rules">
              <label>
                Same-day delivery for orders placed before
                <select name="cutoffHour" defaultValue={rules.cutoffHour}>
                  {Array.from({ length: 24 }, (_, hour) => (
                    <option key={hour} value={hour}>
                      {`${hour % 12 || 12}:00 ${hour < 12 ? "AM" : "PM"}`}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Free delivery from (₹)
                <MoneyInput name="freeThresholdRupees" defaultValue={rules.freeThresholdPaise / 100} />
              </label>
              <label>
                Closed dates <small>YYYY-MM-DD, separated by commas</small>
                <input name="blackoutDates" defaultValue={rules.blackoutDates.join(",")} />
              </label>
              <fieldset className="day-picker">
                <legend>Closed every week on</legend>
                {WEEKDAYS.map((day, index) => (
                  <label key={day} className="checkbox-label">
                    <input
                      type="checkbox"
                      name="holidays"
                      value={index}
                      defaultChecked={rules.holidays.includes(index)}
                    />
                    {day}
                  </label>
                ))}
              </fieldset>
            </ActionForm>
          </div>
        </div>
      </section>

      <section className="settings-section" aria-labelledby="areas-heading" id="areas" tabIndex={-1} data-settings-section>
        <div className="settings-intro">
          <h2 id="areas-heading">Service areas</h2>
          <p>
            The PIN codes you deliver to, what delivery costs there, and whether cash on delivery is
            allowed.
          </p>
          <p className="muted">Only switch on PIN codes the store has confirmed it can serve.</p>
          <Link href="/super-admin?area=new#area" className="primary-button">
            <Plus size={16} aria-hidden="true" /> Add delivery area
          </Link>
          {/* customers pick their PIN code from a list; admins keep that list too, on its own page */}
          <Link href="/admin/pin-codes" className="secondary-button">
            Add or remove PIN codes
          </Link>
        </div>
        <div className="settings-cards">
          {editingArea && (
            <div className="panel adjust-panel" id="area">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">{editingArea === "new" ? "New area" : "Edit area"}</span>
                  <h3>{editingArea === "new" ? "Add a delivery area" : editingArea.name}</h3>
                </div>
                <Link href="/super-admin#areas" className="text-button">
                  Close
                </Link>
              </div>
              <ActionForm
                action={serviceAreaAction}
                submit={editingArea === "new" ? "Add area" : "Save area"}
              >
                <input type="hidden" name="operation" value={editingArea === "new" ? "create" : "update"} />
                {editingArea !== "new" && (
                  <input name="areaId" type="hidden" value={String(editingArea._id)} />
                )}
                <label>
                  Area name
                  <input
                    name="name"
                    defaultValue={editingArea === "new" ? "" : editingArea.name}
                    placeholder="e.g. Nagothane"
                    minLength={2}
                    maxLength={60}
                    required
                  />
                </label>
                <label>
                  PIN codes, separated by commas
                  <input
                    name="pincodes"
                    defaultValue={editingArea === "new" ? "" : editingArea.pincodes.join(", ")}
                    placeholder="402106"
                    inputMode="numeric"
                    required
                  />
                </label>
                <label>
                  Delivery fee (₹)
                  <MoneyInput
                    name="feeRupees"
                    defaultValue={editingArea === "new" ? starts.areaFee / 100 : editingArea.feePaise / 100}
                  />
                </label>
                <label>
                  Largest cash-on-delivery order (₹)
                  <MoneyInput
                    name="codLimitRupees"
                    defaultValue={editingArea === "new" ? starts.areaCodLimit / 100 : editingArea.codLimitPaise / 100}
                  />
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    name="enabled"
                    defaultChecked={editingArea === "new" ? false : editingArea.enabled}
                  />
                  Deliver to this area
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    name="codEnabled"
                    defaultChecked={editingArea === "new" ? true : editingArea.codEnabled}
                  />
                  Accept cash on delivery
                </label>
              </ActionForm>
              {editingArea !== "new" && (
                <RecordHistory target={String(editingArea._id)} title="Changes to this area" />
              )}
            </div>
          )}
          <DataTable
            caption="Delivery areas with their PIN codes, fee and cash on delivery"
            rows={areas}
            rowKey={(area) => String(area._id)}
            columns={[
              {
                header: "Area",
                cell: (area) => (
                  <Link href={`/super-admin?area=${area._id}#area`}>
                    <strong>{area.name}</strong>
                  </Link>
                ),
              },
              {
                header: "Delivering",
                cell: (area) =>
                  area.enabled ? <StatusPill tone="ok">On</StatusPill> : <StatusPill tone="bad">Off</StatusPill>,
              },
              {
                header: "PIN codes",
                cell: (area) => (area.pincodes.length ? area.pincodes.join(", ") : "None yet"),
              },
              { header: "Delivery fee", numeric: true, cell: (area) => formatPrice(area.feePaise) },
              {
                header: "Cash on delivery",
                cell: (area) => (area.codEnabled ? `Up to ${formatPrice(area.codLimitPaise)}` : "Off"),
              },
            ]}
            empty={
              <EmptyState
                icon={MapPin}
                title="No delivery areas yet"
                body="Add the first area you deliver to, with its PIN codes."
                heading="h3"
                action={
                  <Link href="/super-admin?area=new#area" className="primary-button">
                    Add delivery area
                  </Link>
                }
              />
            }
          />
        </div>
      </section>

      <section className="settings-section" aria-labelledby="tax-heading" id="tax" tabIndex={-1} data-settings-section>
        <div className="settings-intro">
          <h2 id="tax-heading">Business and tax details</h2>
          <p>
            Printed at the top of every school quotation, with the GST worked out from your state. The name, address,
            phone, email and grievance officer are also shown to everyone on the{" "}
            <Link href="/p/contact-and-grievance">Contact &amp; Grievance</Link> page.
          </p>
          {!business.grievanceName && (
            <p className="notice">
              No grievance officer yet. Online shops must name one, so the Contact page says the details are being
              added.
            </p>
          )}
          {!business.gstin && (
            <p className="notice">
              No GSTIN yet. Quotations still go out, with a note that the GSTIN will be added.
            </p>
          )}
        </div>
        <div className="settings-cards">
          <div className="panel">
            <h2>On bills, quotations and the Contact page</h2>
            <ActionForm action={taxDetailsAction} submit="Save business details">
              <label>
                Business name on bills <small>Printed on bills, packing slips, quotations and the policy pages; as registered for GST once you are</small>
                <input name="legalName" defaultValue={business.legalName} maxLength={120} required />
              </label>
              <label>
                GSTIN <small>15 characters; leave blank until registered</small>
                <input
                  name="gstin"
                  defaultValue={business.gstin ?? ""}
                  maxLength={15}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label>
                Address
                <textarea name="address" defaultValue={business.address} maxLength={300} required />
              </label>
              <label>
                State <small>Decides CGST + SGST or IGST</small>
                <select name="stateCode" defaultValue={business.stateCode}>
                  {GST_STATES.map((state) => (
                    <option value={state.code} key={state.code}>
                      {state.name} ({state.code})
                    </option>
                  ))}
                </select>
              </label>
              <div className="staff-form-grid">
                <label>
                  Phone <small>Shown on quotations and the Contact page</small>
                  <PhoneInput
                    defaultValue={business.phone ?? ""}
                    pattern="[0-9]{10}"
                    autoComplete="off"
                  />
                </label>
                <label>
                  Email <small>Shown on quotations and the Contact page</small>
                  <input name="email" type="email" defaultValue={business.email ?? ""} maxLength={120} />
                </label>
              </div>
              <fieldset className="staff-form-grid grievance-fields" id="grievance" tabIndex={-1}>
                <legend>Grievance officer <small>Shown on the Contact &amp; Grievance page</small></legend>
                <label>
                  Name
                  <input name="grievanceName" defaultValue={business.grievanceName ?? ""} maxLength={80} />
                </label>
                <label>
                  Designation <small>Like Proprietor or Manager</small>
                  <input
                    name="grievanceDesignation"
                    defaultValue={business.grievanceDesignation ?? ""}
                    maxLength={80}
                  />
                </label>
              </fieldset>
              <label>
                Quotation terms <small>Optional, like payment terms; printed at the bottom</small>
                <textarea name="terms" defaultValue={business.terms ?? ""} maxLength={1000} />
              </label>
            </ActionForm>
          </div>
          <div className="panel" id="tally-ledgers" tabIndex={-1}>
            <h2>Ledger names in Tally</h2>
            <p className="muted">
              For the file you make on the <Link href="/super-admin/tally">Tally</Link> page. Type each name exactly as it is in
              Tally. A bill that needs a ledger you left blank waits until it’s filled in.
            </p>
            <ActionForm action={tallySettingsAction} submit="Save Tally names">
              <label>
                Start with bills from <small>The first day whose bills you have not typed into Tally yet</small>
                <input type="date" name="startDate" defaultValue={tally?.startDate ?? today} required />
              </label>
              <div className="staff-form-grid">
                {(
                  [
                    ["cash", "Cash", "Cash on delivery", tally ? tally.cash : "Cash"],
                    ["bank", "Bank", "Paid by UPI or online", tally?.bank],
                    ["delivery", "Delivery charges", "What customers pay for delivery", tally?.delivery],
                  ] as const
                ).map(([name, label, hint, value]) => (
                  <label key={name}>
                    {label} <small>{hint}</small>
                    <input name={name} defaultValue={value ?? ""} maxLength={100} autoComplete="off" spellCheck={false} />
                  </label>
                ))}
              </div>
              {tallyRates.map((rate) => (
                <fieldset className="staff-form-grid tally-rate" key={rate}>
                  <legend>Goods at {rate}% GST</legend>
                  {(rate ? (["sales", "cgst", "sgst"] as const) : (["sales"] as const)).map((kind) => (
                    <label key={kind}>
                      {kind === "sales" ? "Sales" : `${kind.toUpperCase()} ${rate / 2}%`}
                      <input
                        name={`${kind}${rate}`}
                        defaultValue={(rate || kind === "sales" ? tally?.[`${kind}${rate}`] : "") ?? ""}
                        maxLength={100}
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </label>
                  ))}
                </fieldset>
              ))}
            </ActionForm>
          </div>
        </div>
      </section>

      <section className="settings-section" aria-labelledby="checks-heading" id="checks" tabIndex={-1} data-settings-section>
        <div className="settings-intro">
          <h2 id="checks-heading">Checks and search</h2>
          <p>
            Which stock changes from staff wait for you, when the low-stock report is emailed, which words
            shoppers can search with, and which outside services are connected.
          </p>
        </div>
        <div className="settings-cards">
          <div className="panel" id="stock-approval" tabIndex={-1}>
            <h2>Stock changes that need approval</h2>
            <p className="muted">
              A stock adjustment by staff of this many units or more waits for an owner to approve it. Owners’ own
              changes apply at once.
            </p>
            <ActionForm action={stockThresholdAction} submit="Save limit">
              <label>
                Units
                <input
                  name="threshold"
                  inputMode="numeric"
                  pattern="[0-9]{1,6}"
                  defaultValue={Number(stockThreshold?.value ?? 100)}
                  required
                />
              </label>
            </ActionForm>
          </div>
          <div className="panel" id="stock-report" tabIndex={-1}>
            <h2>Low-stock email</h2>
            <p className="muted">
              Each day at this time, every owner gets an email with an Excel file of the packs running low (fewer left than
              each pack’s alert level), with purchase prices. Nothing is sent on a day when nothing is low.
            </p>
            <ActionForm action={stockReportAction} submit="Save time">
              <input type="hidden" name="operation" value="schedule" />
              <label>
                Send it at <small>Indian time; it arrives within that hour</small>
                <select name="hour" defaultValue={report.hour === null ? "off" : String(report.hour)}>
                  <option value="off">Off</option>
                  {Array.from({ length: 24 }, (_, hour) => (
                    <option key={hour} value={hour}>
                      {hourLabel(hour)}
                    </option>
                  ))}
                </select>
              </label>
            </ActionForm>
            <div className="report-actions">
              <ActionForm action={stockReportAction} submit="Send it now" buttonClassName="secondary-button" className="form-stack inline-grant">
                <input type="hidden" name="operation" value="send" />
              </ActionForm>
              <a href="/api/staff/export/low-stock" className="secondary-button" download>
                Download it now
              </a>
            </div>
            {report.lastSent && <p className="muted">Last checked on {report.lastSent}.</p>}
          </div>
          <div className="panel" id="synonyms" tabIndex={-1}>
            <h2>Search words that mean the same</h2>
            <p className="muted">Shoppers who type any of these words see the same products.</p>
            <ActionForm action={synonymAction} submit="Save words">
              <label>
                Name for this group
                <input name="key" placeholder="notebook" pattern="[a-z0-9-]+" required />
              </label>
              <label>
                Words, separated by commas
                <textarea name="terms" placeholder="notebook, vahi, वही, copy" required maxLength={1000} />
              </label>
            </ActionForm>
            {synonyms.length > 0 && (
              <ul className="settings-list">
                {synonyms.map((group) => (
                  <li key={String(group._id)}>
                    <strong>{group.key}</strong>
                    <small>{group.synonyms.join(", ")}</small>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="panel integration-status" id="services" tabIndex={-1}>
            <h2>Connected services</h2>
            <p>
              <span className={`staff-state ${paymentsEnabled() ? "active" : "inactive"}`}>
                {paymentsEnabled() ? "Online payment on (Razorpay)" : "Online payment off: cash on delivery only"}
              </span>
            </p>
            <p>
              <span className="staff-state active">
                {process.env.CLOUDINARY_CLOUD_NAME ? "Photos on Cloudinary" : "Photos on the shop's own server"}
              </span>
            </p>
            <p>
              <span className={`staff-state ${process.env.MINIMOTH_HOOK_URL ? "active" : "inactive"}`}>
                Login codes (MiniMoth) {process.env.MINIMOTH_HOOK_URL ? "connected" : "test codes only"}
              </span>
            </p>
            <p className="muted">Keys live in the deployment settings and are never shown here.</p>
          </div>
        </div>
      </section>
          <CustomizeSections saved={saved} tech={tech} />
        </div>
      </SettingsShell>
    </section>
  );
}
