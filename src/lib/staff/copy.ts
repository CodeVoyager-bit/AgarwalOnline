import type { Locale } from "../locale-types";
import type { StaffGroupKey, StaffNavKey } from "./nav";

/**
 * Words for the staff header, menu, tabs and search, in both languages. Kept apart from the shop's
 * `copy` so shoppers don't download them. Page bodies are English for now.
 */
type StaffCopy = {
  workspace: string;
  home: string;
  viewShop: string;
  alerts: (n: number) => string;
  waiting: (n: number) => string;
  runningLow: (n: number) => string;
  navLabel: string;
  showGroup: (group: string) => string;
  groups: Record<StaffGroupKey, string>;
  nav: Record<StaffNavKey, string>;
  tabs: {
    label: string;
    overview: string;
    orders: string;
    products: string;
    search: string;
    chats: string;
    more: string;
    deliveries: string;
    account: string;
    bill: string;
    bills: string;
  };
  search: {
    label: string;
    placeholder: string;
    groups: Record<"record" | "setting" | "action" | "page" | "goto" | "product" | "order" | "customer" | "wholesale", string>;
    /** The chips that narrow the search to one kind of thing. */
    scopes: Record<"all" | "product" | "order" | "customer" | "wholesale" | "settings", string>;
    searching: string;
    ordersMatching: (q: string) => string;
    customersMatching: (q: string) => string;
    ordersHint: string;
    customersHint: string;
    empty: (q: string) => string;
    count: (n: number) => string;
    keys: string;
    clear: string;
  };
  sheet: { more: string; close: string; account: string };
};

export const staffCopy: Record<Locale, StaffCopy> = {
  en: {
    workspace: "Store workspace",
    home: "Agarwal Online, store workspace",
    viewShop: "View shop",
    alerts: (n) => (n ? `${n} ${n === 1 ? "thing needs" : "things need"} you` : "Nothing needs you right now"),
    waiting: (n) => `${n} waiting`,
    runningLow: (n) => `${n} running low`,
    navLabel: "Staff workspace",
    showGroup: (group) => `Show or hide ${group}`,
    groups: {
      today: "Today",
      products: "Products",
      customers: "Customers",
      money: "Money",
      schools: "Schools",
      wholesale: "Wholesale",
      setup: "Setup",
      delivery: "Delivery",
    },
    nav: {
      overview: "Overview & orders",
      chats: "Support chats",
      complaints: "Complaints & returns",
      catalog: "Catalog & stock",
      customers: "Customers",
      feedback: "Ratings & feedback",
      reviews: "Reviews",
      cod: "Cash on delivery",
      refunds: "Refunds",
      offers: "Offers",
      analytics: "Analytics",
      schools: "Schools",
      quotations: "Quotations",
      marketplace: "School marketplace",
      settings: "Settings",
      staff: "Staff & roles",
      approvals: "Approvals",
      audit: "Audit trail",
      pins: "Delivery PIN codes",
      deliveries: "My deliveries",
      wholesaleBill: "New bill",
      wholesaleOrders: "Wholesale orders",
      wholesaleItems: "Items & rates",
      wholesaleShops: "Shops & khata",
      wholesaleBills: "Bills & day’s total",
    },
    tabs: {
      label: "Workspace tabs",
      overview: "Overview",
      orders: "Orders",
      products: "Products",
      search: "Search",
      chats: "Chats",
      more: "More",
      deliveries: "Deliveries",
      account: "Account",
      bill: "New bill",
      bills: "Bills",
    },
    search: {
      label: "Search the workspace",
      placeholder: "Search products, orders, customers, settings",
      groups: {
        product: "Products",
        order: "Orders",
        customer: "Customers",
        wholesale: "Wholesale shops",
        record: "See all",
        setting: "Settings",
        action: "Actions",
        page: "Pages",
        goto: "Go to",
      },
      scopes: { all: "All", product: "Products", order: "Orders", customer: "Customers", wholesale: "Wholesale", settings: "Settings and pages" },
      searching: "Searching…",
      ordersMatching: (q) => `Orders matching “${q}”`,
      customersMatching: (q) => `Customers matching “${q}”`,
      ordersHint: "Overview › Orders",
      customersHint: "Customers",
      empty: (q) => `Nothing called “${q}”. Try another word, a product’s name, an order number or a phone number.`,
      count: (n) => (n === 1 ? "1 result" : `${n} results`),
      keys: "↑ ↓ move · Enter open · Esc close",
      clear: "Clear search",
    },
    sheet: { more: "Workspace menu", close: "Close", account: "My account" },
  },
  mr: {
    workspace: "दुकानाचे काम",
    home: "अग्रवाल ऑनलाइन, दुकानाचे काम",
    viewShop: "दुकान पाहा",
    alerts: (n) => (n ? `${n} कामे तुमची वाट पाहत आहेत` : "आत्ता काहीही बाकी नाही"),
    waiting: (n) => `${n} बाकी`,
    runningLow: (n) => `${n} कमी स्टॉक`,
    navLabel: "दुकानाच्या कामाचा मेनू",
    showGroup: (group) => `${group} दाखवा किंवा लपवा`,
    groups: {
      today: "आज",
      products: "उत्पादने",
      customers: "ग्राहक",
      money: "पैसे",
      schools: "शाळा",
      wholesale: "घाऊक",
      setup: "सेटअप",
      delivery: "वितरण",
    },
    nav: {
      overview: "आढावा व ऑर्डर",
      chats: "सपोर्ट चॅट",
      complaints: "तक्रारी व रिटर्न",
      catalog: "उत्पादने व स्टॉक",
      customers: "ग्राहक",
      feedback: "रेटिंग व अभिप्राय",
      reviews: "परीक्षणे",
      cod: "कॅश ऑन डिलिव्हरी",
      refunds: "रिफंड",
      offers: "ऑफर",
      analytics: "आकडेवारी",
      schools: "शाळा",
      quotations: "कोटेशन",
      marketplace: "शाळांचे दुकान",
      settings: "दुकानाची सेटिंग्ज",
      staff: "कर्मचारी व भूमिका",
      approvals: "मंजुरी",
      audit: "बदलांची नोंद",
      pins: "वितरणाचे पिन कोड",
      deliveries: "माझ्या डिलिव्हरी",
      wholesaleBill: "नवीन बिल",
      wholesaleOrders: "घाऊक ऑर्डर",
      wholesaleItems: "वस्तू व दर",
      wholesaleShops: "दुकाने व खाते",
      wholesaleBills: "बिले व दिवसाची बेरीज",
    },
    tabs: {
      label: "कामाचे टॅब",
      overview: "आढावा",
      orders: "ऑर्डर",
      products: "उत्पादने",
      search: "शोधा",
      chats: "चॅट",
      more: "अधिक",
      deliveries: "डिलिव्हरी",
      account: "खाते",
      bill: "नवीन बिल",
      bills: "बिले",
    },
    search: {
      label: "कामात शोधा",
      placeholder: "उत्पादने, ऑर्डर, ग्राहक, सेटिंग्ज शोधा",
      groups: {
        product: "उत्पादने",
        order: "ऑर्डर",
        customer: "ग्राहक",
        wholesale: "घाऊक दुकाने",
        record: "सर्व पाहा",
        setting: "सेटिंग्ज",
        action: "कामे",
        page: "पाने",
        goto: "थेट जा",
      },
      scopes: { all: "सर्व", product: "उत्पादने", order: "ऑर्डर", customer: "ग्राहक", wholesale: "घाऊक", settings: "सेटिंग्ज व पाने" },
      searching: "शोधत आहे…",
      ordersMatching: (q) => `“${q}” शी जुळणाऱ्या ऑर्डर`,
      customersMatching: (q) => `“${q}” शी जुळणारे ग्राहक`,
      ordersHint: "आढावा › ऑर्डर",
      customersHint: "ग्राहक",
      empty: (q) => `“${q}” नावाची सेटिंग किंवा पान नाही. “वितरण शुल्क” किंवा “GST” असा दुसरा शब्द वापरून पाहा.`,
      count: (n) => `${n} निकाल`,
      keys: "↑ ↓ निवडा · Enter उघडा · Esc बंद",
      clear: "शोध पुसा",
    },
    sheet: { more: "कामाचा मेनू", close: "बंद करा", account: "माझे खाते" },
  },
};
