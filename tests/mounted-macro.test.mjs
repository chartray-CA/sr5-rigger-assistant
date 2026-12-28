import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const scripts = JSON.parse(readFileSync(new URL('module.json', root))).scripts
  .map(path => readFileSync(new URL(path, root), 'utf8')).join('\n');
const field = value => ({ base: value, value, changes: [] });

function addWeapon(actor, id = 'w', accuracy = 6) {
  const item = { type: 'weapon', id, uuid: actor.uuid + '.Item.' + id, name: 'AK-97', actor, parent: actor };
  // SR5 0.38.1 ActionPrep.prepareDamageSource uses document IDs, not UUIDs.
  const source = { actorId: actor.id, itemId: id, itemType: item.type, itemName: item.name };
  item.system = { category: 'range', action: {
    test: 'RangedAttackTest', skill: 'automatics', attribute: 'agility', limit: field(accuracy),
    damage: { source }, dice_pool_mod: []
  } };
  actor.items.push(item);
  return item;
}

function fixture() {
  const hooks = new Map();
  const warnings = [];
  const settings = { interceptNativeDroneActions: true, hotSimRiggingMode: 'rawSpecific' };
  const register = (name, fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn]);
  const call = (name, ...args) => (hooks.get(name) ?? []).every(fn => fn(...args) !== false);
  runInNewContext(scripts, {
    Hooks: { once: register, on: register },
    game: { actors: new Map(), settings: { get: (_, key) => settings[key] }, i18n: { localize: key => key } },
    foundry: { utils: { getProperty: (obj, path) => path.split('.').reduce((v, key) => v?.[key], obj) } },
    ui: { notifications: { warn: message => warnings.push(message) } }, canvas: {}
  });
  call('ready');

  const driver = { name: 'Driver', id: 'p', uuid: 'Actor.p', type: 'character', items: [], system: {
    initiative: { perception: 'matrix' }, matrix: { hot_sim: true, data_processing: field(4) }
  } };
  const vehicle = { name: 'Drone', id: 'v', uuid: 'Scene.S.Token.D2.Actor.v', type: 'vehicle', items: [],
    getVehicleDriver: () => driver, system: { controlMode: 'remote', vehicle_stats: { pilot: field(4) },
      attributes: { pilot: field(4) }, matrix: { rating: 4 } } };
  vehicle.items.get = id => vehicle.items.find(item => item.id === id);
  return { call, warnings, settings, driver, vehicle, weapon: addWeapon(vehicle) };
}

// SR5 0.38.1 prepares the action synchronously inside TestCreator.fromItem.
// Emulate only the skill, attribute and noise contributions of the remote test.
function remoteShot({ call, vehicle, weapon }, fromSheet) {
  if (fromSheet) assert.ok(call('SR5_PreActorItemRoll', vehicle, weapon));
  assert.ok(call('SR5_CastItemAction', weapon));
  const roll = structuredClone(weapon.system.action);
  roll.attribute = 'logic'; // SR5 RiggingHooks runs first.
  call('sr5_beforePrepareTestDataWithAction', roll, vehicle);
  const pool = field(({ gunnery: 4, automatics: -1 })[roll.skill] + 5);
  pool.changes.push(...roll.dice_pool_mod, { name: 'SR5.Noise', type: 'add', value: -2 });
  const data = { action: roll, pool, limit: structuredClone(roll.limit) };
  call('sr5_afterPrepareTestDataWithAction', data, roll, vehicle);
  call('sr5_testPrepareBaseValues', { actor: vehicle, item: weapon, data });
  return data;
}

for (const fromSheet of [false, true]) {
  test((fromSheet ? 'Sheet then castAction' : 'Direct castAction') + ' prepares exactly one mounted shot', () => {
    const f = fixture();
    const original = structuredClone(f.weapon.system.action);
    const { action: roll, pool, limit } = remoteShot(f, fromSheet);
    assert.deepEqual([pool.value, limit.value], [9, 4]);
    assert.equal(roll.skill, 'gunnery');
    assert.equal(roll.attribute, 'logic');
    assert.equal(roll.sr5RiggerAssistant.nativeWeaponUuid, f.weapon.uuid);
    assert.equal(pool.changes.filter(c => c.name.includes('Hot Sim')).length, 1);
    assert.equal(pool.changes.find(c => c.name === 'SR5.Noise')?.value, -2);
    assert.equal(limit.changes.filter(c => c.name.includes('Data Proc.')).length, 1);
    f.call('sr5_beforePrepareTestDataWithAction', roll, f.vehicle);
    assert.deepEqual(structuredClone(roll.limit.changes), limit.changes);
    assert.deepEqual(f.weapon.system.action, original);
  });
}

function expectNative(call, actor, roll, againstData) {
  const original = structuredClone(roll);
  call('sr5_beforePrepareTestDataWithAction', roll, actor, againstData);
  assert.deepEqual(roll, original);
}

test('Personal weapons, melee, non-weapons and disabled interception leave rolls native', () => {
  const { weapon, driver, vehicle, settings, call, warnings } = fixture();
  const personal = addWeapon(driver);
  const melee = addWeapon(vehicle, 'knife');
  melee.system.category = 'melee';
  const equipment = addWeapon(vehicle, 'gear');
  equipment.type = 'equipment';
  equipment.system.action.damage.source.itemType = 'equipment';
  for (const item of [personal, melee, equipment, weapon]) {
    settings.interceptNativeDroneActions = item !== weapon;
    assert.ok(call('SR5_CastItemAction', item));
    expectNative(call, item.actor, structuredClone(item.system.action));
  }
  assert.deepEqual(warnings, []);
});

test('Autopilot blocks a direct cast without matching Targeting, before preparing test data', () => {
  const { vehicle, weapon, call, warnings, settings } = fixture();
  vehicle.system.controlMode = 'autopilot';
  const soft = { id: 't', name: 'Targeting (Ares Alpha)', type: 'equipment',
    system: { category: 'autosoft', technology: { equipped: true, rating: 3 } } };
  vehicle.items.push(soft);
  assert.equal(call('SR5_CastItemAction', weapon), false);
  assert.match(warnings[0], /Targeting/);
  settings.interceptNativeDroneActions = false;
  assert.ok(call('SR5_CastItemAction', weapon));
  settings.interceptNativeDroneActions = true;
  soft.name = 'Targeting (AK-97)';
  assert.ok(call('SR5_CastItemAction', weapon));
  assert.equal(warnings.length, 1);
  const roll = structuredClone(weapon.system.action);
  call('sr5_beforePrepareTestDataWithAction', roll, vehicle);
  assert.equal(roll.attribute, 'pilot');
  assert.equal(roll.sr5RiggerAssistant.controlMode, 'autopilot');
});

test('Same-name weapons and synthetic siblings use the item ID on the exact actor', () => {
  const { weapon, vehicle, call } = fixture();
  const second = addWeapon(vehicle, 'w2', 7);
  const sibling = { ...vehicle, uuid: 'Scene.S.Token.D1.Actor.v', items: [] };
  const siblingWeapon = addWeapon(sibling, 'w', 3);
  assert.ok(call('SR5_CastItemAction', weapon));
  assert.ok(call('SR5_CastItemAction', second));
  for (const item of [siblingWeapon, weapon, second]) {
    const roll = structuredClone(item.system.action);
    call('sr5_beforePrepareTestDataWithAction', roll, item.actor);
    assert.equal(roll.sr5RiggerAssistant?.nativeWeaponUuid, item.uuid);
    assert.equal(roll.limit.base, item.system.action.limit.base);
  }
});

test('A previous click cannot supply a missing or mismatched source or patch an unrelated test', () => {
  const { weapon, vehicle, call } = fixture();
  for (const invalid of [null, { itemId: 'missing' }, { actorId: 'other' }, { actorId: '' }, { itemType: 'equipment' }]) {
    assert.ok(call('SR5_PreActorItemRoll', vehicle, weapon));
    assert.ok(call('SR5_CastItemAction', weapon));
    const roll = structuredClone(weapon.system.action);
    if (invalid) Object.assign(roll.damage.source, invalid);
    else delete roll.damage.source;
    expectNative(call, vehicle, roll);
  }
  const unrelated = structuredClone(weapon.system.action);
  unrelated.test = 'SuccessTest';
  expectNative(call, vehicle, unrelated);
  expectNative(call, vehicle, structuredClone(weapon.system.action), { hits: 3 });
});
