import { z } from "zod";
import { SystemSetting } from "../commerce/models";
import { connectDB } from "../db/connect";
import { AuditLog } from "../db/models";
import { tallyUser } from "./access";
import type { NamedIn } from "./names";

const KEY = "tallyLists";
const names = z.array(z.object({ name: z.string().trim().min(1).max(200), group: z.string().trim().max(200).optional() })).max(20_000, "A list can hold at most 20,000 names.");
const listsSchema = z.object({ ledgers: names.default([]), items: names.default([]) });
export type TallyLists = { ledgers: NamedIn[]; items: NamedIn[] };

/** The ledgers and stock items Tally has, as last brought over; empty lists until then. */
export async function tallyLists(): Promise<TallyLists> {
  await connectDB();
  const saved = listsSchema.safeParse((await SystemSetting.findOne({ key: KEY }).lean<{ value?: unknown }>())?.value ?? {});
  return saved.success ? saved.data : { ledgers: [], items: [] };
}

const unique = (list: NamedIn[]) => [...new Map(list.map((each) => [each.name.toLowerCase(), each])).values()].sort((a, b) => a.name.localeCompare(b.name));
export async function saveTallyLists(actorId: string, input: unknown) {
  await tallyUser(actorId);
  const { ledgers, items } = listsSchema.parse(input);
  const value = { ledgers: unique(ledgers), items: unique(items) };
  await SystemSetting.updateOne({ key: KEY }, { $set: { value }, $inc: { version: 1 } }, { upsert: true });
  await AuditLog.create({ actorId, action: "tally.lists", target: KEY, details: { ledgers: value.ledgers.length, items: value.items.length } });
  return { ledgers: value.ledgers.length, items: value.items.length };
}
/** Names made in Tally since the list was brought over. */
export async function addTallyNames(actorId: string, input: unknown) {
  const more = listsSchema.parse(input);
  const now = await tallyLists();
  return saveTallyLists(actorId, { ledgers: [...now.ledgers, ...more.ledgers], items: [...now.items, ...more.items] });
}
