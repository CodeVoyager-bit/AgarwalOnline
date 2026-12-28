"use client";
import { useId, useState, type ReactNode, type RefObject } from "react";
import { Search } from "lucide-react";

export type Choice = { key: string; label: ReactNode; detail?: ReactNode; pick: () => void };

/**
 * A search box with a short list under it: type a few letters or scan, arrows to move, Enter to take the first.
 * `find` gives the choices for what is typed; they are all in the page already, so it answers at once.
 */
export function Picker({ label, placeholder, find, inputRef, autoFocus, empty }: { label: string; placeholder?: string; find: (text: string) => Choice[]; inputRef?: RefObject<HTMLInputElement | null>; autoFocus?: boolean; /** Said when nothing matches. */ empty?: string }) {
  const id = useId();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const choices = open && text.trim() ? find(text) : [];
  const chosen = Math.min(at, choices.length - 1);
  const take = (choice: Choice) => {
    setText("");
    setAt(0);
    setOpen(false);
    choice.pick();
  };
  return (
    <div className="wa-picker" onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}>
      <label htmlFor={id}>{label}</label>
      <span className="wa-picker-box">
        <Search size={18} aria-hidden="true" />
        <input
          id={id}
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={choices.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={choices.length ? `${id}-${chosen}` : undefined}
          aria-autocomplete="list"
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
          autoFocus={autoFocus}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAt(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              // a scanner types faster than the page redraws, so look again at what is in the box now
              const now = find(event.currentTarget.value);
              const choice = now[Math.min(at, now.length - 1)];
              if (choice) take(choice);
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setAt(Math.max(0, Math.min(choices.length - 1, chosen + (event.key === "ArrowDown" ? 1 : -1))));
            } else if (event.key === "Escape") setOpen(false);
          }}
        />
      </span>
      <ul id={`${id}-list`} role="listbox" aria-label={label} hidden={!choices.length}>
        {choices.map((choice, index) => (
          // the box keeps the focus; a press takes the choice before the box can lose it
          <li key={choice.key} id={`${id}-${index}`} role="option" aria-selected={index === chosen} onMouseDown={(event) => event.preventDefault()} onClick={() => take(choice)}>
            <span>{choice.label}</span>
            {choice.detail && <small>{choice.detail}</small>}
          </li>
        ))}
      </ul>
      {open && text.trim() && !choices.length && empty && <p className="muted wa-picker-none">{empty}</p>}
    </div>
  );
}
