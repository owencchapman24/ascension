// Stage 4.6A exercises only the isolated installation and its synthetic records.
import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dropEmptyFlow } from './native-flow.mjs';

// Recreate the older schema only in a closed, disposable migration fixture.
// Refuse to strip an inbox containing any actual history.
export function dropEmptyInbox(db) {
  dropEmptyFlow(db);
  for (const table of ['capture_commands', 'captures']) {
    assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0);
  }
  db.exec('DROP TABLE capture_commands; DROP TABLE captures');
}

async function verifyUpgrade(h, before) {
  const { root, backupsRoot, workspace, closeApplication, launch, exportFile, checks } = h;
  assert.deepEqual(before.inbox, { captures: [], commands: [] });
  const generation = (await workspace()).generation;
  const originalFiles = new Set(await readdir(backupsRoot));
  await closeApplication();
  const db = new DatabaseSync(path.join(root, 'profile', 'ascension.sqlite3'));
  try {
    db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    dropEmptyInbox(db);
    db.exec('PRAGMA user_version=6; COMMIT');
  } finally { db.close(); }
  await launch();
  const copies = (await readdir(backupsRoot)).filter(name =>
    name.startsWith('before-migration-') && name.endsWith('.sqlite3') && !originalFiles.has(name));
  assert.equal(copies.length, 1);
  const copy = new DatabaseSync(path.join(backupsRoot, copies[0]), { readOnly: true });
  try {
    assert.equal(copy.prepare('PRAGMA user_version').get().user_version, 6);
    assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check, 'ok');
    assert.deepEqual(copy.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(copy.prepare('SELECT COUNT(*) n FROM work_checkpoints').get().n, before.daily.checkpoints.length);
    assert.equal(copy.prepare('SELECT COUNT(*) n FROM world_commands').get().n, before.world.commands.length);
  } finally { copy.close(); }
  assert.equal((await workspace()).generation, generation);
  assert.deepEqual(await exportFile('inbox-after-migration.json'), before);
  checks.push('Installed v6 to v10 upgrade preserves the populated workspace and generation, saves a readable v6 backup and creates no captures');
}

const shortcut = h => h.key(' ', 'Space', 32, 10); // Ctrl + Shift + Space
async function capture(h, text, timed) {
  await h.until(() => h.evaluate("document.querySelector('#quick-capture:enabled') !== null"), 'quick capture ready');
  await shortcut(h);
  await h.typeAt('capture-text', text);
  const save = async () => {
    await h.key('Enter', 'Enter', 13);
    await h.notice('Capture saved');
    await h.until(() => h.evaluate("!document.getElementById('capture-text')"), 'capture closes after save');
  };
  if (timed) await timed('capture_save_ui', save);
  else await save();
  const items = (await h.workspace()).inbox.captures.filter(c => c.text === text);
  assert.equal(items.length, 1);
  assert.equal(items[0].original_text, text);
  assert.equal(items[0].revision, 1);
  return items[0].id;
}

// This profile has no projects, and its backup location is deliberately blocked
// by the daily recovery test. Neither fact should prevent a committed capture.
export async function verifyFirstCapture(h) {
  const before = await h.workspace();
  assert.equal(before.projects.length, 0);
  await capture(h, 'Check a synthetic attachment.');
  const after = await h.workspace();
  assert.deepEqual({ ...after, generation: before.generation, inbox: before.inbox }, before);
  h.checks.push('An empty installation saves by keyboard with no project setup or progress changes, even when automatic backup is unavailable');
}

const invoke = (h, name, input) =>
  h.evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(name)}, ${JSON.stringify({ input })})`);

export async function verifyInboxReplay(h) {
  const before = await h.workspace();
  const commands = before.inbox.commands;
  const promoted = commands.find(c => c.input.kind === 'promote');
  assert.ok(promoted, 'Promotion receipt missing');
  const created = commands.find(c => c.input.kind === 'create' && c.capture_id === promoted.capture_id);
  assert.ok(created, 'Capture receipt missing');
  for (const command of [created, promoted]) {
    const { id: command_id, capture_id, expected_generation } = command;
    const { kind, text, project_id, title, criterion, objective_id } = command.input;
    const input = kind === 'promote'
      ? { expected_generation, command_id, capture_id, project_id, title, criterion }
      : { expected_generation, command_id, text };
    const commandName = `${kind}_capture`;
    const replay = await invoke(h, commandName, input);
    assert.equal(replay.capture.id, capture_id);
    if (kind === 'promote') assert.equal(replay.capture.promoted_objective_id, objective_id);
    assert.deepEqual(h.durableView(replay.workspace), h.durableView(before));
    const changed = { ...input, [kind === 'promote' ? 'title' : 'text']: 'Different synthetic request' };
    const code = await h.evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(commandName)}, ${JSON.stringify({ input: changed })}).then(() => null, error => error.code)`);
    assert.equal(code, 'command_conflict');
  }
  assert.deepEqual(h.durableView(await h.workspace()), h.durableView(before));
  h.checks.push('Native capture and promotion replay recover the same records after restart without a generation change and reject altered payloads');
}

export async function verifyInbox(h, before, timed) {
  const { evaluate, key, clickButton, typeAt, until, workspace, root, exportFile, checks } = h;
  await verifyUpgrade(h, before);

  const input = async (id, text) => {
    await until(() => evaluate(`document.getElementById('${id}')?.getClientRects().length`), `visible ${id}`);
    await evaluate(`document.getElementById('${id}').focus()`);
    await typeAt(id, text);
  };
  async function choose(id, value) {
    await until(() => evaluate(`document.getElementById('${id}')?.matches('select:enabled')`), `enabled ${id}`);
    assert.equal(await evaluate(`(() => {
      const select = document.getElementById('${id}');
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return select.value;
    })()`), value);
  }
  async function onlyRow(id) {
    await until(() => evaluate(`(() => {
      const rows = document.querySelectorAll('.capture-row[data-capture-id]');
      return rows.length === 1 && rows[0].dataset.captureId === ${JSON.stringify(id)};
    })()`), 'one matching inbox row');
  }
  async function update(id, button, saved) {
    await clickButton(button);
    await until(async () => saved((await workspace()).inbox.captures.find(c => c.id === id)), `persist ${button}`);
  }
  async function screenshot(name) {
    const result = await h.clientSend('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(root, name), Buffer.from(result.data, 'base64'));
  }

  const selected = before.selected_objective_id;
  const project = before.objectives.find(o => o.id === selected).project_id;
  const idea = 'Prototype the synthetic diagram';
  const original = 'Review the synthetic checklist';
  const edited = 'Review the revised synthetic checklist';
  await clickButton('Quick capture');
  await until(() => evaluate("document.activeElement.id === 'capture-text'"), 'focus on quick capture');
  await key('Escape', 'Escape', 27);
  await until(() => evaluate("document.activeElement.textContent.trim() === 'Quick capture'"), 'restored Quick capture focus');
  assert.equal((await workspace()).inbox.captures.length, 0);

  const task = await capture(h, original, timed);
  const source = await capture(h, idea, timed);
  const two = await workspace();
  await h.closeApplication();
  await h.launch();
  assert.deepEqual(h.durableView(await workspace()), h.durableView(two));
  await clickButton('Inbox');
  await timed('inbox_search_ui', async () => {
    await input('inbox-search', 'CHECKLIST');
    await onlyRow(task);
  });
  await shortcut(h);
  assert.equal(await evaluate('document.activeElement.id'), 'inbox-search');
  await clickButton('Edit');
  await input('capture-text', edited);
  await key('Escape', 'Escape', 27);
  await clickButton('Keep editing');
  await until(() => evaluate("document.activeElement.id === 'capture-text'"), 'return to preserved capture draft');
  assert.equal(await evaluate("document.activeElement.value"), edited);
  assert.equal((await workspace()).generation, two.generation);
  // A second writer changes the generation while the editor owns a draft.
  // Return focus to its prior destination before testing a rejected stale save.
  const unfocused = await invoke(h, 'select_objective', { expected_generation: two.generation, id: null });
  const refocused = await invoke(h, 'select_objective', { expected_generation: unfocused.generation, id: selected });
  await clickButton('Save changes');
  await clickButton('Refresh and keep draft');
  await until(() => evaluate("document.querySelector('[role=dialog] [role=status]')?.textContent.includes('refreshed')"), 'review after stale edit');
  assert.equal(await evaluate("document.getElementById('capture-text').value"), edited);
  assert.deepEqual(h.durableView(await workspace()), h.durableView(refocused));
  await update(task, 'Save changes', c => c.text === edited && c.original_text === original);
  await onlyRow(task);
  await update(task, 'Mark done', c => c.completed);
  await choose('inbox-filter', 'completed');
  await onlyRow(task);
  await update(task, 'Archive', c => c.completed && c.archived);
  await choose('inbox-filter', 'archived');
  await onlyRow(task);
  await update(task, 'Restore', c => c.completed && !c.archived);
  await choose('inbox-filter', 'completed');
  await onlyRow(task);
  await update(task, 'Reopen', c => !c.completed);
  await choose('inbox-filter', 'inbox');
  await onlyRow(task);
  await clickButton('Link');
  await choose('capture-objective', selected);
  await update(task, 'Link objective', c => c.linked_objective_id === selected);
  await choose('inbox-filter', 'organized');
  await onlyRow(task);
  const linked = await workspace();
  for (const field of ['selected_objective_id', 'actions', 'notes', 'progress', 'world', 'daily']) assert.deepEqual(linked[field], before[field]);
  checks.push('Installed keyboard save, cancel, restart, search, guarded stale edit, complete, archive, restore, reopen and link preserve focus, original text and reward history');

  await choose('inbox-filter', 'inbox');
  await input('inbox-search', 'diagram');
  await onlyRow(source);
  await clickButton('Promote');
  await choose('capture-project', project);
  assert.equal(await evaluate("document.getElementById('capture-title').value"), idea);
  assert.equal(await evaluate("document.getElementById('capture-criterion').value"), '');
  const title = 'Prepare the synthetic diagram';
  const criterion = 'The diagram labels its input and output.';
  await input('capture-title', title);
  await input('capture-criterion', criterion);
  assert.equal((await workspace()).generation, linked.generation);
  await h.resizeWindow(660, 850);
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
  await screenshot('inbox-promote-narrow.png');
  await h.resizeWindow(1080, 820);
  await timed('capture_promote_ui', () => update(source, 'Create objective', c => c.promoted_objective_id));
  const promoted = await workspace();
  const destination = promoted.inbox.captures.find(c => c.id === source).promoted_objective_id;
  const objective = promoted.objectives.find(o => o.id === destination);
  assert.deepEqual([objective.title, objective.project_id, objective.criterion], [title, project, criterion]);
  assert.equal(promoted.objectives.length, before.objectives.length + 1);
  assert.equal(promoted.selected_objective_id, selected);
  assert.equal(promoted.progress.criteria.find(c => c.parent_id === destination).state, 'draft');
  assert.equal(promoted.progress.slots.find(s => s.parent_id === destination).allocation_locked, false);
  assert.equal(promoted.inbox.captures.length, 2);
  assert.equal(promoted.inbox.commands.length, 3);
  await clickButton('Focus objective');
  await until(async () => (await workspace()).selected_objective_id === destination, 'explicit focus after promotion');
  await invoke(h, 'select_objective', { expected_generation: (await workspace()).generation, id: selected });
  await h.closeApplication();
  await h.launch();
  await verifyInboxReplay(h);

  const full = await exportFile('daily-before-flow.json');
  assert.equal(full.schema_version, 9);
  assert.deepEqual(full.inbox, promoted.inbox);
  // Removing only the explicitly allowed records from this copy must leave
  // every pre-existing Work, progress, study, and world record unchanged.
  const prior = structuredClone(full);
  prior.inbox = before.inbox;
  prior.objectives = prior.objectives.filter(o => o.id !== destination);
  prior.daily.objectives = prior.daily.objectives.filter(o => o.objective_id !== destination);
  assert.equal(prior.progress.registry_revision, before.progress.registry_revision + 1);
  prior.progress.registry_revision--;
  for (const field of ['parents', 'criteria', 'slots']) {
    assert.equal(prior.progress[field].length, before.progress[field].length + 1);
    prior.progress[field] = prior.progress[field].filter(row => row.parent_id !== destination);
  }
  assert.deepEqual(prior, before);
  assert.ok(await evaluate(`Array.from(document.querySelectorAll('.objective-context li')).some(item => item.textContent.includes(${JSON.stringify(edited)}))`));
  await clickButton('Inbox');
  await choose('inbox-filter', 'organized');
  await until(() => evaluate("document.querySelectorAll('.capture-row[data-capture-id]').length === 2"), 'linked and promoted items inspectable');
  await screenshot('inbox-organized.png');
  await clickButton('Close inbox');
  checks.push('Installed promotion has explicit title and criterion, adds one draft without auto-focus or issuance, supports explicit focus and keeps linked and promoted captures inspectable');

  const legacyPath = path.join(root, 'inbox-unsafe-v5.json');
  const legacy = { ...before, schema_version: 5 };
  delete legacy.inbox;
  delete legacy.flow;
  delete legacy.routines;
  delete legacy.identity;
  await writeFile(legacyPath, JSON.stringify(legacy));
  const beforeUnsafe = await workspace();
  await clickButton('Import records');
  h.nativeDialog('Preview an Ascension export', 'Select', legacyPath);
  await until(() => evaluate("Array.from(document.querySelectorAll('[role=alert]')).some(e => /capture history/i.test(e.textContent))"), 'legacy v5 erasure rejection');
  await h.ready();
  assert.deepEqual(h.durableView(await workspace()), h.durableView(beforeUnsafe));
  checks.push('An authentic pre-inbox v5 export cannot erase stored captures or promotion history');
  return full;
}
