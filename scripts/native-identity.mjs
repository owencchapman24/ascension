// This module only runs after the harness verifies the disposable installation
// and its synthetic profile. All user-facing changes use normal app controls.
import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const style = { name: 'Rowan', title: 'Keeper of the Ferry', emblem: 'fox', crest: 'bridge', palette: 'clay' };

// Only called in a transaction on a closed synthetic migration fixture.
export function dropEmptyIdentity(db) {
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 10);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM stewards').get().n, 0);
  db.exec('DROP TABLE stewards');
}

async function verifyUpgrade(h, before) {
  assert.deepEqual(before.identity, { steward: null });
  const prior = await h.workspace();
  const files = new Set(await readdir(h.backupsRoot));
  await h.closeApplication();
  const db = new DatabaseSync(path.join(h.root, 'profile', 'ascension.sqlite3'));
  try {
    db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    dropEmptyIdentity(db);
    db.exec('PRAGMA user_version=9; COMMIT');
  } finally { db.close(); }
  await h.launch();
  const copies = (await readdir(h.backupsRoot)).filter(name =>
    name.startsWith('before-migration-') && name.endsWith('.sqlite3') && !files.has(name));
  assert.equal(copies.length, 1);
  const backup = new DatabaseSync(path.join(h.backupsRoot, copies[0]), { readOnly: true });
  try {
    assert.equal(backup.prepare('PRAGMA user_version').get().user_version, 9);
    assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check, 'ok');
    assert.deepEqual(backup.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM routine_occurrences').get().n, before.routines.occurrences.length);
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM world_commands').get().n, before.world.commands.length);
    assert.equal(backup.prepare('SELECT generation FROM workspace_state').get().generation, prior.generation);
  } finally { backup.close(); }
  assert.deepEqual(await h.workspace(), prior);
  assert.deepEqual(await h.exportFile('identity-after-migration.json'), before);
  h.checks.push('Installed v9 to v10 upgrade keeps the complete workspace and generation, backs up routines and construction history and starts with no steward.');
}

const saveCode = (h, input) => h.evaluate(`window.__TAURI_INTERNALS__.invoke('save_steward', ${JSON.stringify({ input })}).then(() => null, e => e.code)`);

export async function verifyStewardWithheld(h, phase) {
  const before = await h.workspace();
  assert.equal(await h.evaluate("!!document.querySelector('.rr-identity, [data-discovery-id], [data-inhabitant]')"), false);
  assert.equal(await saveCode(h, { expected_generation: before.generation, ...style }), 'study_active');
  assert.deepEqual(await h.workspace(), before);
  h.checks.push(`Active synthetic ${phase} withholds the steward and journal and rejects identity changes without writing.`);
}

async function checkWidth(h) {
  assert.ok(await h.evaluate(`[document.documentElement, document.querySelector('[role=dialog]')]
    .every(element => element.scrollWidth <= element.clientWidth + 1)`), 'Narrow identity view has no horizontal overflow');
}

// Check the journal at multiple points in the real construction history.
// The IDs must survive changing the layout and making a later sandbox.
export async function verifyJournal(h, count, route = null, screenshot = null) {
  const before = await h.workspace();
  const revision = before.world.chapter?.revision ?? 0;
  await h.until(() => h.evaluate(`document.querySelector('.river-reach')?.dataset.worldRevision === '${revision}'`), 'current chapter before journal');
  await h.clickButton('Settlement journal');
  await h.until(() => h.evaluate("document.querySelector('[role=dialog]')?.getAttribute('aria-label') === 'Settlement journal'"), 'open settlement journal');
  const journal = await h.evaluate(`(() => {
    const dialog = document.querySelector('[role=dialog]');
    return {
      inhabitants: dialog.querySelectorAll('[data-inhabitant]').length,
      ids: Array.from(dialog.querySelectorAll('[data-discovery-id]'), el => el.dataset.discoveryId).sort(),
      route: dialog.querySelector('[data-route]')?.dataset.route ?? null,
    };
  })()`);
  assert.equal(journal.inhabitants, 2);
  assert.equal(journal.ids.length, count);
  assert.equal(new Set(journal.ids).size, count);
  assert.ok(journal.ids.every(Boolean));
  assert.equal(journal.route, route);
  if (screenshot) {
    await checkWidth(h);
    await h.shot(screenshot);
  }
  await h.clickButton('Close journal');
  await h.until(() => h.evaluate("!document.querySelector('[role=dialog]') && document.activeElement.textContent.trim() === 'Settlement journal'"), 'journal focus restored');
  assert.deepEqual(await h.workspace(), before, 'Opening the journal creates no unlock or reward records');
  return journal.ids;
}

async function verifySavedStyle(h) {
  await h.until(() => h.evaluate("!document.querySelector('[role=dialog]') && document.querySelector('.rr-identity')?.textContent.includes('Rowan')"), 'saved steward displayed');
  const shown = await h.evaluate(`(() => {
    const panel = document.querySelector('.rr-identity');
    const { emblem, crest, palette } = panel.dataset;
    return { emblem, crest, palette, text: panel.textContent };
  })()`);
  assert.ok(shown.text.includes(style.title));
  for (const key of ['emblem', 'crest', 'palette']) assert.equal(shown[key], style[key]);
}

export async function verifyRestoredIdentity(h, ids) {
  await h.keyboard('World');
  await verifySavedStyle(h);
  assert.deepEqual(await verifyJournal(h, 4, 'beacon_mesh'), ids);
  await h.keyboard('Work');
}

export async function verifyIdentity(h, before, timed) {
  await verifyUpgrade(h, before);
  const baseline = await h.workspace();
  assert.equal(baseline.world.chapter.completion.route, 'beacon_mesh');
  await h.keyboard('World');
  await h.keyboard('Edit steward', '.rr-identity');
  await h.input('steward-name', style.name);
  await h.input('steward-title', style.title);
  for (const kind of ['emblem', 'crest', 'palette']) {
    const id = JSON.stringify(`steward-${kind}-${style[kind]}`);
    assert.ok(await h.evaluate(`(() => {
      const radio = document.getElementById(${id});
      radio.focus();
      return document.activeElement === radio;
    })()`));
    await h.key(' ', 'Space', 32);
    await h.until(() => h.evaluate(`document.getElementById(${id}).checked`), `selected ${kind}`);
  }
  await h.resizeWindow(660, 850);
  await checkWidth(h);
  await h.shot('identity-editor-narrow.png');
  assert.deepEqual(await h.workspace(), baseline, 'Style preview changes no records');
  await timed('steward_save_ui', async () => {
    await h.keyboard('Save steward', '[role=dialog]');
    await verifySavedStyle(h);
  });
  const saved = await h.workspace();
  const steward = saved.identity.steward;
  assert.ok(steward.id);
  assert.equal(steward.revision, 1);
  for (const [field, value] of Object.entries(style)) assert.equal(steward[field], value);
  assert.notEqual(saved.generation, baseline.generation);
  assert.deepEqual({ ...saved, generation: baseline.generation, identity: baseline.identity }, baseline);
  assert.equal(await saveCode(h, { ...style, name: 'Stale', expected_generation: baseline.generation }), 'conflict');
  assert.deepEqual(await h.workspace(), saved);
  h.checks.push('A narrow keyboard edit saves the steward, emblem, crest and palette. Preview and a stale command leave records untouched. No credits, chapter actions or Work edits follow.');
  const ids = await verifyJournal(h, 4, 'beacon_mesh', 'identity-journal-narrow.png');
  await h.resizeWindow(1080, 820);
  await h.evaluate("document.querySelector('.rr-identity').scrollIntoView({block:'center'})");
  await h.shot('identity-settlement.png');
  assert.deepEqual(await verifyJournal(h, 4, 'beacon_mesh', 'identity-journal.png'), ids);

  await h.closeApplication();
  await h.launch();
  assert.deepEqual(await h.workspace(), saved);
  await verifyRestoredIdentity(h, ids);
  const full = await h.exportFile('daily-complete.json');
  assert.equal(full.schema_version, 9);
  assert.deepEqual(full.identity, saved.identity);
  assert.deepEqual({ ...full, identity: before.identity }, before);
  h.checks.push('Offline restart preserves the saved steward, four distinct journal IDs, original Beacon Mesh ending and complete authority history.');

  const legacy = { ...before, schema_version: 8 };
  delete legacy.identity;
  const file = path.join(h.root, 'identity-unsafe-v8.json');
  await writeFile(file, JSON.stringify(legacy));
  await h.clickButton('Import records');
  h.nativeDialog('Preview an Ascension export', 'Select', file);
  await h.until(() => h.evaluate("Array.from(document.querySelectorAll('[role=alert]')).some(e => /cannot replace your steward/i.test(e.textContent))"), 'v8 erasure rejection');
  await h.ready();
  assert.equal(await h.evaluate("!!document.querySelector('[role=dialog]')"), false);
  assert.deepEqual(await h.workspace(), saved);
  h.checks.push('Preview rejects the otherwise identical v8 export before it can erase the steward.');
  return { full, ids };
}
