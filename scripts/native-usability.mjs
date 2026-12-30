// The caller supplies the isolated, installed WebView2 harness and synthetic
// chapters. A cancelable event probes the unload guard without closing a window.
import assert from 'node:assert/strict';

const unloadBlocked = h => h.evaluate("!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))");
const draftRows = h => h.evaluate("Array.from(document.querySelectorAll('.rr-draft-list li > span'), e => e.textContent)");

async function startSandboxDraft(h) {
  await h.clickButton('Explore sandbox layouts');
  const remove = await h.until(() => h.evaluate(`Array.from(document.querySelectorAll('.rr-draft-list button'))
    .find(e => e.textContent.startsWith('Remove '))?.textContent`), 'first placement in layout preview');
  const original = await draftRows(h);
  assert.ok(original.length > 1);
  await h.clickButton(remove);
  await h.until(() => h.evaluate(`Array.from(document.querySelectorAll('button'))
    .some(e => e.textContent === 'Save free layout' && !e.matches(':disabled'))`), 'valid unsaved sandbox edit');
  const draft = await draftRows(h);
  assert.deepEqual(draft, original.slice(1));
  return draft;
}

export async function verifyDraftNavigation(h) {
  const { workspace, keyboard, input, evaluate, until, key, shot, resizeWindow, checks } = h;
  const original = await workspace();
  const draft = 'Keep my next action while I try a different layout.';
  await until(async () => !(await unloadBlocked(h)), 'unload allowed before editing');
  await keyboard('Edit next action and note');
  await input('description', draft);
  await until(() => unloadBlocked(h), 'unload blocked while editing Work');
  await keyboard('World');
  const rows = await startSandboxDraft(h);
  await resizeWindow(660, 850);
  await keyboard('Chronicle');
  await until(() => evaluate(`!!document.getElementById('chronicle-heading') && ['Resume Work draft', 'Resume layout draft'].every(label =>
    Array.from(document.querySelectorAll('button')).some(e => e.textContent.trim() === label && e.getClientRects().length))`),
    'both draft shortcuts available in Chronicle');
  await evaluate('window.scrollTo(0, 0)');
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
  await shot('usability-drafts-narrow.png');
  async function resumeBothAndReload() {
    await keyboard('Resume layout draft');
    await until(() => evaluate("document.activeElement.id === 'layout-draft'"), 'layout focus restored');
    assert.deepEqual(await draftRows(h), rows);
    await keyboard('Resume Work draft');
    await until(() => evaluate("document.activeElement.id === 'description'"), 'next action focus restored');
    assert.equal(await evaluate("document.activeElement.value"), draft);
    await keyboard('Reload saved records');
    await until(() => evaluate(`document.querySelector('[role=dialog]')?.getAttribute('aria-label') === 'Keep your unsaved drafts?'
      && document.activeElement.textContent.trim() === 'Keep editing'`), 'guard protects both drafts by default');
  }
  await resumeBothAndReload();
  await shot('usability-guard-narrow.png');
  await key('Escape', 'Escape', 27);
  await until(() => evaluate("!document.querySelector('[role=dialog]') && document.activeElement.id === 'description'"), 'Escape keeps Work open');
  assert.equal(await evaluate("document.activeElement.value"), draft);
  await resumeBothAndReload();
  assert.deepEqual(await workspace(), original);
  await keyboard('Discard drafts and continue', '[role=dialog]');
  await h.notice('Saved records reloaded');
  await until(async () => !(await unloadBlocked(h)), 'unload allowed after discarding both drafts');
  assert.ok(await evaluate(`!document.getElementById('description') && !document.querySelector('[role=dialog]')
    && !Array.from(document.querySelectorAll('button')).some(e => e.textContent.trim() === 'Resume layout draft')`));
  assert.deepEqual(await workspace(), original);
  await resizeWindow(1080, 820);
  checks.push('At narrow width, keyboard shortcuts recover the exact unsaved next action and sandbox layout from Chronicle and Work. Escape keeps both. A synthetic unload is blocked while editing and allowed after explicit discard. All saved records stay unchanged.');
}

// Simulate another writer using a normal Rust command in the disposable River
// Compact sandbox just before the harness replaces it with the next fixture.
export async function verifyLayoutConflict(h, changeLayout) {
  const { workspace, evaluate, clickButton, until, checks } = h;
  const original = await workspace();
  await clickButton('World');
  const draft = await startSandboxDraft(h);
  await until(() => unloadBlocked(h), 'layout alone blocks unload');
  await changeLayout();
  const updated = await workspace();
  assert.notDeepEqual(updated.world.chapter.layout, original.world.chapter.layout);
  assert.deepEqual(updated.world.chapter.completion, original.world.chapter.completion);
  await clickButton('Reload province');
  await until(() => evaluate(`Array.from(document.querySelectorAll('[role=alert]'))
    .some(e => e.textContent.includes('The saved province changed'))`), 'stale layout warning');
  assert.deepEqual(await draftRows(h), draft);
  assert.ok(await evaluate(`Array.from(document.querySelectorAll('button'))
    .some(e => e.textContent === 'Save free layout' && e.matches(':disabled'))`));
  await evaluate("document.getElementById('layout-draft').scrollIntoView({ block: 'start' })");
  await h.shot('usability-layout-conflict.png');
  await clickButton('Discard layout preview');
  await until(async () => !(await unloadBlocked(h)), 'discard resolves layout conflict');
  assert.deepEqual(await workspace(), updated);
  checks.push('Reload after an external sandbox change keeps the original draft readable and disables Save. Explicit discard preserves the other writer’s layout and the original River Compact ending.');
}
