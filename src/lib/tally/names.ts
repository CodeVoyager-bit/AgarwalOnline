import { unescapeXml } from "../read-table";

/** A ledger or stock item as Tally names it, with the group it sits in. Plain functions, for the browser and tests. */
export type NamedIn = { name: string; group?: string };

/**
 * The ledgers and stock items in Tally's own XML export of its masters. A ledger in one of the owner's own groups
 * under Bank Accounts or Cash-in-Hand is given as in that one, so it is known for a bank.
 */
export function namesFromXml(xml: string): { ledgers: NamedIn[]; items: NamedIn[] } {
  const read = (tag: string) =>
    [...xml.matchAll(new RegExp(`<${tag}\\s[^>]*?\\bNAME="([^"]*)"[^>]*>([\\s\\S]*?)</${tag}>`, "g"))].flatMap(([, name, body]) => {
      const clean = (text = "") => unescapeXml(text).replace(/[\u0000-\u001f]/g, "").trim();
      return clean(name) ? [{ name: clean(name), group: clean(/<PARENT[^>]*>([^<]*)<\/PARENT>/.exec(body)?.[1]) || undefined }] : [];
    });
  const above = new Map(read("GROUP").map(({ name, group }) => [name, group]));
  const bankOr = (group?: string) => {
    for (let [each, steps] = [group, 0]; each && steps < 20; each = above.get(each), steps += 1) if (isCashGroup(each)) return each;
    return group;
  };
  return { ledgers: read("LEDGER").map(({ name, group }) => ({ name, group: bankOr(group) })), items: read("STOCKITEM").map(({ name }) => ({ name })) };
}

/** Names typed or pasted one a line, the group after a tab as Excel pastes it. */
export const namesFromLines = (text: string): NamedIn[] =>
  text.split(/\r?\n/).flatMap((line) => {
    const [name, group] = line.split("\t").map((part) => part.trim());
    return name ? [group ? { name, group } : { name }] : [];
  });
export const namesAsLines = (names: NamedIn[]) => names.map(({ name, group }) => (group ? `${name}\t${group}` : name)).join("\n");
/** Money moved between two of these is a contra in Tally. */
export const isCashGroup = (group = "") => /\b(bank|cash)\b/i.test(group);
