// Exercise the packaged UI and Rust commands with the harness's isolated profile.
import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dropEmptyIdentity } from './native-identity.mjs';

// Only used in a transaction on a closed synthetic migration fixture.
export function dropEmptyRoutines(db) {
  dropEmptyIdentity(db);
  for (const table of ['routine_occurrences', 'routine_definitions']) {
    assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0);
  }
  db.exec('DROP TABLE routine_occurrences; DROP TABLE routine_definitions');
}

async function verifyUpgrade(h, before) {
  assert.deepEqual(before.routines, { definitions: [], occurrences: [] });
  const prior = h.durableView(await h.workspace());
  const files = new Set(await readdir(h.backupsRoot));
  await h.closeApplication();
  const db = new DatabaseSync(path.join(h.root, 'profile', 'ascension.sqlite3'));
  try {
    db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    dropEmptyRoutines(db);
    db.exec('PRAGMA user_version=8; COMMIT');
  } finally { db.close(); }
  await h.launch();
  const copies = (await readdir(h.backupsRoot)).filter(name =>
    name.startsWith('before-migration-') && name.endsWith('.sqlite3') && !files.has(name));
  assert.equal(copies.length, 1);
  const backup = new DatabaseSync(path.join(h.backupsRoot, copies[0]), { readOnly: true });
  try {
    assert.equal(backup.prepare('PRAGMA user_version').get().user_version, 8);
    assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check, 'ok');
    assert.deepEqual(backup.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM flow_steps').get().n, before.flow.steps.length);
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM flow_references').get().n, before.flow.references.length);
    assert.equal(backup.prepare('SELECT generation FROM workspace_state').get().generation, prior.generation);
  } finally { backup.close(); }
  assert.deepEqual(h.durableView(await h.workspace()), prior);
  assert.deepEqual(await h.exportFile('routines-after-migration.json'), before);
  h.checks.push('Installed migration from v8 to v10 preserves the complete export and generation, backs up Project Flow and creates no routines');
}

const row = id => `[data-routine-id="${id}"]`;
const definition = (w, id) => w.routines.definitions.find(item => item.id === id);
const entries = (w, id) => w.routines.occurrences.filter(item => item.routine_id === id).sort((a, b) => a.slot - b.slot);

export async function verifyRoutines(h, before, timed) {
  const { evaluate, until, keyboard, input, key, shot, workspace, checks, durableView } = h;
  await verifyUpgrade(h, before);
  const baseline = durableView(await workspace());
  async function commit(label, saved, id) {
    await keyboard(label, id ? row(id) : '[role=dialog]');
    const result = await until(async () => {
      const current = await workspace();
      return saved(current) && current;
    }, `saved routine change ${label}`);
    assert.deepEqual({ ...durableView(result), generation: baseline.generation, routines: baseline.routines }, baseline);
    return result;
  }

  await keyboard('Routines');
  await keyboard('Add routine');
  const title = 'Review the diagram';
  await input('routine-title', title);
  await shot('routine-scheduled-editor.png');
  const created = await timed('routine_create_ui', () => commit('Save routine', w => w.routines.definitions.length === 1));
  const [scheduled] = created.routines.definitions;
  assert.equal(scheduled.title, title);
  assert.deepEqual(scheduled.schedule, { kind: 'scheduled', weekdays: [1, 2, 3, 4, 5, 6, 7], keep_open: false });
  assert.deepEqual(created.routines.occurrences, []);
  const skipped = await commit('Skip', w => entries(w, scheduled.id)[0]?.status === 'skipped', scheduled.id);
  const [first] = entries(skipped, scheduled.id);
  assert.equal(first.period_start, scheduled.starts_on);
  assert.equal(first.recorded_on, first.period_start);
  assert.equal(first.slot, 1);
  await commit('Reopen', w => entries(w, scheduled.id)[0]?.status === 'open', scheduled.id);
  const done = await commit('Mark done', w => entries(w, scheduled.id)[0]?.status === 'done', scheduled.id);
  const [reused] = entries(done, scheduled.id);
  assert.equal(done.routines.occurrences.length, 1);
  assert.equal(reused.id, first.id);
  assert.equal(reused.revision, first.revision + 2);
  await keyboard('Edit', row(scheduled.id));
  const renamed = 'Review the updated diagram';
  await input('routine-title', renamed);
  const edited = await commit('Save routine', w => definition(w, scheduled.id)?.title === renamed);
  assert.deepEqual(edited.routines.occurrences, done.routines.occurrences);
  assert.equal(reused.title, title);
  checks.push('Scheduled Skip, Reopen and Mark done use one identity and date. Editing the title leaves the recorded snapshot intact.');

  await keyboard('Add routine');
  const weeklyTitle = 'Sketch a new example';
  await input('routine-title', weeklyTitle);
  await until(() => evaluate("document.getElementById('routine-weekly')?.matches(':enabled')"), 'weekly option');
  await evaluate("document.getElementById('routine-weekly').focus()");
  await key(' ', 'Space', 32);
  await until(() => evaluate("document.getElementById('routine-target')?.value === '3'"), 'weekly target visible');
  await shot('routine-weekly-editor.png');
  const added = await commit('Save routine', w => w.routines.definitions.length === 2);
  const weekly = added.routines.definitions.find(item => item.title === weeklyTitle);
  assert.deepEqual(weekly.schedule, { kind: 'weekly', target: 3 });
  const progress = count => w => entries(w, weekly.id).filter(item => item.status === 'done').length === count;
  const one = await timed('routine_log_ui', () => commit('Log one', progress(1), weekly.id));
  const [slot] = entries(one, weekly.id);
  assert.equal(slot.slot, 1);
  assert.equal(new Date(slot.period_start).getUTCDay(), 1);
  const dayIndex = (Date.parse(slot.recorded_on) - Date.parse(slot.period_start)) / 86_400_000;
  assert.ok(dayIndex >= 0 && dayIndex < 7);
  const stale = { expected_generation: added.generation, expected_date: slot.recorded_on,
    change: { kind: 'record', routine_id: weekly.id, period_start: slot.period_start, slot: 1, status: 'done' } };
  const code = await evaluate(`window.__TAURI_INTERNALS__.invoke('change_routine', ${JSON.stringify({ input: stale })}).then(() => null, e => e.code)`);
  assert.equal(code, 'conflict');
  const wrongDate = { expected_generation: one.generation, expected_date: '2001-01-01',
    change: { ...stale.change, slot: 2 } };
  const dateCode = await evaluate(`window.__TAURI_INTERNALS__.invoke('change_routine', ${JSON.stringify({ input: wrongDate })}).then(() => null, e => e.code)`);
  assert.equal(dateCode, 'conflict');
  assert.deepEqual(durableView(await workspace()), durableView(one));
  checks.push('The installed command rejects a stale generation and a stale local date without logging another activity.');
  const undone = await commit('Undo last', progress(0), weekly.id);
  const [open] = entries(undone, weekly.id);
  assert.equal(open.id, slot.id);
  assert.equal(open.status, 'open');
  // An undo keeps the week's original target. Lower the future target to
  // one and check that this week still allows two activities on the same day.
  await keyboard('Edit', row(weekly.id));
  await input('routine-target', '1');
  const modified = await commit('Save routine', w => definition(w, weekly.id)?.schedule.target === 1);
  assert.deepEqual(modified.routines.occurrences, undone.routines.occurrences);
  await commit('Log one', progress(1), weekly.id);
  const two = await commit('Log one', progress(2), weekly.id);
  const recorded = entries(two, weekly.id);
  assert.equal(recorded[0].id, slot.id);
  assert.deepEqual(recorded.map(entry => [entry.period_start, entry.slot]), [[slot.period_start, 1], [slot.period_start, 2]]);
  assert.ok(recorded.every(entry => entry.recorded_on === slot.recorded_on && entry.schedule.target === 3));
  checks.push('A stale command is rejected. Undo and relog retain slot identity. Lowering the future target after undo preserves this week’s target and permits two entries on the same day.');

  const paused = await commit('Pause', w => definition(w, weekly.id)?.paused === true, weekly.id);
  assert.deepEqual(paused.routines.occurrences, two.routines.occurrences);
  const resumed = await commit('Resume', w => definition(w, weekly.id)?.paused === false, weekly.id);
  assert.deepEqual(resumed.routines.occurrences, two.routines.occurrences);
  await until(() => evaluate(`document.querySelector('${row(weekly.id)}')?.textContent.includes('Log one')`), 'resumed weekly target');
  await h.resizeWindow(660, 850);
  assert.ok(await evaluate(`[document.documentElement, document.querySelector('[role=dialog]')]
    .every(element => element.scrollWidth <= element.clientWidth + 1)`));
  await shot('routines-current-narrow.png');
  await h.resizeWindow(1080, 820);
  await keyboard('History', '[role=dialog]');
  await until(() => evaluate(`Array.from(document.querySelectorAll('.routine-history li'), e => e.textContent)
    .some(text => text.includes(${JSON.stringify(title)}))`), 'original scheduled title in history');
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.routine-history li'))
    .filter(e => e.textContent.includes(${JSON.stringify(weeklyTitle)})).length`), 2);
  await shot('routines-history.png');
  await evaluate("document.querySelector('.routine-history li:last-child').focus()");
  assert.ok(await evaluate("document.activeElement.matches('.routine-history li:last-child')"));
  await key('Tab', 'Tab', 9);
  await until(() => evaluate("document.activeElement.textContent.trim() === 'Current'"), 'Tab wraps from the last history row');
  await key('Tab', 'Tab', 9, 8);
  await until(() => evaluate("document.activeElement.textContent.trim() === 'Close routines'"), 'Shift+Tab wraps within History');
  checks.push('Tab from the final programmatically focused history row and Shift+Tab from Current stay inside the routines dialog.');
  await keyboard('Close routines', '[role=dialog]');
  await until(() => evaluate("!document.querySelector('[role=dialog]') && document.activeElement.textContent.trim() === 'Routines'"), 'launcher focus restored');
  assert.deepEqual(durableView(await workspace()), durableView(resumed));
  checks.push('Pause and resume preserve the weekly count. History shows the original title. The narrow dialog fits and closing restores focus.');

  await h.closeApplication();
  await h.launch();
  assert.deepEqual(durableView(await workspace()), durableView(resumed));
  const full = await h.exportFile('daily-before-identity.json');
  assert.equal(full.schema_version, 9);
  assert.deepEqual(full.routines, resumed.routines);
  assert.deepEqual({ ...full, routines: before.routines }, before);
  checks.push('Offline restart and v9 export preserve all routines and occurrences without changing Work, progress, study or World data.');

  const reversed = structuredClone(full);
  const [earlier, later] = entries(reversed, weekly.id);
  earlier.recorded_on = new Date(Date.parse(earlier.period_start) + 86_400_000).toISOString().slice(0, 10);
  later.recorded_on = later.period_start;
  const reversedPath = path.join(h.root, 'routines-reversed-v9.json');
  await writeFile(reversedPath, JSON.stringify(reversed));
  await h.clickButton('Import records');
  h.nativeDialog('Preview an Ascension export', 'Select', reversedPath);
  await until(() => evaluate("Array.from(document.querySelectorAll('[role=alert]')).some(e => /Weekly slots/i.test(e.textContent))"), 'reversed weekly dates rejected');
  await h.ready();
  assert.equal(await evaluate("!!document.querySelector('[role=dialog]')"), false);
  assert.deepEqual(durableView(await workspace()), durableView(resumed));
  checks.push('A v9 file with weekly slots dated in reverse order fails before replacement and leaves the original history intact.');

  const legacy = { ...before, schema_version: 7 };
  delete legacy.routines;
  delete legacy.identity;
  const legacyPath = path.join(h.root, 'routines-unsafe-v7.json');
  await writeFile(legacyPath, JSON.stringify(legacy));
  await h.clickButton('Import records');
  h.nativeDialog('Preview an Ascension export', 'Select', legacyPath);
  await until(() => evaluate("Array.from(document.querySelectorAll('[role=alert]')).some(e => /routine/i.test(e.textContent))"), 'v7 erasure rejection');
  await h.ready();
  assert.equal(await evaluate("!!document.querySelector('[role=dialog]')"), false);
  assert.deepEqual(durableView(await workspace()), durableView(resumed));
  checks.push('A v7 export with the full pre-routine history cannot erase routines or change the workspace generation.');
  return full;
}
