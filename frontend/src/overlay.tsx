import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useLocation } from "react-router-dom";
import { Icon } from "./icons";

/** Closes on Escape, on a press outside, and when the page changes. */
function useDismiss(
  open: boolean,
  root: RefObject<HTMLElement | null>,
  close: (refocus: boolean) => void,
) {
  const { pathname, search } = useLocation();
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => latest.current(false), [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") latest.current(true);
    };
    const press = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) latest.current(false);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", press);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", press);
    };
  }, [open, root]);
}

/** A button with a panel under it. The panel holds ordinary links. */
export function Menu({
  label,
  name,
  children,
  align = "left",
  className = "",
}: {
  label: ReactNode;
  name?: string;
  children: ReactNode;
  align?: "left" | "right";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useDismiss(open, root, (refocus) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  });
  return (
    <div
      className="relative"
      ref={root}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !root.current?.contains(event.relatedTarget as Node)
        )
          setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={`header-link ${className}`}
        aria-expanded={open}
        aria-controls={id}
        aria-label={name}
        onClick={() => setOpen(!open)}
      >
        {label}
        <Icon name="down" size={16} className={open ? "rotate-180" : ""} />
      </button>
      <div
        id={id}
        hidden={!open}
        className={`menu-panel ${align === "right" ? "right-0" : "left-0"}`}
      >
        {children}
      </div>
    </div>
  );
}

/** A dialog: from the bottom edge on a phone, from the side or centre above. */
export function Sheet({
  open,
  title,
  onClose,
  children,
  footer,
  side = "center",
  scene,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  side?: "center" | "right" | "wide";
  scene?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else latest.current();
  }, [pathname]);
  return (
    <dialog
      ref={dialog}
      className={`sheet sheet-${side}`}
      aria-label={title}
      data-scene={scene}
      onClose={() => latest.current()}
      onClick={(event) => {
        if (event.target === event.currentTarget) latest.current();
      }}
    >
      {open && (
        <div className="sheet-body">
          <header className="sheet-head">
            <h2>{title}</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Close"
              onClick={onClose}
            >
              <Icon name="close" />
            </button>
          </header>
          <div className="sheet-content">{children}</div>
          {footer && <footer className="sheet-foot">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
