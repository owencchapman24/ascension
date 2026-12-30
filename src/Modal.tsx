import { useLayoutEffect, useRef, type ReactNode } from "react";

function available(element: HTMLElement) {
  return !element.matches(":disabled, input[type=hidden]") && !element.closest("[hidden], [inert], details:not([open])");
}

function tabStops(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [tabindex]"))
    .filter(element => element.tabIndex >= 0 && available(element));
}

export default function Modal({ title, children, onCancel, launcher }: {
  title: string; children: ReactNode; onCancel: () => void; launcher?: HTMLElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const previousTitle = useRef<string | null>(null);
  useLayoutEffect(() => {
    const previous = launcher ?? document.activeElement as HTMLElement | null;
    return () => queueMicrotask(() => {
      // A replacement dialog sets its own focus, including a safe Cancel action.
      if (document.querySelector("[role=dialog]")) return;
      const editorInput = Array.from(document.querySelectorAll<HTMLElement>(
        ":is(.editor-panel, .progress-editor, .checkpoint-editor, .study-editor[data-active-draft=true]) :is(input, textarea, select)",
      )).find(available);
      const origin = previous?.isConnected && previous !== document.body && available(previous) ? previous : null;
      (editorInput ?? origin ?? document.getElementById("work-heading"))?.focus();
    });
  }, [launcher]);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const active = document.activeElement;
    const changed = previousTitle.current !== title;
    previousTitle.current = title;
    if (!changed && active instanceof HTMLElement && active !== dialog && dialog.contains(active) && available(active)) return;
    // A save may temporarily disable every action or remove the focused row.
    const controls = tabStops(dialog);
    const target = controls.find(element => element.hasAttribute("data-initial-focus"))
      ?? controls.find(element => element instanceof HTMLButtonElement) ?? controls[0] ?? dialog;
    target.focus();
  });
  return <div className="modal-backdrop"><div className="modal" role="dialog" tabIndex={-1} aria-modal="true" aria-label={title} ref={ref} onKeyDown={(event) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { event.preventDefault(); onCancel(); }
    if (event.key === "Tab") {
      const controls = tabStops(event.currentTarget);
      // A programmatically focused history row can be past the final tab stop.
      const direction = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
      const active = document.activeElement;
      if (active && controls.some(element => active.compareDocumentPosition(element) & direction)) return;
      event.preventDefault();
      (event.shiftKey ? controls[controls.length - 1] : controls[0])?.focus();
    }
  }}><h2>{title}</h2>{children}</div></div>;
}
