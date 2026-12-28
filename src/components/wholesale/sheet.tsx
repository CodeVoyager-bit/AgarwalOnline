"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet } from "lucide-react";
import { CONNECTION_ERROR } from "@/components/safe-action";
import { applySheetAction, previewSheetAction } from "@/lib/wholesale/actions";
import type { SheetKind, SheetRow } from "@/lib/wholesale/sheets";

const OUTCOME: Record<SheetRow["outcome"], string> = { new: "New", change: "Changes", same: "No change", error: "Can’t be used" };

/** Items or shops from Excel: download the sheet, fill it in, see what each row would do, then save them all. */
export function SheetImport({ kind, children }: { kind: SheetKind; children: React.ReactNode }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [rows, setRows] = useState<SheetRow[] | null>(null);
  const [said, setSaid] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const count = (outcome: SheetRow["outcome"]) => rows?.filter((row) => row.outcome === outcome).length ?? 0;
  const usable = count("new") + count("change");
  const check = (text: string) =>
    start(async () => {
      const result = await previewSheetAction({ kind, text }).catch(() => ({ error: CONNECTION_ERROR, rows: undefined }));
      setRows(result.rows ?? null);
      setSaid(result.error ? { text: result.error, error: true } : null);
    });
  const save = () =>
    start(async () => {
      if (!file) return;
      const result = await applySheetAction({ kind, text: file.text }).catch(() => ({ error: CONNECTION_ERROR, success: undefined }));
      setSaid({ text: result.error ?? result.success ?? "Saved.", error: Boolean(result.error) });
      if (result.error) return;
      setRows(null);
      setFile(null);
      router.refresh();
    });
  return (
    <div className="stock-import panel">
      <ol className="stock-import-steps">
        <li>
          <a className="secondary-button" href={`/api/wholesale/sheet/${kind}`} download>
            <Download size={16} aria-hidden="true" /> Download the sheet
          </a>
          <small className="muted">Opens in Excel or Google Sheets, with everything already in the list.</small>
        </li>
        <li>
          <span>{children}</span>
        </li>
        <li className="stock-import-upload">
          <label className="stock-import-file">
            <FileSpreadsheet size={18} aria-hidden="true" />
            <span>{file ? file.name : "Choose the filled-in sheet (.csv)"}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={async (event) => {
                const chosen = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                setRows(null);
                setSaid(null);
                if (!chosen) return;
                if (/\.xlsx?$/i.test(chosen.name)) return setSaid({ text: "That is an Excel file. In Excel choose File → Save as → CSV, then pick that one.", error: true });
                if (chosen.size > 1024 * 1024) return setSaid({ text: "That file is too big. Keep it under 1 MB.", error: true });
                const text = await chosen.text();
                setFile({ name: chosen.name, text });
                check(text);
              }}
            />
          </label>
        </li>
      </ol>
      {pending && !rows && <p role="status">Checking the sheet…</p>}
      {said && (
        <p role={said.error ? "alert" : "status"} className={said.error ? "error-message" : "success-message"}>
          {said.text}
        </p>
      )}
      {rows && (
        <section aria-label="What the sheet will do">
          <p role="status">
            <strong>{count("new")}</strong> new · <strong>{count("change")}</strong> changed · <strong>{count("error")}</strong> can’t be used · {count("same")} the same
          </p>
          <ul className="wa-sheet-rows">
            {rows
              .filter((row) => row.outcome !== "same")
              .sort((a, b) => Number(b.outcome === "error") - Number(a.outcome === "error") || a.line - b.line)
              .slice(0, 300)
              .map((row) => (
                <li key={row.line} className={row.outcome === "error" ? "is-bad" : undefined}>
                  <span>
                    <strong>{row.name}</strong>
                    <small>
                      Row {row.line} · {row.says}
                    </small>
                  </span>
                  <span>{OUTCOME[row.outcome]}</span>
                </li>
              ))}
          </ul>
          <button type="button" className="primary-button" disabled={!usable || pending} aria-busy={pending} onClick={save}>
            {pending ? "Saving…" : usable ? `Save ${usable} ${usable === 1 ? "row" : "rows"}` : "Nothing to save"}
          </button>
          {usable > 0 && count("error") > 0 && <p className="muted">The {count("error")} that can’t be used will be left out.</p>}
        </section>
      )}
    </div>
  );
}
