import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const id = 'sr5-rigger-assistant';
const script = readFileSync(new URL('../scripts/sr5-rigger-assistant.js', import.meta.url), 'utf8');

function fixture() {
  const gm = { id: 'gm', isGM: true, active: true };
  const player = { id: 'player', isGM: false, active: true };
  const driver = {
    id: 'driver', uuid: 'Actor.driver', name: 'Driver', type: 'character', isOwner: true,
    system: { matrix: { firewall: { value: 5 } }, attributes: { willpower: { value: 3 } } }
  };
  const drone = {
    id: 'drone', uuid: 'Actor.drone', type: 'vehicle', name: 'Drone',
    system: { controlMode: 'autopilot' }, getVehicleDriver: () => driver
  };
  for (const actor of [drone, driver]) actor.testUserPermission = user => user === player;
  const tokens = ['A', 'B'].map(tokenId => ({
    id: tokenId, actor: { ...drone, uuid: `Scene.S.Token.${tokenId}.Actor.drone` }
  }));
  const combatants = [...tokens, { id: 'C', actor: driver }].map(t => ({ ...t, tokenId: t.id, initiative: 25 }));
  const writes = [];
  const messages = [];
  const game = {
    user: gm, users: [gm, player], messages, actors: new Map([[driver.id, driver], [drone.id, drone]]),
    combat: { id: 'fight', combatants, setInitiative: (who, score) => writes.push([who, score]) },
    settings: { get: (_, key) => key === 'jumpedInBiofeedbackPrompt' }
  };
  const context = createContext({
    game, Hooks: { once() {} }, console: { warn() {} }, ui: { notifications: { warn() {}, info() {} } },
    canvas: { scene: { id: 'S', tokens: new Map(tokens.map(t => [t.id, t])) } },
    foundry: { utils: { getProperty: (source, key) => key.split('.').reduce((o, k) => o?.[k], source) } },
    ChatMessage: {
      getSpeaker: ({ actor }) => ({ actor: actor.id }), create: data => messages.push(data),
      applyMode(data, mode) { data.mode = mode; }
    },
    Roll: class { async evaluate() { this.total = 1; return this; } async render() { return 'roll'; } },
    document: { createElement: () => ({ set innerHTML(text) { this.textContent = text; } }) },
    fromUuid: async uuid => uuid === driver.uuid ? driver : null
  });
  const ra = runInContext(script + '\nnew SR5RiggerAssistant()', context);
  ra.renderJumpedInBiofeedbackPromptCard = async () => 'prompt';
  ra.renderBiofeedbackResistCard = async () => 'result';
  return { ra, game, gm, player, driver, drone, tokens, messages, writes };
}

function card(data = {}, props = {}) {
  const flags = { shadowrun5e: { TestData: { data } }, [id]: {} };
  return {
    id: 'card', isAuthor: true, speaker: { scene: 'S', token: 'B', actor: 'drone' }, flags,
    getFlag: (scope, key) => flags[scope]?.[key],
    setFlag: async (scope, key, value) => { flags[scope][key] = value; },
    ...props
  };
}

const full = { type: 'PhysicalDefenseTest', activeDefense: 'full_defense', iniMod: -10 };

test('three independent clients relay one charge and keep blind biofeedback addressed to the GM', async () => {
  // Each client has its own game, module instance, documents and deduplication sets.
  const gm = fixture(), owner = fixture(), observer = fixture();
  owner.game.user = owner.player;
  observer.game.user = { id: 'other', isGM: false, active: true };
  const clients = [owner, observer, gm];
  const ids = { vehicleUuid: owner.tokens[1].actor.uuid, controllerUuid: owner.driver.uuid,
    controlMode: 'rigger', initiativeMode: 'hot' };
  const data = { ...full, action: { sr5RiggerAssistant: ids } };
  const source = card(data, { author: owner.player });
  const packets = [];
  owner.game.socket = { emit: (channel, packet) => {
    assert.equal(channel, 'module.' + id);
    packets.push(structuredClone(packet));
  } };
  for (const client of clients) {
    if (client.ra.isAutomationAuthority(owner.player.id)) await client.ra.maybeMoveRiggerFullDefenseInitiative(source);
  }
  assert.equal(packets.length, 1);
  for (const client of clients) {
    const copy = card(data, { author: client.player });
    Object.assign(copy.flags[id], structuredClone(source.flags[id]));
    client.game.messages = new Map([[source.id, copy]]);
    await Promise.all([client.ra.handleSocketMessage(packets[0]), client.ra.handleSocketMessage(packets[0])]);
    assert.deepEqual(client.writes, client === gm ? [['C', 15]] : []);
    if (!client.ra.isAutomationAuthority(owner.player.id)) continue;
    const result = card({ type: 'PhysicalResistTest', following: data,
      modifiedDamage: { value: 5, type: { value: 'physical' } } },
      { id: 'resist', author: client.player, whisper: [gm.gm.id], blind: true });
    await client.ra.maybeCreateJumpedInBiofeedbackPrompt(result);
  }
  assert.deepEqual(clients.map(c => c.messages.length), [1, 0, 0]);
  assert.equal(owner.messages[0].blind, true);
  assert.deepEqual(owner.messages[0].whisper, [gm.gm.id]);
});

const button = () => ({
  dataset: { controllerUuid: 'Actor.driver', damageType: 'stun', damageValue: '3' },
  classList: { add() {} }, setAttribute() {}
});

test('Final defense selection beats stale initiative, labels and reconstructed defaults', async () => {
  const { ra, writes } = fixture();
  const cancelled = card({ ...full, activeDefense: '', activeDefenseLabel: 'Full Defense' });
  await ra.maybeMoveRiggerFullDefenseInitiative(cancelled);
  assert.equal(writes.length, 0);
  const rebuilt = { data: { activeDefense: '' } };
  assert.equal(ra.isFullDefenseInitiativeResult(rebuilt, card(full)), true);
  assert.equal(ra.isFullDefenseInitiativeResult(rebuilt, card({ iniMod: -10 })), true);
  assert.equal(ra.isFullDefenseInitiativeResult({ data: { activeDefense: '', iniMod: -10 } }, { content: '' }), true);
  assert.equal(ra.isFullDefenseInitiativeResult({ data: { activeDefense: 'dodge', iniMod: -5 } }), false);
});

test('Resolve exact scene token and reject a missing token or ambiguous linked actor', async () => {
  const { ra, game, driver, tokens, writes } = fixture();
  assert.equal(ra.actorFromChatMessage(card()), tokens[1].actor);
  assert.equal(ra.actorFromChatMessage(card({}, { speaker: { scene: 'other', token: 'B', actor: 'drone' } })), null);
  await ra.maybeMoveRiggerFullDefenseInitiative(card(full));
  assert.deepEqual(writes, [['B', 15]]);
  game.combat.combatants.push({ actor: driver, tokenId: 'D' });
  assert.equal(ra.findCombatantForActor(driver), null);
  assert.equal(ra.findCombatantForActor(driver, 'D').tokenId, 'D');
});

test('The primary GM applies a player request once using the recorded controller', async () => {
  const { ra, game, driver, tokens, gm, player, writes } = fixture();
  const info = { vehicleUuid: tokens[1].actor.uuid, controllerUuid: driver.uuid, controlMode: 'rigger' };
  tokens[1].actor.getVehicleDriver = () => null;
  const msg = card({ ...full, action: { sr5RiggerAssistant: info } }, { author: player });
  let payload;
  game.user = player;
  game.socket = { emit: (_, value) => { payload = value; } };
  await ra.maybeMoveRiggerFullDefenseInitiative(msg);
  assert.equal(payload.messageId, msg.id);
  assert.equal(writes.length, 0);
  game.user = gm;
  const relay = () => ra.maybeMoveRiggerFullDefenseInitiative(msg, { fromGMRequest: true });
  driver.testUserPermission = () => false;
  await relay();
  assert.equal(writes.length, 0);
  driver.testUserPermission = user => user === player;
  await Promise.all([relay(), relay()]);
  assert.deepEqual(writes, [['C', 15]]);
});

test('A failed receipt is never permission to repeat the initiative change', async () => {
  const { ra, writes } = fixture();
  const msg = card(full);
  rejectReceipts(msg);
  await ra.maybeMoveRiggerFullDefenseInitiative(msg);
  ra._initiativeAdjustedMessages.clear();
  await ra.maybeMoveRiggerFullDefenseInitiative(msg);
  assert.equal(msg.getFlag(id, 'fullDefenseInitiativeApplied').status, 'applying');
  assert.deepEqual(writes, [['B', 15]]);
});

test('No initiative can be taken from a substitute driver or a combatant lacking initiative', async () => {
  const { ra, game, writes } = fixture();
  for (const controllerUuid of ['Actor.missing', null]) {
    const info = { controlMode: 'remote', controllerUuid };
    await ra.maybeMoveRiggerFullDefenseInitiative(card({ ...full, action: { sr5RiggerAssistant: info } }));
  }
  for (const initiative of [null, 9]) {
    game.combat.combatants[1].initiative = initiative;
    await ra.maybeMoveRiggerFullDefenseInitiative(card(full));
  }
  assert.equal(writes.length, 0);
});

function rejectReceipts(msg) {
  const save = msg.setFlag;
  msg.setFlag = async (scope, key, value) => {
    if (value.status === 'applied') throw new Error('Simulated receipt failure');
    await save(scope, key, value);
  };
}

test('Vehicle resistance ignores modification slots and preserves adjusted Armor', () => {
  const { ra, drone } = fixture();
  drone.system = {
    controlMode: 'rigger', modificationCategories: { body: 0 },
    attributes: { body: { base: 3, value: 4 } }, armor: { rating: { value: 5 } }
  };
  class PhysicalResistTest {
    constructor(armor) {
      this.actor = drone;
      this.data = {
        action: { attribute: 'willpower', armor: true },
        pool: { base: 0, value: 3 + armor, changes: [
          { name: 'SR5.AttrWillpower', value: 3, type: 'add' },
          { name: 'SR5.Armor.label', value: armor, type: 'add' }
        ] }
      };
    }
  }

  for (const slots of [0, 1, 3]) {
    drone.system.modificationCategories.body = slots;
    for (const armor of [0, 2]) {
      const resist = new PhysicalResistTest(armor);
      for (let pass = 1; pass <= 2; pass++) {
        const label = `slots=${slots}, armor=${armor}, pass=${pass}`;
        assert.equal(ra.patchVehiclePhysicalResistTest(resist), true, label);
        const { action, pool } = resist.data;
        assert.equal(action.attribute, 'body', label);
        assert.equal(pool.value, 4 + armor, label);
        assert.deepEqual(Array.from(pool.changes, term => [term.name, term.value]).sort(),
          [['Body', 4], ['SR5.Armor.label', armor]], label);
      }
    }
  }

  delete drone.system.attributes.body;
  drone.system.modificationCategories.body = 3;
  const missing = new PhysicalResistTest(2);
  const before = structuredClone(missing.data);
  assert.equal(ra.patchVehiclePhysicalResistTest(missing), false);
  assert.deepEqual(missing.data, before);
});

test('Serialized final damage, original driver and original hot-sim override changed state and text', async () => {
  const { ra, driver, tokens, messages } = fixture();
  const data = {
    type: 'PhysicalResistTest', modifiedDamage: { value: 5, type: { value: 'physical' } },
    following: { action: { sr5RiggerAssistant: {
      vehicleUuid: tokens[1].actor.uuid, controllerUuid: driver.uuid, controlMode: 'rigger', initiativeMode: 'hot'
    } } }
  };
  tokens[1].actor.getVehicleDriver = () => null;
  const source = card(data, { content: 'Dégâts : 9P → 1P', blind: true, whisper: ['gm'] });
  await ra.maybeCreateJumpedInBiofeedbackPrompt(source);
  await ra.maybeCreateJumpedInBiofeedbackPrompt(source);
  assert.equal(messages.length, 1);
  const prompt = messages[0];
  assert.equal(prompt.flags[id].controllerUuid, driver.uuid);
  assert.equal(prompt.flags[id].dv, 3);
  assert.equal(prompt.flags[id].damageType, 'P');
  assert.equal(prompt.blind, true);
  assert.deepEqual(prompt.whisper, ['gm']);
  data.modifiedDamage.value = 0;
  await ra.maybeCreateJumpedInBiofeedbackPrompt({ ...source, id: 'zero' });
  data.modifiedDamage = { value: 4, type: { value: 'stun' } };
  await ra.maybeCreateJumpedInBiofeedbackPrompt({ ...source, id: 'stun' });
  assert.equal(messages.length, 1);
  assert.equal(ra.extractFinalDamageFromChatContent('Dégâts : 9P → 1P').value, 1);
  assert.equal(ra.extractFinalDamageFromChatContent('Damage: 8P -> 2P').value, 2);
});

test('Blind, whispered and self result cards keep the exact audience for rolls and bought hits', async () => {
  for (const buyHits of [true, false]) {
    for (const source of [{ blind: true, whisper: ['gm'] }, { blind: false, whisper: ['player', 'gm'] }, { blind: false, whisper: ['gm'] }]) {
      const { ra, driver, messages } = fixture();
      const args = { controller: driver, audience: ra.biofeedbackAudience(source), promptId: 'prompt',
        dv: 3, pool: 4, buyHits, damageType: 'S', rollMode: 'public' };
      await Promise.all([ra.executeBiofeedbackResist(args), ra.executeBiofeedbackResist(args)]);
      await ra.executeBiofeedbackResist(args);
      assert.equal(messages.length, 1);
      assert.deepEqual(messages[0].whisper, source.whisper);
      assert.equal(messages[0].blind, source.blind);
      assert.equal(messages[0].flags[id].biofeedbackResult.value, 2);
    }
  }
});

test('Delegate damage to SR5 once despite concurrent clicks and failed receipts', async () => {
  const { ra, driver } = fixture();
  const msg = card();
  rejectReceipts(msg);
  const damage = [];
  driver.addDamage = async d => damage.push([d.type.value, d.value]);
  await Promise.all([ra.applyBiofeedbackDamageFromButton(button(), msg), ra.applyBiofeedbackDamageFromButton(button(), msg)]);
  await ra.applyBiofeedbackDamageFromButton(button(), msg);
  assert.deepEqual(damage, [['stun', 3]]);
  driver.isGrunt = () => true;
  await ra.applyBiofeedbackDamageFromButton(button(), card({}, { id: 'grunt' }));
  assert.deepEqual(damage.at(-1), ['physical', 3]);
});

test('A failed application lock allows retry and a stored result takes priority over stale button data', async () => {
  const { ra, driver } = fixture();
  const msg = card();
  msg.flags[id].biofeedbackResult = { controllerUuid: driver.uuid, value: 2, type: 'physical' };
  const saved = msg.setFlag;
  msg.setFlag = () => { throw new Error('No lock'); };
  const damage = [];
  driver.addDamage = async d => damage.push([d.type.value, d.value]);
  const target = button();
  await ra.applyBiofeedbackDamageFromButton(target, msg);
  assert.deepEqual(damage, []);
  msg.setFlag = saved;
  await ra.applyBiofeedbackDamageFromButton(target, msg);
  assert.deepEqual(damage, [['physical', 2]]);
  assert.equal(msg.flags[id].biofeedbackDamageApplied.status, 'applied');
});

test('Legacy rigger without addDamage gets one capped update including overflow', async () => {
  const { ra, driver } = fixture();
  driver.system.track = { stun: { value: 9, max: 10 }, physical: { value: 9, max: 10, overflow: { value: 0, max: 3 } } };
  const writes = [];
  driver.update = delta => writes.push({ ...delta });
  await ra.applyBiofeedbackDamageFromButton(button());
  assert.deepEqual(writes, [{ 'system.track.stun.value': 10, 'system.track.physical.value': 10 }]);
  await ra.applyRiggerDamage(driver, 4, 'physical');
  assert.deepEqual(writes[1], { 'system.track.physical.value': 10, 'system.track.physical.overflow.value': 3 });
});
