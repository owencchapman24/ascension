import assert from 'node:assert/strict';

// Use only the isolated renderer, including for the denied-write and retry paths.
// Shadow the entire clipboard object before opening the dialog so a regression
// cannot read the system clipboard. Never send a real copy keystroke.
export async function verifyHandoff(h, full) {
  const { evaluate, until, keyboard, key, input, shot, resizeWindow, checks, workspace, durableView } = h;
  const before = durableView(await workspace());
  const selected = full.selected_objective_id;
  const objective = full.objectives.find(item => item.id === selected);
  const action = full.actions.find(item => item.objective_id === selected);
  const correction = full.daily.checkpoints.find(item => item.objective_id === selected && item.supersedes);
  const reference = full.flow.references.find(item => item.objective_id === selected);
  assert.ok(objective && action && correction && reference);
  const checkbox = `document.getElementById(${JSON.stringify('context-reference-' + reference.id)})`;
  const basics = [
    'Objective', '  ' + objective.title, '',
    'Current action', '  ' + action.description, '',
    'Stop condition', '  ' + action.stop_condition,
  ].join('\n');
  const constraints = 'Use the two synthetic examples.\nKeep the input labels.';
  const expected = [
    basics, '', 'Recent checkpoint', '  ' + correction.note, '',
    'Constraints', '  Use the two synthetic examples.', '  Keep the input labels.', '',
    'References', '  - ' + reference.label, '    ' + reference.location,
  ].join('\n');

  async function checkDefaults() {
    await until(() => evaluate("document.querySelector('[role=dialog] #context-checkpoint:enabled') !== null"), 'handoff choices');
    assert.deepEqual(await evaluate(`(() => {
      const select = document.getElementById('context-checkpoint');
      return [select.value, Array.from(select.options, option => option.value),
        document.getElementById('context-constraints').value,
        ${checkbox}.checked];
    })()`), ['', ['', correction.id], '', false]);
  }
  async function preview(text) {
    await keyboard('Preview context');
    const shown = await until(() => evaluate(`(() => {
      const area = document.querySelector('[role=dialog] #context-preview');
      return area?.readOnly && area.getClientRects().length && area.value;
    })()`), 'read-only handoff preview');
    assert.equal(shown, text);
    assert.equal(await evaluate("document.querySelector('[role=dialog] a')"), null);
  }
  async function closed() {
    await until(() => evaluate(`!document.querySelector('[role=dialog]')
      && document.activeElement.textContent.trim() === 'Copy project context'`), 'handoff launcher focus');
  }

  const writeAvailable = await evaluate("typeof navigator.clipboard?.writeText === 'function'");
  await evaluate(`(() => {
    if (Object.hasOwn(navigator, 'clipboard')) throw new Error('Unexpected clipboard override');
    const attempts = [];
    const clipboard = { attempts, async writeText(value) {
      attempts.push(value);
      if (attempts.length === 1) throw new DOMException('Synthetic denial', 'NotAllowedError');
    } };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  })()`);
  try {
    await keyboard('Copy project context');
    await checkDefaults();
    await preview(basics);
    await keyboard('Edit selection');
    await checkDefaults();
    checks.push('Context preview defaults to the focused objective, saved action and stopping condition. The superseded checkpoint is unavailable.');

    await evaluate(`(() => {
      const select = document.getElementById('context-checkpoint');
      select.value = ${JSON.stringify(correction.id)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await input('context-constraints', constraints);
    await evaluate(`${checkbox}.focus()`);
    await key(' ', 'Space', 32);
    await until(() => evaluate(`${checkbox}.checked`), 'selected handoff reference');
    await shot('handoff-choices.png');
    await preview(expected);
    await resizeWindow(660, 850);
    assert.ok(await evaluate(`[document.documentElement, document.querySelector('[role=dialog]')]
      .every(element => element.scrollWidth <= element.clientWidth + 1)`));
    await shot('handoff-preview-narrow.png');
    await resizeWindow(1080, 820);
    assert.deepEqual(await evaluate('navigator.clipboard.attempts'), []);
    checks.push('An explicit corrected checkpoint, multiline constraints and selected plain-text reference appear exactly in the preview. No write occurs before confirmation.');

    await keyboard('Copy to clipboard');
    await until(() => evaluate(`(() => {
      const area = document.getElementById('context-preview');
      return document.activeElement === area && area.selectionStart === 0 && area.selectionEnd === area.value.length
        && document.querySelector('[role=dialog]').innerText.includes('Ctrl+C');
    })()`), 'selected manual copy fallback');
    assert.deepEqual(await evaluate('navigator.clipboard.attempts'), [expected]);
    await keyboard('Copy to clipboard');
    await h.notice('Copied to clipboard.');
    await keyboard('Close');
    await closed();
    checks.push('A simulated clipboard denial selects the full preview for manual copy. Retrying sends exactly the same text to the isolated write stub. WebView2 writeText available: ' + writeAvailable);

    await keyboard('Copy project context');
    await checkDefaults();
    await key('Escape', 'Escape', 27);
    await closed();
    assert.deepEqual(await evaluate('navigator.clipboard.attempts'), [expected, expected]);
    assert.deepEqual(durableView(await workspace()), before);
    checks.push('Closing clears all handoff choices, restores keyboard focus and leaves the workspace and generation unchanged.');
  } finally {
    await evaluate('delete navigator.clipboard');
  }
}
