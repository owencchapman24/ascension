// Read only the synthetic profile already prepared by the installed daily checks.
import assert from 'node:assert/strict';

const dialog = '[role=dialog][aria-label="Weekly review"]';
const start = h => h.evaluate("document.querySelector('.weekly-review')?.dataset.weekStart");
const totals = h => h.evaluate("Array.from(document.querySelectorAll('.week-activity tbody tr'), row => Number(row.lastElementChild.textContent))");
const rows = (h, attribute) => h.evaluate(`Array.from(document.querySelectorAll('.weekly-review li[data-${attribute}-id]'),
  row => ({ id: row.getAttribute('data-${attribute}-id'), text: row.innerText }))`);

async function openReview(h) {
  const before = h.durableView(await h.workspace());
  await h.keyboard('Weekly review');
  await h.until(() => h.evaluate(`document.querySelector('${dialog}')?.contains(document.activeElement)
    && document.activeElement.textContent.trim() === 'Close review' && document.querySelector('main').inert`),
    'weekly review initial focus and inert Work');
  await h.key('Tab', 'Tab', 9);
  assert.ok(await h.evaluate(`document.querySelector('${dialog}').contains(document.activeElement)`));
  return before;
}

async function closeReview(h, before) {
  await h.key('Escape', 'Escape', 27);
  await h.until(() => h.evaluate(`!document.querySelector('[role=dialog]') && !document.querySelector('main').inert
    && document.activeElement.textContent.trim() === 'Weekly review'`), 'focus returns to Weekly review');
  assert.deepEqual(h.durableView(await h.workspace()), before, 'Review preserves all saved records, focus and generation');
}

export async function verifyEmptyWeeklyReview(h) {
  const before = await openReview(h);
  assert.equal(before.projects.length, 0);
  assert.deepEqual(await totals(h), [0, 0]);
  assert.deepEqual(await rows(h, 'checkpoint'), []);
  await h.keyboard('Routine activity', dialog);
  assert.deepEqual(await rows(h, 'routine'), []);
  await h.keyboard('Current priorities', dialog);
  assert.deepEqual(await rows(h, 'objective'), []);
  await closeReview(h, before);
  h.checks.push('Weekly review opens without a project or routines, creates no entries and returns keyboard focus to Work.');
}

export async function verifyWeeklyReview(h, restored = false) {
  const before = await openReview(h);
  const monday = await start(h);
  assert.equal(new Date(monday).getUTCDay(), 1);
  const previous = new Date(Date.parse(monday) - 7 * 86_400_000).toISOString().slice(0, 10);
  const navigate = async (label, week) => {
    await h.keyboard(label, dialog);
    await h.until(async () => (await start(h)) === week, label);
  };
  // The run may have crossed a local Monday since the first checkpoint.
  const [original, correction] = before.daily.checkpoints;
  assert.equal(correction.supersedes, original.id);
  const recorded = new Date(original.recorded_at);
  const originalDay = [recorded.getFullYear(), recorded.getMonth() + 1, recorded.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
  await navigate('Previous week', previous);
  if (originalDay >= monday) assert.deepEqual(await rows(h, 'checkpoint'), []);
  await navigate('Next week', monday);
  await navigate('Previous week', previous);
  await navigate('This week', monday);
  assert.ok(await h.evaluate(`Array.from(document.querySelectorAll('${dialog} button'))
    .some(button => button.textContent.trim() === 'Next week' && button.matches(':disabled'))`));
  if (originalDay < monday) await navigate('Previous week', previous);
  const checkpoints = await rows(h, 'checkpoint');
  assert.equal((await totals(h))[0], 1, 'The correction is not another checkpoint');
  assert.deepEqual(checkpoints.map(row => row.id), [correction.id]);
  assert.ok(checkpoints[0].text.includes(correction.note));
  assert.ok(!checkpoints[0].text.includes(original.note));
  if (!restored) await h.shot('weekly-review-checkpoints.png');

  const weekly = before.routines.occurrences.find(entry => entry.schedule.kind === 'weekly');
  const scheduled = before.routines.occurrences.find(entry => entry.schedule.kind === 'scheduled');
  if (weekly.period_start !== (await start(h))) await navigate('This week', monday);
  await h.keyboard('Routine activity', dialog);
  await h.until(async () => (await rows(h, 'routine')).some(row => row.id === weekly.routine_id), 'weekly routine in review');
  const routines = await rows(h, 'routine');
  const progress = routines.find(row => row.id === weekly.routine_id);
  assert.ok(progress.text.includes(weekly.title) && progress.text.includes('2 of 3'));
  const weeklyRow = `.weekly-review [data-routine-id="${weekly.routine_id}"]`;
  const completed = before.routines.occurrences.filter(item => item.status === 'done' && item.recorded_on >= weekly.period_start);
  assert.equal((await totals(h))[1], completed.length);
  await h.keyboard('Show entries', weeklyRow);
  const dates = await h.evaluate(`Array.from(document.querySelectorAll('${weeklyRow} time'), time => time.dateTime)`);
  assert.deepEqual(dates, [weekly.recorded_on, weekly.recorded_on]);
  await h.keyboard('Hide entries', weeklyRow);
  if (scheduled.recorded_on < weekly.period_start) await navigate('Previous week', previous);
  assert.ok((await rows(h, 'routine')).some(row => row.id === scheduled.routine_id && row.text.includes(scheduled.title)));
  if (!restored) {
    await h.resizeWindow(660, 850);
    assert.ok(await h.evaluate(`[document.documentElement, document.querySelector('${dialog}'), document.querySelector('.weekly-review')]
      .every(element => element.scrollWidth <= element.clientWidth + 1)`));
    await h.shot('weekly-review-routines-narrow.png');
    await h.resizeWindow(1080, 820);
  }

  await h.keyboard('Current priorities', dialog);
  const expected = before.daily.objectives.filter(item => item.status === 'active')
    .sort((a, b) => a.priority - b.priority).map(item => item.objective_id);
  await h.until(async () => (await rows(h, 'objective')).length === 10, 'first ten active priorities');
  if (!restored) await h.shot('weekly-review-priorities.png');
  await h.keyboard('Show 10 more', dialog);
  await h.until(async () => (await rows(h, 'objective')).length === expected.length, 'remaining active priorities');
  await h.until(() => h.evaluate(`document.activeElement?.dataset.objectiveId === ${JSON.stringify(expected[10])}
    && document.activeElement.getClientRects().length > 0`), 'focus on the first newly revealed priority');
  const priorities = await rows(h, 'objective');
  assert.deepEqual(priorities.map(row => row.id), expected);
  const action = before.actions.find(item => item.objective_id === before.selected_objective_id);
  const focused = priorities.find(row => row.id === action.objective_id);
  assert.ok(focused.text.includes(action.description) && focused.text.includes('In focus'));
  await closeReview(h, before);
  h.checks.push(restored
    ? 'Weekly review reproduces corrected checkpoints, routine history, current action and priority order after recovery and restart in a separate profile.'
    : 'Keyboard week navigation shows one corrected checkpoint, the original scheduled title, frozen 2 of 3 target and paged active priorities. The narrow review fits. Escape preserves selection and all records.');
}
