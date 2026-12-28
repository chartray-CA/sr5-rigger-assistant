import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../scripts/sr5-rigger-assistant.js', import.meta.url), 'utf8');
const field = value => ({ base: value, value, changes: [] });

function fixture() {
  const definitions = {}, settings = {}, sources = [], warnings = [];
  const driver = { name: 'Driver', type: 'character', id: 'd', uuid: 'Actor.d', items: [],
    system: { wounds: field(1), attributes: { logic: field(5), agility: field(4), intuition: field(5), reaction: field(4) },
      skills: { active: { gunnery: field(4), perception: field(3), sneaking: field(3), pilot_ground_craft: field(3) } } } };
  const vehicle = { name: 'Drone', type: 'vehicle', id: 'v', uuid: 'Actor.v', items: [], getVehicleDriver: () => driver,
    system: { controlMode: 'remote', vehicleType: 'ground', vehicle_stats: { pilot: field(4) },
      limits: { handling: field(5), sensor: field(6) }, track: { physical: field(3) } } };
  const game = {
    actors: new Map([[driver.id, driver]]), modules: new Map([['sr5-noise-manager', { active: true }]]),
    sr5NoiseManager: { calculateForActor(actor) { sources.push(actor); return { nativeModifier: -2 }; } },
    settings: {
      register(_, key, definition) { definitions[key] = definition; settings[key] = definition.default; },
      get: (_, key) => settings[key]
    },
    i18n: { localize: key => key }
  };
  const warn = message => { warnings.push(message); };
  const assistant = runInNewContext(source + '\nnew SR5RiggerAssistant()', {
    game, Hooks: { once(name, callback) { if (name === 'init') callback(); } },
    foundry: { utils: { getProperty: (obj, path) => path.split('.').reduce((value, key) => value?.[key], obj) } },
    canvas: {}, ui: { notifications: { warn } }, console: { warn }
  });
  // Observe both entry points without opening UI or creating chat messages.
  assistant.openRollDialog = data => data;
  assistant.executeRoll = (data, final) => ({ ...data, final });
  const roll = options => assistant.rollDroneAction({
    vehicleOverride: vehicle, initiativeMode: 'hot', controlRigOverride: 2,
    dataProcessingOverride: 4, accuracyOverride: 6, ...options
  });
  return { assistant, roll, driver, vehicle, game, definitions, settings, sources, warnings };
}

test('remote macro applies the native wound terms and driver Noise exactly once, keeping limit and checkboxes', async () => {
  const { assistant, roll, driver, vehicle, sources } = fixture();
  const { result } = await roll({ action: 'gunnery' });
  const native = field(0);
  assistant.addVehiclePoolWoundModifiers(native, vehicle, driver, { controlMode: 'remote' });
  const adjustments = assistant.rollDialogPoolAdjustments(result);
  assert.equal(result.pool, 7); // Gunnery 4 + Logic 5 + hot sim 2 - wounds 2 - Noise 2
  assert.equal(result.limit, 4);
  assert.equal(native.changes.length, 2);
  for (const { name, value } of native.changes) {
    assert.ok(adjustments.some(part => name.endsWith(part.label) && part.value === value && part.enabled));
  }
  assert.equal(assistant.sumAdjustmentValues(adjustments), result.pool);
  adjustments.find(part => part.label === 'Noise').enabled = false;
  assert.equal(assistant.sumAdjustmentValues(adjustments), 9);
  assert.deepEqual([...result.breakdown.slice(-3)], ['Driver Wounds -1', 'Vehicle Wounds -1', 'Noise -2']);
  assert.deepEqual(sources, [driver]);
});

test('all wireless actions use the driver, including the default action and rolls without a dialog', async () => {
  const { roll, driver, sources } = fixture();
  for (const controlMode of ['remote', 'rigger']) {
    for (const action of [undefined, 'pilot', 'infiltration', 'gunnery']) {
      const { final, result } = await roll({ action, controlMode, skipRollDialog: true });
      assert.equal(final.pool, result.pool);
      assert.equal(final.limit, result.limit);
      assert.equal(result.parts.filter(part => part.name === 'Noise' && part.value === -2).length, 1);
    }
  }
  assert.deepEqual(sources, Array(8).fill(driver));
});

test('Pilot tests keep driver wounds and leave vehicle damage to Handling in both paths', async () => {
  const { assistant, roll, vehicle, driver } = fixture();
  const { result } = await roll({ action: 'pilot' });
  const native = field(0);
  assistant.addVehiclePoolWoundModifiers(native, vehicle, driver, { actionKey: 'pilot', controlMode: 'remote' });
  assert.equal(native.changes.length, 1);
  assert.match(native.changes[0].name, /Driver Wounds/);
  assert.equal(result.pool, 7); // Pilot 3 + Intuition 5 + hot sim 2 - driver wound 1 - Noise 2
  assert.ok(!result.parts.some(part => part.name === 'Vehicle Wounds'));
});

test('manual and autonomous actions and both types of defense exclude Noise', async () => {
  const { roll, sources } = fixture();
  const manual = await roll({ action: 'gunnery', controlMode: 'manual' });
  assert.equal(manual.result.pool, 6);
  const drone = await roll({ action: 'gunnery', controlMode: 'autopilot', autosoftOverride: 2 });
  assert.equal(drone.result.pool, 5);
  assert.equal(drone.options.targetingRating, 2);
  assert.ok(!drone.result.parts.some(part => part.name === 'Driver Wounds'));
  for (const controlMode of ['remote', 'rigger']) {
    for (const action of ['defense', 'fullDefense']) {
      const { result } = await roll({ action, controlMode, initiativeMode: 'cold' });
      assert.equal(result.pool, action === 'defense' ? 7 : 12);
    }
  }
  assert.deepEqual(sources, []);
});

test('wound and native interception settings are independent of the optional Noise integration', async () => {
  const { roll, settings } = fixture();
  settings.applyWoundModifiers = false;
  settings.interceptNativeDroneActions = false;
  const { result } = await roll({ action: 'gunnery' });
  assert.equal(result.pool, 9);
  assert.ok(!result.parts.some(part => part.name.endsWith('Wounds')));
});

test('no linked driver falls back to vehicle Noise and excessive penalties stop a direct roll', async () => {
  const { roll, sources, vehicle, warnings } = fixture();
  vehicle.getVehicleDriver = () => null;
  assert.equal(await roll({ skipRollDialog: true }), undefined);
  assert.deepEqual(sources, [vehicle]);
  assert.match(warnings[0], /Invalid pool/);
});

test('absent, disabled or incompatible Noise Manager keeps valid wound adjustments', async () => {
  const { roll, game, sources, warnings } = fixture();
  const pool = async () => (await roll({ action: 'gunnery' })).result.pool;
  game.modules.get('sr5-noise-manager').active = false;
  assert.equal(await pool(), 9);
  assert.deepEqual(sources, []);
  game.modules.get('sr5-noise-manager').active = true;
  delete game.sr5NoiseManager;
  assert.equal(await pool(), 9);
  for (const nativeModifier of [0, 3, NaN, '-2', -1.5]) {
    game.sr5NoiseManager = { calculateForActor: () => ({ nativeModifier }) };
    assert.equal(await pool(), 9);
  }
  game.sr5NoiseManager.calculateForActor = () => { throw new Error('unavailable'); };
  assert.equal(await pool(), 9);
  assert.match(warnings[0], /calculate Noise/);
});

test('legacy click settings remain registered and hidden, while diagnostics point to a callable export', () => {
  const { definitions, assistant } = fixture();
  for (const key of ['fallbackToNativeWhenUnsupported', 'showInterceptionMetadata']) {
    assert.equal(definitions[key].config, false);
    assert.equal(definitions[key].default, true);
  }
  assert.equal(definitions.interceptNativeDroneActions.config, true);
  assert.match(definitions.diagnosticTrace.hint, /game\.sr5RiggerAssistant\.exportDiagnosticTraceFile\(\)/);
  assert.equal(typeof assistant.exportDiagnosticTraceFile, 'function');
});
