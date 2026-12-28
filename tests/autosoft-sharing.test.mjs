import test from 'node:test';
import assert from 'node:assert/strict';

await import('../scripts/autosoft-sharing.js');

const {
  dedupeSoftwareRecords,
  deriveRccSoftwareState,
  deriveRccSharingState,
  isAgentRatingLegal,
  isRecognizedAutosoftRecord,
  normalizeSharedAutosoftIds,
  parseSoftwareTarget,
  toggleSharedAutosoftId
} = globalThis.SR5RAAutosoftSharing;

test('recognizes SR5 equipment autosofts without confusing ordinary programs', () => {
  assert.equal(isRecognizedAutosoftRecord({ type: 'equipment', category: 'autosofts', name: 'Clearsight' }), true);
  assert.equal(isRecognizedAutosoftRecord({ type: 'equipment', name: 'Maneuvering: Roto-drone' }), true);
  assert.equal(isRecognizedAutosoftRecord({ type: 'program', category: 'hacking_program', name: 'Stealth' }), false);
  assert.equal(isRecognizedAutosoftRecord({ type: 'equipment', name: 'Stealth Tags' }), false);
  assert.equal(isRecognizedAutosoftRecord({ type: 'equipment', name: 'Targeting Scope' }), false);
  assert.equal(isRecognizedAutosoftRecord({ type: 'program', category: 'common_program', name: 'Signal Scrub' }), false);
});

test('normalizes RCC selections by stable Item ID', () => {
  assert.deepEqual(normalizeSharedAutosoftIds(['a', 'a', '', null, 'b']), ['a', 'b']);
  assert.deepEqual(toggleSharedAutosoftId(['a'], 'b', true), ['a', 'b']);
  assert.deepEqual(toggleSharedAutosoftId(['a', 'b'], 'a', false), ['b']);
});

test('derives Sharing from usable selected autosofts only', () => {
  const state = deriveRccSharingState({
    actorId: 'actor-1',
    rccId: 'rcc-1',
    deviceRating: 6,
    sharedAutosoftIds: ['clear', 'stealth', 'missing'],
    autosofts: [
      { id: 'clear', name: 'Clearsight', rating: 6, usable: true },
      { id: 'stealth', name: 'Stealth', rating: 5, usable: false },
      { id: 'target', name: 'Targeting', rating: 4, usable: true }
    ]
  });

  assert.equal(state.sharing, 1);
  assert.equal(state.maxNoiseReduction, 5);
  assert.deepEqual(state.sharedAutosoftIds, ['clear']);
  assert.deepEqual(state.invalidSharedAutosoftIds, ['stealth', 'missing']);
  assert.equal(state.inactive, 1);
  assert.equal(state.unusable, 1);
});

test('reports over-capacity state without silently truncating the selection', () => {
  const state = deriveRccSharingState({
    deviceRating: 1,
    sharedAutosoftIds: ['a', 'b'],
    autosofts: [
      { id: 'a', name: 'A', usable: true },
      { id: 'b', name: 'B', usable: true }
    ]
  });

  assert.equal(state.sharing, 2);
  assert.equal(state.maxNoiseReduction, 0);
  assert.equal(state.overCapacity, true);
});

test('duplicate names remain distinct because IDs are authoritative', () => {
  const state = deriveRccSharingState({
    deviceRating: 4,
    sharedAutosoftIds: ['target-a', 'target-b'],
    autosofts: [
      { id: 'target-a', name: 'Targeting', rating: 3, usable: true },
      { id: 'target-b', name: 'Targeting', rating: 6, usable: true }
    ]
  });

  assert.equal(state.sharing, 2);
  assert.deepEqual(state.sharedAutosoftIds, ['target-a', 'target-b']);
});

test('deduplicates displayed software by UUID while preserving distinct original Items', () => {
  const records = dedupeSoftwareRecords([
    { id: 'same', uuid: 'Actor.a.Item.same', name: 'Clearsight', kind: 'autosoft' },
    { id: 'same', uuid: 'Actor.a.Item.same', name: 'Clearsight reference', kind: 'autosoft' },
    { id: 'other', uuid: 'Actor.a.Item.other', name: 'Clearsight', kind: 'autosoft' }
  ]);

  assert.deepEqual(records.map(record => record.id), ['same', 'other']);
});

test('extracts model and weapon metadata from imported autosoft names', () => {
  assert.deepEqual(
    parseSoftwareTarget('[Model] Evasion Autosoft (Rating: 6) (MCT-Nissan Roto-drone (Medium))'),
    { targetType: 'Model', target: 'MCT-Nissan Roto-drone (Medium)' }
  );
  assert.deepEqual(
    parseSoftwareTarget('[Weapon] Targeting Autosoft (Rating: 6) (Ares Alpha Grenade Launcher)'),
    { targetType: 'Weapon', target: 'Ares Alpha Grenade Launcher' }
  );
  assert.deepEqual(parseSoftwareTarget('Clearsight Autosoft'), { targetType: '', target: '' });
});

test('accepts only positive Agent Ratings up to the active RCC Device Rating', () => {
  assert.equal(isAgentRatingLegal(4, 6), true);
  assert.equal(isAgentRatingLegal(6, 6), true);
  assert.equal(isAgentRatingLegal(7, 6), false);
  assert.equal(isAgentRatingLegal(0, 6), false);
});

test('counts cyberprograms, shared autosofts, and legal agents in occupied RCC slots', () => {
  const state = deriveRccSoftwareState({
    deviceRating: 6,
    sharedAutosoftIds: ['clear'],
    software: [
      { id: 'signal', uuid: 'Item.signal', name: 'Signal Scrub', kind: 'cyberprogram', active: true },
      { id: 'clear', uuid: 'Item.clear', name: 'Clearsight', kind: 'autosoft' },
      { id: 'agent', uuid: 'Item.agent', name: 'Agent 4', kind: 'agent', active: true, valid: true },
      { id: 'illegal', uuid: 'Item.illegal', name: 'Agent 7', kind: 'agent', active: true, valid: false }
    ]
  });

  assert.equal(state.apiVersion, 2);
  assert.equal(state.activeSoftwareCount, 3);
  assert.equal(state.baseSlotsOccupied, 3);
  assert.equal(state.sharing, 1);
  assert.equal(state.agentCount, 1);
  assert.equal(state.maxNoiseReduction, 3);
  assert.equal(state.unusable, 1);
});

test('keeps Virtual Machine slots separate from base RCC slots and Noise Reduction', () => {
  const state = deriveRccSoftwareState({
    deviceRating: 5,
    software: [
      { id: 'vm', uuid: 'Item.vm', name: 'Virtual Machine', kind: 'cyberprogram', active: true, virtualMachine: true },
      { id: 'a', uuid: 'Item.a', name: 'Armor', kind: 'cyberprogram', active: true },
      { id: 'b', uuid: 'Item.b', name: 'Shell', kind: 'cyberprogram', active: true }
    ]
  });

  assert.equal(state.activeSoftwareCount, 3);
  assert.deepEqual(state.additionalSlots, {
    capacity: 2,
    used: 2,
    sourceId: 'vm',
    sourceName: 'Virtual Machine'
  });
  assert.equal(state.baseSlotsOccupied, 1);
  assert.equal(state.maxNoiseReduction, 4);
  assert.equal(state.programCapacity, 7);
});

test('does not turn unused additional slots into Noise Reduction', () => {
  const state = deriveRccSoftwareState({
    deviceRating: 5,
    software: [
      { id: 'vm', uuid: 'Item.vm', name: 'Virtual Machine', kind: 'cyberprogram', active: true, virtualMachine: true }
    ]
  });

  assert.equal(state.additionalSlots.capacity, 2);
  assert.equal(state.additionalSlots.used, 0);
  assert.equal(state.baseSlotsOccupied, 1);
  assert.equal(state.maxNoiseReduction, 4);
});

test('applies Virtual Machine capacity to a non-RCC Matrix device', () => {
  const state = deriveRccSoftwareState({
    deviceRating: 0,
    baseProgramCapacity: 4,
    noiseReductionEligible: false,
    software: [
      { id: 'vm', uuid: 'Item.vm', name: 'Virtual Machine', kind: 'cyberprogram', active: true, virtualMachine: true },
      { id: 'a', uuid: 'Item.a', name: 'Armor', kind: 'cyberprogram', active: true },
      { id: 'b', uuid: 'Item.b', name: 'Shell', kind: 'cyberprogram', active: true }
    ]
  });

  assert.equal(state.baseProgramCapacity, 4);
  assert.equal(state.programCapacity, 6);
  assert.equal(state.baseSlotsOccupied, 1);
  assert.equal(state.additionalSlots.used, 2);
  assert.equal(state.maxNoiseReduction, 0);
});

test('keeps native program capacity unchanged without Virtual Machine', () => {
  const state = deriveRccSoftwareState({
    baseProgramCapacity: 3,
    noiseReductionEligible: false,
    software: [{ id: 'a', uuid: 'Item.a', name: 'Armor', kind: 'cyberprogram', active: true }]
  });

  assert.equal(state.programCapacity, 3);
  assert.equal(state.additionalSlots.capacity, 0);
  assert.equal(state.baseSlotsOccupied, 1);
  assert.equal(state.maxNoiseReduction, 0);
});

test('Virtual Machine cannot bootstrap a zero-capacity device or RCC', () => {
  const vm = { id: 'vm', kind: 'cyberprogram', virtualMachine: true, active: true };
  for (const config of [{ deviceRating: 0 }, { baseProgramCapacity: 0, noiseReductionEligible: false }]) {
    for (const software of [[vm], [vm, { id: 'shell', kind: 'cyberprogram', active: true }]]) {
      const state = deriveRccSoftwareState({ ...config, software });
      assert.equal(state.additionalSlots.capacity, 0);
      assert.equal(state.programCapacity, 0);
      assert.equal(state.baseSlotsOccupied, software.length);
      assert.equal(state.maxNoiseReduction, 0);
      assert.equal(state.overCapacity, true);
    }
  }
});

test('Virtual Machine keeps one base slot, does not stack, and preserves selections on shutdown', () => {
  const vm = { id: 'vm', kind: 'cyberprogram', virtualMachine: true, active: true };
  const autosofts = ['a', 'b'].map(id => ({ id, kind: 'autosoft' }));
  const state = (...programs) => deriveRccSoftwareState({
    deviceRating: 1, sharedAutosoftIds: ['a', 'b'], software: [...programs, ...autosofts]
  });
  const running = state(vm);
  assert.equal(running.baseSlotsOccupied, 1);
  assert.equal(running.additionalSlots.used, 2);
  assert.equal(running.maxNoiseReduction, 0);
  assert.equal(running.overCapacity, false);
  const duplicate = state(vm, { ...vm, id: 'vm2' });
  assert.equal(duplicate.additionalSlots.capacity, 2);
  assert.equal(duplicate.overCapacity, true);
  const stopped = state({ ...vm, active: false });
  assert.equal(stopped.overCapacity, true);
  assert.deepEqual(stopped.sharedAutosoftIds, ['a', 'b']);
});
