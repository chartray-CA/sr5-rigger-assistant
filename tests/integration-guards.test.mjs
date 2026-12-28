import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../scripts/sr5-rigger-assistant.js', import.meta.url), 'utf8');

function fixture() {
  const hooks = new Map();
  const settings = { interceptNativeDroneActions: true, diagnosticTrace: false };
  const canvas = { ready: false, tokens: { controlled: [] } };
  const document = {};
  class HTMLElement {
    dataset = {};
    listeners = new Map();
    addEventListener(type, fn) {
      assert.ok(!this.listeners.has(type), 'duplicate listener for ' + type);
      this.listeners.set(type, fn);
    }
  }
  const context = {
    Hooks: { once() {}, on: (name, fn) => hooks.set(name, fn) },
    game: { user: { id: 'owner' }, settings: { get: (_, key) => settings[key] } },
    foundry: { utils: { getProperty: (obj, path) => path.split('.').reduce((v, k) => v?.[k], obj) } },
    CONST: { ACTIVE_EFFECT_MODES: { ADD: 2 } },
    HTMLElement, canvas, document, ui: { notifications: { info() {}, warn() {} } },
    window: { setTimeout: () => assert.fail('unexpected timer') },
    console: { log() {}, groupCollapsed() {}, groupEnd() {}, warn: (...args) => assert.fail(String(args)) }
  };
  const ra = runInNewContext(source + '\nnew SR5RiggerAssistant()', context);
  return { ra, hooks, settings, canvas, document, context, element: new HTMLElement() };
}

function mountedShot(ra, mode, edge) {
  const vehicle = { type: 'vehicle', recoil: 0, addProgressiveRecoil(rounds) {
    assert.equal(this, vehicle);
    this.recoil += rounds;
  } };
  const driver = { uses: 2, getEdge() { return { value: 4, uses: this.uses }; },
    async useEdge() { assert.equal(this, driver); this.uses--; } };
  ra.getController = () => driver;
  const shot = {
    actor: vehicle, item: { ammo: 10 }, data: { pushTheLimit: edge === 'push', secondChance: edge === 'second' },
    get hasPushTheLimit() { return this.data.pushTheLimit; },
    get hasSecondChance() { return this.data.secondChance; },
    applyPushTheLimit() { return this.hasPushTheLimit ? this.actor.getEdge().value : 0; },
    canConsumeDocumentResources() { return this.actor.getEdge().uses > 0; },
    // Mirrors the order of SR5 RangedAttackTest and its SuccessTest parent.
    async consumeDocumentRessources() {
      if (this.hasPushTheLimit || this.hasSecondChance) await this.actor.useEdge();
      await this.consumeWeaponAmmo();
      return true;
    },
    async consumeWeaponAmmo() {
      this.item.ammo -= 3;
      await this.actor.addProgressiveRecoil(3);
    }
  };
  for (let pass = 0; pass < 2; pass++) ra.configureNativeVehicleControllerEdge(shot, { controlMode: mode });
  return { shot, vehicle, driver };
}

for (const [mode, edge] of [['manual', 'push'], ['rigger', 'second'], ['remote', 'none'], ['autopilot', 'push']]) {
  test(mode + ' mounted shot keeps ammunition and recoil on the vehicle (' + edge + ')', async () => {
    const { ra } = fixture();
    const { shot, vehicle, driver } = mountedShot(ra, mode, edge);
    const spends = mode !== 'autopilot' && edge !== 'none';
    assert.equal(shot.applyPushTheLimit(), spends && edge === 'push' ? 4 : 0);
    if (spends) assert.equal(shot.canConsumeDocumentResources(), true);
    const result = shot.consumeDocumentRessources();
    assert.equal(shot.actor, vehicle, 'the actor must stay stable while awaiting updates');
    assert.equal(await result, true);
    assert.equal(shot.actor, vehicle);
    assert.equal(shot.item.ammo, 7);
    assert.equal(vehicle.recoil, 3);
    assert.equal(driver.uses, spends ? 1 : 2);
  });
}

test('a rejected Edge spend leaves the vehicle attached and does not fire', async () => {
  const { ra } = fixture();
  const { shot, vehicle, driver } = mountedShot(ra, 'remote', 'push');
  driver.useEdge = async () => { throw new Error('update rejected'); };
  await assert.rejects(shot.consumeDocumentRessources(), /update rejected/);
  assert.equal(shot.actor, vehicle);
  assert.equal(shot.item.ammo, 10);
  assert.equal(vehicle.recoil, 0);
});

test('losing Targeting before submission cancels an autonomous shot before ammo or recoil', async () => {
  const { ra } = fixture();
  const { shot, vehicle } = mountedShot(ra, 'autopilot', 'none');
  shot.__sr5RATargetingUnavailable = true;
  assert.equal(await shot.consumeDocumentRessources(), false);
  assert.equal(shot.item.ammo, 10);
  assert.equal(vehicle.recoil, 0);
});

test('a personal weapon test keeps native methods', () => {
  const { ra } = fixture();
  const person = { actor: { type: 'character' }, consumeDocumentRessources() {} };
  const original = person.consumeDocumentRessources;
  ra.configureNativeVehicleControllerEdge(person, { controlMode: 'manual' });
  assert.equal(person.consumeDocumentRessources, original);
});

test('only the initiating owner syncs the active Matrix device', async () => {
  const { ra } = fixture();
  const writes = [];
  const actor = { documentName: 'Actor', isOwner: true, update: data => writes.push(data) };
  const device = { id: 'active', type: 'device', parent: actor };
  const sync = (item, user = 'owner') => ra._handleUpdateItemRunningSilent(item,
    { 'system.technology.wireless': 'silent' }, {}, user);
  await sync({ ...device, type: 'weapon' });
  await sync(device);
  actor.getMatrixDevice = () => device;
  await sync({ ...device, id: 'inactive' });
  await sync(device, 'another-user');
  actor.isOwner = false;
  await sync(device);
  assert.equal(writes.length, 0);
  actor.isOwner = true;
  await sync(device);
  assert.equal(writes.length, 1);
  assert.equal(writes[0]['system.matrix.running_silent'], true);
  assert.equal(writes[0]['system.visibilityChecks.matrix.runningSilent'], true);
});

test('Running Silent macro and updateItem together write only once', async () => {
  const { ra, canvas } = fixture();
  let writes = 0;
  const actor = { documentName: 'Actor', isOwner: true, system: { matrix: {} },
    getMatrixDevice: () => device, update: () => writes++ };
  const device = { id: 'active', type: 'device', parent: actor, isRunningSilent: () => false,
    update: (changes, options) => ra._handleUpdateItemRunningSilent(device, changes, options, 'owner') };
  canvas.tokens.controlled.push({ actor });
  assert.equal(await ra.toggleSelectedRunningSilent(), true);
  assert.equal(writes, 1);
});

test('disabled diagnostics skip document, dialog and chat snapshots', () => {
  const { ra, hooks, element } = fixture();
  ra.installSR5MessageActionSequencePatches = () => {};
  ra.installSocketListener = () => {};
  ra.installNativeInterception();
  const actor = { type: 'character' };
  const personal = { actor, data: { action: {} } };
  const unexpected = () => assert.fail('unexpected snapshot');
  for (const method of ['snapshotActor', 'snapshotTest', 'snapshotApp', 'snapshotChatHook']) ra[method] = unexpected;
  hooks.get('preCreateChatMessage')({});
  hooks.get('SR5_PreActorItemRoll')(actor, { type: 'weapon' });
  hooks.get('sr5_beforePrepareTestDataWithAction')({}, actor);
  hooks.get('sr5_afterPrepareTestDataWithAction')({}, {}, actor);
  hooks.get('sr5_testPrepareBaseValues')(personal);
  hooks.get('renderTestDialog')({ test: personal }, element);
  assert.equal(element.listeners.size, 0);
  assert.equal(ra._diagnosticTrace.length, 0);
});

test('vehicle modifier toggles stay active without tracing and ignore native changes', () => {
  const { ra, element } = fixture();
  const change = { name: 'SR5-RA: Hot Sim', source: 'sr5-rigger-assistant', enabled: true, value: 1, type: 'add' };
  const native = { name: 'SR5.Cover', enabled: true, value: 2, type: 'add' };
  const pool = { changes: [change, native], base: 4, value: 7 };
  const app = { test: { actor: { type: 'vehicle', uuid: 'Actor.v' }, data: { pool } } };
  ra.setDialogScopeForValueField(pool, app.test);
  ra._handleRenderTestDialogDiagnostic(app, element);
  ra._handleRenderTestDialogDiagnostic(app, element);
  const emit = i => element.listeners.get('change')({ type: 'change', target: {
    tagName: 'INPUT', type: 'checkbox', name: 'test.data.pool.changes.' + i + '.enabled', checked: false
  } });
  emit(0);
  emit(1);
  assert.equal(ra.getDialogSR5RAState(pool, change.name).enabled, false);
  assert.equal(pool.value, 6);
  assert.equal(native.enabled, true);
  assert.equal(ra.getDialogSR5RAState(pool, native.name), null);
  assert.equal(ra._diagnosticTrace.length, 0);
});

test('console and file exports retain the latest 1000 snapshots without exposing mutable state', () => {
  const { ra, settings, context, document } = fixture();
  settings.diagnosticTrace = true;
  for (let n = 0; n < 1002; n++) ra._trace('event', () => ({ n }));
  const events = ra.exportDiagnosticTrace();
  assert.equal(events.length, 1000);
  assert.equal(events[0].data.n, 2);
  assert.equal(events.at(-1).data.n, 1001);
  events.at(-1).data.n = 0;
  let saved;
  context.Blob = class { constructor([text]) { saved = JSON.parse(text); } };
  context.URL = { createObjectURL() {}, revokeObjectURL() {} };
  document.createElement = () => ({ click() {} });
  ra.exportDiagnosticTraceFile();
  assert.equal(saved.length, 1000);
  assert.equal(saved.at(-1).data.n, 1001);
});
