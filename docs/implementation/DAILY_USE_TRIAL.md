# Ascension 0.2.0 · Windows candidate and private trial

This local x64 candidate prepares Ascension for one or two weeks of ordinary use. There is no automatic update. A normal installation or upgrade needs a separate decision. No study, score or reporting schedule is required.

## What changes

The header shows the version, including when the workspace fails to open. Recovery distinguishes an unavailable status from a verified copy. An earlier check cannot override a newer one. Import places its replacement warning beside the decision. Work wraps long titles and shows keyboard focus on the saved action.

The package is unsigned and requires an existing Microsoft Edge WebView2 runtime. From the folder containing the installer, run the following PowerShell command to check it without launching it.

```powershell
(Get-FileHash -Algorithm SHA256 -LiteralPath .\Ascension_0.2.0_x64-setup.exe).Hash
```

Compare the result with the standard installer entry in the [Windows report](STAGE_4_11_VERIFICATION.md). A matching hash confirms the file matches that build. It does not authenticate a publisher.

## Protect your work first

1. In the current app, finish or copy unsaved drafts. Use **Export records** for a complete copy. Keep it somewhere private off the device, outside the repository. Keep the earlier installer and its source identity too.
2. Check that the export can be read. Use **Import records** to inspect the file, schema and incoming counts. Choose **Cancel import**. Preview leaves saved records alone. An automatic recovery copy can miss later edits from the same day.
3. Before any approved upgrade, check [compatibility and recovery](RELEASE_AND_RECOVERY.md), WebView2 availability and storage space. Close the app. The Stage 4.10 build and this candidate both use database v10 and complete export v9. Earlier `0.1.0` builds span multiple formats.
4. After an approved upgrade, look for **v0.2.0**. Confirm the expected project, focused objective, saved action, stop condition, resumption note and recovery status before adding work. Check a familiar routine and checkpoint. If anything is missing, stop and preserve the original files.

**Restore replaces the whole workspace.** Missing records are removed after confirmation. A backup of changed readable records is required before replacement. If recovery is necessary, preserve the newer profile and use a separate compatible profile for the earlier point. Reinstalling an older executable cannot reverse a database migration. See the [recovery procedure](RELEASE_AND_RECOVERY.md) if the primary cannot open.

## Try an ordinary week

Use the app as needed. Skip any step that does not fit. Keep observations private, outside the repository. There is no need to enter real details into a test fixture or share an export.

| When | Try | Notice |
| --- | --- | --- |
| Starting work | Open Work and follow the saved action. | Can you tell what to do and where to stop without searching? |
| Interrupted | Use **Quick capture** with Ctrl+Shift+Space from Work, then return. | Is your original objective still in focus? |
| Switching tasks | Choose an objective and check the current action in **Project flow**. | Is it clear which action is current and which is queued? |
| Stopping | Use **Save where I stopped**. Confirm the save and reopen offline later. | Does the note make the next start easier? |
| During the week | Log a routine if useful. Inspect its activity in **Weekly review**. | Are the reporting date and target what you expected? |
| At week’s end | Review checkpoints and routine activity, then open **Current priorities**. | Does the distinction between this week’s history and today’s plan make sense? |
| After important saves | Check **Local recovery** and make a fresh private export. | Can you tell what each copy contains? |

For a quick accessibility check, try Tab, Shift+Tab, Enter and Escape at your usual display scale. Check the visible focus ring and text in the smallest window you actually use. A second week can help distinguish an unfamiliar control from a recurring problem.

## Decide what to change

If a saved action disappears, records look wrong, a recovery warning persists or a command’s outcome is unclear, pause the trial. Avoid repeating a consequential action until you can check the saved state. Keep the last known good copy separate.

For ordinary friction, a short note is enough. For example, “After switching projects, I had to reopen the list to find the next step.” At the end of the week, identify one thing to keep, one repeated difficulty and one change worth trying. Use synthetic examples for any public feedback. Omit names, real tasks, dates of personal activity, paths, screenshots of private work and backup files.
