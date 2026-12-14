/** Typed text as a literal pattern for a RegExp or a Mongo $regex: "c++" finds "c++", never acts as a pattern. */
// ponytail: RegExp.escape replaces this once the server runs Node 24
export const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
