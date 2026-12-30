// Optional compatibility rehearsal using only a completed synthetic restore run.
// Never open the source profile in SQLite or pass its location to the app.
import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, readdir, realpath, rename } from 'node:fs/promises';
import path from 'node:path';

export async function verifyPreviousBuild(runId, { root, profile, launch, closeApplication, exportFile, checks, until }) {
  assert.match(runId, /^[a-f0-9]{32}$/);
  const source = path.join(path.dirname(root), 'native-' + runId);
  assert.notEqual(source, root);
  async function owned(...parts) {
    const file = path.join(source, ...parts);
    assert.equal(await realpath(file), file, 'Previous synthetic run must not redirect to another location');
    return file;
  }
  const config = JSON.parse(await readFile(await owned('tauri.conf.json'), 'utf8'));
  assert.equal(config.identifier, 'io.ascension.verification.r' + runId);
  assert.equal(config.app.appDirectoriesOverride, path.join(source, 'profile'));
  const result = JSON.parse(await readFile(await owned('native-result.json'), 'utf8'));
  assert.equal(result.passed, true);
  assert.ok(result.restore_stress, 'Previous run must have completed restore stress testing');
  const expected = await readFile(await owned('daily-complete.json'));
  assert.equal(JSON.parse(expected).schema_version, 9);

  // The stress harness set this closed profile aside before the first restore.
  // Keep any committed WAL pages and all of its recovery points together.
  const prior = 'restore-stress-inherited-profile';
  const entries = await readdir(await owned(prior));
  assert.ok(entries.includes('ascension.sqlite3'));
  await mkdir(profile);
  for (const name of ['ascension.sqlite3', 'ascension.sqlite3-wal', 'ascension.sqlite3-shm']) {
    if (entries.includes(name)) await copyFile(await owned(prior, name), path.join(profile, name));
  }
  const backups = path.join(profile, 'backups');
  await mkdir(backups);
  const points = (await readdir(await owned(prior, 'backups'))).sort();
  assert.ok(points.some(name => /^daily-v1-\d{4}-\d{2}-\d{2}\.sqlite3$/.test(name)));
  for (const name of points) await copyFile(await owned(prior, 'backups', name), path.join(backups, name));

  for (const name of ['previous-open.json', 'previous-reopened.json']) {
    await launch();
    await exportFile(name);
    await closeApplication();
    assert.ok(expected.equals(await readFile(path.join(root, name))), 'Complete previous export must survive opening and restart');
  }
  assert.deepEqual((await readdir(backups)).sort(), points, 'Opening the same schema must not migrate it');
  for (const name of points) {
    const original = await readFile(await owned(prior, 'backups', name));
    assert.ok(original.equals(await readFile(path.join(backups, name))), 'Existing recovery point must stay intact');
  }
  await until(async () => { await rename(profile, path.join(root, 'previous-profile')); return true; }, 'previous profile released');
  checks.push('A copy of the previous build’s synthetic SQLite profile preserved the exact v9 export and every recovery point on open and restart.');
}
