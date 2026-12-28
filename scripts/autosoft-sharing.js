(function initializeSR5RAAutosoftSharing(globalScope) {
  'use strict';

  function normalizeSharedAutosoftIds(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const normalized = [];
    for (const candidate of value) {
      const id = String(candidate ?? '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      normalized.push(id);
    }
    return normalized;
  }

  function toggleSharedAutosoftId(value, itemId, selected) {
    const ids = normalizeSharedAutosoftIds(value);
    const id = String(itemId ?? '').trim();
    if (!id) return ids;
    if (selected && !ids.includes(id)) ids.push(id);
    return selected ? ids : ids.filter(candidate => candidate !== id);
  }

  function isRecognizedAutosoftRecord(record = {}) {
    const category = String(record.category ?? '').toLowerCase();
    const type = String(record.type ?? '').toLowerCase();
    const name = String(record.name ?? '').toLowerCase();
    if (['autosoft', 'autosofts'].includes(category)) return ['equipment', 'program'].includes(type);
    if (type.includes('autosoft') || /\bautosoft\b/.test(name)) return true;
    // Untyped Chummer equipment can also include Stealth Tags and Targeting Scopes.
    return type === 'equipment'
      && /^(?:\[(?:model|weapon)\]\s*)?(?:maneuvering|clearsight|stealth|evasion|targeting|smartsoft)\s*(?:$|[:(–-])/.test(name.trim());
  }

  function normalizeSoftwareKind(value) {
    const kind = String(value ?? '').trim().toLowerCase();
    return ['cyberprogram', 'autosoft', 'agent'].includes(kind) ? kind : 'cyberprogram';
  }

  function parseSoftwareTarget(value) {
    const name = String(value ?? '').trim();
    const tagged = name.match(/^\[(Model|Weapon)\]/i);
    const label = name.replace(/^\[(Model|Weapon)\]\s*/i, '').replace(/\(Rating\s*:\s*[^)]*\)/i, '').trim();
    const match = label.match(/^(targeting|maneuvering|evasion|stealth|clearsight|smartsoft)\b(?:\s+autosoft)?\s*(.*)$/i);
    if (!match) return { targetType: '', target: '' };
    const suffix = match[2].replace(/^[:–-]\s*/, '').trim();
    const target = suffix.startsWith('(') && suffix.endsWith(')') ? suffix.slice(1, -1).trim() : suffix;
    const targetType = tagged ? (/weapon/i.test(tagged[1]) ? 'Weapon' : 'Model')
      : !target ? '' : /^targeting$/i.test(match[1]) ? 'Weapon' : 'Model';
    return { targetType, target };
  }

  function softwareTargetKey(value, model = false) {
    const text = String(value ?? '').trim().toLowerCase();
    // Chummer appends drone size to some imported names. Weapon suffixes remain significant.
    return (model ? text.replace(/\s*\((micro|mini|small|medium|large|huge)\)$/, '') : text)
      .replace(/[\s‐‑–-]+/g, '');
  }

  function applicableAutosoftRating(records, kind, model, weapon = '') {
    const targeting = kind === 'targeting';
    const requested = softwareTargetKey(targeting ? weapon : model, !targeting);
    const matches = new Map();
    for (const record of records) {
      const family = String(record.name ?? '').replace(/^\[(Model|Weapon)\]\s*/i, '').match(/^(\w+)\b/);
      if (family?.[1].toLowerCase() !== kind) continue;
      const { targetType, target } = parseSoftwareTarget(record.name);
      const key = softwareTargetKey(target, !targeting);
      if (targeting && (!key || targetType !== 'Weapon')) continue;
      if (!targeting && targetType && (targetType !== 'Model' || !key)) continue;
      if (key && requested && key !== requested) continue;
      if (!targeting && key && !requested) continue;
      matches.set(key, Math.max(matches.get(key) ?? 0, nonNegativeInteger(record.rating)));
    }
    // A generic Gunnery action has no weapon context. Never pick the highest rating across models.
    if (targeting && !requested && matches.size !== 1) return 0;
    return Math.max(0, ...matches.values());
  }

  function isAgentRatingLegal(agentRating, deviceRating) {
    const agent = nonNegativeInteger(agentRating);
    const device = nonNegativeInteger(deviceRating);
    return agent > 0 && agent <= device;
  }

  function dedupeSoftwareRecords(value) {
    if (!Array.isArray(value)) return [];
    const records = [];
    const seen = new Set();
    for (const source of value) {
      if (!source || typeof source !== 'object') continue;
      const id = String(source.id ?? '').trim();
      const uuid = String(source.uuid ?? '').trim();
      const identity = uuid || (id ? `id:${id}` : '');
      if (!identity || seen.has(identity)) continue;
      seen.add(identity);
      records.push({
        id,
        uuid: uuid || null,
        name: String(source.name ?? 'Unnamed software'),
        kind: normalizeSoftwareKind(source.kind),
        rating: nonNegativeInteger(source.rating),
        active: Boolean(source.active),
        valid: source.valid !== false,
        invalidReason: String(source.invalidReason ?? ''),
        virtualMachine: Boolean(source.virtualMachine),
        source: String(source.source ?? ''),
        targetType: String(source.targetType ?? ''),
        target: String(source.target ?? '')
      });
    }
    return records;
  }

  function deriveRccSoftwareState({
    actorId = null,
    rccId = null,
    deviceRating = 0,
    baseProgramCapacity = null,
    noiseReductionEligible = true,
    sharedAutosoftIds = [],
    software = []
  } = {}) {
    const rating = nonNegativeInteger(deviceRating);
    const baseCapacity = baseProgramCapacity === null || baseProgramCapacity === undefined
      ? rating
      : nonNegativeInteger(baseProgramCapacity);
    const requestedIds = normalizeSharedAutosoftIds(sharedAutosoftIds);
    const records = dedupeSoftwareRecords(software).map(record => {
      const requestedActive = record.kind === 'autosoft'
        ? requestedIds.includes(record.id)
        : record.active;
      return {
        ...record,
        requestedActive,
        active: requestedActive && record.valid
      };
    });
    const recordsById = new Map(records.map(record => [record.id, record]));
    const sharedAutosofts = records.filter(record => record.kind === 'autosoft' && record.active);
    const invalidSharedAutosoftIds = requestedIds.filter(id => {
      const record = recordsById.get(id);
      return !record || record.kind !== 'autosoft' || !record.valid;
    });
    const activeSoftware = records.filter(record => record.active);
    // Virtual Machine must fit in a native slot before it can supply extra slots.
    const virtualMachine = baseCapacity > 0
      ? activeSoftware.find(record => record.kind === 'cyberprogram' && record.virtualMachine)
      : null;
    const additionalSlotCapacity = virtualMachine ? 2 : 0;
    const additionalSlotsUsed = Math.min(
      additionalSlotCapacity,
      Math.max(0, activeSoftware.length - (virtualMachine ? 1 : 0))
    );
    const baseSlotsOccupied = Math.max(0, activeSoftware.length - additionalSlotsUsed);
    const capacity = baseCapacity + additionalSlotCapacity;

    return {
      apiVersion: 2,
      actorId: actorId || null,
      rccId: rccId || null,
      deviceRating: rating,
      baseProgramCapacity: baseCapacity,
      noiseReductionEligible: Boolean(noiseReductionEligible),
      configuredAutosoftIds: requestedIds,
      sharedAutosoftIds: sharedAutosofts.map(record => record.id),
      sharedAutosofts,
      availableAutosofts: records.filter(record => record.kind === 'autosoft'),
      invalidSharedAutosoftIds,
      sharing: sharedAutosofts.length,
      software: records,
      activeSoftware,
      availableSoftware: records.filter(record => !record.active),
      activeSoftwareCount: activeSoftware.length,
      baseSlotsOccupied,
      additionalSlots: {
        capacity: additionalSlotCapacity,
        used: additionalSlotsUsed,
        sourceId: virtualMachine?.id || null,
        sourceName: virtualMachine?.name || null
      },
      programCapacity: capacity,
      agentCount: activeSoftware.filter(record => record.kind === 'agent').length,
      cyberprogramCount: activeSoftware.filter(record => record.kind === 'cyberprogram').length,
      inactive: records.filter(record => record.valid && !record.active).length,
      unusable: records.filter(record => !record.valid).length,
      maxNoiseReduction: noiseReductionEligible ? Math.max(0, rating - baseSlotsOccupied) : 0,
      overCapacity: activeSoftware.length > capacity
    };
  }

  function deriveRccSharingState({
    actorId = null,
    rccId = null,
    deviceRating = 0,
    sharedAutosoftIds = [],
    autosofts = []
  } = {}) {
    return deriveRccSoftwareState({
      actorId,
      rccId,
      deviceRating,
      sharedAutosoftIds,
      software: Array.isArray(autosofts) ? autosofts.map(record => ({
        ...record,
        kind: 'autosoft',
        valid: record?.usable !== false
      })) : []
    });
  }

  function nonNegativeInteger(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
  }

  globalScope.SR5RAAutosoftSharing = Object.freeze({
    apiVersion: 2,
    normalizeSharedAutosoftIds,
    toggleSharedAutosoftId,
    isRecognizedAutosoftRecord,
    parseSoftwareTarget,
    applicableAutosoftRating,
    isAgentRatingLegal,
    dedupeSoftwareRecords,
    deriveRccSoftwareState,
    deriveRccSharingState
  });
})(globalThis);
