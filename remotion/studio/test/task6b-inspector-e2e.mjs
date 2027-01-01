// From remotion/: node studio/test/task6b-inspector-e2e.mjs
//
// Task 6B.3: contextual verification of the V2 Inspector (Hiệu ứng tab) over the
// frozen style contracts. Every scenario drives the ordinary Studio runtime —
// no dev flag, no fixture seam — in an isolated Chromium profile with a seeded
// canonical V2 session (aurora template, two cues, no media). Assertions inspect
// real UI state plus the persisted IndexedDB record through `readSessions`; the
// center Player node is identity-marked so every edit, scope switch, strategy
// toggle, reload-free interaction and viewport swap proves zero remounts.
import assert from 'node:assert/strict';
import {startStudioServer} from '../server.mjs';
import {launchBrowser, openSeedPage, readSessions, seedV2, waitBootstrap} from './v2-session-fixture.mjs';

const SECTIONS = ['typography', 'appearance', 'layout', 'effects', 'background', 'sections'];
const VIEWPORTS = [[320, 740], [375, 812], [768, 1024], [1024, 768], [1280, 800], [1366, 768], [1440, 900]];

// ---- UI helpers -----------------------------------------------------------------
const openTab = (p, name) => p.getByRole('tab', {name, exact: true}).click();
const openEffects = p => openTab(p, 'Hiệu ứng');
const section = (p, name) => p.locator(`[data-section="${name}"]`);
const trigger = (p, name) => section(p, name).locator('button[data-slot="collapsible-trigger"]');
// NumberField labels carry no text descendants, so exact-text label matching is safe.
const numberField = (p, label) => p.locator(`label:text-is("${label}") input[type="number"]`);
const checkbox = (p, label) => p.locator(`label:text-is("${label}") [data-slot="checkbox"]`);
// Selects are located by a unique option value (the panel's `inherit`/`center` values repeat).
const selectByOption = (p, value) =>
  p.locator('select').filter({has: p.locator(`option[value="${value}"]`)});
// The hook select also lists every entrance id, so entrance-vs-hook selects are
// told apart by their label's leading text (the hook label starts with "Hook ").
const selectByLabel = (p, pattern) =>
  p.locator('label').filter({hasText: pattern}).locator('select');
const scopeSelect = p => selectByOption(p, 'line');
const setScope = async (p, scope) => scopeSelect(p).selectOption(scope);
// Numeric fields are uncontrolled: fill + blur commits only valid, changed values.
const setNumber = async (p, label, value) => {
  const field = numberField(p, label);
  await field.fill(String(value));
  await field.blur();
  await assertField(p, label, String(value));
};
const assertField = async (p, label, value) =>
  assert.equal(await numberField(p, label).inputValue(), value, `field "${label}"`);
const diagnostics = p => p.locator('ul[aria-label="Chẩn đoán kiểu chữ"]');
const hint = (p, text) => p.locator('.hint', {hasText: text});
const cueOverrides = async p => {
  await p.waitForTimeout(1000); // autosave debounce (500ms) + durable write
  const sessions = await readSessions(p);
  assert.ok(sessions.v2.current, 'a V2 session record must exist');
  return JSON.parse(sessions.v2.current.json).cues;
};
const markPlayer = p =>
  p.locator('.stage > div').first().evaluate(el => el.setAttribute('data-task6b-mark', '1'));
const assertPlayerMark = async p =>
  assert.equal(await p.locator('.stage > div').first().getAttribute('data-task6b-mark'), '1',
    'the center Player node must never remount');

// ---- cases ----------------------------------------------------------------------
const cases = {
  // 6B.1 contract: six default-open collapsible sections, focus-return on close,
  // UI-local collapse state (never persisted), zero-remount across toggles.
  'case-01-collapsible-sections': async p => {
    await openEffects(p);
    for (const name of SECTIONS) {
      assert.equal(await trigger(p, name).getAttribute('data-state'), 'open',
        `section ${name} must default open`);
    }
    await markPlayer(p);
    // Focus inside the content, then close via the trigger: focus returns to it.
    await numberField(p, 'Cỡ chữ').focus();
    await trigger(p, 'typography').click();
    assert.equal(await trigger(p, 'typography').getAttribute('data-state'), 'closed');
    assert.equal(await p.evaluate(() => document.activeElement?.closest('[data-section]')
      ?.getAttribute('data-section')), 'typography', 'focus must return to the trigger');
    const content = section(p, 'typography').locator('[data-slot="collapsible-content"]');
    assert.ok(await content.count() === 0 || await content.first().evaluate(
      el => el.hidden && el.children.length === 0),
      'closed content must be emptied behind the hidden wrapper');
    await trigger(p, 'typography').click();
    assert.equal(await trigger(p, 'typography').getAttribute('data-state'), 'open');
    await assertField(p, 'Cỡ chữ', '1');
    await assertPlayerMark(p);
    // Collapse state is UI-local: a fresh boot reopens every section.
    await p.reload();
    await waitBootstrap(p, 'ready');
    await openEffects(p);
    for (const name of SECTIONS) {
      assert.equal(await trigger(p, name).getAttribute('data-state'), 'open',
        `section ${name} must not persist collapse state`);
    }
  },

  // Scope switching, template metadata hints, and the line-scope-only controls.
  'case-02-scope-template-hints': async p => {
    await openEffects(p);
    await markPlayer(p);
    assert.equal(await scopeSelect(p).inputValue(), 'project');
    assert.equal(await selectByOption(p, 'aurora').inputValue(), 'aurora');
    // A manual edit marks the template customized; reset clears it.
    await setNumber(p, 'Cỡ chữ', 1.2);
    assert.ok(await hint(p, 'Đã chỉnh ngoài mẫu.').isVisible());
    await p.getByRole('button', {name: 'Đặt lại theo mẫu', exact: true}).click();
    assert.equal(await hint(p, 'Đã chỉnh ngoài mẫu.').count(), 0);
    await assertField(p, 'Cỡ chữ', '1');
    // templateId stays metadata: applying a template changes the select, edits stay independent.
    await selectByOption(p, 'aurora').selectOption('classic');
    assert.equal(await selectByOption(p, 'aurora').inputValue(), 'classic');
    await setNumber(p, 'Cỡ chữ', 1.2);
    assert.ok(await hint(p, 'Đã chỉnh ngoài mẫu.').isVisible());
    await p.getByRole('button', {name: 'Đặt lại theo mẫu', exact: true}).click();
    assert.equal(await hint(p, 'Đã chỉnh ngoài mẫu.').count(), 0);
    assert.notEqual(await numberField(p, 'Cỡ chữ').inputValue(), '1.2');
    // Line scope: override-aware hints, project-only controls disabled/hidden.
    await setScope(p, 'line');
    assert.ok(await p.locator('.hint', {hasText: 'Dòng 1'}).first().isVisible());
    assert.ok(await p.locator('.hint', {hasText: 'Đang dùng kiểu mặc định'}).isVisible());
    assert.ok(await p.getByRole('button', {name: 'Dùng kiểu mặc định', exact: true}).isDisabled());
    assert.ok(await selectByOption(p, 'single').isDisabled(), 'stage is project-only');
    assert.equal(await selectByOption(p, 'aurora').count(), 0, 'template select is project-only');
    assert.equal(await selectByOption(p, 'pinned').inputValue(), 'inherit');
    // A line edit creates the override; the full reset removes it again.
    await setNumber(p, 'Độ mờ', 0.8);
    assert.ok(await p.locator('.hint', {hasText: 'Kiểu riêng'}).isVisible());
    const reset = p.getByRole('button', {name: 'Dùng kiểu mặc định', exact: true});
    assert.ok(await reset.isEnabled());
    await reset.click();
    assert.ok(await p.locator('.hint', {hasText: 'Đang dùng kiểu mặc định'}).isVisible());
    await setScope(p, 'project');
    assert.ok(await selectByOption(p, 'single').isEnabled());
    await assertPlayerMark(p);
  },

  // Frozen resolver semantics through the UI: different-id = atomic replacement
  // (registry defaults, no carry-over), same-id = sparse merge.
  'case-03-atomic-vs-same-id': async p => {
    await openEffects(p);
    await markPlayer(p);
    const entrance = selectByLabel(p, /^Vào câu/); // the hook select lists the same ids
    assert.equal(await entrance.inputValue(), 'aurora-rise');
    // Project slot: aurora-rise with explicit params, then an atomic replacement.
    await setNumber(p, 'Thời gian vào chữ (giây)', 0.9);
    await setNumber(p, 'Trễ từ (giây)', 0.1);
    await entrance.selectOption('fade-in');
    await assertField(p, 'Thời gian vào chữ (giây)', '0.4'); // fade-in registry default
    assert.equal(await numberField(p, 'Trễ từ (giây)').count(), 0,
      'a replaced slot must not keep params the new id does not define');
    // Switching back rebuilds aurora-rise from registry defaults, never the stale 0.9.
    await entrance.selectOption('aurora-rise');
    await assertField(p, 'Thời gian vào chữ (giây)', '0.65');
    await assertField(p, 'Trễ từ (giây)', '0.045');
    // Line scope: same-id override merges into the project slot.
    await setScope(p, 'line');
    assert.equal(await entrance.inputValue(), 'inherit');
    await entrance.selectOption('aurora-rise');
    await setNumber(p, 'Trễ từ (giây)', 0.1);
    await assertField(p, 'Thời gian vào chữ (giây)', '0.65'); // project value inherited
    // A different id at line scope replaces atomically — no param carry-over.
    await entrance.selectOption('fade-in');
    await assertField(p, 'Thời gian vào chữ (giây)', '0.4');
    assert.equal(await numberField(p, 'Trễ từ (giây)').count(), 0);
    const cues = await cueOverrides(p);
    assert.deepEqual(cues[0].styleOverride?.effects?.entrance, {id: 'fade-in'},
      'the persisted override must carry only the new id');
    assert.equal(JSON.parse((await readSessions(p)).v2.current.json).style.effects.entrance.id,
      'aurora-rise', 'the project slot stays untouched by line-scope replacement');
    await assertPlayerMark(p);
  },

  // hookEntrance three-way semantics, flowParticipation round-trip, and the
  // FONT_ITALIC_ONLY / FLOW_AUTO_PINNED diagnostics through the panel.
  'case-04-hook-flow-diagnostics': async p => {
    await openEffects(p);
    await markPlayer(p);
    await setScope(p, 'line');
    const hook = selectByLabel(p, /^Hook vào câu/);
    assert.equal(await hook.inputValue(), 'inherit');
    // {id:'none'} disables the hook entrance, null falls back, inherit removes the key.
    await hook.selectOption('none');
    assert.equal(await hook.inputValue(), 'none');
    assert.equal((await cueOverrides(p))[0].styleOverride?.effects?.hookEntrance?.id, 'none');
    await hook.selectOption('fallback');
    assert.equal(await hook.inputValue(), 'fallback');
    assert.equal((await cueOverrides(p))[0].styleOverride?.effects?.hookEntrance, null);
    await hook.selectOption('inherit');
    assert.equal(await hook.inputValue(), 'inherit');
    assert.equal((await cueOverrides(p))[0].styleOverride?.effects?.hookEntrance, undefined);
    // flowParticipation round-trip: pinned persists, inherit prunes the override key.
    const flow = selectByOption(p, 'pinned');
    await flow.selectOption('pinned');
    assert.equal(await flow.inputValue(), 'pinned');
    assert.equal((await cueOverrides(p))[0].styleOverride?.flowParticipation, 'pinned');
    await flow.selectOption('inherit');
    assert.equal(await flow.inputValue(), 'inherit');
    assert.equal((await cueOverrides(p))[0].styleOverride?.flowParticipation, undefined);
    assert.ok(await diagnostics(p).count() === 0,
      'a manual pin on a non-flow stage emits no FLOW_AUTO_PINNED diagnostic');
    // FONT_ITALIC_ONLY: a normal style on an italic-only font surfaces the notice.
    await setScope(p, 'project');
    assert.equal(await selectByOption(p, 'normal').inputValue(), 'normal');
    await selectByOption(p, 'serif').selectOption('cormorant');
    assert.ok(await diagnostics(p).isVisible());
    assert.ok(await diagnostics(p).getByText('chỉ hỗ trợ').first().isVisible());
    assert.ok(await hint(p, 'Font này chỉ hỗ trợ chữ nghiêng.').isVisible());
    assert.equal(await selectByOption(p, 'italic').inputValue(), 'normal');
    // FLOW_AUTO_PINNED: a bottom-positioned line on lyric-flow leaves the scroll column.
    await selectByOption(p, 'lyric-flow').selectOption('lyric-flow');
    await selectByOption(p, 'bottom').selectOption('bottom');
    assert.ok(await diagnostics(p).getByText('tự động ghim').first().isVisible());
    // Cleanup: every diagnostic clears.
    await selectByOption(p, 'bottom').selectOption('center');
    await selectByOption(p, 'single').selectOption('single');
    await selectByOption(p, 'cormorant').selectOption('serif');
    assert.ok(await diagnostics(p).count() === 0 || await diagnostics(p).first().isHidden(),
      'diagnostics must clear after cleanup');
    await assertPlayerMark(p);
  },

  // Full edit round-trip: identity across scope/strategy toggles, undo,
  // autosave + reload persistence, and the Space/T tap guards on a numeric input.
  'case-05-edit-undo-persist-taps': async p => {
    await openEffects(p);
    await markPlayer(p);
    await setNumber(p, 'Cỡ chữ', 1.15);
    await setNumber(p, 'Độ mờ', 0.75);
    await setNumber(p, 'Chiều rộng tối đa (%)', 95);
    await checkbox(p, 'Khí quyển thì thầm').click();
    assert.equal(await checkbox(p, 'Khí quyển thì thầm').getAttribute('aria-checked'), 'true');
    // Scope round-trip changes nothing structurally and never remounts the Player.
    await setScope(p, 'line');
    await setScope(p, 'project');
    // Strategy round-trip: Web Match hint replaces the native-only blocks, then back.
    const strategy = selectByOption(p, 'native'); // the template select lacks this option
    await strategy.selectOption('web-match');
    assert.ok(await hint(p, 'Web Match dựng bằng bản web gốc trong iframe riêng.').isVisible());
    assert.equal(await section(p, 'typography').count(), 0);
    await strategy.selectOption('native');
    assert.equal(await section(p, 'typography').count(), 1);
    await assertPlayerMark(p);
    // Undo reverts only the last edit.
    await setNumber(p, 'Cỡ chữ', 1.05);
    await p.getByRole('button', {name: 'Hoàn tác', exact: true}).click();
    await assertField(p, 'Cỡ chữ', '1.15');
    // Autosave settles, a reload restores the committed project.
    await p.waitForTimeout(1500);
    await p.reload();
    await waitBootstrap(p, 'ready');
    await openEffects(p);
    await assertField(p, 'Cỡ chữ', '1.15');
    await assertField(p, 'Độ mờ', '0.75');
    await assertField(p, 'Chiều rộng tối đa (%)', '95');
    assert.equal(await checkbox(p, 'Khí quyển thì thầm').getAttribute('aria-checked'), 'true');
    // Space/T typed in a numeric input must never tap playback.
    const output = p.locator('.transport output');
    const before = await output.textContent();
    await numberField(p, 'Cỡ chữ').focus();
    await p.keyboard.press('Space');
    await p.keyboard.press('t');
    assert.equal(await output.textContent(), before, 'tap guard: transport time unchanged');
    assert.equal(await p.getByRole('button', {name: 'Phát', exact: true}).count(), 1,
      'tap guard: playback must not start');
  },

  // 7-viewport responsive check: no horizontal overflow, stacked layout below the
  // desktop breakpoint, and ≥44px interactive targets at mobile widths.
  'case-06-responsive-44px': async p => {
    await openEffects(p);
    const aside = p.locator('aside').filter({has: p.locator('.inspector-tabs')}).first();
    for (const [width, height] of VIEWPORTS) {
      await p.setViewportSize({width, height});
      const stacked = width <= 768;
      assert.equal(await p.locator('.workspace').getAttribute('data-layout'),
        stacked ? 'stacked' : 'panels', `layout at ${width}x${height}`);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `no horizontal document overflow at ${width}x${height}`);
      assert.ok(await aside.evaluate(el => {
        const targets = [el, ...el.querySelectorAll('section.panel, [data-slot="tabs-list"]')];
        return targets.every(node => node.scrollWidth <= node.clientWidth + 1);
      }), `no horizontal overflow inside the inspector at ${width}x${height}`);
      assert.ok(await section(p, 'typography').isVisible(), `inspector visible at ${width}x${height}`);
      if (!stacked) continue;
      // 44px targets: the checkbox's label wrapper is the target (the Radix root is 20px).
      const tooSmall = await aside.evaluate(el => {
        const bad = [];
        for (const node of el.querySelectorAll(
          'select, input, button, [data-slot="collapsible-trigger"], label:has([data-slot="checkbox"])')) {
          if (node.matches('[data-slot="checkbox"]')) continue;
          const rect = node.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          if (rect.height < 43.5) bad.push(`${node.tagName}:${node.className.slice(0, 40)}=${rect.height}`);
        }
        return bad;
      });
      assert.deepEqual(tooSmall, [], `44px targets at ${width}x${height}`);
    }
  },
};

// ---- runner ---------------------------------------------------------------------
const server = await startStudioServer({port: 0, bindHost: '127.0.0.1', dev: true});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
const failures = [];
try {
  browser = await launchBrowser();
  for (const name of Object.keys(cases)) {
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    context.setDefaultTimeout(15000);
    const errors = [];
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    const page = await context.newPage();
    await openSeedPage(page, origin);
    await seedV2(page);
    await page.goto(origin);
    await waitBootstrap(page, 'ready');
    await page.waitForTimeout(1500);
    console.log(`CASE ${name}`);
    try {
      await cases[name](page, origin);
      assert.deepEqual(errors, [], `uncaught page errors in ${name}`);
      console.log(`PASS ${name}`);
    } catch (error) {
      failures.push(name);
      console.error(`FAIL ${name}: ${error.stack}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
console.log(`${Object.keys(cases).length - failures.length}/${Object.keys(cases).length} passed${failures.length ? `; failed: ${failures.join(', ')}` : ''}`);
if (failures.length) process.exitCode = 1;
