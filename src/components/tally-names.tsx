"use client";
import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { decodeText } from "@/lib/read-table";
import { tallyListsAction } from "@/lib/tally/actions";
import { namesAsLines, namesFromXml } from "@/lib/tally/names";
import { ActionForm } from "./action-form";

/** Tally's ledgers and items, one a line: from the file Tally exports, pasted, or typed. */
export function TallyNames({ ledgers, items }: { ledgers: string; items: string }) {
  const boxes = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState<{ text: string; bad?: boolean } | null>(null);
  const choose = async (file?: File) => {
    if (!file) return;
    const found = namesFromXml(decodeText(new Uint8Array(await file.arrayBuffer())));
    if (!found.ledgers.length && !found.items.length) return setRead({ text: "No ledgers or stock items in that file. Export All Masters from Tally as XML and choose that.", bad: true });
    for (const kind of ["ledgers", "items"] as const) {
      const box = boxes.current?.querySelector<HTMLTextAreaElement>(`[name="${kind}"]`);
      if (box && found[kind].length) box.value = namesAsLines(found[kind]);
    }
    setRead({ text: `${found.ledgers.length.toLocaleString("en-IN")} ledgers and ${found.items.length.toLocaleString("en-IN")} stock items read. Save them to use them.` });
  };
  return (
    <div className="tally-names-in" ref={boxes}>
      <label className="stock-import-file">
        <FileUp size={18} aria-hidden="true" />
        <span>Choose the XML file from Tally</span>
        <input type="file" accept=".xml,text/xml" className="sr-only" onChange={(event) => void choose(event.target.files?.[0])} />
      </label>
      {read && (
        <p role={read.bad ? "alert" : "status"} className={read.bad ? "error-message" : "success-message"}>
          {read.text}
        </p>
      )}
      <ActionForm action={tallyListsAction} submit="Save names" onSuccess={() => setRead(null)}>
        <div className="tally-two">
          <label>
            Ledgers
            <textarea name="ledgers" rows={14} defaultValue={ledgers} spellCheck={false} wrap="off" />
          </label>
          <label>
            Stock items
            <textarea name="items" rows={14} defaultValue={items} spellCheck={false} wrap="off" />
          </label>
        </div>
      </ActionForm>
    </div>
  );
}
