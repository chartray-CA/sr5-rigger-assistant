import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const source = JSON.parse(readFileSync(new URL('module.json', root))).scripts
  .map(path => readFileSync(new URL(path, root), 'utf8')).join('\n');
const field = (value, label = '') => ({ base: value, value, label, changes: [] });

function fixture(controlMode = 'manual', initiativeMode = 'meatspace') {
  const settings = { interceptNativeDroneActions: true, applyWoundModifiers: true, hotSimRiggingMode: 'rawSpecific' };
  const ra = runInNewContext(source + '\nnew SR5RiggerAssistant()', {
    Hooks: { once() {} }, canvas: {}, ui: { notifications: { warn() {} } },
    game: { actors: new Map(), settings: { get: (_, key) => settings[key] }, i18n: { localize: key => key } },
    foundry: { utils: { getProperty: (obj, path) => path.split('.').reduce((v, key) => v?.[key], obj) } }
  });
  const controller = { id: 'c', uuid: 'Actor.c', type: 'character', name: 'Driver',
    items: [{ name: 'Control Rig', system: { technology: { equipped: true, rating: 2 } } }],
    system: {
      attributes: { reaction: field(4), intuition: field(5), agility: field(3), logic: field(6) },
      skills: { active: { pilot_ground_craft: field(4), gunnery: field(4) } },
      initiative: { perception: initiativeMode === 'meatspace' ? 'physical' : 'matrix' },
      matrix: { hot_sim: initiativeMode === 'hot', data_processing: field(6) }
    } };
  const vehicle = { id: 'v', uuid: 'Actor.v', type: 'vehicle', name: 'Drone', items: [],
    system: { controlMode, vehicleType: 'ground', environment: 'handling',
      limits: { handling: field(5, 'Handling'), speed: field(7, 'Speed'), sensor: field(4, 'Sensor') },
      vehicle_stats: { pilot: field(4) }, track: { physical: field(0) }
    }, getVehicleDriver: () => controller, getLimit(key) { return this.system.limits[key]; } };
  const ctx = { controlMode, initiativeMode, vehicle, controller, vehicleType: 'ground',
    dataProcessing: 6, controlRig: 2, modifier: 0, options: { action: 'pilot' } };
  return { ra, ctx, vehicle, controller, settings };
}

// Replicate SR5Actor.vehiclePilotActionData and TestCreator's independent
// numeric and attribute limit terms. SR5's hooks run before the assistant.
function pilotTest(f, kind, baseThreshold = 0) {
  const { ra, ctx, vehicle } = f;
  const action = { test: 'SkillTest', skill: 'pilot_ground_craft', attribute: 'reaction',
    limit: { ...field(0), attribute: kind }, threshold: field(baseThreshold), opposed: {} };
  ra._handleBeforePrepareTestDataWithAction(action, vehicle);
  const limit = structuredClone(action.limit);
  if (limit.attribute) {
    const base = vehicle.getLimit(limit.attribute);
    limit.changes.push({ name: base.label, type: 'add', value: base.value, priority: Number.MIN_SAFE_INTEGER });
  }
  const pool = field(action.attribute === 'intuition' ? 9 : 8);
  pool.changes.push(...action.dice_pool_mod);
  if (ctx.controlMode === 'rigger') {
    for (const part of [pool, limit]) part.changes.push({ name: 'SR5.ControlRig', type: 'add', value: 2 });
    if (ctx.initiativeMode === 'hot') pool.changes.push({ name: 'SR5.HotSim', type: 'add', value: 2 });
  }
  if (kind === 'handling') limit.changes.push({ name: 'SR5.Vehicle.DamagedVehicle', type: 'add', value: -1 });
  const native = { actor: vehicle, data: { action, pool, limit, threshold: structuredClone(action.threshold) } };
  ra._handleSR5TestPrepareBaseValues(native);
  return native;
}

test('Pilot assistance only raises limits and respects Data Processing (SR5 pp. 201, 266)', () => {
  for (const [mode, interfaceMode, dice, limit] of [
    ['manual', 'meatspace', 8, 5], ['remote', 'meatspace', 8, 6], ['remote', 'cold', 9, 6],
    ['remote', 'hot', 11, 6], ['rigger', 'cold', 11, 9], ['rigger', 'hot', 12, 9]
  ]) {
    const f = fixture(mode, interfaceMode);
    const macro = f.ra.poolPilot(f.ctx);
    const native = pilotTest(f, 'handling');
    f.ra._handleSR5TestPrepareBaseValues(native);
    assert.deepEqual([macro.pool, macro.limit], [dice, limit], mode + interfaceMode);
    assert.deepEqual([native.data.pool.value, native.data.limit.value], [dice, limit], mode + interfaceMode);
  }
  const { ra, ctx } = fixture();
  ctx.options.pilotAssist = 'ar';
  assert.equal(ra.poolPilot(ctx).limit, 6);
  ctx.options.pilotAssist = 'none';
  assert.equal(ra.poolPilot(ctx).limit, 5);
  assert.equal(ra.poolPerception(ctx).limit, 4);
});

test('Speed selected on the sheet wins over environment. Damage only lowers Handling, minimum 1', () => {
  const f = fixture();
  const { ra, vehicle, ctx } = f;
  vehicle.system.track.physical.value = 6;
  const speed = pilotTest(f, 'speed');
  assert.deepEqual([speed.data.pool.value, speed.data.limit.value], [8, 7]);
  vehicle.system.environment = 'speed';
  assert.equal(ra.poolPilot(ctx).limit, 7);
  ctx.options.pilotLimitType = 'handling';
  assert.equal(ra.poolPilot(ctx).limit, 3);
  const handling = pilotTest(f, 'handling');
  ra._handleSR5TestPrepareBaseValues(handling);
  assert.deepEqual([handling.data.pool.value, handling.data.limit.value], [8, 3]);
  assert.equal(handling.data.limit.changes.filter(c => c.name === 'SR5.Vehicle.DamagedVehicle').length, 1);
  vehicle.system.track.physical.value = 15;
  assert.equal(ra.poolPilot(ctx).limit, 1);
  vehicle.system.limits.speed = field(3, 'Off-road speed');
  assert.equal(pilotTest(f, 'speed').data.limit.value, 3);
});

test('Autopilot uses Maneuvering without assistance or driver-derived terms on direct Speed', () => {
  const f = fixture('autopilot', 'hot');
  f.ra.getAutosoftRating = (_, family) => family === 'maneuvering' ? 3 : 0;
  f.ctx.options.pilotAssist = 'vr';
  f.ctx.options.pilotLimitType = 'speed';
  const macro = f.ra.poolPilot(f.ctx);
  const { data } = pilotTest(f, 'speed', 4);
  assert.deepEqual([macro.pool, macro.limit], [7, 7]);
  assert.deepEqual([data.pool.value, data.limit.value, data.threshold.value], [7, 7, 4]);
});

test('Control Rig reduces a pilot threshold once, after terrain, with no change to zero or opposed tests', () => {
  const f = fixture('rigger', 'cold');
  const { ra } = f;
  for (const [base, expected] of [[0, 0], [1, 1], [2, 1], [5, 3]]) {
    const native = pilotTest(f, 'speed', base);
    ra._handleSR5TestPrepareBaseValues(native);
    assert.equal(native.data.threshold.value, expected);
  }
  const native = pilotTest(f, 'speed', 2);
  native.data.threshold.changes.push({ name: 'Terrain', type: 'add', value: 3 });
  ra._handleSR5TestPrepareBaseValues(native);
  assert.equal(native.data.threshold.value, 3);
  native.data.threshold.changes.push({ name: 'SR5.ManualOverride', type: 'override', priority: Number.MAX_SAFE_INTEGER, value: 4 });
  ra._handleSR5TestPrepareBaseValues(native);
  assert.equal(native.data.threshold.value, 4);
  f.controller.items[0].system.technology.equipped = false;
  const noRig = pilotTest(f, 'speed', 5);
  assert.deepEqual([noRig.data.limit.value, noRig.data.threshold.value], [9, 5]);
  assert.equal(pilotTest(fixture('remote', 'hot'), 'speed', 5).data.threshold.value, 5);
  for (const options of [{ action: 'pilot', opposed: true }, { action: 'gunnery' }, { action: 'defense' }]) {
    assert.equal(ra.pilotThresholdReduction({ ...f.ctx, options }), 0);
  }
});

test('The macro applies the same threshold calculation without a dialog', async () => {
  const f = fixture('rigger', 'cold');
  f.ra.executeRoll = (_, data) => data;
  const result = await f.ra.rollDroneAction({ action: 'pilot', vehicleOverride: f.vehicle, threshold: 5, skipRollDialog: true });
  assert.equal(result.threshold, 3);
});

test('Macro threshold follows raw input but keeps a final override when changing other options', () => {
  const { ra } = fixture();
  const raw = { name: 'thresholdCustom', value: '5' };
  const final = { name: 'thresholdFinal' };
  const section = { querySelector: selector => selector.includes('Custom') ? raw : final };
  let onInput;
  raw.addEventListener = (type, fn) => { if (type === 'input') onInput = fn; };
  ra.activateRollDialogListeners({
    querySelectorAll: () => [raw],
    querySelector: selector => selector.includes('threshold') ? section : null
  }, 2);
  assert.equal(final.value, '3');
  raw.value = '2';
  onInput({ target: raw });
  assert.equal(final.value, '1');
  final.value = '4';
  onInput({ target: { name: 'buyHits' } });
  assert.equal(final.value, '4');
});

test('Native PilotVehicleTest respects the environment and existing test modifiers', () => {
  const { ra, vehicle } = fixture();
  vehicle.system.environment = 'speed';
  const action = { test: 'PilotVehicleTest', skill: 'pilot_ground_craft', spec: true,
    mod: -2, limit: { changes: [{ name: 'Equipment', type: 'add', value: 1 }] } };
  ra._handleBeforePrepareTestDataWithAction(action, vehicle);
  assert.equal(action.limit.attribute, 'speed');
  assert.equal(action.limit.base, 0);
  assert.equal(action.limit.changes[0].value, 1);
  assert.equal(action.mod, -2);
  assert.equal(action.spec, true);
});

test('Direct Speed cannot spend Edge or roll an untrained non-defaultable Pilot skill', async () => {
  const { ra, vehicle } = fixture();
  vehicle.system.vehicleType = 'air';
  const action = { test: 'SkillTest', skill: 'pilot_aircraft', limit: { attribute: 'speed' } };
  ra._handleBeforePrepareTestDataWithAction(action, vehicle);
  const native = { actor: vehicle, data: { action, pool: field(0), limit: field(0) },
    consumeDocumentRessources() { assert.fail('Must cancel before spending resources'); } };
  ra._handleSR5TestPrepareBaseValues(native);
  assert.equal(await native.consumeDocumentRessources(), false);
});

test('Direct pilot detection ignores personal, other-skill, opposed and disabled tests', () => {
  const { ra, vehicle, controller, settings } = fixture();
  const action = { test: 'SkillTest', skill: 'pilot_ground_craft', limit: { attribute: 'speed' } };
  const other = { ...action, skill: 'perception' };
  ra._handleBeforePrepareTestDataWithAction(action, controller);
  ra._handleBeforePrepareTestDataWithAction(other, vehicle);
  ra._handleBeforePrepareTestDataWithAction(action, vehicle, {});
  settings.interceptNativeDroneActions = false;
  ra._handleBeforePrepareTestDataWithAction(action, vehicle);
  assert.equal(action.sr5RiggerAssistant, undefined);
  assert.equal(other.sr5RiggerAssistant, undefined);
});

test('Passive targeting uses Logic, Sensor and signature. Ordinary fire retains Agility in AR (SR5 p. 184)', () => {
  for (const mode of ['manual', 'remote']) {
    const { ra, ctx } = fixture(mode);
    ctx.options = { action: 'gunnery', gunneryLimitType: 'sensor', signatureModifier: -3, accuracyOverride: 6 };
    const passive = ra.poolGunnery(ctx);
    assert.deepEqual([passive.pool, passive.limit], [7, 4]);
    assert.ok(passive.parts.some(c => c.name === 'Logic' && c.value === 6));
    ctx.options.gunneryLimitType = 'accuracy';
    const ordinary = ra.poolGunnery(ctx);
    assert.deepEqual([ordinary.pool, ordinary.limit], [7, 6]);
    assert.ok(ordinary.parts.some(c => c.name === 'Agility' && c.value === 3));
    assert.ok(!ordinary.parts.some(c => c.name === 'Target signature'));
  }
  const { ra, ctx } = fixture('autopilot');
  ctx.options = { action: 'gunnery', gunneryLimitType: 'sensor', signatureModifier: -6, autosoftOverride: 5 };
  const auto = ra.poolGunnery(ctx);
  assert.deepEqual([auto.pool, auto.limit, auto.shot.targetingRating], [3, 4, 5]);
});
