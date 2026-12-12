import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

type Option<T> = { value: T; label: string; icon?: ReactNode };

export function GlassChoices<T>({ options, value, onChange, label, className, panelId, vertical = false }: {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
  panelId?: string;
  vertical?: boolean;
}) {
  const selected = Math.max(0, options.findIndex((option) => option.value === value));
  const rail = useRef<HTMLDivElement>(null);

  function move(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const previous = vertical ? "ArrowUp" : "ArrowLeft";
    const next = vertical ? "ArrowDown" : "ArrowRight";
    let target: number;
    switch (e.key) {
      case previous: target = (index + options.length - 1) % options.length; break;
      case next: target = (index + 1) % options.length; break;
      case "Home": target = 0; break;
      case "End": target = options.length - 1; break;
      default: return;
    }
    e.preventDefault();
    rail.current?.querySelectorAll("button")[target]?.focus();
    onChange(options[target].value);
  }

  return (
    <div ref={rail} className={className || (panelId ? "tabs" : "seg")} role={panelId ? "tablist" : "group"}
      aria-label={label} aria-orientation={panelId && vertical ? "vertical" : undefined}
      style={{ "--choice-count": options.length, "--choice-index": selected } as CSSProperties}>
      <span className="choice-track" aria-hidden="true"><span className="choice-lens" /></span>
      {options.map((option, index) => (
        <button key={option.label} type="button" id={panelId ? `${panelId}-tab-${index}` : undefined}
          role={panelId ? "tab" : undefined} aria-controls={panelId}
          aria-selected={panelId ? selected === index : undefined}
          aria-pressed={panelId ? undefined : selected === index}
          tabIndex={panelId && selected !== index ? -1 : undefined}
          onKeyDown={(e) => move(e, index)} onClick={() => onChange(option.value)}>
          {option.icon}{option.label}
        </button>
      ))}
    </div>
  );
}

export function GlassDialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={ref} className="dialog" aria-label={label} aria-modal="true"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onPointerDown={(e) => { outside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (outside.current && e.target === e.currentTarget) onClose(); }}>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

export function Loading({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`loading ${className}`} role="status"><span className="spinner" aria-hidden="true" />{children}</div>;
}
