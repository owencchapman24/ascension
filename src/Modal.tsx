import { useEffect, useRef, type ReactNode } from "react";

export default function Modal({ title, children, onCancel, launcher }: {
  title: string; children: ReactNode; onCancel: () => void; launcher?: HTMLElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = launcher ?? document.activeElement as HTMLElement | null;
    return () => queueMicrotask(() => {
      const nextDialog = document.querySelector<HTMLElement>("[role=dialog]");
      const editorInput = Array.from(document.querySelectorAll<HTMLElement>(".editor-panel input, .editor-panel textarea, .progress-editor input, .progress-editor textarea, .progress-editor select, .checkpoint-editor textarea, .checkpoint-editor input, .study-editor[data-active-draft=true] input, .study-editor[data-active-draft=true] textarea, .study-editor[data-active-draft=true] select")).find((element) => !element.closest("[hidden], details:not([open])"));
      if (nextDialog) {
        nextDialog.querySelector<HTMLElement>("[data-initial-focus]:not(:disabled)")?.focus();
        if (!nextDialog.contains(document.activeElement)) nextDialog.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
      } else if (editorInput && !editorInput.matches(":disabled")) {
        editorInput.focus();
      } else if (previous?.isConnected && !previous.matches(":disabled")) {
        previous.focus();
      } else {
        (document.querySelector<HTMLElement>(".editor-panel input, .editor-panel textarea, .progress-editor input, .progress-editor textarea, .progress-editor select")
          ?? document.getElementById("work-heading"))?.focus();
      }
    });
  }, [launcher]);
  useEffect(() => {
    const target = ref.current?.querySelector<HTMLElement>("[data-initial-focus]:not(:disabled)") ?? ref.current?.querySelector<HTMLElement>("button:not(:disabled)");
    target?.focus();
  }, [title]);
  return <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref} onKeyDown={(event) => {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); onCancel(); }
    if (event.key === "Tab") {
      const controls = Array.from(ref.current?.querySelectorAll<HTMLElement>(":is(button,input,select,textarea):not(:disabled)") ?? []);
      if (!controls.length) event.preventDefault();
      const first = controls[0]; const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  }}><h2>{title}</h2>{children}</div></div>;
}
