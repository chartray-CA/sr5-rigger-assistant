import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const settings = { interceptNativeDroneActions: true, countAutosoftsOnlyWhenRunning: true };
const sandbox = createContext({
  HTMLElement: class {},
  Hooks: { once() {}, callAll() {} },
  game: { actors: new Map(), settings: { get: (_, key) => settings[key] ?? false } },
  foundry: { utils: { getProperty: (object, path) => path.split('.').reduce((v, key) => v?.[key], object) } },
  ui: { notifications: { warn() {} } }
});
for (const file of ['autosoft-sharing.js', 'sr5-rigger-assistant.js']) {
  runInContext(readFileSync(new URL('../scripts/' + file, import.meta.url), 'utf8'), sandbox, { filename: file });
}
const assistant = () => runInContext('new SR5RiggerAssistant()', sandbox);
const soft = (id, name, rating, equipped = true) => ({
  type: 'equipment', name, id, system: { category: 'autosofts', technology: { rating, equipped } }
});
const gun = (name, accuracy = 5) => ({
  type: 'weapon', name, id: name, uuid: 'Actor.drone.Item.' + name,
  system: { category: 'range', action: { limit: { base: accuracy } } }
});
function drone(...items) {
  return { id: 'drone', uuid: 'Actor.drone', type: 'vehicle', name: 'Roto-Drone', items,
    system: { attributes: { pilot: { value: 4 } }, matrix: { rating: 4 }, controlMode: 'autopilot' } };
}
function network(rating = 5) {
  const rcc = { id: 'rcc', uuid: 'Actor.driver.Item.rcc', name: 'Console', type: 'device',
    system: { category: 'rcc', technology: { rating } }, ids: ['ak'],
    getFlag() { return this.ids; },
    async setFlag(_module, _key, ids) { await Promise.resolve(); this.ids = [...ids]; } };
  const items = [rcc, soft('ak', '[Weapon] Targeting (Rating: 5) (AK-97)', 5, false),
    soft('cs', 'Clearsight', 3), soft('ev', 'Evasion', 3)];
  items.get = id => items.find(item => item.id === id);
  const driver = { id: 'driver', name: 'Driver', type: 'character', isOwner: true,
    items, system: { matrix: { device: 'rcc' } } };
  const vehicle = drone();
  vehicle.getVehicleDriver = () => driver;
  vehicle.master = rcc;
  return { vehicle, driver, rcc };
}

test('autonomous fire selects the weapon-specific Targeting and Accuracy, or requires a choice', () => {
  const ra = assistant();
  const ak = gun('AK-97', 4);
  const vehicle = drone(ak, gun('Ares Alpha', 7), soft('ak', '[Weapon] Targeting Autosoft (Rating: 2) (AK-97)', 2),
    soft('aa', 'Targeting: Ares Alpha', 4));
  const shot = options => ra.buildPool('gunnery', { vehicle, controlMode: 'autopilot', options });
  assert.match(shot({}).error, /Select/);
  assert.equal(shot({ nativeWeaponName: 'AK-97' }).pool, 6);
  assert.equal(shot({ nativeWeaponUuid: ak.uuid }).limit, 4);
  assert.equal(shot({ nativeWeaponName: 'Ares Alpha' }).pool, 8);
  assert.equal(shot({ nativeWeaponName: 'Ares Alpha Grenade Launcher' }).pool, 0);
  assert.equal(shot({ autosoftOverride: 3, accuracyOverride: 7 }).pool, 7);
  assert.equal(ra._handleCastItemAction({ ...ak, actor: vehicle }), undefined);
});

test('the cast hook cancels autonomous fire without applicable Targeting and leaves other actors alone', () => {
  const ra = assistant();
  const weapon = gun('AK-97');
  const vehicle = drone(weapon, soft('bad', 'Targeting (Ares Alpha)', 4));
  assert.equal(ra._handleCastItemAction({ ...weapon, actor: vehicle }), false);
  assert.equal(ra._handlePreActorItemRoll(vehicle, { name: 'Drone Gunnery', type: 'action' }), false);
  assert.equal(ra._handleCastItemAction({ ...weapon, actor: { ...vehicle, type: 'character' } }), undefined);
  vehicle.system.controlMode = 'manual';
  assert.equal(ra._handleCastItemAction({ ...weapon, actor: vehicle }), undefined);
});

test('local software checks model, Pilot ceiling and half Device Rating rounded up', () => {
  const ra = assistant();
  const vehicle = drone(soft('wrong', '[Model] Maneuvering (Rating: 4) (Fly-Spy)', 4),
    soft('right', 'Maneuvering: Roto-Drone (Medium)', 3));
  vehicle.system.matrix.rating = 3;
  assert.equal(ra.getAutosoftRating(vehicle, 'maneuvering'), 3);
  vehicle.items.push({ type: 'program', id: 'shell', name: 'Shell', system: { technology: { equipped: true } } });
  assert.equal(ra.getAutosoftRating(vehicle, 'maneuvering'), 0);
  vehicle.items = [soft('cs', 'Clearsight', 5)];
  assert.equal(ra.getAutosoftRating(vehicle, 'clearsight'), 0);
});

test('a shared autosoft needs the active master, available RCC slots and no local software', () => {
  const ra = assistant();
  const { vehicle, rcc } = network();
  const rating = () => ra.getAutosoftRating(vehicle, 'targeting', 'AK-97');
  assert.equal(rating(), 5);
  vehicle.system.master = rcc.uuid;
  vehicle.master = null;
  assert.equal(rating(), 0);
  vehicle.master = { uuid: 'Actor.other.Item.rcc' };
  assert.equal(rating(), 0);
  vehicle.master = rcc;
  vehicle.items = [soft('local', 'Evasion', 3)];
  assert.equal(rating(), 0);
  vehicle.items = [{ type: 'program', id: 'shell', name: 'Shell', system: { technology: { equipped: true } } }];
  assert.equal(rating(), 0);
  vehicle.items[0].system.technology.equipped = false;
  assert.equal(rating(), 5);
  rcc.system.technology.rating = 1;
  rcc.ids.push('cs');
  assert.equal(rating(), 0);
});

test('rapid selection changes preserve updates and a failed capacity check does not block removal', async () => {
  const ra = assistant();
  const { driver, rcc } = network(2);
  rcc.ids = [];
  await Promise.all(['cs', 'ev'].map(id => ra.setRccSharedAutosoft(driver, id, true)));
  assert.deepEqual(rcc.ids, ['cs', 'ev']);
  const denied = ra.setRccSharedAutosoft(driver, 'ak', true);
  const removal = ra.setRccSharedAutosoft(driver, 'ev', false);
  await assert.rejects(denied, /cannot exceed/);
  await removal;
  assert.deepEqual(rcc.ids, ['cs']);
});

test('an equipment-only RCC exposes the native Programs tab when empty categories are hidden', () => {
  const ra = assistant();
  const { driver } = network();
  const removed = [];
  const nav = { classList: { remove: name => removed.push('nav ' + name) } };
  const link = { classList: { remove: name => removed.push('tab ' + name) }, closest: () => nav };
  const sheet = new sandbox.HTMLElement();
  sheet.querySelector = selector => {
    if (selector.startsWith('section')) return { querySelector: () => ({}) };
    if (selector.includes('matrixLeft')) return link;
    return null;
  };
  ra.renderRccSoftwareList = () => {};
  ra._handleRenderRccAutosofts({ actor: driver }, sheet);
  assert.deepEqual(removed, ['tab hidden', 'nav hidden']);
});

test('losing the master during a mounted attack invalidates the prepared shot', () => {
  const ra = assistant();
  const { vehicle } = network();
  const item = gun('AK-97');
  vehicle.items.push(item);
  assert.equal(ra._handleCastItemAction({ ...item, actor: vehicle }), undefined);
  vehicle.master = null;
  const shot = { actor: vehicle, item, data: { pool: { base: 9, changes: [] }, limit: {} } };
  ra.patchAutopilotMountedWeaponTestData(shot, { nativeWeaponName: item.name });
  assert.equal(shot.__sr5RATargetingUnavailable, true);
  assert.equal(shot.data.pool.value, 0);
});
