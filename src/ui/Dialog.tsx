import { useEffect, useId, useRef, type ReactNode } from "react";

interface DialogProps {
  open: boolean;
  onClose(): void;
  title: string;
  /** "wide" for tables of values. */
  size?: "normal" | "wide";
  children: ReactNode;
  /** Buttons at the bottom left; Close is always at the right. */
  actions?: ReactNode;
}

/** A window over the page with a title bar and a Close button. Its content stays mounted while closed. */
export function Dialog({ open, onClose, title, size = "normal", children, actions }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={size === "wide" ? "win win-wide" : "win"}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="win-box">
        <div className="win-title">
          <h2 id={titleId}>{title}</h2>
        </div>
        <div className="win-body">{children}</div>
        <div className="win-foot">
          {actions}
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </dialog>
  );
}
