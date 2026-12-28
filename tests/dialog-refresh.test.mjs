import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const scripts = ['autosoft-sharing', 'sr5-rigger-assistant'].map(name =>
  readFileSync(new URL('../scripts/' + name + '.js', import.meta.url), 'utf8')).join('\n');
const field = value => ({ base: value, value, changes: [] });

function fixture(controlMode = 'autopilot') {
  const warnings = [], messages = [];
  const settings = { showRollDialog: true, interceptNativeDroneActions: true, countAutosoftsOnlyWhenRunning: true };
  const ra = runInNewContext(scripts + '\nnew SR5RiggerAssistant()', {
    Hooks: { once() {} }, CONFIG: {}, CONST: {},
    game: { actors: new Map(), settings: { get: (_, key) => settings[key] }, i18n: { localize: key => key } },
    foundry: { utils: { getProperty: (obj, path) => path.split('.').reduce((v, key) => v?.[key], obj) } },
    ChatMessage: { getSpeaker: () => ({}), create: data => messages.push(data) },
    FormData: class { constructor(form) { this.entries = () => Object.entries(form); } },
    ui: { notifications: { warn: text => { warnings.push(text); } } }
  });
  ra.renderDialogV2 = dialog => dialog;
  const rcc = { id: 'rcc', uuid: 'Actor.p.Item.rcc', type: 'device', name: 'RCC',
    system: { category: 'rcc', technology: { rating: 5 } }, getFlag: () => ['t'] };
  const targeting = { id: 't', name: 'Targeting (AK-97)', type: 'equipment',
    system: { category: 'autosofts', technology: { rating: 5 } } };
  const driver = { id: 'p', type: 'character', name: 'Rigger', items: [rcc, targeting],
    system: { attributes: { agility: field(5) }, matrix: { device: rcc.id, data_processing: field(4) } } };
  driver.items.get = id => driver.items.find(item => item.id === id);
  const vehicle = { id: 'v', uuid: 'Scene.S.Token.D.Actor.v', type: 'vehicle', name: 'Drone', items: [],
    getVehicleDriver: () => driver, master: rcc, system: { controlMode, attributes: { pilot: field(3) } } };
  function gun(id, accuracy) {
    const source = { actorId: vehicle.id, itemId: id, itemName: 'AK-97', itemType: 'weapon' };
    const item = { id, uuid: vehicle.uuid + '.Item.' + id, name: source.itemName, actor: vehicle, type: 'weapon',
      system: { category: 'range', action: { test: 'RangedAttackTest', limit: field(accuracy), damage: { source } } } };
    vehicle.items.push(item);
    return item;
  }
  const weapon = gun('first', 6);
  const macro = options => ra.rollDroneAction({ action: 'gunnery', vehicleOverride: vehicle, controlMode, ...options });
  function native(item = weapon) {
    assert.notEqual(ra._handleCastItemAction(item), false);
    const action = structuredClone(item.system.action);
    ra._handleBeforePrepareTestDataWithAction(action, vehicle);
    const shot = { actor: vehicle, item, spends: 0, data: { action, pool: field(7), limit: structuredClone(action.limit) },
      async consumeDocumentRessources() { this.spends++; return true; } };
    ra._handleSR5TestPrepareBaseValues(shot);
    // SR5 0.38.1 SuccessTest.showDialog replaces the data before preparing again.
    shot.submit = async () => {
      shot.data = structuredClone(shot.data);
      ra._handleSR5TestPrepareBaseValues(shot);
      return shot.consumeDocumentRessources();
    };
    return shot;
  }
  return { ra, vehicle, driver, targeting, weapon, gun, native, macro, warnings, messages };
}

const buy = { poolFinal: '8', limitFinal: '6', buyHits: 'on' };

test('losing shared Targeting cancels both confirmation paths before spending or rolling', async () => {
  const { macro, native, vehicle, warnings, messages } = fixture();
  const dialog = await macro();
  assert.match(dialog.content, /name="poolFinal" value="8"/);
  const shot = native();
  vehicle.master = null;
  await dialog.onSubmit(buy);
  assert.equal(await shot.submit(), false);
  assert.equal(shot.spends, 0);
  assert.equal(messages.length, 0);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.every(text => text.includes('Targeting')));
});

test('a switch of active RCC after final preparation is checked again before consumption', async () => {
  const { vehicle, driver, native, macro, warnings, messages } = fixture();
  const dialog = await macro();
  const shot = native();
  driver.items.push({ ...vehicle.master, uuid: 'Actor.p.Item.rcc2', id: 'rcc2' });
  driver.system.matrix.device = 'rcc2';
  assert.equal(await shot.consumeDocumentRessources(), false);
  await dialog.onSubmit(buy);
  assert.equal(shot.spends, 0);
  assert.equal(messages.length, 0);
  assert.equal(warnings.filter(text => /Targeting.+Reopen/.test(text)).length, 2);
});

test('a different positive Targeting rating requires a fresh dialog, unless explicitly overridden', async () => {
  const { macro, native, targeting, warnings, messages } = fixture();
  const [dialog, explicit] = await Promise.all([macro(), macro({ autosoftOverride: 5 })]);
  const shot = native();
  targeting.system.technology.rating = 2;
  await dialog.onSubmit(buy);
  assert.equal(await shot.submit(), false);
  assert.equal(shot.spends, 0);
  assert.equal(messages.length, 0);
  assert.equal(warnings.filter(text => text.includes('Reopen')).length, 2);
  await explicit.onSubmit(buy);
  assert.match(messages[0].content, /Buy Hits:<\/strong> 2/);
  assert.match((await macro()).content, /name="poolFinal" value="5"/);
  const fresh = native();
  assert.equal(await fresh.submit(), true);
  assert.equal(fresh.spends, 1);
  assert.equal(fresh.data.pool.value, 5);
});

test('a changed Data Processing cap blocks both stale rolls before Edge, ammo or chat', async () => {
  const { ra, driver, macro, native, messages, warnings } = fixture('remote');
  ra.getAvailableEdge = () => assert.fail('do not start an Edge spend');
  const dialog = await macro();
  const explicit = await macro({ dataProcessingOverride: 4 });
  const shot = native();
  assert.equal(shot.data.limit.value, 4);
  driver.system.matrix.data_processing = field(2);
  await dialog.onSubmit({ ...buy, buyHits: '', pushTheLimit: 'on' });
  assert.equal(await shot.submit(), false);
  assert.equal(shot.spends, 0);
  assert.equal(messages.length, 0);
  assert.equal(warnings.filter(text => /Data Processing.+Reopen/.test(text)).length, 2);
  await explicit.onSubmit({ ...buy, limitFinal: '4' });
  assert.equal(messages.length, 1);
  assert.match((await macro()).content, /name="limitFinal" value="2"/);
  const fresh = native();
  assert.equal(await fresh.submit(), true);
  assert.equal(fresh.data.limit.value, 2);
});

test('only an actual change of detected Data Processing invalidates a remote test', async () => {
  const { driver, native, warnings } = fixture('remote');
  const shot = native();
  delete driver.system.matrix.data_processing;
  assert.equal(await shot.submit(), false);
  assert.equal(await native().submit(), true);
  const next = native();
  driver.system.matrix.data_processing = field(4);
  assert.equal(await next.submit(), false);
  assert.equal(warnings.length, 2);
});

for (const mode of ['autopilot', 'remote']) {
  test(mode + ' never substitutes a namesake for a selected or deleted weapon', async () => {
    const { ra, vehicle, driver, gun, macro, native, warnings, messages } = fixture(mode);
    driver.system.matrix.data_processing = field(8);
    const second = gun('second', 4);
    ra.getSelectedActor = () => vehicle;
    const selector = await ra.openDialog();
    assert.match(selector.content, /AK-97 \(Accuracy 6, first\)/);
    assert.match(selector.content, /AK-97 \(Accuracy 4, second\)/);
    await macro({ nativeWeaponName: 'AK-97' });
    assert.match(warnings.pop(), /Select/);
    assert.equal(ra._handlePreActorItemRoll(vehicle, { name: 'Drone Gunnery', type: 'action' }), false);
    const dialog = await macro({ nativeWeaponUuid: second.uuid });
    assert.match(dialog.content, /name="limitFinal" value="4"/);
    const shot = native(second);
    assert.equal(shot.data.limit.value, 4);
    vehicle.items.pop();
    await dialog.onSubmit(buy);
    assert.equal(await shot.submit(), false);
    assert.equal(shot.spends, 0);
    assert.equal(messages.length, 0);
    await macro({ nativeWeaponName: 'AK-97', nativeWeaponUuid: second.uuid });
    assert.match(warnings.pop(), /no longer available/);
  });
}
