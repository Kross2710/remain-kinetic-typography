// Run from remotion/: node studio/test/workspace-shell-e2e.mjs
//
// Phase 4 Task 9: the focused workspace-shell suite. Covers the resizable panel
// shell (pointer + keyboard resize, bounds clamping, full-width Timeline), the
// collapsible Library rail, layout-pref persistence/recovery/reset, breakpoint
// continuity (playback position + cue selection survive the 781px swap), Player
// stability across panel resizes, Space/T guards around separators, and a
// screenshot matrix when STUDIO_WORKSPACE_SHOTS points at a directory.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {startStudioServer} from '../server.mjs';

const server = await startStudioServer({port: 0, dev: true, bindHost: '127.0.0.1'});
const base = `http://127.0.0.1:${server.address().port}`;
const shotDir = process.env.STUDIO_WORKSPACE_SHOTS ? resolve(process.env.STUDIO_WORKSPACE_SHOTS) : null;
const status = await ensureBrowser();
assert.ok('path' in status, JSON.stringify(status));
const browser = await chromium.launch({executablePath: status.path, args: ['--no-sandbox']});
let page;
try {
  page = await browser.newPage({viewport: {width: 1440, height: 900}});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const shot = name => shotDir ? page.screenshot({path: `${shotDir}/${name}.png`}) : Promise.resolve();
  const noOverflow = async () => assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal overflow');
  const boxOf = id => page.locator(`#${id}`).boundingBox();
  // Panel size as a percent of its group: vertical panels against the rows group
  // height, horizontal panels against the columns group width.
  const pctOf = async (panelId, groupId, axis) => {
    const [panel, group] = [await boxOf(panelId), await boxOf(groupId)];
    return axis === 'y' ? (panel.height / group.height) * 100 : (panel.width / group.width) * 100;
  };
  const upperPct = () => pctOf('workspace-upper', 'workspace-rows', 'y');
  const timelinePct = () => pctOf('workspace-timeline', 'workspace-rows', 'y');
  const libraryPct = () => pctOf('workspace-library', 'workspace-cols', 'x');
  const dragSep = async (id, dx, dy) => {
    const box = await boxOf(id);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, {steps: 10});
    await page.mouse.up();
  };
  // The reset control lives in the Inspector's Project tab, which is hidden (and
  // therefore excluded from role queries) unless that tab is active.
  const resetLayout = async () => {
    // Phase 5: scoped — the Library dock nav has its own 'Project' category tab.
    await page.locator('.inspector-tabs').getByRole('tab', {name: 'Project', exact: true}).click();
    await page.getByRole('button', {name: 'Đặt lại bố cục', exact: true}).click();
    await page.waitForTimeout(150);
  };
  const near = (value, expected, tolerance = 2) => assert.ok(
    Math.abs(value - expected) <= tolerance, `expected ~${expected}%, got ${value}`);

  await page.goto(base);
  await page.locator('[data-group]').nth(1).waitFor();

  // --- Task 1/2: shell geometry and defaults ---------------------------------
  assert.equal(await page.locator('[data-group]').count(), 2, 'two nested resizable groups');
  assert.equal(await page.locator('.workspace').getAttribute('data-layout'), 'panels');
  near(await upperPct(), 62);
  near(await timelinePct(), 38);
  near(await libraryPct(), 24);
  near(await pctOf('workspace-preview', 'workspace-cols', 'x'), 48);
  near(await pctOf('workspace-inspector', 'workspace-cols', 'x'), 28);
  const [timeline, main] = [await boxOf('workspace-timeline'), await page.locator('.workspace').boundingBox()];
  assert.ok(Math.abs(timeline.width - main.width) <= 1, 'Timeline spans the full workspace width');
  assert.ok(timeline.y > (await boxOf('workspace-upper')).y, 'Timeline sits below the upper zone');
  const separators = page.getByRole('separator');
  assert.equal(await separators.count(), 3, 'one separator per resizable boundary');
  for (const id of ['workspace-sep-rows', 'workspace-sep-library', 'workspace-sep-inspector']) {
    const attributes = await page.locator(`#${id}`).evaluate(el => ({
      role: el.getAttribute('role'), now: el.getAttribute('aria-valuenow'),
      min: el.getAttribute('aria-valuemin'), max: el.getAttribute('aria-valuemax'),
      focusable: el.tabIndex === 0,
    }));
    assert.equal(attributes.role, 'separator');
    assert.ok(Number.isFinite(Number(attributes.now)), `${id} exposes aria-valuenow`);
    assert.ok(Number.isFinite(Number(attributes.min)) && Number.isFinite(Number(attributes.max)));
    assert.ok(attributes.focusable, `${id} is keyboard focusable`);
  }
  await noOverflow();

  // --- Task 1/2: pointer resize updates geometry and ARIA in lockstep --------
  const libraryBefore = await libraryPct();
  const nowBefore = Number(await page.locator('#workspace-sep-library').getAttribute('aria-valuenow'));
  await dragSep('workspace-sep-library', 90, 0);
  const libraryAfter = await libraryPct();
  const nowAfter = Number(await page.locator('#workspace-sep-library').getAttribute('aria-valuenow'));
  assert.ok(libraryAfter > libraryBefore + 3, 'pointer drag grows the Library panel');
  assert.ok(nowAfter > nowBefore, 'the separator aria-valuenow tracks the resize');
  assert.ok(Math.abs((nowAfter - nowBefore) - (libraryAfter - libraryBefore)) <= 1.5,
    'aria-valuenow and the measured panel percent move together');
  assert.ok(await pctOf('workspace-preview', 'workspace-cols', 'x') < 48, 'Preview yields width');
  await resetLayout();
  near(await libraryPct(), 24);

  // --- Task 2: bounds clamp at both ends through the keyboard ----------------
  // The keyboard step is 100 layout units per press (react-resizable-panels),
  // so 60 presses always exhausts the bounds regardless of unit interpretation.
  await page.locator('#workspace-sep-rows').focus();
  for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowUp');
  near(await upperPct(), 35, 0.75);
  assert.ok(Math.abs(Number(await page.locator('#workspace-sep-rows').getAttribute('aria-valuenow')) - 35) <= 1.5);
  for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowDown');
  near(await upperPct(), 78, 0.75);
  near(await timelinePct(), 22, 0.75);
  await resetLayout();

  // --- Task 2: pointer drag clamps at the Library maximum --------------------
  await dragSep('workspace-sep-library', 3000, 0);
  near(await libraryPct(), 36, 0.75);
  await resetLayout();

  // --- Task 7: sizes persist across reload, corrupt/outdated prefs recover ---
  await dragSep('workspace-sep-library', 80, 0);
  const persisted = await libraryPct();
  await page.waitForTimeout(400); // let the debounced persistLayout flush before reading storage
  const stored = await page.evaluate(() => localStorage.getItem('remain-studio:layout:v2'));
  const parsed = JSON.parse(stored);
  assert.equal(parsed.version, 1);
  assert.ok(parsed.vertical && parsed.horizontal && typeof parsed.libraryCollapsed === 'boolean');
  await page.reload();
  await page.locator('[data-group]').nth(1).waitFor();
  near(await libraryPct(), persisted);
  await resetLayout();

  for (const payload of ['{"version":1,not-json', JSON.stringify({version: 0, libraryCollapsed: false,
    vertical: {upper: 70, timeline: 30}, horizontal: {library: 30, preview: 40, inspector: 30}})]) {
    const recovery = await browser.newPage({viewport: {width: 1440, height: 900}});
    recovery.on('pageerror', error => errors.push(error.message));
    await recovery.addInitScript(value => localStorage.setItem('remain-studio:layout:v2', value), payload);
    await recovery.goto(base);
    await recovery.locator('[data-group]').nth(1).waitFor();
    const recoveredUpper = (await recovery.locator('#workspace-upper').boundingBox()).height
      / (await recovery.locator('#workspace-rows').boundingBox()).height * 100;
    near(recoveredUpper, 62);
    assert.ok(await recovery.getByRole('button', {name: 'Xuất MP4', exact: true}).isVisible(),
      'recovered layout still yields a usable workspace');
    await recovery.close();
  }

  // --- Task 7: reset control restores the desktop defaults -------------------
  await dragSep('workspace-sep-inspector', 70, 0);
  assert.ok(await pctOf('workspace-inspector', 'workspace-cols', 'x') < 28);
  await resetLayout();
  near(await pctOf('workspace-inspector', 'workspace-cols', 'x'), 28);
  near(await upperPct(), 62);

  // --- Task 1: collapsible Library rail --------------------------------------
  await page.getByRole('button', {name: 'Thu gọn thư viện', exact: true}).click();
  await page.waitForTimeout(150);
  const rail = await boxOf('workspace-library');
  assert.ok(Math.abs(rail.width - 44) <= 1, `collapsed rail is 44px wide, got ${rail.width}`);
  await page.getByRole('button', {name: 'Mở rộng thư viện', exact: true}).click();
  await page.waitForTimeout(150);
  near(await libraryPct(), 24);

  // --- Task 8: Space/T on a separator never reach the transport or tap -------
  await page.getByRole('tab', {name: 'Canh từ', exact: true}).click();
  await page.getByRole('button', {name: /^Tua đến dòng 2:/}).click();
  const undo = page.getByRole('button', {name: 'Hoàn tác', exact: true});
  assert.ok(await undo.isDisabled(), 'fresh session has nothing to undo');
  await page.locator('#workspace-sep-library').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('t');
  assert.ok(await undo.isDisabled(), 'Space/T on a focused separator do not tap a word');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Space');
  assert.ok(await undo.isDisabled() === false, 'Space with the body focused still taps (guard is scoped, not blocking)');
  await page.getByRole('button', {name: 'Hoàn tác', exact: true}).click();

  // --- Task 5: panel resize never remounts the Player ------------------------
  await page.evaluate(() => {
    const element = document.querySelector('.stage > div');
    element.dataset.wsMark = '1';
    window.__wsMark = element;
  });
  await dragSep('workspace-sep-inspector', 60, 0);
  await page.locator('#workspace-sep-rows').focus();
  await page.keyboard.press('ArrowDown');
  const markSurvived = await page.evaluate(() => window.__wsMark === document.querySelector('.stage > div')
    && window.__wsMark.isConnected && window.__wsMark.dataset.wsMark === '1');
  assert.ok(markSurvived, 'the Player node survives pointer and keyboard panel resizes');
  await resetLayout();

  // --- Task 3: breakpoint transitions keep position, selection and playback --
  const slider = page.getByRole('slider', {name: 'Vị trí timeline'});
  await slider.fill('150');
  await page.getByRole('button', {name: 'Phát', exact: true}).click();
  // Wait until playback actually advances past the seek point.
  await page.waitForFunction(() => Number(document.querySelector('#timeline')?.value) > 155, undefined, {timeout: 8000});
  const played = Number(await slider.inputValue());
  await page.setViewportSize({width: 760, height: 900});
  assert.equal(await page.locator('.workspace').getAttribute('data-layout'), 'stacked');
  const afterSwap = Number(await slider.inputValue());
  // The Player may remount across the breakpoint swap; position must land at (or
  // just past) where playback had reached — never reset to 0 or jump away.
  assert.ok(afterSwap >= played - 1 && afterSwap <= played + 30,
    `playback position survives the breakpoint swap (${played} -> ${afterSwap})`);
  assert.equal(await page.locator('.lyric-track button[data-selected]').count(), 1, 'cue selection survives the swap');
  const pause = page.getByRole('button', {name: 'Tạm dừng', exact: true});
  if (await pause.isVisible()) await pause.click();
  const paused = Number(await slider.inputValue());
  await page.setViewportSize({width: 1440, height: 900});
  assert.equal(await page.locator('.workspace').getAttribute('data-layout'), 'panels');
  assert.equal(await page.locator('.lyric-track button[data-selected]').count(), 1, 'cue selection survives returning to desktop');
  assert.ok(Math.abs(Number(await slider.inputValue()) - paused) <= 3, 'paused position survives returning to desktop');
  await noOverflow();

  // --- Task 9: screenshot matrix ----------------------------------------------
  if (shotDir) {
    mkdirSync(shotDir, {recursive: true});
    for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [1024, 768], [820, 1180], [375, 812], [320, 740]]) {
      const label = `${width}x${height}`;
      await page.setViewportSize({width, height});
      await page.evaluate(() => localStorage.clear());
      await page.goto(base);
      await page.locator(width >= 781 ? '[data-group]' : '.workspace').nth(width >= 781 ? 1 : 0).waitFor();
      await page.waitForTimeout(150);
      await noOverflow();
      await shot(`default-${label}`);
      if (width < 781) continue;
      await page.locator('#workspace-sep-library').focus();
      await shot(`resize-handle-${label}`);
      await page.evaluate(() => document.activeElement?.blur());
      if (await page.getByRole('button', {name: 'Thu gọn thư viện', exact: true}).isVisible()) {
        await page.getByRole('button', {name: 'Thu gọn thư viện', exact: true}).click();
      }
      await page.waitForTimeout(150);
      assert.ok(Math.abs((await boxOf('workspace-library')).width - 44) <= 1, `collapsed rail at ${label}`);
      await shot(`library-collapsed-${label}`);
      await page.getByRole('button', {name: 'Mở rộng thư viện', exact: true}).click();
      await page.locator('#workspace-sep-rows').focus();
      for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowUp');
      near(await timelinePct(), 65, 1.5, );
      await noOverflow();
      await shot(`timeline-expanded-${label}`);
      await resetLayout();
      await page.getByRole('combobox', {name: 'Khung hình'}).selectOption('wide');
      await page.waitForTimeout(150);
      await shot(`preview-landscape-${label}`);
      await page.getByRole('combobox', {name: 'Khung hình'}).selectOption('tall');
      await page.waitForTimeout(150);
      await shot(`preview-portrait-${label}`);
      await page.getByRole('button', {name: 'Xuất MP4', exact: true}).click();
      await page.getByRole('dialog', {name: 'Thiết lập xuất video'}).waitFor();
      await shot(`export-dialog-${label}`);
      await page.getByRole('button', {name: 'Đóng', exact: true}).click();
    }
    console.log(`Screenshot matrix written to ${shotDir}.`);
  }

  assert.deepEqual(errors, []);
  console.log('Workspace shell verified: panel defaults/geometry, pointer + keyboard resize with ARIA, bounds clamping, '
    + 'collapsible Library rail, layout persistence/recovery/reset, breakpoint continuity, Player stability and Space/T guards.');
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}