// Installed Project Flow checks use the same isolated WebView2 and disposable
// database as the Inbox, then pass the full result into the recovery drills.
import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dropEmptyRoutines } from './native-routines.mjs';

// Only called inside transactions on closed, synthetic migration fixtures.
export function dropEmptyFlow(db) {
  dropEmptyRoutines(db);
  for (const table of ['flow_steps', 'flow_references']) {
    assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0);
  }
  db.exec('DROP TABLE flow_steps; DROP TABLE flow_references; DROP INDEX flow_action_owner');
}

async function verifyUpgrade(h, before) {
  assert.deepEqual(before.flow, { steps: [], references: [] });
  const previous = await h.workspace();
  const files = new Set(await readdir(h.backupsRoot));
  await h.closeApplication();
  const db = new DatabaseSync(path.join(h.root, 'profile', 'ascension.sqlite3'));
  try {
    db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    dropEmptyFlow(db);
    db.exec('PRAGMA user_version=7; COMMIT');
  } finally { db.close(); }
  await h.launch();
  const copies = (await readdir(h.backupsRoot)).filter(name =>
    name.startsWith('before-migration-') && name.endsWith('.sqlite3') && !files.has(name));
  assert.equal(copies.length, 1);
  const backup = new DatabaseSync(path.join(h.backupsRoot, copies[0]), { readOnly: true });
  try {
    assert.equal(backup.prepare('PRAGMA user_version').get().user_version, 7);
    assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check, 'ok');
    assert.deepEqual(backup.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM captures').get().n, before.inbox.captures.length);
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM capture_commands').get().n, before.inbox.commands.length);
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM work_checkpoints').get().n, before.daily.checkpoints.length);
  } finally { backup.close(); }
  assert.deepEqual(h.durableView(await h.workspace()), h.durableView(previous));
  assert.deepEqual(await h.exportFile('flow-after-migration.json'), before);
  h.checks.push('The installed v7 to v10 migration backs up existing records, preserves all identities and generation and creates no extra actions');
}

export async function verifyFlow(h, before, timed) {
  const { evaluate, key, clickButton, typeAt, until, workspace, root, checks } = h;
  await verifyUpgrade(h, before);
  const selected = before.selected_objective_id;
  const previous = before.actions.find(action => action.objective_id === selected);
  assert.ok(previous && before.daily.checkpoints.some(c => c.action_id === previous.id));
  const row = id => `.flow-queue [data-step-id="${id}"]`;
  const step = (value, id) => value.flow.steps.find(entry => entry.id === id);
  const active = value => value.flow.steps.find(entry => entry.current_action_id === previous.id);
  const queueIds = value => value.flow.steps.filter(s => s.current_action_id === null)
    .sort((a, b) => a.position - b.position).map(s => s.id);
  const visibleIds = () => evaluate("Array.from(document.querySelectorAll('.flow-queue [data-step-id]'), e => e.dataset.stepId)");

  // Scope repeated controls to their exact row. Poll for readiness, then press
  // Enter once. A slow commit must never cause a second activation.
  async function press(name, scope = '[role=dialog]') {
    await until(() => evaluate(`(() => {
      const buttons = Array.from(document.querySelectorAll(${JSON.stringify(scope + ' button')}))
        .filter(e => e.textContent.trim() === ${JSON.stringify(name)} && e.matches(':enabled') && e.getClientRects().length);
      if (buttons.length !== 1) return false;
      buttons[0].scrollIntoView({block:'center'});
      buttons[0].focus();
      return document.activeElement === buttons[0];
    })()`), `focus on ${scope} ${name}`);
    await key('Enter', 'Enter', 13);
  }
  async function input(id, value) {
    await until(() => evaluate(`(() => {
      const e = document.getElementById('${id}');
      if (!e?.getClientRects().length || e.matches(':disabled') || e.readOnly) return false;
      e.focus();
      return document.activeElement === e;
    })()`), `editable ${id}`);
    await typeAt(id, value);
    assert.equal(await evaluate(`document.getElementById('${id}').value`), value);
  }
  async function commit(name, saved, scope) {
    await press(name, scope);
    return until(async () => {
      const result = await workspace();
      return saved(result) && result;
    }, `stored ${name}`);
  }
  async function add(description, stop) {
    await press('Add step');
    await input('flow-description', description);
    await input('flow-stop', stop);
    const saved = await commit('Save step', w => w.flow.steps.some(s => s.description === description));
    const matches = saved.flow.steps.filter(s => s.description === description);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].stop_condition, stop);
    return matches[0].id;
  }
  async function screenshot(name) {
    const image = await h.clientSend('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(root, name), Buffer.from(image.data, 'base64'));
  }

  await clickButton('Project flow');
  const first = await timed('flow_add_step_ui', () => add('Compare synthetic examples.', 'Both examples have labels.'));
  const second = await add('Draw the example.', 'The diagram has labels.');
  assert.deepEqual(queueIds(await workspace()), [first, second]);
  await press('Edit step', row(second));
  const title = 'Draw the revised synthetic example.';
  const stop = 'The revised diagram labels both inputs.';
  await input('flow-description', title);
  await input('flow-stop', stop);
  const edited = await commit('Save step', w => step(w, second)?.description === title);
  assert.equal(step(edited, second).stop_condition, stop);
  const moved = await commit('Move up', w => step(w, second)?.position === 0, row(second));
  assert.deepEqual(queueIds(moved), [second, first]);
  await until(async () => (await visibleIds())[0] === second, 'new queue order visible');
  assert.deepEqual(await visibleIds(), [second, first]);
  // A second window still has the previous generation and original order.
  const stale = { expected_generation: edited.generation, objective_id: selected,
    change: { kind: 'reorder', step_ids: [first, second] } };
  const code = await evaluate(`window.__TAURI_INTERNALS__.invoke('change_flow', ${JSON.stringify({ input: stale })}).then(() => null, error => error.code)`);
  assert.equal(code, 'conflict');
  assert.deepEqual(h.durableView(await workspace()), h.durableView(moved));
  checks.push('A stale reorder cannot replace the chosen sequence or advance the saved generation');

  const blocker = 'Waiting for the second synthetic example.';
  await press('Block', row(first));
  await input('flow-reason', blocker);
  const blocked = await commit('Save blocker', w => step(w, first)?.status === 'blocked');
  assert.equal(step(blocked, first).blocked_reason, blocker);
  await press('Add reference');
  await input('flow-label', 'Diagram notes');
  const location = 'https://example.invalid/diagram#inputs';
  await input('flow-location', location);
  const referenced = await commit('Save reference', w => w.flow.references.length === 1);
  const reference = referenced.flow.references[0];
  assert.equal(reference.objective_id, selected);
  assert.equal(reference.location, location);
  const referenceRow = `[data-reference-id="${reference.id}"]`;
  await until(() => evaluate(`document.querySelector('${referenceRow}')?.textContent.includes(${JSON.stringify(location)})`), 'visible reference');
  assert.equal(await evaluate(`document.querySelector('${referenceRow} a') !== null`), false);
  await press('Edit reference', referenceRow);
  await input('flow-label', 'Input diagram notes');
  const revised = await commit('Save reference', w => w.flow.references[0]?.label === 'Input diagram notes');
  assert.equal(revised.flow.references[0].id, reference.id);
  assert.equal(revised.flow.references[0].location, location);
  checks.push('Keyboard adds, edits and reorders queued actions, blocks a step with an explanation and edits an inert text reference in place');

  const waiting = 'Waiting for a synthetic input label.';
  await press('Block', '.flow-current');
  await input('flow-reason', waiting);
  const paused = await commit('Save blocker', w => active(w)?.status === 'blocked');
  assert.equal(active(paused).blocked_reason, waiting);
  await press('Close project flow');
  await until(() => evaluate("!document.querySelector('[role=dialog]') && document.querySelector('.saved-action .flow-status')?.textContent === 'Blocked'"), 'blocked current action in Work');
  assert.equal(await evaluate("document.querySelector('.saved-action .flow-blocked-reason')?.textContent"), waiting);
  assert.equal(await evaluate("document.querySelector('.saved-action h3')?.textContent"), previous.description);
  await screenshot('flow-work-blocked.png');
  await clickButton('Project flow');
  const resumed = await commit('Unblock', w => active(w)?.status === 'ready', '.flow-current');
  assert.equal(active(resumed).blocked_reason, null);
  assert.equal(step(resumed, first).blocked_reason, blocker);
  checks.push('Work shows the current blocker and its reason. Clearing it leaves the independent queued blocker intact');

  const done = await commit('Mark done', w => active(w)?.status === 'done', '.flow-current');
  const oldId = active(done).id;
  await commit('Reopen', w => active(w)?.status === 'ready', '.flow-current');
  const finished = await commit('Mark done', w => active(w)?.status === 'done', '.flow-current');
  assert.equal(active(finished).id, oldId);
  assert.deepEqual(queueIds(finished), [second, first]);
  assert.deepEqual(finished.actions, before.actions);
  assert.deepEqual(finished.progress, before.progress);
  await press('Make current', row(second));
  await h.resizeWindow(660, 850);
  await until(() => evaluate("Array.from(document.querySelectorAll('[role=dialog] button')).some(b => b.textContent.trim() === 'Confirm switch')"), 'switch confirmation');
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
  await screenshot('flow-switch-narrow.png');
  assert.deepEqual(h.durableView(await workspace()), h.durableView(finished));
  await h.resizeWindow(1080, 820);
  const switched = await timed('flow_make_current_ui', () => commit('Confirm switch', w => active(w)?.id === second));
  assert.equal(active(switched).description, null);
  assert.equal(active(switched).stop_condition, null);
  assert.equal(active(switched).position, null);
  const displaced = step(switched, oldId);
  assert.deepEqual(queueIds(switched), [oldId, first]);
  assert.deepEqual([displaced.status, displaced.description, displaced.stop_condition], ['done', previous.description, previous.stop_condition]);
  const current = switched.actions.find(action => action.id === previous.id);
  assert.deepEqual(current, { ...previous, description: title, stop_condition: stop, revision: previous.revision + 1, updated_at: current.updated_at });
  await until(async () => (await visibleIds())[0] === oldId, 'outgoing action in chosen queue position');
  await evaluate("document.querySelector('.flow-current').scrollIntoView({block:'start'})");
  await screenshot('flow-queue.png');
  await press('Close project flow');
  await until(() => evaluate(`!document.querySelector('[role=dialog]') && document.querySelector('.saved-action h3')?.textContent === ${JSON.stringify(title)}`), 'chosen action visible in Work');
  checks.push('Completing and reopening never advance Work. Explicit switching preserves the saved action ID and moves the completed step back into the chosen queue position');

  await h.closeApplication();
  await h.launch();
  assert.deepEqual(h.durableView(await workspace()), h.durableView(switched));
  assert.equal(await evaluate("document.querySelector('.saved-action h3')?.textContent"), title);
  const full = await h.exportFile('daily-before-routines.json');
  assert.equal(full.schema_version, 9);
  assert.deepEqual(full.flow, switched.flow);
  assert.deepEqual(full.actions, before.actions.map(action => action.id === previous.id ? current : action));
  assert.deepEqual({ ...full, actions: before.actions, flow: before.flow }, before);
  checks.push('Offline restart and complete export preserve action order, blocker, reference and selection with exact notes, checkpoints, Inbox, reward history, frozen studies and World');

  const legacy = { ...before, schema_version: 6 };
  delete legacy.flow;
  delete legacy.routines;
  delete legacy.identity;
  const legacyPath = path.join(root, 'flow-unsafe-v6.json');
  await writeFile(legacyPath, JSON.stringify(legacy));
  const baseline = await workspace();
  await clickButton('Import records');
  h.nativeDialog('Preview an Ascension export', 'Select', legacyPath);
  await until(() => evaluate("Array.from(document.querySelectorAll('[role=alert]')).some(e => /project flow/i.test(e.textContent))"), 'v6 erasure rejection');
  await h.ready();
  assert.deepEqual(h.durableView(await workspace()), h.durableView(baseline));
  checks.push('A v6 export with complete Inbox history cannot erase Project Flow records');
  return full;
}
