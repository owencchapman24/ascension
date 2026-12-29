# Stage 4.6C — Context Handoff

## From Work to a conversation

Someone resuming a diagram wants help with one step. They can share the current action, a recent observation and the page they are using while keeping their other work private.

**Copy project context** is available in Work for a focused active objective with a saved action. Finish or discard any open editor first. The dialog starts with all optional fields empty, even after a previous copy.

| Section | Included text |
| --- | --- |
| Objective | Focused objective title |
| Current action | Saved action description |
| Stop condition | Saved stopping point |
| Recent checkpoint | Optional. Choose one note from the 20 most recent eligible checkpoints. Corrections replace earlier versions in the picker. |
| Constraints | Optional. Enter up to 2,000 Unicode characters for this handoff. A blank entry is omitted. |
| References | Optional. Choose individual Project Flow labels and locations for the focused objective. **Show more references** reveals the next ten. |

**Preview context** shows the complete plain text. The display below is an example with a checkpoint, a constraint and one reference.

```text
Objective
  Complete the wiring diagram

Current action
  Label the input wires

Stop condition
  Both inputs have labels

Recent checkpoint
  Traced the blue wire to the left terminal.

Constraints
  Keep the existing terminal numbers.

References
  - Connector layout
    Assembly notes, page 4
```

**Edit selection** returns to the choices. Only **Copy to clipboard** requests a clipboard write. If the system denies access, the app selects the preview for manual copying with **Ctrl+C**. Paste it yourself into a destination you trust. Closing the dialog clears the draft. The clipboard can retain a copy after the dialog closes.

## When records change

The app checks the saved workspace before previewing and again before copying. A change invalidates the preview. For the same objective, **Refresh context** keeps typed constraints, clears the checkpoint and reference selections and shows the updated action. Review the choices again. If focus moves away or the saved action disappears, copy any draft constraints you need and return to Work. A failed check leaves the draft available for retry.

**Escape** closes the dialog. When there are uncopied constraints, choose **Keep editing** or **Discard draft**. The app cannot detect a manual copy, so it may still ask before discarding. Opening a new handoff starts fresh.

## Scope

No project name, criterion, resumption note, queue, blocker, capture, evidence, reward, study or World data is added automatically. A chosen checkpoint contributes only its note. Read the preview for sensitive details inside your own wording. A file path or URL remains text. No file is read, no content is sent to a service and no reply is imported. Copying changes no record and earns no credit.

See [the design decision](../decisions/ADR-0010-context-handoff.md) and [verification results](../implementation/STAGE_4_6C_VERIFICATION.md).
