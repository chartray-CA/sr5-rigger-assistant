import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const scripts = JSON.parse(readFileSync(new URL('module.json', root))).scripts
  .map(path => readFileSync(new URL(path, root), 'utf8')).join('\n');
const field = value => ({ base: value, value, changes: [] });
function fixture() {
  const options = { hotSimRiggingMode: 'rawSpecific', allowAutopilotEvasiveDriving: true, interceptNativeDroneActions: true };
  const game = { actors: new Map(), settings: { get: (_, key) => options[key] }, i18n: { localize: key => key } };
  const context = createContext({
    game, Hooks: { once() {} }, ui: { notifications: { warn() {} } }, canvas: {},
    foundry: { utils: { getProperty: (obj, key) => key.split('.').reduce((v, k) => v?.[k], obj) } }
  });
  const ra = runInContext(scripts + '\nnew SR5RiggerAssistant()', context);
  const controller = { name: 'Driver', type: 'character', uuid: 'Actor.p', id: 'p', items: [],
    system: { attributes: { reaction: field(4), intuition: field(5), willpower: field(2) },
      skills: { active: {} }, initiative: { perception: 'matrix' }, matrix: { hot_sim: false } } };
  const vehicle = { name: 'Drone', id: 'v', uuid: 'Actor.v', type: 'vehicle', items: [],
    getVehicleDriver: () => controller, system: { controlMode: 'manual', vehicleType: 'air',
      limits: { handling: field(5) }, vehicle_stats: { pilot: field(4), handling: field(6) } } };
  const ctx = { vehicle, controller, controlMode: 'manual', initiativeMode: 'meatspace',
    vehicleType: 'aircraft', modifier: 0, controlRig: 0, options: {} };
  const defense = Object.assign(new (class PhysicalDefenseTest {})(), {
    actor: vehicle, data: { action: {}, activeDefense: '', activeDefenses: { full_defense: { value: 2 } },
      pool: field(0), limit: field(0) }
  });
  return { ra, ctx, options, vehicle, controller, defense, game };
}

test('Evasive Driving uses Intuition twice while personal Full Defense stays native', () => {
  const { ra, ctx, vehicle, controller, defense } = fixture();
  for (const controlMode of ['manual', 'remote', 'rigger']) {
    ctx.controlMode = vehicle.system.controlMode = controlMode;
    assert.equal(ra.buildPool('defense', ctx).pool, 9);
    assert.equal(ra.buildPool('fullDefense', ctx).pool, 14);
    defense.data.action = { sr5RiggerAssistant: { action: 'fullDefense', patched: true } };
    for (let pass = 0; pass < 2; pass++) {
      ra._handleSR5TestPrepareBaseValues(defense);
      assert.equal(defense.data.pool.value, 14);
      assert.equal(defense.data.activeDefenses.full_defense.value, 5);
      assert.equal(defense.data.action.sr5RiggerAssistant.controllerUuid, controller.uuid);
    }
    defense.data.activeDefense = '';
    ra._handleSR5TestPrepareBaseValues(defense);
    assert.equal(defense.data.pool.value, 9);
  }
  defense.actor = controller;
  defense.data = { action: {}, pool: field(11), activeDefense: 'full_defense' };
  ra._handleSR5TestPrepareBaseValues(defense);
  assert.equal(defense.data.pool.value, 11);
  assert.equal(defense.data.action.sr5RiggerAssistant, undefined);
});

test('hot-sim settings agree on the macro and the native defense after two preparations', () => {
  const { ra, ctx, vehicle, controller, options, defense } = fixture();
  ctx.initiativeMode = 'hot';
  controller.system.matrix.hot_sim = true;
  for (const [mode, remote, jumped] of [['rawSpecific', 2, 1], ['unifiedMatrix', 2, 2], ['conservativeVehicle', 1, 1]]) {
    options.hotSimRiggingMode = mode;
    for (const [controlMode, bonus] of [['rigger', jumped], ['remote', remote], ['manual', 0]]) {
      ctx.controlMode = vehicle.system.controlMode = controlMode;
      assert.equal(ra.buildPool('defense', ctx).pool, 9 + bonus);
      for (let pass = 0; pass < 2; pass++) {
        defense.data.pool.changes.push({ name: 'SR5.HotSim', type: 'add', value: 2, enabled: true });
        ra._handleSR5TestPrepareBaseValues(defense);
        assert.equal(defense.data.pool.value, 9 + bonus);
      }
    }
  }
});

test('both SR5 change formats, manual limits and enabled states survive recalculation', () => {
  const { ra, vehicle, defense } = fixture();
  const action = { limit: field(6) };
  ra.addActionLimitMod(action, 'Data Processing', 4, 'downgrade', Number.MAX_SAFE_INTEGER);
  assert.equal(action.limit.changes[0].mode, 3);
  assert.equal(action.limit.changes[0].type, 'downgrade');
  assert.equal(ra.calcValueFieldTotal(action.limit), 4);
  const pool = field(4);
  ra.addSR5RAChange(pool, 'Test', 2);
  assert.equal(pool.changes[0].mode, 2);
  assert.equal(pool.changes[0].type, 'add');
  pool.changes.unshift({ type: 'override', value: 7, priority: 100 });
  assert.equal(ra.calcValueFieldTotal(pool), 7);
  pool.changes[0].enabled = false;
  pool.changes[1].invalidated = true;
  assert.equal(ra.calcValueFieldTotal(pool), 6);
  vehicle.system.controlMode = 'autopilot';
  defense.data.activeDefense = 'full_defense';
  defense.data.limit.changes.push({ type: 'override', priority: 100, name: 'SR5.ManualOverride', value: 3 });
  ra._handleSR5TestPrepareBaseValues(defense);
  assert.equal(defense.data.limit.value, 3);
  assert.equal(defense.data.pool.value, 8);
  defense.data.pool.changes.find(ch => ch.name.includes('Evasive Driving')).enabled = false;
  ra._handleSR5TestPrepareBaseValues(defense);
  assert.equal(defense.data.pool.value, 4);
});

test('pilot training, prepared off-road limits and tolerance come from the proper actor', () => {
  const { ra, ctx, vehicle, controller } = fixture();
  assert.equal(ra.pilotSkillUnavailable(vehicle), true);
  assert.equal(ra.buildPool('pilot', ctx).pool, 0);
  controller.system.skills.active.pilot_aircraft = field(2);
  assert.equal(ra.buildPool('pilot', ctx).pool, 6);
  ctx.vehicleType = 'ground';
  assert.equal(ra.buildPool('pilot', ctx).pool, 3);
  vehicle.getLimit = () => field(3);
  assert.equal(ra.buildPool('pilot', ctx).limit, 3);
  controller.system.track = { physical: field(4), stun: field(3) };
  controller.system.modifiers = { wound_tolerance: 1 };
  assert.equal(ra.getCharacterWoundPenalty(controller), -1);
  controller.system.wounds = field(0);
  assert.equal(ra.getCharacterWoundPenalty(controller), 0);
});

test('a synthetic driver keeps its own Intuition and UUID, even with a matching world actor', () => {
  const { ra, controller, vehicle, defense, game } = fixture();
  const driver = { ...controller, uuid: 'Scene.S.Token.T.Actor.p' };
  vehicle.getVehicleDriver = () => driver;
  const world = { ...controller, system: { attributes: { intuition: field(1) } } };
  game.actors.set(world.id, world);
  game.scenes = new Map([['S', { tokens: new Map([['T', { actor: driver }]]) }]]);
  defense.data.activeDefense = 'full_defense';
  ra._handleSR5TestPrepareBaseValues(defense);
  assert.equal(defense.data.pool.value, 14);
  assert.equal(defense.data.action.sr5RiggerAssistant.controllerUuid, driver.uuid);
});
