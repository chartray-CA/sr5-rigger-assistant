import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const code = readFileSync(new URL('../scripts/sr5-rigger-assistant.js', import.meta.url), 'utf8');

test('Foundry builds the chat menu between setup and ready and keeps it for the session', async () => {
  const hooks = new Map();
  const register = (name, fn) => hooks.set(name, fn);
  const game = { messages: new Map(), i18n: { localize: k => k }, settings: { get: () => false } };
  runInNewContext(code, { game, Hooks: { once: register, on: register }, console: { log() {}, warn() {} } });
  hooks.get('setup')();
  const original = () => 'native';
  const options = [{ name: 'SR5.SecondChance', callback: original }];
  hooks.get('getChatMessageContextOptions')({}, options);
  assert.notEqual(options[0].callback, original);
  hooks.get('ready')();
  assert.equal(await options[0].callback({ dataset: { messageId: 'other' } }), 'native');
  game.messages.set('test', { flags: { shadowrun5e: { TestData: {
    data: { action: { sr5RiggerAssistant: { patched: true, action: 'gunnery' } } }
  } } } });
  game.sr5RiggerAssistant.rerollVehicleEdge = () => 'vehicle';
  assert.equal(await options[0].callback({ dataset: { messageId: 'test' } }), 'vehicle');
});

test('First chat render binds both history hooks at setup without duplicates at ready', async () => {
  const hooks = new Map();
  const register = (name, fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn]);
  const game = { messages: new Map(), settings: { get: () => false } };
  class HTMLElement {}
  runInNewContext(code, { game, HTMLElement, Hooks: { once: register, on: register }, console: { log() {}, warn() {} } });
  hooks.get('setup')[0]();
  const message = { documentName: 'ChatMessage', getFlag() {} };
  const events = ['renderChatMessage', 'renderChatMessageHTML'];
  const cards = events.map(name => {
    assert.equal(hooks.get(name)?.length, 1, name);
    const clicks = [];
    const button = { dataset: {}, addEventListener(type, fn) { if (type === 'click') clicks.push(fn); } };
    const root = new HTMLElement();
    root.querySelectorAll = selector => selector === '.sr5-ra-biofeedback-resist' ? [button] : [];
    const html = name === 'renderChatMessage' ? [root] : root;
    hooks.get(name)[0](message, html, {});
    assert.equal(clicks.length, 1, name);
    return { name, button, html, clicks };
  });
  hooks.get('ready')[0]();
  const calls = [];
  game.sr5RiggerAssistant.rollBiofeedbackResistFromButton = (button, card) => calls.push({ button, card });
  for (const { name, button, html, clicks } of cards) {
    assert.equal(hooks.get(name).length, 1, name);
    hooks.get(name)[0](message, html, {});
    assert.equal(clicks.length, 1, name);
    await clicks[0]({ currentTarget: button });
    assert.equal(calls.at(-1).button, button);
    assert.equal(calls.at(-1).card, message);
  }
  assert.equal(calls.length, 2);
});

function setup(edge = { uses: 3, value: 4 }) {
  const warnings = [], flags = {}, receipts = [], debits = {};
  const ns = 'sr5-rigger-assistant';
  let serial = 0;
  const read = (a, path) => path.split('.').reduce((v, k) => v?.[k], a);
  const database = { async get(cls, { query: { _id } }) {
    return [game.messages.get(_id) ?? game.actors.get(_id)];
  } };
  const pilot = { id: 'P', type: 'character', uuid: 'Actor.P', isOwner: true, getEdge: () => edge,
    constructor: { database }, getFlag: (_, key) => debits[key] ?? read(debits, key),
    async setFlag(_, key, value) {
      assert.equal(key, 'chatEdgeQueue.cmessage');
      debits.chatEdgeQueue = { cmessage: value };
    },
    async update(change) {
      edge.uses = change.system.attributes.edge.uses;
      debits['chatEdgeDebits.message'] = change['flags.' + ns + '.chatEdgeDebits.message'];
      assert.ok(debits['chatEdgeDebits.message']);
      assert.equal(debits.chatEdgeQueue.cmessage, debits['chatEdgeDebits.message'].id);
      assert.equal(change['flags.' + ns + '.chatEdgeQueue.-=cmessage'], null);
      delete debits.chatEdgeQueue;
    },
    async unsetFlag(_, key) {
      if (key === 'chatEdgeQueue.cmessage') delete debits.chatEdgeQueue;
      else delete debits[key];
    }
  };
  const vehicle = { type: 'vehicle', uuid: 'Scene.S.Token.T.Actor.V', isOwner: true, getVehicleDriver: () => pilot };
  const item = { uuid: vehicle.uuid + '.Item.W' };
  const info = { patched: true, action: 'gunnery', controlMode: 'rigger', vehicleUuid: vehicle.uuid,
    controllerUuid: pilot.uuid, nativeWeaponUuid: item.uuid };
  const data = { action: { sr5RiggerAssistant: info }, pool: { changes: [] } };
  const restored = {
    data: {}, rolls: [{ poolThrown: 10, hits: 5 }],
    async populateDocuments() { this.actor = vehicle; this.item = item; },
    applyPushTheLimit() { this.bonus = this.actor.getEdge().value; },
    async _prepareMessageData() { return {}; },
    async consumeDocumentRessources() { assert.fail('A reroll must not consume ammunition or recoil'); },
    async finishReroll() {
      // SR5 checks initiative before consumption and clears Edge options before serializing.
      if (this.data.iniMod && this.initiative + this.data.iniMod < 0) return false;
      if (!await this.consumeDocumentRessources()) return false;
      await this.processResults?.();
      this.data.secondChance = this.data.pushTheLimit = false;
      this.card = structuredClone(this.data);
      const result = await this._prepareMessageData();
      const id = 'result' + ++serial;
      game.messages.set(id, { id, ...result, getFlag: (scope, key) => result.flags?.[scope]?.[key] });
      return true;
    },
    async executeWithSecondChance() {
      this.data.secondChance = true;
      return this.finishReroll();
    },
    async executeWithPushTheLimit() {
      this.data.pushTheLimit = true;
      this.applyPushTheLimit();
      return this.finishReroll();
    }
  };
  const author = { id: 'player', isGM: false, active: true };
  const message = { id: 'message', test: restored, author, isAuthor: true, isContentVisible: true, constructor: { database },
    getFlag: (ns, key) => ns === 'shadowrun5e' ? { data } : read(flags, key),
    async setFlag(ns, key, value) {
      if (key === 'chatEdgeSpent') receipts.push(value.status);
      const parts = key.split('.');
      const leaf = parts.pop();
      parts.reduce((v, k) => v[k] ??= {}, flags)[leaf] = value;
    } };
  const game = { actors: new Map([[pilot.id, pilot]]), messages: new Map([[message.id, message]]),
    user: author, users: [author], i18n: { localize: k => k } };
  pilot.system = { attributes: { edge } };
  const assistant = runInNewContext(code + '\nnew SR5RiggerAssistant()', {
    Hooks: { once() {} }, game, ui: { notifications: { warn: text => { warnings.push(text); } } },
    foundry: { utils: { getProperty: read, randomID: () => 'ID' + ++serial } },
    console: { warn: (...args) => assert.fail(args.join(' ')) }
  });
  const options = ['SecondChance', 'PushTheLimit', 'Extend'].map(k => ({
    name: 'SR5.' + k, callback: () => 'native'
  }));
  assistant.patchChatEdgeOptions(options);
  assistant.patchChatEdgeOptions(options);
  const entry = { dataset: { messageId: message.id } };
  const run = (i = 0, li = entry) => options[i].callback(li);
  return { run, entry, edge, restored, data, info, pilot, vehicle, message, warnings, receipts, flags, game, debits };
}

test('Chat Second Chance consumes controller Edge once for concurrent and repeated clicks', async () => {
  const { run, edge, receipts, warnings } = setup();
  await Promise.all([run(), run()]);
  await run(1);
  assert.equal(edge.uses, 2);
  assert.deepEqual(receipts, ['applying', 'applied']);
  assert.equal(warnings.length, 2);
});

test('Only the original Edge action resumes a paid last point and keeps private recipients', async () => {
  for (const action of [0, 1]) {
    const f = setup({ uses: 0, value: 4 });
    const gm = { id: 'gm', active: true, isGM: true };
    f.game.users.push(gm);
    f.game.user = gm;
    f.message.author.active = false;
    f.message.isAuthor = false;
    f.message.whisper = [gm.id];
    const execute = action ? 'executeWithPushTheLimit' : 'executeWithSecondChance';
    f.flags.chatEdgeClaims = { start: { c1: 'player' } };
    f.flags.chatEdgeSpent = { status: 'applying', version: 2, id: 'c1', userId: 'player', controllerUuid: f.pilot.uuid, execute };
    f.debits['chatEdgeDebits.message'] = { execute, id: 'c1' };
    await f.run(1 - action);
    assert.equal(f.game.messages.size, 1);
    assert.deepEqual(f.receipts, []);
    assert.equal(await f.run(action), true);
    const card = f.game.messages.get(f.flags.chatEdgeSpent.resultId);
    assert.deepEqual(Array.from(card.whisper), ['gm', 'player']);
    assert.equal(card.flags['sr5-rigger-assistant'].chatEdgeSource, 'message');
    assert.equal(f.edge.uses, 0);
    assert.deepEqual(f.debits, {});
  }
});

test('A legacy or live reservation is never taken over by guessing from the balance', async () => {
  for (const legacy of [true, false]) {
    const f = setup();
    if (!legacy) f.flags.chatEdgeClaims = { start: { c1: 'player' } };
    f.flags.chatEdgeSpent = { status: 'applying', version: legacy ? 1 : 2, id: 'c1',
      userId: 'player', controllerUuid: f.pilot.uuid, execute: 'executeWithSecondChance' };
    await f.run();
    assert.equal(f.game.messages.size, 1);
    assert.equal(f.edge.uses, 3);
    assert.deepEqual(f.receipts, []);
  }
});

test('Chat Push the Limit uses the controller rating without swapping the vehicle permanently', async () => {
  const { run, edge, restored, entry, vehicle } = setup();
  assert.equal(await run(1, [entry]), true);
  assert.equal(restored.bonus, 4);
  assert.equal(edge.uses, 2);
  assert.equal(restored.actor, vehicle);
});

test('Missing or changed documents, no ownership, no remaining Edge and autopilot fail closed', async () => {
  for (const alter of [
    f => { f.info.controlMode = 'autopilot'; }, f => { f.info.controllerUuid = 'Actor.other'; },
    f => { delete f.info.controllerUuid; }, f => { f.message.isContentVisible = false; },
    f => { f.vehicle.isOwner = false; }, f => { f.pilot.isOwner = false; },
    f => { f.info.vehicleUuid = 'Actor.V'; }, f => { f.info.nativeWeaponUuid = 'wrong'; },
    f => { f.message.isAuthor = false; }, f => { f.edge.uses = 0; },
    f => { f.data.pool.changes.push({ name: 'SR5.SecondChance' }); },
    f => { f.restored.rolls[0].hits = 10; }, f => { f.data.pushTheLimit = true; }
  ]) {
    const f = setup();
    alter(f);
    const before = f.edge.uses;
    await f.run();
    assert.equal(f.edge.uses, before);
    assert.deepEqual(f.receipts, []);
    assert.equal(f.warnings.length, 1);
  }
});

test('Personal rolls and unrelated actions keep their native callback', async () => {
  const { run, data, edge } = setup();
  assert.equal(await run(2), 'native');
  data.action = {};
  assert.equal(await run(0), 'native');
  assert.equal(await run(1, { data: () => 'unrelated' }), 'native');
  assert.equal(edge.uses, 3);
});

test('A rejected native reroll does not mark the source card as spent', async () => {
  const { run, restored, edge, receipts } = setup();
  restored.executeWithSecondChance = async function() { return this; };
  await run();
  assert.equal(edge.uses, 3);
  assert.deepEqual(receipts, []);
});

// Each client sees the same original card before any receipt reaches the others.
function clients({ online = true, blind = false } = {}) {
  const edge = { uses: 3, value: 4 };
  const player = { id: 'player', isGM: false, active: online };
  const first = { id: 'gm1', isGM: true, active: true };
  const second = { id: 'gm2', isGM: true, active: true };
  const users = [second, player, first];
  return [player, first, second].map(user => {
    const f = setup(edge);
    Object.assign(f.game, { user, users });
    Object.assign(f.message, { author: player, isAuthor: user === player, blind, isContentVisible: !blind || user.isGM });
    if (blind) f.message.whisper = [first.id, second.id];
    return f;
  });
}

test('Simultaneous chat Edge requests have one writer even before the receipt propagates', async () => {
  for (const [settings, expected] of [[{}, 'player'], [{ online: false }, 'gm1'], [{ blind: true }, 'gm1']]) {
    const peers = clients(settings);
    await Promise.all(peers.filter(f => f.game.user.active).map(f => f.run(f.game.user.isGM ? 1 : 0)));
    assert.deepEqual(peers.filter(f => f.restored.card).map(f => f.game.user.id), [expected]);
    assert.deepEqual(peers.flatMap(f => f.receipts), ['applying', 'applied']);
    assert.equal(peers[0].edge.uses, 2);
    for (const f of peers) {
      if (f.game.user.id !== expected) assert.equal(f.restored.actor, undefined, 'refuse before restoring documents');
    }
  }
});

test('A sole active GM can recover a blind roll only for its original driver', async () => {
  for (const replaced of [false, true]) {
    const [, gm, other] = clients({ blind: true });
    other.game.user.active = false;
    if (replaced) {
      const substitute = { ...gm.pilot, id: 'P2', uuid: 'Actor.P2' };
      gm.game.actors.set(substitute.id, substitute);
      gm.vehicle.getVehicleDriver = () => substitute;
    }
    await gm.run(1);
    assert.equal(gm.edge.uses, replaced ? 3 : 2);
    assert.equal(gm.flags.chatEdgeSpent?.controllerUuid, replaced ? undefined : gm.pilot.uuid);
    assert.equal(gm.flags.chatEdgeSpent?.userId, replaced ? undefined : gm.game.user.id);
  }
});

test('A primary GM cannot spend Edge on a hidden card or take over a connected GM’s blind roll', async () => {
  for (const blind of [false, true]) {
    const [, gm, other] = clients({ online: blind, blind });
    if (blind) gm.message.author = other.game.user;
    else gm.message.isContentVisible = false;
    await gm.run();
    assert.equal(gm.restored.actor, undefined);
    assert.equal(gm.edge.uses, 3);
    assert.deepEqual(gm.receipts, []);
  }
});

test('Chat Edge rechecks the linked pilot, visibility and GM authority immediately before spending', async () => {
  for (const change of [
    f => { f.vehicle.getVehicleDriver = () => ({ ...f.pilot, id: 'P2', uuid: 'Actor.P2' }); },
    f => { f.message.isContentVisible = false; },
    f => { f.message.author.active = true; },
    f => { f.game.users.push({ id: 'gm0', active: true, isGM: true }); }
  ]) {
    const [, gm] = clients({ online: false });
    const finish = gm.restored.finishReroll;
    gm.restored.finishReroll = function() { change(gm); return finish.call(this); };
    assert.equal(await gm.run(), false);
    assert.equal(gm.edge.uses, 3);
    assert.deepEqual(gm.receipts, []);
  }
});

function paidDefense() {
  const f = setup();
  f.info.action = 'fullDefense';
  delete f.info.nativeWeaponUuid;
  Object.assign(f.data, { type: 'PhysicalDefenseTest', activeDefense: 'full_defense', iniMod: -10 });
  // PhysicalDefenseTest resets the selection but retains the serialized cost.
  f.restored.data = { ...structuredClone(f.data), activeDefense: '' };
  f.restored.initiative = 5;
  f.flags.fullDefenseInitiativeApplied = {
    status: 'applied', vehicleUuid: f.vehicle.uuid, initiativeActorUuid: f.pilot.uuid
  };
  return f;
}

test('Chat Edge preserves the multiple defense penalty on ordinary and Full Defense rerolls', async () => {
  for (const full of [false, true]) for (const action of [0, 1]) {
    const f = paidDefense();
    if (!full) {
      f.info.action = 'defense';
      Object.assign(f.data, { activeDefense: '', iniMod: 0 });
      delete f.flags.fullDefenseInitiativeApplied;
    }
    f.data.pool.changes.push({ name: 'SR5.ModifierTypes.DefenseMulti', value: -2 });
    f.restored.data = { ...structuredClone(f.data), activeDefense: '' };
    let penalty = -2, processed = 0;
    f.vehicle.calculateNextDefenseMultiModifier = async () => { penalty--; };
    // PhysicalDefenseTest processes the outcome and then counts the incoming attack.
    const defense = {
      actor: f.vehicle,
      async processResults() { processed++; await this.applyActorEffectsForDefense(); },
      async applyActorEffectsForDefense() { await this.actor.calculateNextDefenseMultiModifier(); }
    };
    await defense.processResults();
    assert.equal(penalty, -3);
    Object.assign(f.restored, defense);
    assert.equal(await f.run(action), true);
    assert.equal(processed, 2);
    assert.equal(penalty, -3);
    assert.equal(f.restored.card.pool.changes[0].value, -2);
    assert.equal(f.edge.uses, 2);
    await defense.processResults();
    assert.equal(penalty, -4);
  }
});

test('Paid Full Defense can use either Edge action with five initiative left and no second cost', async () => {
  for (const action of [0, 1]) {
    const f = paidDefense();
    const source = structuredClone(f.data);
    assert.equal(await f.run(action), true);
    assert.equal(f.restored.card.iniMod, 0);
    assert.equal(f.restored.card.activeDefense, '');
    assert.equal(f.edge.uses, 2);
    assert.deepEqual(f.data, source);
    assert.deepEqual(f.receipts, ['applying', 'applied']);
  }
});

test('Only a completed receipt for the original Full Defense, vehicle and driver can waive initiative', async () => {
  for (const change of [
    f => { delete f.flags.fullDefenseInitiativeApplied; },
    f => { f.flags.fullDefenseInitiativeApplied.status = 'applying'; },
    f => { f.flags.fullDefenseInitiativeApplied.vehicleUuid = 'Scene.S.Token.Other.Actor.V'; },
    f => { f.flags.fullDefenseInitiativeApplied.initiativeActorUuid = 'Actor.Other'; },
    f => { f.data.activeDefense = ''; },
    f => { f.data.type = 'RangedAttackTest'; }
  ]) {
    const f = paidDefense();
    change(f);
    assert.equal(await f.run(), false);
    assert.equal(f.restored.data.iniMod, -10);
    assert.equal(f.edge.uses, 3);
    assert.deepEqual(f.receipts, []);
  }
});

test('Only an accepted chat Push the Limit removes the limit from the new card and its follow-up', async () => {
  for (const [action, accepted] of [[1, true], [0, true], [1, false]]) {
    const f = setup();
    const limit = { base: 6, value: 8, total: 8, changes: [{ name: 'Control Rig', value: 2 }] };
    const original = structuredClone(limit);
    f.data.limit = f.restored.data.limit = limit;
    if (!accepted) f.restored.finishReroll = async () => false;
    assert.equal(await f.run(action), accepted);
    assert.deepEqual(f.data.limit, original);
    if (!accepted) {
      assert.deepEqual(f.restored.data.limit, original);
      assert.equal(f.edge.uses, 3);
      assert.deepEqual(f.receipts, []);
      continue;
    }
    const card = f.restored.card;
    assert.equal(card.pushTheLimit, false);
    assert.deepEqual(card.limit, action === 1 ? { base: 0, value: 0, total: 0, changes: [] } : original);
    const opposingHits = card.limit.value > 0 ? Math.min(10, card.limit.value) : 10;
    assert.equal(opposingHits, action === 1 ? 10 : 8);
    assert.equal(f.edge.uses, 2);
  }
});
