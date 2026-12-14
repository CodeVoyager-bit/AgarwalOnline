import { formatPrice } from "@/lib/display";

export type HubCard = {
  id: string;
  title: string;
  /** The section or panel on the settings page it opens. */
  href: `#${string}`;
  edit: string;
  lines: string[];
  warnings: string[];
};

type HubInput = {
  rules: { cutoffHour: number; freeThresholdPaise: number; blackoutDates: string[]; holidays: number[] };
  areas: { name: string; enabled: boolean; pincodes: string[]; feePaise: number; codEnabled: boolean; codLimitPaise: number }[];
  business: { legalName: string; gstin?: string | null; stateName?: string; grievanceName?: string | null };
  stockThreshold: number;
  /** The hour the low-stock email goes out, like "9 PM"; null when it's off. */
  stockReport?: string | null;
  synonymGroups: number;
  services: { payments: boolean; photos: boolean; sms: boolean };
  /** IST date, YYYY-MM-DD. */
  today: string;
  weekdays: readonly string[];
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
const clock = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;

/**
 * The cards at the top of Store settings: each area in a sentence or two, with anything that
 * stops shoppers checking out called out. Built from what the page already loads.
 */
export function settingsHub(input: HubInput): HubCard[] {
  const { rules, areas } = input;
  const live = areas.filter((area) => area.enabled);
  const closedAhead = rules.blackoutDates.filter((date) => date >= input.today).length;
  const fees = live.map((area) => area.feePaise);
  const cod = live.filter((area) => area.codEnabled);
  return [
    {
      id: "delivery-rules",
      title: "Delivery rules",
      href: "#delivery-rules",
      edit: "Change rules",
      lines: [
        `Same day if ordered before ${clock(rules.cutoffHour)}`,
        `Free delivery from ${formatPrice(rules.freeThresholdPaise)}`,
        rules.holidays.length
          ? `Closed every ${list(rules.holidays.map((day) => input.weekdays[day]))}`
          : "Open every day of the week",
        ...(closedAhead ? [`${plural(closedAhead, "closed date")} coming up`] : []),
      ],
      warnings: [],
    },
    {
      id: "areas",
      title: "Service areas",
      href: "#areas",
      edit: "Change areas",
      lines: [
        `${live.length} of ${plural(areas.length, "area")} switched on`,
        `${plural(live.reduce((sum, area) => sum + area.pincodes.length, 0), "PIN code")} served`,
        ...(fees.length
          ? [
              Math.min(...fees) === Math.max(...fees)
                ? `Delivery fee ${formatPrice(fees[0])}`
                : `Delivery fee ${formatPrice(Math.min(...fees))} to ${formatPrice(Math.max(...fees))}`,
            ]
          : []),
        ...(live.length
          ? [cod.length ? `Cash on delivery in ${plural(cod.length, "area")}` : "No cash on delivery"]
          : []),
      ],
      warnings: live.length ? [] : ["No area is switched on, so checkout can’t deliver anywhere"],
    },
    {
      id: "tax",
      title: "Business and tax",
      href: "#tax",
      edit: input.business.gstin ? "Change details" : "Add GSTIN",
      lines: [input.business.legalName, ...(input.business.stateName ? [input.business.stateName] : [])],
      warnings: [
        ...(input.business.gstin ? [] : ["No GSTIN yet; quotations say it will be added"]),
        ...(input.business.grievanceName ? [] : ["No grievance officer yet; the Contact page says it’s being added"]),
      ],
    },
    {
      id: "stock-approval",
      title: "Approval checks",
      href: "#stock-approval",
      edit: "Change limit",
      lines: [`Staff stock changes of ${plural(input.stockThreshold, "unit")} or more wait for an owner`],
      warnings: [],
    },
    ...(input.stockReport !== undefined
      ? [
          {
            id: "stock-report",
            title: "Low-stock email",
            href: "#stock-report" as const,
            edit: "Change time",
            lines: [input.stockReport ? `Every day at ${input.stockReport}, when something is running low` : "Off"],
            warnings: [],
          },
        ]
      : []),
    {
      id: "synonyms",
      title: "Search words",
      href: "#synonyms",
      edit: "Add words",
      lines: [
        input.synonymGroups
          ? `${plural(input.synonymGroups, "group")} of words that mean the same`
          : "Only the built-in words, like vahi for notebook",
      ],
      warnings: [],
    },
    {
      id: "services",
      title: "Connected services",
      href: "#services",
      edit: "See status",
      lines: [
        input.services.payments ? "Online payment on" : "Online payment off: cash on delivery only",
        input.services.sms ? "SMS connected" : "SMS: test codes only",
        input.services.photos ? "Photos on Cloudinary" : "Photos on the shop's own server",
      ],
      warnings: [],
    },
  ];
}
