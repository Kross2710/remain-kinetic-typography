// Phase 5: library-catalog.mjs is a pure, read-only presentation derivation over
// the accepted V2 registry/templates/background-effects; these tests pin the
// catalog shape so the Library dock can never drift from the engine metadata.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKGROUND_EFFECT_KINDS } from '../background-effects.mjs';
import { EFFECT_CATEGORIES, listCategoryEffects } from '../effect-registry.mjs';
import { STYLE_TEMPLATES, TEMPLATE_IDS, TEMPLATE_LABELS } from '../style-templates.mjs';
import {
  EFFECT_CATEGORY_LABELS, EFFECT_GROUP_LABELS,
  compatibilityChips, effectCatalog, hookEffectIds, templateCards,
} from '../library-catalog.mjs';

test('template cards follow TEMPLATE_IDS order and split Vietnamese labels', () => {
  const cards = templateCards();
  assert.deepEqual(cards.map(card => card.id), [...TEMPLATE_IDS]);
  for (const card of cards) {
    assert.equal(card.name, TEMPLATE_LABELS[card.id].split(' · ')[0]);
    assert.ok(card.description.length > 0, `${card.id} needs card copy`);
  }
  assert.equal(cards.filter(card => card.strategy === 'native').length, 5);
  assert.equal(cards.find(card => card.id === 'web-match').strategy, 'web-match');
});

test('template previews use bundled font stacks and clamp tiny sizes', () => {
  const cards = Object.fromEntries(templateCards().map(card => [card.id, card]));
  const classic = cards['classic'].preview;
  assert.match(classic.fontFamily, /Georgia/);
  assert.equal(classic.fontStyle, 'normal');
  assert.equal(classic.align, 'center');
  assert.equal(classic.position, 'center');
  assert.match(classic.letterSpacing, /^-0\.045em$/);
  const indie = cards['indie-rnb'].preview;
  assert.match(indie.fontFamily, /Cormorant Garamond/);
  assert.equal(indie.fontStyle, 'italic');
  const hk = cards['hk97'].preview;
  assert.match(hk.fontFamily, /HK97 Serif/);
  assert.equal(hk.fontStyle, 'italic');
  assert.equal(hk.position, 'bottom');
  assert.ok(parseFloat(hk.fontSize) >= 10, `hk97 preview clamps to 10px, got ${hk.fontSize}`);
  assert.equal(parseFloat(classic.fontSize), 16);
});

test('hook ids derive from registry flags and template hookEntrance slots', () => {
  const hooks = hookEffectIds();
  assert.ok(hooks.includes('ink-reveal'), 'registry requiresHook entry');
  assert.ok(hooks.includes('whisper-grapheme'), 'whisper template hookEntrance');
  assert.ok(!hooks.includes('classic-rise'));
  assert.equal(STYLE_TEMPLATES.whisper.effects.hookEntrance.id, 'whisper-grapheme');
});

test('effect catalog covers every non-none registry effect exactly once', () => {
  const groups = effectCatalog();
  assert.deepEqual(groups.map(group => group.id),
    ['stage', 'entrance', 'hook', 'exit', 'wordAnim', 'continuous', 'background']);
  const seen = new Map();
  for (const group of groups) for (const item of group.effects) {
    assert.ok(!seen.has(item.id), `${item.id} listed twice`);
    seen.set(item.id, group.id);
  }
  let expected = 0;
  for (const category of EFFECT_CATEGORIES) {
    for (const definition of listCategoryEffects(category)) {
      if (definition.id !== 'none') expected++;
    }
  }
  const backgrounds = [...BACKGROUND_EFFECT_KINDS];
  const registryCount = [...seen.entries()]
    .filter(([id]) => !backgrounds.includes(id)).length;
  assert.equal(registryCount, expected);
  for (const group of groups) {
    if (group.id !== 'background') assert.equal(group.previewOnly, true);
    assert.ok(!group.effects.some(item => item.id === 'none'), 'none slots are not discoverable');
  }
});

test('hook group holds exactly the hook-flagged entrance effects', () => {
  const hookGroup = effectCatalog().find(group => group.id === 'hook');
  assert.deepEqual(hookGroup.effects.map(item => item.id).sort(), ['ink-reveal', 'whisper-grapheme']);
  for (const item of hookGroup.effects) assert.equal(item.hook, true);
  const entranceGroup = effectCatalog().find(group => group.id === 'entrance');
  assert.ok(!entranceGroup.effects.some(item => item.id === 'ink-reveal'), 'hook item not duplicated');
});

test('catalog items carry name, description, channels and category tags', () => {
  for (const group of effectCatalog()) {
    assert.ok(group.label.length > 0);
    for (const item of group.effects) {
      assert.ok(item.name.length > 0);
      assert.ok(item.description.length > 0, `${item.id} needs a description`);
      if (group.previewOnly) assert.ok(item.channels.length > 0, `${item.id} lists owned channels`);
    }
  }
  const aurora = effectCatalog().flatMap(group => group.effects).find(item => item.id === 'aurora-rise');
  assert.equal(aurora.name, 'Aurora Rise');
  assert.equal(aurora.description, 'Lên mượt có sương');
  assert.equal(aurora.category, 'entrance');
  assert.ok(aurora.channels.length > 0);
});

test('compatibility chips state the actual registry restrictions', () => {
  const ink = listCategoryEffects('entrance').find(definition => definition.id === 'ink-reveal');
  assert.ok(compatibilityChips(ink).includes('Chỉ chạy trên câu Hook'));
  const trail = listCategoryEffects('exit').find(definition => definition.id === 'aurora-trail');
  const trailChips = compatibilityChips(trail);
  assert.ok(trailChips.includes('Chỉ chạy khi câu không chỉnh timing'));
  assert.ok(trailChips.some(chip => chip.includes('Single Line')), 'allowedStages chip names the stage');
  const stack = listCategoryEffects('stage').find(definition => definition.id === 'whisper-stack');
  assert.ok(compatibilityChips(stack).includes('Timing tự chỉnh hạ sân khấu về từng câu đơn'));
  const rise = listCategoryEffects('entrance').find(definition => definition.id === 'aurora-rise');
  assert.deepEqual([...compatibilityChips(rise)], [], 'unrestricted effects get no chips');
});

test('background group mirrors BACKGROUND_EFFECT_KINDS and is functional', () => {
  const group = effectCatalog().find(item => item.id === 'background');
  assert.equal(group.previewOnly, false);
  assert.deepEqual(group.effects.map(item => item.id), [...BACKGROUND_EFFECT_KINDS]);
  for (const item of group.effects) {
    assert.ok(item.description.length > 0);
    assert.deepEqual(item.chips, []);
  }
});

test('group and category labels are stable Vietnamese display strings', () => {
  assert.equal(EFFECT_GROUP_LABELS.hook, 'Hook vào câu');
  assert.equal(EFFECT_GROUP_LABELS.background, 'Hiệu ứng nền');
  for (const category of EFFECT_CATEGORIES) {
    assert.ok(EFFECT_CATEGORY_LABELS[category].length > 0);
  }
});