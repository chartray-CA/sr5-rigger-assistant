/* SR5 Rigger Assistant v1.3.0
 * Companion module for SR5 FoundryVTT.
 * RAW-oriented drone/vehicle action rolls for Manual, Remote, Rigger/Jumped-in and Autopilot modes.
 *
 * Macro usage:
 *   game.sr5RiggerAssistant.openDialog();
 */

const MODULE_ID = 'sr5-rigger-assistant';
const SR5RA_LABEL = 'SR5-RA';
const SR5RA_OLD_LABEL = 'SR5 Rigger Assistant';
const RCC_SHARED_AUTOSOFT_FLAG = 'sharedAutosoftIds';

// SR5 0.37+ reads type. Keep the numeric mode for the supported 0.36 line.
const SR5RA_CHANGE_TYPES = ['custom', 'multiply', 'add', 'downgrade', 'upgrade', 'override'];
function sr5raChange(operation = 'add', priority = 20) {
  const mode = typeof operation === 'string' ? SR5RA_CHANGE_TYPES.indexOf(operation) : operation;
  return { mode, type: SR5RA_CHANGE_TYPES[mode], priority };
}

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'hotSimRiggingMode', {
    name: 'Hot-sim rigging interpretation',
    hint: 'RAW Specific: +2 for normal Matrix/Remote Control Device hot-sim actions, +1 for jumped-in rigging actions.',
    scope: 'world',
    config: true,
    type: String,
    choices: {
      rawSpecific: 'RAW Specific (+2 Matrix/Remote, +1 Jumped-In)',
      unifiedMatrix: 'Unified Matrix (+2 all hot-sim Matrix/Rigging)',
      conservativeVehicle: 'Conservative Vehicle (+1 all hot-sim vehicle/drone actions)'
    },
    default: 'rawSpecific'
  });

  game.settings.register(MODULE_ID, 'countAutosoftsOnlyWhenRunning', {
    name: 'Autosofts must be running',
    hint: 'If enabled, an autosoft only counts when a running/active flag can be detected. If no running field exists, the autosoft still counts.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'warnMissingRemoteDataProcessing', {
    name: 'Warn when Remote Data Processing is missing',
    hint: 'Warn when a remote action from the Rigger Assistant dialog or macro has no detected Data Processing or manual override.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });


  game.settings.register(MODULE_ID, 'allowAutopilotEvasiveDriving', {
    name: 'Allow Autopilot Evasive Driving bonus',
    hint: 'Default ON. When enabled, autonomous drones using Evasive Driving add Pilot a second time as an interpretation of the vehicle Full Defense Intuition bonus. When disabled, Autopilot Evasive Driving uses only Pilot + Evasion Autosoft [Handling].',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'interceptNativeDroneActions', {
    name: 'Intercept native SR5 drone actions',
    hint: 'Adjust supported actions and mounted attacks in native SR5 dialogs, including the Targeting check for autonomous fire. Turning this off leaves separate defense, resistance, initiative and biofeedback hooks active.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'chatCalculationDetails', {
    name: 'Add calculation details to chat cards',
    hint: 'Add device data and manual adjustments to Rigger Assistant macro cards. The controller, mode, pool and limit remain in the summary.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'debugLogging', {
    name: 'Debug logging in console',
    hint: 'Writes detailed interception and roll context to the browser console.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: false
  });


  game.settings.register(MODULE_ID, 'diagnosticTrace', {
    name: 'Diagnostic trace SR5 roll pipeline',
    hint: 'Each client logs SR5 roll and dialog data locally, including actor and chat details. Export the last 1,000 events with game.sr5RiggerAssistant.exportDiagnosticTraceFile() in the console. Review the file before sharing.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: false
  });

  // Retain stored values for legacy click integrations. Native hooks keep the SR5 dialog and chat card.
  game.settings.register(MODULE_ID, 'showInterceptionMetadata', {
    name: 'Show native interception metadata',
    hint: 'Legacy click integrations can add an interception note to Rigger Assistant macro cards.',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'fallbackToNativeWhenUnsupported', {
    name: 'Fallback to native roll when unsupported',
    hint: 'Allow the original sheet click when a legacy integration cannot resolve the controller.',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true
  });


  game.settings.register(MODULE_ID, 'showRollDialog', {
    name: 'Show roll dialog before rolling',
    hint: 'Confirm Rigger Assistant macro rolls and adjust pool, limit, threshold, Buy Hits or Push the Limit. Native SR5 dialogs keep their own settings.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'smartsoftBonusMode', {
    name: 'Smartsoft bonus for autopilot smartgun attacks',
    hint: 'Ambiguous Rigger 5.0 interaction. Off disables Smartsoft dice, +1 or +2 adds a selectable pool modifier when an autonomous drone uses a smartgun with a usable Smartsoft.',
    scope: 'world',
    config: true,
    type: String,
    choices: {
      off: 'Off',
      plus1: '+1 dice',
      plus2: '+2 dice'
    },
    default: 'off'
  });

  game.settings.register(MODULE_ID, 'jumpedInBiofeedbackPrompt', {
    name: 'Prompt jumped-in biofeedback after vehicle damage',
    hint: 'When a jumped-in vehicle/drone takes Physical damage, add a chat button for the rigger to resist half the boxes as biofeedback. Cold-sim = Stun, hot-sim = Physical.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'applyWoundModifiers', {
    name: 'Apply SR5-RA wound modifiers',
    hint: 'Apply wound penalties to vehicle dice pools in native SR5 and Rigger Assistant macro rolls. Autopilot ignores driver wounds. Vehicle damage reduces Handling separately on Pilot tests, even when this setting is off.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });
});

// Foundry builds the persistent chat menu during initializeUI(), before ready.
// Register after system initialization and reuse this instance for later rolls.
let sr5raAssistant;
Hooks.once('setup', () => {
  sr5raAssistant = new SR5RiggerAssistant();
  sr5raAssistant.installChatRenderHooks();
  Hooks.on('getChatMessageContextOptions', (_app, options) => sr5raAssistant.patchChatEdgeOptions(options));
});

Hooks.once('ready', () => {
  game.sr5RiggerAssistant = sr5raAssistant ?? new SR5RiggerAssistant();
  game.sr5RiggerAssistant.installNativeInterception();
  console.log(`${MODULE_ID} | ready`, game.sr5RiggerAssistant);
});

class SR5RiggerAssistant {
  constructor() {
    this._nativeInterceptionInstalled = false;
    this._chatRenderHooksInstalled = false;
    this._socketListenerInstalled = false;
    this._pendingNativeActionItems = new Map();
    this._diagnosticTrace = [];
    this._biofeedbackPromptedMessages = new Set();
    this._initiativeAdjustedMessages = new Set();
    this._dialogSR5RAChangeStates = new Map();
    this._supportedNativeActions = new Map([
      ['drone pilot vehicle', 'pilot'],
      ['pilot vehicle', 'pilot'],
      ['drone perception', 'perception'],
      ['drone infiltration', 'infiltration'],
      ['drone gunnery', 'gunnery'],
      ['drone defense', 'defense'],
      ['physical defense', 'defense'],
      ['drone full defense', 'fullDefense'],
      ['full defense', 'fullDefense'],
      ['evasive driving', 'fullDefense']
    ]);
  }

  // Foundry renders existing messages before ready, including pending prompts.
  installChatRenderHooks() {
    if (this._chatRenderHooksInstalled) return;
    this._chatRenderHooksInstalled = true;
    for (const hook of ['renderChatMessage', 'renderChatMessageHTML']) {
      Hooks.on(hook, (app, html, data) => {
        this._trace(hook, () => ({ app: this.snapshotApp(app), html: this.snapshotHtml(html), data: this.safeSnapshot(data) }));
        this.bindBiofeedbackButtons(html, app);
        this.hideAppliedFullDefenseInitiativeButton(html, app);
      });
    }
  }

  installNativeInterception() {
    if (this._nativeInterceptionInstalled) return;
    this._nativeInterceptionInstalled = true;
    this.installChatRenderHooks();
    this.installSR5MessageActionSequencePatches();
    this.installSocketListener();

    // Sheet actions need priming. Weapon macros and chat actions skip the sheet,
    // but all three paths can cancel an unsupported shot in SR5Item.castAction.
    Hooks.on('SR5_PreActorItemRoll', (actor, item) => this._handlePreActorItemRoll(actor, item));
    Hooks.on('SR5_CastItemAction', item => this._handleCastItemAction(item));
    Hooks.on('sr5_beforePrepareTestDataWithAction', (action, document, againstData) => this._handleBeforePrepareTestDataWithAction(action, document, againstData));
    Hooks.on('sr5_afterPrepareTestDataWithAction', (data, action, document, againstData) => this._handleAfterPrepareTestDataWithAction(data, action, document, againstData));
    Hooks.on('sr5_testPrepareBaseValues', (test) => this._handleSR5TestPrepareBaseValues(test));
    Hooks.on('renderTestDialog', (app, html, data) => this._handleRenderTestDialogDiagnostic(app, html, data));
    Hooks.on('renderTestDialogHTML', (app, html, data) => this._handleRenderTestDialogDiagnostic(app, html, data));
    Hooks.on('renderApplication', (app, html, data) => this._handleRenderApplicationDiagnostic(app, html, data));
    Hooks.on('renderApplicationV2', (app, html, data) => this._handleRenderApplicationDiagnostic(app, html, data));
    Hooks.on('renderActorSheet', (app, html) => this._handleRenderRccAutosofts(app, html));
    Hooks.on('renderApplicationV2', (app, html) => this._handleRenderRccAutosofts(app, html));
    Hooks.on('renderSR5RABiofeedbackDialog', (app, html, data) => this._handleBiofeedbackDialogRenderDiagnostic(app, html, data));
    Hooks.on('renderSR5RABiofeedbackDialogHTML', (app, html, data) => this._handleBiofeedbackDialogRenderDiagnostic(app, html, data));
    Hooks.on('preUpdateActor', (actor, changes, options, userId) => this._handlePreUpdateActorRunningSilent(actor, changes, options, userId));
    Hooks.on('updateActor', (actor, changes, options, userId) => this._handleUpdateActorRunningSilent(actor, changes, options, userId));
    Hooks.on('updateItem', (item, changes, options, userId) => this._handleUpdateItemRunningSilent(item, changes, options, userId));
    Hooks.on('preCreateChatMessage', (document, data, options, userId) => this._trace('preCreateChatMessage', () => this.snapshotChatHook(document, data, options, userId)));
    Hooks.on('createChatMessage', (document, options, userId) => {
      this._trace('createChatMessage', () => this.snapshotChatHook(document, null, options, userId));
      if (!this.isAutomationAuthority(userId)) return;
      void this.maybeCreateJumpedInBiofeedbackPrompt(document);
      void this.maybeMoveRiggerFullDefenseInitiative(document);
    });
    Hooks.on('updateChatMessage', (document, changes, options, userId) => this._trace('updateChatMessage', () => this.snapshotChatHook(document, changes, options, userId)));

    console.log(`${MODULE_ID} | native interception installed using SR5_PreActorItemRoll + sr5_beforePrepareTestDataWithAction + sr5_testPrepareBaseValues + opposed defense diagnostics`);
  }

  getRccSharingState(actor) {
    const state = this.getMatrixSoftwareState(actor);
    return state.isRcc ? state : this.emptyRccSharingState(actor);
  }

  getMatrixSoftwareState(actor) {
    const helpers = globalThis.SR5RAAutosoftSharing;
    const device = this.getActiveProgramDevice(actor);
    if (!helpers?.deriveRccSoftwareState || !device) return this.emptyRccSharingState(actor);
    const rcc = this.getActiveRcc(actor);
    const sharedAutosoftIds = rcc?.getFlag?.(MODULE_ID, RCC_SHARED_AUTOSOFT_FLAG)
      ?? (rcc ? foundry.utils.getProperty(rcc, `flags.${MODULE_ID}.${RCC_SHARED_AUTOSOFT_FLAG}`) : null)
      ?? [];
    const deviceRating = rcc ? this.getItemRating(rcc) : 0;
    const baseProgramCapacity = rcc ? deviceRating : this.getNativeProgramCapacity(device);
    const state = helpers.deriveRccSoftwareState({
      actorId: actor?.id || null,
      rccId: rcc?.id || null,
      deviceRating,
      baseProgramCapacity,
      noiseReductionEligible: Boolean(rcc),
      sharedAutosoftIds,
      software: this.getMatrixSoftwareRecords(actor, device, Boolean(rcc))
    });
    return {
      ...state,
      deviceId: device.id || null,
      deviceName: device.name || 'Matrix device',
      isRcc: Boolean(rcc)
    };
  }

  emptyRccSharingState(actor) {
    return {
      apiVersion: 2,
      actorId: actor?.id || null,
      rccId: null,
      deviceRating: 0,
      baseProgramCapacity: 0,
      noiseReductionEligible: false,
      deviceId: null,
      deviceName: null,
      isRcc: false,
      configuredAutosoftIds: [],
      sharedAutosoftIds: [],
      sharedAutosofts: [],
      availableAutosofts: [],
      invalidSharedAutosoftIds: [],
      sharing: 0,
      software: [],
      activeSoftware: [],
      availableSoftware: [],
      activeSoftwareCount: 0,
      baseSlotsOccupied: 0,
      additionalSlots: { capacity: 0, used: 0, sourceId: null, sourceName: null },
      programCapacity: 0,
      agentCount: 0,
      cyberprogramCount: 0,
      inactive: 0,
      unusable: 0,
      maxNoiseReduction: 0,
      overCapacity: false
    };
  }

  getActiveRcc(actor) {
    const device = this.getActiveProgramDevice(actor);
    if (!device) return null;
    const type = String(device.type ?? '').toLowerCase();
    const category = String(foundry.utils.getProperty(device, 'system.category') ?? '').toLowerCase();
    return type === 'device' && category === 'rcc' ? device : null;
  }

  getActiveProgramDevice(actor) {
    return this.getActiveMatrixDevice(actor) ?? this.getActorMatrixDevice(actor);
  }

  getNativeProgramCapacity(device) {
    const value = Number(foundry.utils.getProperty(device, 'system.programs'));
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  }

  getSoftwareItems(actor) {
    const seen = new Set();
    return [...(actor?.items ?? [])]
      .filter(item => String(item?.type ?? '').toLowerCase() === 'program' || this.isRecognizedAutosoftItem(item))
      .filter(item => {
        const identity = String(item.uuid || item.id || '');
        if (!identity || seen.has(identity)) return false;
        seen.add(identity);
        return true;
      });
  }

  getSoftwareKind(item) {
    if (this.isRecognizedAutosoftItem(item)) return 'autosoft';
    return String(foundry.utils.getProperty(item, 'system.type') ?? '').toLowerCase() === 'agent'
      ? 'agent'
      : 'cyberprogram';
  }

  getRccSoftwareRecords(actor, rcc = this.getActiveRcc(actor)) {
    return this.getMatrixSoftwareRecords(actor, rcc, true);
  }

  getMatrixSoftwareRecords(actor, device = this.getActiveProgramDevice(actor), includeAutosofts = Boolean(this.getActiveRcc(actor))) {
    return this.getSoftwareItems(actor)
      .filter(item => includeAutosofts || !this.isRecognizedAutosoftItem(item))
      .map(item => {
      const kind = this.getSoftwareKind(item);
      const rating = this.getItemRating(item);
      const presentation = this.getSoftwarePresentation(item, actor);
      const rcc = includeAutosofts ? device : null;
      const agentLegal = kind !== 'agent' || !rcc || this.isAgentLegalOnRcc(item, rcc);
      return {
        id: item.id,
        uuid: item.uuid || `Actor.${actor?.id || 'unknown'}.Item.${item.id}`,
        name: item.name,
        kind,
        rating,
        active: kind === 'autosoft' ? false : this.isProgramUsable(item),
        valid: kind === 'autosoft' || agentLegal,
        invalidReason: kind === 'agent' && !agentLegal
          ? rcc
            ? `Agent Rating ${rating} exceeds the active RCC Device Rating ${this.getItemRating(rcc)}.`
            : 'Select an active RCC before running this agent.'
          : '',
        virtualMachine: kind === 'cyberprogram' && /^virtual machine$/i.test(String(item.name ?? '').trim()),
        ...presentation
      };
    });
  }

  isAgentLegalOnRcc(item, rcc) {
    if (!rcc) return false;
    return Boolean(globalThis.SR5RAAutosoftSharing?.isAgentRatingLegal?.(
      this.getItemRating(item),
      this.getItemRating(rcc)
    ));
  }

  getSoftwarePresentation(item, actor) {
    const sourceValue = foundry.utils.getProperty(item, 'system.description.source');
    const source = typeof sourceValue === 'string' && sourceValue.trim()
      ? sourceValue.trim()
      : String(item.parent?.name || actor?.name || '');
    const target = globalThis.SR5RAAutosoftSharing?.parseSoftwareTarget?.(item.name)
      ?? { targetType: '', target: '' };
    return {
      source,
      ...target
    };
  }

  getRecognizedAutosoftItems(actor) {
    return this.getSoftwareItems(actor)
      .filter(item => this.isRecognizedAutosoftItem(item))
      .sort((left, right) => String(left.name ?? '').localeCompare(String(right.name ?? '')));
  }

  isRecognizedAutosoftItem(item) {
    if (!item) return false;
    return Boolean(globalThis.SR5RAAutosoftSharing?.isRecognizedAutosoftRecord?.({
      category: foundry.utils.getProperty(item, 'system.category'),
      type: item.type,
      name: item.name
    }));
  }

  async setRccSharedAutosoft(actor, itemId, selected) {
    const rcc = this.getActiveRcc(actor);
    if (!rcc) return null;
    // Serialize read-modify-write on this client, including clicks from a second sheet.
    this._rccWrites ??= new WeakMap();
    const previous = this._rccWrites.get(rcc) ?? Promise.resolve();
    const write = previous.then(() => this.writeRccSelection(actor, rcc, itemId, selected));
    const tail = write.catch(() => {});
    this._rccWrites.set(rcc, tail);
    try {
      return await write;
    } finally {
      if (this._rccWrites.get(rcc) === tail) this._rccWrites.delete(rcc);
    }
  }

  async writeRccSelection(actor, rcc, itemId, selected) {
    if (this.getActiveRcc(actor) !== rcc) throw new Error('The active RCC changed. Select the autosoft again.');
    const helpers = globalThis.SR5RAAutosoftSharing;
    const item = actor?.items?.get?.(itemId);
    if (!helpers?.toggleSharedAutosoftId || !rcc || !item || !this.isRecognizedAutosoftItem(item)) return null;
    if (!actor.isOwner) throw new Error('You do not have permission to change this RCC configuration.');

    const before = this.getRccSharingState(actor);
    const nextIds = helpers.toggleSharedAutosoftId(before.configuredAutosoftIds, itemId, selected);
    const nextState = helpers.deriveRccSoftwareState({
      actorId: actor.id,
      rccId: rcc.id,
      deviceRating: this.getItemRating(rcc),
      sharedAutosoftIds: nextIds,
      software: this.getRccSoftwareRecords(actor, rcc)
    });
    if (selected && nextState.overCapacity) {
      throw new Error(`Active RCC software cannot exceed ${nextState.programCapacity} slots.`);
    }
    await rcc.setFlag(MODULE_ID, RCC_SHARED_AUTOSOFT_FLAG, nextIds);
    const state = this.getRccSharingState(actor);
    if (state.rccId === rcc.id) Hooks.callAll('sr5RiggerAssistantRccSharingChanged', { actor, rcc, state });
    return state;
  }

  _handleRenderRccAutosofts(app, html) {
    try {
      const actor = app?.actor ?? (app?.document?.documentName === 'Actor' ? app.document : null);
      if (!actor?.system?.matrix || !['character', 'vehicle'].includes(String(actor.type ?? ''))) return;
      if (!this.getActiveProgramDevice(actor)) return;
      const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element?.[0] ?? app?.element;
      if (!(root instanceof HTMLElement) || root.querySelector('.sr5-ra-software-summary')) return;

      const programSection = root.matches?.('section[data-tab="programs"]')
        ? root
        : root.querySelector('section[data-tab="programs"]');
      const target = programSection?.querySelector('#programs-scroll');
      if (!target) return;

      // SR5 hides this tab when there are no Items of type "program". Imported
      // autosofts are equipment, so the active RCC can still have software here.
      if (this.getActiveRcc(actor) && this.getRecognizedAutosoftItems(actor).length) {
        const link = root.querySelector('nav.sheet-tabs [data-group="matrixLeft"][data-tab="programs"]');
        link?.classList.remove('hidden');
        link?.closest('nav.sheet-tabs')?.classList.remove('hidden');
      }
      this.renderRccSoftwareList(target, actor, app);
    } catch (error) {
      console.error(`${MODULE_ID} | Failed to render RCC software in Programs`, error);
    }
  }

  renderRccSoftwareList(target, actor, app) {
    const rcc = this.getActiveRcc(actor);
    const device = this.getActiveProgramDevice(actor);
    const state = this.getMatrixSoftwareState(actor);
    const itemById = new Map(this.getSoftwareItems(actor).map(item => [item.id, item]));
    const nativeRows = new Map(
      [...target.querySelectorAll(':scope > .list-item-container')]
        .map(container => [container.querySelector('[data-item-id]')?.dataset?.itemId, container])
        .filter(([id]) => id)
    );
    const summary = document.createElement('div');
    summary.className = `sr5-ra-software-summary ${state.overCapacity ? 'sr5-ra-software-summary--warning' : ''}`;
    summary.innerHTML = rcc
      ? `<span><strong>${this.escapeHtml(rcc.name)}</strong> · Device Rating ${state.deviceRating}</span>
        <span>Active ${state.activeSoftwareCount}/${state.programCapacity} · Base ${state.baseSlotsOccupied}/${state.deviceRating} · RCC Noise Reduction ${state.maxNoiseReduction}${state.additionalSlots.capacity ? ` · Extra ${state.additionalSlots.used}/${state.additionalSlots.capacity} (${this.escapeHtml(state.additionalSlots.sourceName)})` : ''}</span>`
      : `<span><strong>${this.escapeHtml(device?.name || 'Programs')}</strong> · Programs</span>
        <span>Active ${state.activeSoftwareCount}/${state.programCapacity} · Base ${state.baseSlotsOccupied}/${state.baseProgramCapacity}${state.additionalSlots.capacity ? ` · Extra ${state.additionalSlots.used}/${state.additionalSlots.capacity} (${this.escapeHtml(state.additionalSlots.sourceName)})` : ''}</span>`;

    const activeGroup = this.buildSoftwareGroup('Active', state.activeSoftwareCount);
    const availableGroup = this.buildSoftwareGroup('Available', state.software.length - state.activeSoftwareCount);
    const activeBody = activeGroup.querySelector('.sr5-ra-software-group-body');
    const availableBody = availableGroup.querySelector('.sr5-ra-software-group-body');
    const records = [...state.software].sort((left, right) => left.name.localeCompare(right.name));

    for (const record of records) {
      const item = itemById.get(record.id);
      if (!item) continue;
      const row = record.kind === 'autosoft'
        ? this.buildAutosoftProgramRow(item, record, actor, rcc)
        : nativeRows.get(record.id);
      if (!row) continue;
      this.decorateSoftwareRow(row, record);
      (record.active ? activeBody : availableBody).append(row);
    }

    target.prepend(summary, activeGroup, availableGroup);
    const counter = target.parentElement?.querySelector(':scope > .list-item-header .list-item-icons > label');
    if (counter) {
      counter.textContent = `(${state.activeSoftwareCount}/${state.programCapacity})`;
      counter.title = rcc
        ? `Base RCC slots: ${state.baseSlotsOccupied}/${state.deviceRating}; maximum Noise Reduction: ${state.maxNoiseReduction}`
        : `Base program slots: ${state.baseSlotsOccupied}/${state.baseProgramCapacity}; Virtual Machine slots are counted separately.`;
    }
    this.bindRccSoftwareList(target, actor, app);
  }

  buildSoftwareGroup(label, count) {
    const group = document.createElement('section');
    group.className = 'sr5-ra-software-group';
    group.innerHTML = `<header><strong>${this.escapeHtml(label)}</strong><span>${count}</span></header><div class="sr5-ra-software-group-body"></div>`;
    return group;
  }

  buildAutosoftProgramRow(item, record, actor, rcc) {
    const canToggle = Boolean(actor.isOwner && rcc);
    const title = rcc
      ? record.active ? 'Stop running and sharing this autosoft' : 'Run and share this autosoft through the active RCC'
      : 'Select an active RCC to run this autosoft';
    const container = document.createElement('div');
    const expansionKey = `${actor.id}:${record.uuid}`;
    const expanded = this.expandedAutosoftUuids?.has(expansionKey);
    container.className = `list-item-container sr5-ra-autosoft-reference ${expanded ? 'expanded' : ''}`;
    container.dataset.expansionKey = expansionKey;
    container.innerHTML = `<div class="list-item ${actor.isOwner ? 'draggable' : ''}" data-item-id="${this.escapeHtml(item.id)}" data-uuid="${this.escapeHtml(item.uuid || '')}">
      <div class="list-item-start">
        <button type="button" data-open-software="${this.escapeHtml(item.id)}" class="list-item-image-container icon sr5-icon sr5-ra-software-image" title="Open original autosoft"><img src="${this.escapeHtml(item.img || 'icons/svg/item-bag.svg')}" alt=""></button>
        <a data-toggle-autosoft class="item-name-link sr5-ra-software-name">${this.escapeHtml(item.name)}</a>
      </div>
      <div class="list-item-icons skinny-icons">
        <a data-share-autosoft="${this.escapeHtml(item.id)}" title="${this.escapeHtml(title)}" ${canToggle ? '' : 'aria-disabled="true"'}>
          <i class="${record.active ? 'fas fa-circle-check' : 'far fa-circle'}"></i>
        </a>
      </div>
    </div>
    <div class="list-item-desc">
      <div class="list-item-properties"></div>
      <div class="description-body" data-autosoft-description ${expanded ? '' : 'aria-hidden="true"'}></div>
    </div>`;
    return container;
  }

  decorateSoftwareRow(container, record) {
    container.classList.add('sr5-ra-software-row');
    container.classList.toggle('sr5-ra-software-row--invalid', !record.valid);
    const row = container.querySelector('.list-item');
    const details = container.querySelector('.list-item-desc');
    const properties = details?.querySelector('.list-item-properties') ?? details;
    if (!row || !properties || properties.querySelector('.sr5-ra-software-meta')) return;
    row.dataset.softwareKind = record.kind;
    row.dataset.softwareUuid = record.uuid || '';
    const meta = document.createElement('small');
    meta.className = 'sr5-ra-software-meta';
    const parts = [
      record.kind === 'cyberprogram' ? 'Cyberprogram' : record.kind === 'autosoft' ? 'Autosoft' : 'Agent',
      `Rating ${record.rating || '—'}`,
      record.source ? `Source ${record.source}` : '',
      record.target ? `${record.targetType || 'Target'} ${record.target}` : '',
      !record.valid && record.invalidReason ? record.invalidReason : ''
    ].filter(Boolean);
    meta.textContent = parts.join(' · ');
    meta.title = meta.textContent;
    properties.prepend(meta);
  }

  getSoftwareDescription(item) {
    const value = foundry.utils.getProperty(item, 'system.description.value')
      ?? foundry.utils.getProperty(item, 'system.description')
      ?? '';
    return typeof value === 'string' ? value : '';
  }

  async expandAutosoftRow(container, item, actor) {
    this.expandedAutosoftUuids ??= new Set();
    const key = container.dataset.expansionKey || `${actor.id}:${item.uuid}`;
    const expanding = !container.classList.contains('expanded');
    container.classList.toggle('expanded', expanding);
    if (expanding) this.expandedAutosoftUuids.add(key);
    else this.expandedAutosoftUuids.delete(key);
    const body = container.querySelector('[data-autosoft-description]');
    if (!body) return;
    body.setAttribute('aria-hidden', String(!expanding));
    if (expanding) await this.enrichAutosoftDescription(body, item, actor);
  }

  async enrichAutosoftDescription(body, item, actor) {
    if (!body || body.dataset.enriched === 'true') return;
    const description = this.getSoftwareDescription(item);
    if (globalThis.TextEditor?.enrichHTML) {
      body.innerHTML = await TextEditor.enrichHTML(description, { async: true, secrets: Boolean(actor.isOwner), relativeTo: item });
    } else {
      body.textContent = description;
    }
    body.dataset.enriched = 'true';
  }

  bindRccSoftwareList(target, actor, app) {
    const rerender = async operation => {
      try {
        await operation();
        await app.render({ force: true });
      } catch (error) {
        ui.notifications?.warn(`SR5-RA: ${error.message || error}`);
        await app.render({ force: true });
      }
    };

    target.querySelectorAll('[data-open-software]').forEach(button => {
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        actor.items?.get?.(button.dataset.openSoftware)?.sheet?.render?.(true);
      });
    });
    target.querySelectorAll('[data-toggle-autosoft]').forEach(control => {
      control.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const container = control.closest('.sr5-ra-autosoft-reference');
        const item = actor.items?.get?.(container?.querySelector('[data-item-id]')?.dataset?.itemId);
        if (container && item) void this.expandAutosoftRow(container, item, actor);
      });
    });
    target.querySelectorAll('.sr5-ra-autosoft-reference.expanded').forEach(container => {
      const item = actor.items?.get?.(container.querySelector('[data-item-id]')?.dataset?.itemId);
      const body = container.querySelector('[data-autosoft-description]');
      if (item && body) void this.enrichAutosoftDescription(body, item, actor);
    });
    target.querySelectorAll('[data-share-autosoft]').forEach(control => {
      control.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (control.getAttribute('aria-disabled') === 'true') return;
        const active = control.querySelector('i')?.classList.contains('fa-circle-check');
        void rerender(() => this.setRccSharedAutosoft(actor, control.dataset.shareAutosoft, !active));
      });
    });
  }

  _handlePreUpdateActorRunningSilent(actor, changes, options, userId) {
    const matrixPath = 'system.matrix.running_silent';
    const visibilityPath = 'system.visibilityChecks.matrix.runningSilent';
    const matrixChanged = this.hasChangePath(changes, matrixPath);
    const visibilityChanged = this.hasChangePath(changes, visibilityPath);
    if (!matrixChanged && !visibilityChanged) return;

    const sourcePath = matrixChanged ? matrixPath : visibilityPath;
    const newState = this.coerceRunningSilentState(this.getChangePath(changes, sourcePath));
    this.setChangePath(changes, matrixPath, newState);
    this.setChangePath(changes, visibilityPath, newState);

    this._trace('runningSilent:preUpdateSync', () => ({
      actor: this.snapshotActor(actor),
      sourcePath,
      newState,
      userId
    }));
  }

  _handleUpdateActorRunningSilent(actor, changes, options, userId) {
    if (!this.hasRunningSilentChange(changes)) return;
    this._trace('runningSilent:updateRefreshVision', () => ({
      actor: this.snapshotActor(actor),
      changes: this.safeSnapshot(changes),
      userId
    }));
    this.refreshVisionAfterRunningSilentChange();
  }

  async _handleUpdateItemRunningSilent(item, changes, options, userId) {
    // Foundry broadcasts updateItem to every client. The initiating owner is
    // responsible for syncing the active persona, never a wireless accessory.
    if (!userId || userId !== game.user?.id || options?.sr5RAToggleRunningSilent) return;
    if (item?.type !== 'device' || !this.hasChangePath(changes, 'system.technology.wireless')) return;
    const actor = item?.parent;
    if (actor?.documentName !== 'Actor' || !actor.isOwner) return;
    const matrixDevice = this.getActorMatrixDevice(actor);
    if (!matrixDevice?.id || matrixDevice.id !== item.id) return;

    const newState = this.coerceRunningSilentState(this.getChangePath(changes, 'system.technology.wireless'));
    this._trace('runningSilent:itemWirelessSync', () => ({
      actor: this.snapshotActor(actor),
      item: this.snapshotItem(item),
      wireless: this.getChangePath(changes, 'system.technology.wireless'),
      newState,
      userId
    }));
    try {
      await this.syncActorRunningSilent(actor, newState);
    } catch (err) {
      console.warn(`${MODULE_ID} | failed to synchronize Running Silent`, err);
    }
  }

  hasRunningSilentChange(changes) {
    return this.hasChangePath(changes, 'system.matrix.running_silent')
      || this.hasChangePath(changes, 'system.visibilityChecks.matrix.runningSilent');
  }

  hasChangePath(changes, path) {
    if (!changes || typeof changes !== 'object') return false;
    if (Object.prototype.hasOwnProperty.call(changes, path)) return true;
    let current = changes;
    for (const part of path.split('.')) {
      if (!current || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, part)) return false;
      current = current[part];
    }
    return true;
  }

  getChangePath(changes, path) {
    if (!changes || typeof changes !== 'object') return undefined;
    if (Object.prototype.hasOwnProperty.call(changes, path)) return changes[path];
    return foundry.utils.getProperty(changes, path);
  }

  setChangePath(changes, path, value) {
    if (!changes || typeof changes !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(changes, path)) changes[path] = value;
    foundry.utils.setProperty(changes, path, value);
  }

  coerceRunningSilentState(value) {
    if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'value')) {
      return this.coerceRunningSilentState(value.value);
    }
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['silent', 'true', '1', 'yes', 'on'].includes(normalized)) return true;
      if (['online', 'offline', 'none', 'false', '0', 'no', 'off', ''].includes(normalized)) return false;
    }
    return value === true || value === 1;
  }

  getActorMatrixDevice(actor) {
    try {
      if (typeof actor?.getMatrixDevice === 'function') return actor.getMatrixDevice();
    } catch (err) {
      console.warn(`${MODULE_ID} | actor.getMatrixDevice failed`, err);
    }
    const deviceId = foundry.utils.getProperty(actor, 'system.matrix.device');
    return deviceId ? actor?.items?.get?.(deviceId) : null;
  }

  actorIsRunningSilent(actor) {
    const device = this.getActorMatrixDevice(actor);
    if (device) {
      if (typeof device.isRunningSilent === 'function') return Boolean(device.isRunningSilent());
      return this.coerceRunningSilentState(foundry.utils.getProperty(device, 'system.technology.wireless'));
    }
    if (typeof actor?.isRunningSilent === 'function') return Boolean(actor.isRunningSilent());
    return this.coerceRunningSilentState(foundry.utils.getProperty(actor, 'system.matrix.running_silent'));
  }

  async syncActorRunningSilent(actor, newState) {
    if (!actor?.isOwner) return;
    const source = actor._source?.system;
    if (source?.matrix?.running_silent === newState && source?.visibilityChecks?.matrix?.runningSilent === newState) return;
    await actor.update({
      'system.matrix.running_silent': newState,
      'system.visibilityChecks.matrix.runningSilent': newState
    });
    this.refreshVisionAfterRunningSilentChange();
  }

  refreshVisionAfterRunningSilentChange() {
    if (!canvas?.ready) return;
    try {
      canvas.perception?.update?.({ refreshVision: true });
      canvas.visibility?.refreshVisibility?.();
    } catch (err) {
      console.warn(`${MODULE_ID} | failed to refresh vision after Running Silent update`, err);
    }
  }

  async toggleSelectedRunningSilent() {
    const token = canvas?.tokens?.controlled?.[0];
    const actor = token?.actor;
    if (!actor) {
      ui.notifications.warn('SR5-RA: Select the token whose Running Silent mode you want to toggle.');
      return null;
    }

    if (!actor.isOwner || !actor.system?.matrix) {
      ui.notifications.warn('SR5-RA: Select a token you own with Matrix data.');
      return null;
    }

    const currentState = this.actorIsRunningSilent(actor);
    const newState = !currentState;
    const device = this.getActorMatrixDevice(actor);
    if (device) {
      // This macro awaits the synchronization below. Suppress the parallel
      // updateItem path so a single toggle writes the actor at most once.
      await device.update({ 'system.technology.wireless': newState ? 'silent' : 'online' }, { sr5RAToggleRunningSilent: true });
    }
    await this.syncActorRunningSilent(actor, newState);
    ui.notifications.info(`SR5-RA: ${actor.name} Running Silent ${newState ? 'enabled' : 'disabled'}.`);
    return newState;
  }

  async toggleSelectedAura() {
    const token = canvas?.tokens?.controlled?.[0];
    const actor = token?.actor;
    if (!actor) {
      ui.notifications.warn('SR5-RA: Select the token whose astral aura you want to toggle.');
      return null;
    }

    const astralVisibility = actor.system?.visibilityChecks?.astral;
    if (!astralVisibility) {
      ui.notifications.warn(`SR5-RA: ${actor.name} has no astral visibility data.`);
      return null;
    }

    const newState = !Boolean(astralVisibility.hasAura);
    await actor.update({ 'system.visibilityChecks.astral.hasAura': newState });
    this.refreshVisionAfterRunningSilentChange();

    const remainsAstrallyDetectable = !newState
      && (Boolean(astralVisibility.astralActive) || Boolean(astralVisibility.affectedBySpell));
    const warning = remainsAstrallyDetectable
      ? ' It remains astrally detectable because another astral state is active.'
      : '';
    ui.notifications.info(`SR5-RA: ${actor.name} astral aura ${newState ? 'enabled' : 'disabled'}.${warning}`);
    return newState;
  }

  installSR5MessageActionSequencePatches() {
    const tests = game.shadowrun5e?.tests;
    const defenseClass = tests?.PhysicalDefenseTest;
    const resistClass = tests?.PhysicalResistTest;

    if (!defenseClass || !resistClass) {
      console.warn(`${MODULE_ID} | SR5 message-action sequence patch unavailable`, {
        hasPhysicalDefenseTest: Boolean(defenseClass),
        hasPhysicalResistTest: Boolean(resistClass)
      });
      return;
    }

    const assistant = this;
    if (!defenseClass.__sr5RAOriginalExecuteMessageAction) {
      defenseClass.__sr5RAOriginalExecuteMessageAction = defenseClass.executeMessageAction;
      defenseClass.executeMessageAction = async function(againstData, messageId, options) {
        const managesVehicleTarget = assistant.isSR5RASequenceData(againstData)
          || await assistant.hasVehicleSequenceTarget(againstData);
        if (!managesVehicleTarget) {
          return defenseClass.__sr5RAOriginalExecuteMessageAction.call(this, againstData, messageId, options);
        }
        return assistant.executeSR5RAOpposedMessageAction(this, againstData, messageId, options);
      };
    }

    if (!resistClass.__sr5RAOriginalExecuteMessageAction) {
      resistClass.__sr5RAOriginalExecuteMessageAction = resistClass.executeMessageAction;
      resistClass.executeMessageAction = async function(againstData, messageId, options) {
        if (!assistant.isSR5RASequenceData(againstData)) {
          return resistClass.__sr5RAOriginalExecuteMessageAction.call(this, againstData, messageId, options);
        }
        return assistant.executeSR5RAResistMessageAction(this, againstData, messageId, options);
      };
    }

    this._trace('sequence:messageActionPatchesInstalled', {
      physicalDefenseTest: defenseClass.name,
      physicalResistTest: resistClass.name
    });
  }

  isSR5RASequenceData(data, depth = 0) {
    if (!data || depth > 5) return false;
    const marker = data.sr5RiggerAssistant ?? data.action?.sr5RiggerAssistant;
    if (marker?.patched || marker?.sequenceTargetUuids?.length) return true;
    return this.isSR5RASequenceData(data.against, depth + 1)
      || this.isSR5RASequenceData(data.following, depth + 1);
  }

  getSR5RASequenceTargetUuids(data, depth = 0) {
    if (!data || depth > 5) return [];
    const explicit = data.sr5RiggerAssistant?.sequenceTargetUuids
      ?? data.action?.sr5RiggerAssistant?.sequenceTargetUuids;
    if (Array.isArray(explicit) && explicit.length) return this.uniqueUuids(explicit);
    if (depth === 0 && Array.isArray(data.targetUuids) && data.targetUuids.length) {
      return this.uniqueUuids(data.targetUuids);
    }
    const againstTargets = this.getSR5RASequenceTargetUuids(data.against, depth + 1);
    if (againstTargets.length) return againstTargets;
    return this.getSR5RASequenceTargetUuids(data.following, depth + 1);
  }

  uniqueUuids(values) {
    return Array.from(new Set((values ?? []).filter(value => typeof value === 'string' && value.trim())));
  }

  async resolveSequenceDocuments(uuids) {
    const documents = [];
    const seen = new Set();
    for (const uuid of this.uniqueUuids(uuids)) {
      try {
        const resolved = typeof fromUuid === 'function' ? await fromUuid(uuid) : null;
        const document = resolved?.actor ?? resolved;
        if (!document) continue;
        const key = document.uuid ?? document.id ?? uuid;
        if (seen.has(key)) continue;
        seen.add(key);
        documents.push(document);
      } catch (err) {
        console.warn(`${MODULE_ID} | could not resolve stored sequence target`, { uuid, error: err?.message });
      }
    }
    return documents;
  }

  async hasVehicleSequenceTarget(data) {
    const targetUuids = this.getSR5RASequenceTargetUuids(data);
    if (!targetUuids.length) return false;
    const documents = await this.resolveSequenceDocuments(targetUuids);
    return documents.some(document => this.actorLooksVehicleOrDrone(document));
  }

  markSR5RASequenceData(data, targetUuids, sourceMessageId) {
    if (!data) return;
    const sequenceTargetUuids = this.uniqueUuids(targetUuids);
    data.targetUuids = [...sequenceTargetUuids];
    data.targetActorsUuid = [...sequenceTargetUuids];
    data.sr5RiggerAssistant = {
      ...(data.sr5RiggerAssistant ?? {}),
      sequenceTargetUuids,
      sequenceSourceMessageId: sourceMessageId ?? data.previousMessageId ?? null
    };
    data.action = data.action ?? {};
    data.action.sr5RiggerAssistant = {
      ...(data.action.sr5RiggerAssistant ?? {}),
      sequenceTargetUuids,
      sequenceSourceMessageId: sourceMessageId ?? data.previousMessageId ?? null
    };
  }

  async executeSR5RAOpposedMessageAction(testClass, againstData, messageId, options = {}) {
    const initialTargetUuids = this.getSR5RASequenceTargetUuids(againstData);
    const documents = await this.resolveSequenceDocuments(initialTargetUuids);
    this._trace('sequence:opposed:targetsResolved', {
      messageId,
      initialTargetUuids,
      resolved: documents.map(document => ({ uuid: document.uuid, name: document.name, type: document.type }))
    });

    if (!documents.length) {
      ui.notifications.warn('SR5-RA: The original roll target could not be found; the current target will not be substituted.');
      return;
    }

    for (const document of documents) {
      const data = await testClass._getOpposedActionTestData(againstData, document, messageId);
      if (!data) continue;
      const sequenceTargetUuids = this.uniqueUuids([document.uuid]);
      this.markSR5RASequenceData(data, sequenceTargetUuids, messageId);
      const test = new testClass(data, { source: document }, options);
      this._trace('sequence:opposed:dialogRequested', {
        messageId,
        targetUuids: sequenceTargetUuids,
        actor: this.snapshotActor(document)
      });
      await test.execute();
    }
  }

  async executeSR5RAResistMessageAction(testClass, againstData, messageId, options = {}) {
    const sequenceTargetUuids = this.getSR5RASequenceTargetUuids(againstData);
    const sourceUuids = this.uniqueUuids([againstData?.sourceUuid, ...sequenceTargetUuids]);
    let documents = await this.resolveSequenceDocuments(sourceUuids);
    documents = documents.filter(document => document?.isOwner !== false);

    this._trace('sequence:resist:targetsResolved', {
      messageId,
      sourceUuid: againstData?.sourceUuid ?? null,
      sequenceTargetUuids,
      resolved: documents.map(document => ({ uuid: document.uuid, name: document.name, type: document.type }))
    });

    if (!documents.length) {
      ui.notifications.warn('SR5-RA: The original damage target could not be found or you do not control it.');
      return;
    }

    // A defense/resist card represents one defender. Never let another selected
    // token become an additional damage recipient when reopening the dialog.
    const document = documents[0];
    const data = await testClass._getResistActionTestData(againstData, document, messageId);
    if (!data) return;
    const resolvedTargetUuids = this.uniqueUuids([document.uuid]);
    this.markSR5RASequenceData(data, resolvedTargetUuids, messageId);
    const test = new testClass(data, { source: document }, options);
    this._trace('sequence:resist:dialogRequested', {
      messageId,
      targetUuids: resolvedTargetUuids,
      actor: this.snapshotActor(document)
    });
    await test.execute();
  }

  isAutomationAuthority(originatingUserId = null) {
    if (originatingUserId) return game.user?.id === originatingUserId;
    const activeGMs = Array.from(game.users ?? [])
      .filter(user => user?.active && user?.isGM)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    if (activeGMs.length) return game.user?.id === activeGMs[0].id;
    return true;
  }

  primaryActiveGM() {
    return Array.from(game.users ?? [])
      .filter(user => user?.active && user?.isGM)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))[0] ?? null;
  }

  installSocketListener() {
    if (this._socketListenerInstalled || !game.socket?.on) return;
    this._socketListenerInstalled = true;
    game.socket.on(`module.${MODULE_ID}`, payload => {
      void this.handleSocketMessage(payload);
    });
  }

  async handleSocketMessage(payload) {
    if (!payload || payload.type !== 'applyFullDefenseInitiative') return;
    const primaryGM = this.primaryActiveGM();
    if (!game.user?.isGM || !primaryGM || game.user.id !== primaryGM.id) return;

    const applyFromMessage = async (attempt = 0) => {
      const message = game.messages?.get?.(payload.messageId);
      if (!message && attempt < 3) {
        window.setTimeout(() => void applyFromMessage(attempt + 1), 100);
        return;
      }
      if (!message) {
        console.warn(`${MODULE_ID} | GM could not resolve Full Defense message from socket`, payload);
        return;
      }
      this._trace('fullDefenseInitiative:socketReceived', {
        messageId: payload.messageId,
        requestedBy: payload.requestedBy ?? null,
        gmUserId: game.user.id,
        attempt
      });
      await this.maybeMoveRiggerFullDefenseInitiative(message, { fromGMRequest: true });
    };

    await applyFromMessage();
  }

  _handleCastItemAction(item) {
    if (item?.type !== 'weapon' || !this.isMountedRangedWeapon(item)) return;
    if (!game.settings.get(MODULE_ID, 'interceptNativeDroneActions')) return;
    const actor = item.actor ?? item.parent;
    if (!this.actorLooksVehicleOrDrone(actor) || this.detectControlMode(actor) !== 'autopilot') return;
    return this.checkAutopilotTargeting(actor, item);
  }

  checkAutopilotTargeting(actor, weapon) {
    const shot = this.resolveAutopilotTargeting(actor, {
      nativeWeaponUuid: weapon?.uuid, nativeWeaponName: weapon?.name
    });
    if (!shot.error) return;
    ui.notifications.warn(shot.error);
    return false;
  }

  _handlePreActorItemRoll(actor, item) {
    this._trace('SR5_PreActorItemRoll:start', () => ({
      actor: this.snapshotActor(actor),
      item: this.snapshotItem(item),
      actorLooksVehicleOrDrone: this.actorLooksVehicleOrDrone(actor),
      matchedAction: this.matchNativeActionLabel(item?.name),
      itemLooksWeapon: this.itemLooksWeapon(item)
    }));
    if (!game.settings.get(MODULE_ID, 'interceptNativeDroneActions')) return;
    if (!actor || !item || item.type === 'weapon') return;
    if (!this.actorLooksVehicleOrDrone(actor)) return;

    const found = this.matchNativeActionLabel(item.name);
    if (!found) return;

    const controlMode = this.detectControlMode(actor);
    if (controlMode === 'autopilot' && found.action === 'gunnery'
      && this.checkAutopilotTargeting(actor) === false) return false;
    const vehicle = actor;
    const controller = this.getController(vehicle);

    if (!controller && controlMode !== 'autopilot') {
      this.debug('Native action not intercepted from SR5_PreActorItemRoll: controller missing; falling back to SR5 native roll.', {
        item: item.name,
        action: found.action,
        vehicle: vehicle?.name,
        controlMode
      });
      return;
    }

    if (found.action === 'pilot' && controlMode !== 'autopilot' && this.pilotSkillUnavailable(actor)) return false;
    if (found.action === 'gunnery' && controlMode !== 'autopilot') {
      const { error } = this.resolveGunneryWeapon(actor, {});
      if (error) {
        ui.notifications.warn(error);
        return false;
      }
    }

    // Some SR5 compendium drone actions are incomplete action items (blank skill/attribute).
    // Prime the transient item before item.castAction() validates/defaults it, otherwise
    // SR5 can abort before sr5_beforePrepareTestDataWithAction is reached. This is an
    // in-memory patch only; it does not update the actor item or compendium source.
    this.primeNativeActionItemForSR5(actor, item, found.action, controlMode);

    // V0.4.5: do NOT block native action items. Let SR5 open its normal test dialog,
    // but patch the action early so the dialog uses SR5RA rigger math.
    this.rememberNativeActionItem(actor, item, found);
    this.debug('Native item action remembered for native SR5 dialog patch.', {
      item: item.name,
      itemUuid: item.uuid,
      itemType: item.type,
      action: found.action,
      vehicle: vehicle?.name,
      controller: controller?.name ?? null,
      controlMode
    });
    return;
  }

  primeNativeActionItemForSR5(actor, item, actionKey, controlMode) {
    if (!item || item.type !== 'action') return;
    const actionPath = 'system.action';
    const action = foundry.utils.getProperty(item, actionPath) ?? {};

    const limitKind = actionKey === 'perception' ? 'sensor'
      : actionKey === 'pilot' ? this.pilotLimitKind(actor)
      : ['infiltration', 'defense', 'fullDefense'].includes(actionKey) ? 'handling'
      : '';

    const set = (path, value) => {
      try { foundry.utils.setProperty(item, `${actionPath}.${path}`, value); }
      catch (_err) { /* transient best-effort only */ }
    };

    // Keep the native dialog reachable by giving SR5 a valid minimal roll shape.
    // The authoritative pool/limit are still rebuilt in later hooks.
    if (controlMode === 'autopilot') {
      set('skill', '');
      set('attribute', 'pilot');
      set('attribute2', '');
      set('spec', false);
    } else if (actionKey === 'perception') {
      set('skill', 'perception');
      set('attribute', 'intuition');
      set('attribute2', '');
    } else if (actionKey === 'infiltration') {
      set('skill', 'sneaking');
      set('attribute', 'intuition');
      set('attribute2', '');
    } else if (actionKey === 'pilot') {
      set('skill', this.pilotSkillFor(this.detectVehicleType(actor)));
      set('attribute', 'reaction');
      set('attribute2', '');
    }

    if (!action.type && actionKey === 'pilot') set('type', 'simple');
    else if (!action.type && actionKey === 'fullDefense') set('type', 'varies');
    else if (!action.type) set('type', 'none');

    if (limitKind) {
      set('limit.attribute', limitKind);
      set('limit.base', actionKey === 'pilot' ? 0 : Number(this.getLimit(actor, limitKind, 0) || 0));
      set('limit.value', 0);
      set('limit.changes', []);
    }

    this._trace('SR5_PreActorItemRoll:primedNativeActionItem', () => ({
      actor: this.snapshotActor(actor),
      item: this.snapshotItem(item),
      actionKey,
      controlMode,
      limitKind
    }));
  }

  rememberNativeActionItem(actor, item, found) {
    if (!actor || !item || !found) return;
    this.cleanupPendingNativeActions(actor);
    // Keep only one native action breadcrumb per actor. SR5 general actions are
    // usually compendium items, so the later SR5 hooks cannot reliably resolve
    // them through actor.items. A short-lived actor-scoped breadcrumb is safer
    // than an ever-growing history.
    for (const [key, entry] of this._pendingNativeActionItems.entries()) {
      if (entry.actorUuid === actor.uuid) this._pendingNativeActionItems.delete(key);
    }
    const key = this.pendingNativeActionKey(actor, item);
    this._pendingNativeActionItems.set(key, {
      actorUuid: actor.uuid,
      itemUuid: item.uuid,
      itemName: item.name,
      action: found.action,
      label: found.label || item.name,
      timestamp: Date.now()
    });
  }

  cleanupPendingNativeActions(actor = null, maxAgeMs = 1000) {
    const now = Date.now();
    for (const [key, entry] of this._pendingNativeActionItems.entries()) {
      const tooOld = now - Number(entry.timestamp || 0) > maxAgeMs;
      const wrongActor = actor && entry.actorUuid !== actor.uuid;
      if (tooOld || wrongActor) this._pendingNativeActionItems.delete(key);
    }
  }

  pendingNativeActionKey(actor, item) {
    return `${actor?.uuid ?? actor?.id ?? 'actor'}::${item?.uuid ?? item?.id ?? item?.name ?? 'item'}`;
  }

  _handleBeforePrepareTestDataWithAction(action, document, againstData) {
    const actor = document;
    this._trace('sr5_beforePrepareTestDataWithAction:start', () => ({
      actor: this.snapshotActor(actor),
      action: this.snapshotActionRoll(action),
      againstData: this.safeSnapshot(againstData),
      pendingNative: this.pendingSummary(this._pendingNativeActionItems, actor)
    }));
    if (!game.settings.get(MODULE_ID, 'interceptNativeDroneActions')) return;
    if (!actor || !this.actorLooksVehicleOrDrone(actor)) return;

    // Follow-up damage resistance from SR5 chat cards is prepared from an ActionRoll.
    // Patch it as early as possible so SR5 builds the native PhysicalResistTest from
    // Body + Armor instead of the metahuman default Willpower + Armor.
    if (this.patchVehiclePhysicalResistActionRoll(action, actor, againstData)) {
      this._trace('sr5_beforePrepareTestDataWithAction:afterPhysicalResistActionPatch', () => ({
        actor: this.snapshotActor(actor),
        action: this.snapshotActionRoll(action),
        againstData: this.safeSnapshot(againstData)
      }));
      return;
    }

    // ActionPrep copies the weapon ID into the action on every native entry path.
    // Resolve it on this exact actor, including unlinked tokens with a shared base ID.
    const source = action?.damage?.source;
    if (source?.itemType !== 'weapon') {
      if (!action || againstData || action.sr5RiggerAssistant?.patched) return;
      this.patchNativeActionItemRollIfPending(action, actor);
      return;
    }
    if (againstData || action.test !== 'RangedAttackTest' || action.sr5RiggerAssistant?.patched) return;
    if (!source.itemId || !source.actorId || source.actorId !== actor.id) return;
    const weapon = actor.items?.get?.(source.itemId) ?? actor.items?.find?.(item => item.id === source.itemId);
    if (weapon?.type !== 'weapon' || !this.isMountedRangedWeapon(weapon)) return;

    const controlMode = this.detectControlMode(actor);
    const controller = this.getController(actor);
    if (!controller && controlMode !== 'autopilot') return;

    const initiativeMode = this.detectInitiativeMode(controller);
    const dataProcessing = this.getDataProcessing(controller);
    const accuracy = this.getWeaponAccuracyFromItem(weapon);
    const controlRig = this.getControlRigRating(controller);

    this.patchMountedWeaponActionRoll(action, {
      vehicle: actor,
      weapon,
      controlMode,
      controller,
      initiativeMode,
      dataProcessing,
      accuracy,
      controlRig
    });

    action.sr5RiggerAssistant = {
      patched: true,
      action: 'gunnery',
      nativeWeaponName: weapon.name,
      nativeWeaponUuid: weapon.uuid,
      vehicleUuid: actor.uuid,
      controllerUuid: controlMode === 'autopilot' ? null : controller?.uuid,
      controlMode,
      initiativeMode,
      controlRig,
      dataProcessing,
      timestamp: Date.now()
    };

    this._trace('sr5_beforePrepareTestDataWithAction:afterMountedWeaponPatch', () => ({
      actor: this.snapshotActor(actor),
      weapon: this.snapshotItem(weapon),
      action: this.snapshotActionRoll(action)
    }));
    this.debug('Mounted weapon ActionRoll patched before SR5 test data preparation.', {
      weapon: weapon.name,
      vehicle: actor.name,
      mode: this.displayMode(controlMode, initiativeMode),
      skill: action.skill,
      attribute: action.attribute,
      dice_pool_mod: action.dice_pool_mod,
      limit: action.limit
    });
    return;
  }

  patchVehiclePhysicalResistActionRoll(action, actor, againstData) {
    if (!action || !actor || !this.actorLooksVehicleOrDrone(actor)) return false;
    const testName = String(action.test ?? '').toLowerCase();
    if (!testName.includes('physicalresist')) return false;

    action.skill = '';
    action.attribute = 'body';
    action.attribute2 = '';
    action.armor = true;
    action.spec = false;
    action.mod = Number(action.mod || 0);
    action.dice_pool_mod = Array.isArray(action.dice_pool_mod) ? action.dice_pool_mod : [];
    action.sr5RiggerAssistant = {
      ...(action.sr5RiggerAssistant ?? {}),
      patched: true,
      action: 'physicalResist',
      ...this.vehicleResistanceContext(actor, againstData),
      source: 'beforePreparePhysicalResistAction',
      timestamp: Date.now()
    };
    return true;
  }

  findPendingNativeActionItem(actor) {
    this.cleanupPendingNativeActions(actor, 1000);
    let pendingKey = null;
    let pendingEntry = null;
    let newest = -1;
    for (const [key, entry] of this._pendingNativeActionItems.entries()) {
      if (entry.actorUuid !== actor.uuid) continue;
      const ts = Number(entry.timestamp || 0);
      if (ts > newest) {
        newest = ts;
        pendingKey = key;
        pendingEntry = entry;
      }
    }
    return { pendingKey, pendingEntry, pendingItem: null };
  }

  patchNativeActionItemRollIfPending(action, actor) {
    const { pendingKey, pendingEntry: remembered } = this.findPendingNativeActionItem(actor);
    // SR5Actor.vehiclePilotActionData() sends a SkillTest with the clicked
    // limit, bypassing SR5_PreActorItemRoll. A Pilot skill alone is insufficient.
    const directPilot = action.test === 'SkillTest'
      && ['handling', 'speed'].includes(action.limit?.attribute)
      && action.skill === this.pilotSkillFor(this.detectVehicleType(actor));
    const pendingEntry = directPilot || action.test === 'PilotVehicleTest'
      ? { action: 'pilot', label: 'Pilot Vehicle' } : remembered;
    if (!pendingEntry) return false;

    const controlMode = this.detectControlMode(actor);
    const controller = this.getController(actor);
    if (!controller && controlMode !== 'autopilot') return false;

    const initiativeMode = this.detectInitiativeMode(controller);
    const vehicleType = this.detectVehicleType(actor);
    const dataProcessing = this.getDataProcessing(controller);
    const controlRig = this.getControlRigRating(controller);
    const ctx = {
      vehicle: actor,
      controller,
      controlMode,
      initiativeMode,
      vehicleType,
      controlRig,
      dataProcessing,
      modifier: 0,
      options: {
        action: pendingEntry.action,
        pilotLimitType: this.pilotLimitKind(actor, action.limit?.attribute),
        gunneryLimitType: 'accuracy',
        accuracyOverride: null,
        dataProcessingOverride: null,
        controlRigOverride: null,
        autosoftOverride: null,
        nativeActionLabel: pendingEntry.label,
        nativeItemUuid: pendingEntry.itemUuid ?? null,
        source: 'native'
      }
    };
    const result = this.buildPool(pendingEntry.action, ctx);
    if (!result || result.error) {
      if (pendingKey) this._pendingNativeActionItems.delete(pendingKey);
      // Unlike SR5_PreActorItemRoll, the direct SkillTest preparation hook
      // cannot veto a roll. Reject an untrained pilot before spending Edge.
      if (pendingEntry.action === 'pilot' && result?.error) {
        action.sr5RiggerAssistant = { patched: true, action: 'pilot', controlMode, pilotUnavailable: true };
      }
      if (result?.error) ui.notifications.warn(result.error);
      return false;
    }

    this.patchGenericNativeActionRoll(action, result, ctx, pendingEntry);
    action.sr5RiggerAssistant = {
      patched: true,
      action: pendingEntry.action,
      nativeActionLabel: pendingEntry.label,
      vehicleUuid: actor.uuid,
      controllerUuid: controlMode === 'autopilot' ? null : controller?.uuid,
      ...(pendingEntry.action === 'pilot' ? { pilotLimitType: ctx.options.pilotLimitType } : {}),
      ...result.shot,
      controlMode,
      initiativeMode,
      controlRig,
      dataProcessing,
      timestamp: Date.now()
    };

    if (pendingKey) this._pendingNativeActionItems.delete(pendingKey);
    this._trace('sr5_beforePrepareTestDataWithAction:afterNativeActionPatch', () => ({
      pendingEntry: this.safeSnapshot(pendingEntry),
      result: this.snapshotResult(result),
      ctx: this.snapshotContext(ctx),
      action: this.snapshotActionRoll(action)
    }));
    this.debug('Native drone action ActionRoll patched before SR5 test data preparation.', {
      item: pendingEntry.itemName,
      action: pendingEntry.action,
      vehicle: actor.name,
      mode: this.displayMode(controlMode, initiativeMode),
      skill: action.skill,
      attribute: action.attribute,
      attribute2: action.attribute2,
      dice_pool_mod: action.dice_pool_mod,
      limit: action.limit
    });
    return true;
  }

  patchMountedWeaponActionRoll(action, ctx) {
    if (!action) return;
    const { controlMode, initiativeMode, dataProcessing, accuracy, controlRig } = ctx;

    action.dice_pool_mod = Array.isArray(action.dice_pool_mod) ? action.dice_pool_mod : [];
    action.limit = action.limit || {};
    action.limit.changes = Array.isArray(action.limit.changes) ? action.limit.changes : [];

    if (controlMode === 'autopilot') {
      action.skill = '';
      action.spec = false;
      action.attribute = 'pilot';
      // Targeting is injected into the prepared test as a base SR5-RA term so
      // the native dialog reads Pilot + Targeting instead of Pilot plus a pool modifier.
    } else {
      action.skill = 'gunnery';
      action.spec = false;
      if (controlMode === 'manual') action.attribute = 'agility';
      else if (controlMode === 'remote') action.attribute = (initiativeMode === 'cold' || initiativeMode === 'hot') ? 'logic' : 'agility';
      else if (controlMode === 'rigger') action.attribute = 'logic';
      else action.attribute = 'agility';
    }

    // Hot-sim is normalized later in sr5_testPrepareBaseValues because SR5 also
    // injects its own SR5.HotSim +2 after the action data is prepared.

    if (controlMode === 'rigger' && Number(controlRig || 0) > 0) {
      this.addActionPoolMod(action, 'SR5-RA: Control Rig', Number(controlRig));
      this.addActionLimitMod(action, 'SR5-RA: Control Rig', Number(controlRig));
    }

    this.addVehicleActionWoundModifiers(action, ctx.vehicle, controlMode === 'autopilot' ? null : ctx.controller, { actionKey: 'gunnery', controlMode });

    if (Number.isFinite(Number(accuracy)) && Number(accuracy) > 0) action.limit.base = Number(accuracy);
    if (controlMode === 'remote' && Number.isFinite(Number(dataProcessing)) && Number(dataProcessing) > 0) {
      this.addActionLimitMod(action, 'SR5-RA: Data Proc.', Number(dataProcessing), 'downgrade', Number.MAX_SAFE_INTEGER);
    }
  }

  patchGenericNativeActionRoll(action, result, ctx, pendingEntry) {
    if (!action || !result) return;

    const actionKey = pendingEntry.action;
    const pilot = actionKey === 'pilot';
    action.dice_pool_mod = pilot && Array.isArray(action.dice_pool_mod) ? action.dice_pool_mod : [];
    action.limit = action.limit || {};
    action.limit.changes = pilot && Array.isArray(action.limit.changes) ? action.limit.changes : [];
    action.mod = pilot ? Number(action.mod || 0) : 0;
    action.spec = pilot && ctx.controlMode !== 'autopilot' && Boolean(action.spec);
    action.armor = false;
    action.attribute2 = '';

    const controlMode = ctx.controlMode;
    const initiativeMode = ctx.initiativeMode;
    const controlRig = Number(ctx.controlRig || 0);
    const dataProcessing = ctx.dataProcessing;

    // Set native SR5 base fields so the normal dialog title line is meaningful.
    if (actionKey === 'pilot') {
      if (controlMode === 'autopilot') {
        action.skill = '';
        action.attribute = 'pilot';
      } else {
        action.skill = this.pilotSkillFor(ctx.vehicleType);
        action.attribute = (controlMode === 'rigger' || (controlMode === 'remote' && (initiativeMode === 'cold' || initiativeMode === 'hot'))) ? 'intuition' : 'reaction';
        this.addDefaultingModifierIfNeeded(action, ctx.controller, action.skill, action.attribute);
      }
      // TestCreator adds both limit.base and the actor's limit.attribute.
      // Keep the attribute for SkillTest's limit selector and count it once.
      const kind = this.pilotLimitKind(ctx.vehicle, ctx.options?.pilotLimitType);
      if (Number.isFinite(ctx.vehicle.getLimit?.(kind)?.value)) {
        action.limit.attribute = kind;
        action.limit.base = 0;
      } else {
        this.setActionVehicleLimit(action, ctx, kind);
      }
      const assist = this.pilotAssistance(ctx);
      if (assist) this.addActionLimitMod(action, this.sr5raLabel(assist === 2 ? 'VR assistance' : 'AR assistance'), assist);
    } else if (actionKey === 'perception') {
      if (controlMode === 'autopilot') {
        action.skill = '';
        action.attribute = 'pilot';
      } else {
        action.skill = 'perception';
        action.attribute = 'intuition';
        this.addDefaultingModifierIfNeeded(action, ctx.controller, 'perception', 'intuition');
      }
      this.setActionVehicleLimit(action, ctx, 'sensor');
    } else if (actionKey === 'infiltration') {
      if (controlMode === 'autopilot') {
        action.skill = '';
        action.attribute = 'pilot';
      } else {
        action.skill = 'sneaking';
        action.attribute = 'intuition';
        this.addDefaultingModifierIfNeeded(action, ctx.controller, 'sneaking', 'intuition');
      }
      this.setActionVehicleLimit(action, ctx, 'handling');
    } else if (actionKey === 'defense' || actionKey === 'fullDefense') {
      if (controlMode === 'autopilot') {
        action.skill = '';
        action.attribute = 'pilot';
      } else {
        action.skill = '';
        action.attribute = 'reaction';
        action.attribute2 = 'intuition';
        if (actionKey === 'fullDefense') this.addActionPoolMod(action, 'Evasive Driving / Intuition', this.evasiveDrivingBonus(ctx));
      }
      if (controlMode === 'autopilot') {
        this.setActionVehicleLimit(action, ctx, 'handling');
      } else {
        // Controlled vehicle defense is an opposed defense pool with no normal limit.
        action.limit.base = 0;
        action.limit.attribute = '';
        action.limit.changes = [];
      }
    } else {
      // Fallback from the already-computed result parts.
      this.patchActionFromResultParts(action, result, ctx);
    }

    const hotValue = this.hotSimBonus(controlMode, initiativeMode);
    if (hotValue) this.addActionPoolMod(action, 'SR5-RA: Hot Sim', hotValue);

    if (controlMode === 'rigger' && controlRig > 0 && ['pilot', 'perception', 'infiltration', 'gunnery'].includes(actionKey)) {
      this.addActionPoolMod(action, 'SR5-RA: Control Rig', controlRig);
      this.addActionLimitMod(action, 'SR5-RA: Control Rig', controlRig);
    }

    if (controlMode === 'remote' && Number.isFinite(dataProcessing) && ['pilot', 'perception', 'infiltration', 'gunnery'].includes(actionKey)) {
      this.addActionLimitMod(action, 'SR5-RA: Data Proc.', dataProcessing, 'downgrade', Number.MAX_SAFE_INTEGER);
    }

    this.addVehicleActionWoundModifiers(action, ctx.vehicle, controlMode === 'autopilot' ? null : ctx.controller, { actionKey, controlMode });
  }

  setActionVehicleLimit(action, ctx, limitKind) {
    action.limit = action.limit || {};
    action.limit.changes = Array.isArray(action.limit.changes) ? action.limit.changes : [];
    action.limit.attribute = '';
    action.limit.base = Number(this.getLimit(ctx.vehicle, limitKind, 0) || 0);
  }

  addDefaultingModifierIfNeeded(action, actor, skillKey, _attrKey) {
    if (!actor || !skillKey) return;
    // TestCreator calls SkillRules.level even for a skill at zero. Supply
    // the missing -1 only for imported sheets with no skill record at all.
    if (this.skillRecord(actor, skillKey) || this.getSkill(actor, skillKey) > 0) return;
    this.addActionPoolMod(action, `${this.labelSkill(skillKey)} defaulting`, -1);
  }

  patchActionFromResultParts(action, result, ctx) {
    action.skill = '';
    action.attribute = '';
    action.attribute2 = '';
    action.limit.base = Number.isFinite(result.limit) ? Number(result.limit) : 0;
    for (const part of result.parts ?? []) {
      if (!Number(part.value || 0)) continue;
      this.addActionPoolMod(action, part.name, Number(part.value || 0));
    }
  }

  addActionPoolMod(action, name, value) {
    if (!Number.isFinite(Number(value)) || Number(value) === 0) return;
    const existing = action.dice_pool_mod.find(m => m.name === name);
    const entry = { name, value: Number(value), ...sr5raChange() };
    if (existing) Object.assign(existing, entry);
    else action.dice_pool_mod.push(entry);
  }

  addActionLimitMod(action, name, value, mode = 'add', priority = 20) {
    if (!Number.isFinite(Number(value))) return;
    action.limit = action.limit || {};
    action.limit.changes = Array.isArray(action.limit.changes) ? action.limit.changes : [];
    const existing = action.limit.changes.find(m => m.name === name);
    const entry = { name, value: Number(value), ...sr5raChange(mode, priority) };
    if (existing) Object.assign(existing, entry);
    else action.limit.changes.push(entry);
  }


  _handleAfterPrepareTestDataWithAction(data, action, document, againstData) {
    this._trace('sr5_afterPrepareTestDataWithAction', () => ({
      actor: this.snapshotActor(document),
      data: this.safeSnapshot(data),
      action: this.snapshotActionRoll(action),
      againstData: this.safeSnapshot(againstData)
    }));
  }

  _handleSR5TestPrepareBaseValues(test) {
    this._trace('sr5_testPrepareBaseValues:before', () => ({
      test: this.snapshotTest(test),
      action: this.snapshotActionRoll(test?.data?.action)
    }));
    // Normalize mounted-weapon rigging modifiers after SR5 has applied its native
    // rigging/matrix hooks, but before the dialog is displayed and again before rolling.
    const action = test?.data?.action;
    let info = action?.sr5RiggerAssistant;

    // Follow-up defense rolls created from an attack chat card do not carry our
    // native-action breadcrumb. SR5 builds a PhysicalDefenseTest directly from
    // the target actor, so patch that test by class/actor/mode before the dialog
    // is rendered or rolled.
    // Physical Defense follow-up dialogs are recalculated repeatedly by SR5 while
    // the dialog is open (for example when Active Defense changes).  Do NOT skip
    // this patch just because a previous pass already marked the action as patched:
    // otherwise the first clean base pass wins, and a later native SR5.ActiveDefense
    // term (+3 in the current system) is left in place instead of being replaced by
    // the driver's Evasive Driving bonus. The patch removes old
    // SR5-RA/base/native ActiveDefense terms before rebuilding the pool.
    if (this.patchVehicleFollowupPhysicalDefenseTest(test)) {
      this._trace('sr5_testPrepareBaseValues:afterVehicleFollowupPhysicalDefensePatch', () => ({
        test: this.snapshotTest(test),
        action: this.snapshotActionRoll(test?.data?.action)
      }));
    }

    if (!info?.patched && this.patchVehiclePhysicalResistTest(test)) {
      this._trace('sr5_testPrepareBaseValues:afterVehiclePhysicalResistPatch', () => ({
        test: this.snapshotTest(test),
        action: this.snapshotActionRoll(test?.data?.action)
      }));
    }

    // Follow-up vehicle tests can receive their SR5-RA context in one of the
    // patches above. Refresh the reference before deciding whether to continue.
    info = test?.data?.action?.sr5RiggerAssistant ?? info;
    if (test?.actor && this.actorLooksVehicleOrDrone(test.actor) && info?.patched) {
      this.configureNativeVehicleControllerEdge(test, info);
    }

    if (!info?.patched || info.pilotUnavailable) return;

    // Autopilot mounted-weapon attacks keep the native SR5 ranged-attack dialog,
    // but move Targeting into the base line for consistency with other autopilot actions.
    if (info.controlMode === 'autopilot' && info.action === 'gunnery') {
      this.patchAutopilotMountedWeaponTestData(test, info);
    }

    // For autopilot non-weapon actions, SR5 often rebuilds the native test after
    // sr5_beforePrepareTestDataWithAction (for example PilotVehicleTest and
    // PhysicalDefenseTest). Patch the prepared test data here, immediately before
    // the native dialog is rendered, so we keep the native window while forcing
    // RAW/autopilot pools and limits.
    if (!info.followupPhysicalDefense && info.controlMode === 'autopilot' && ['pilot', 'perception', 'infiltration', 'defense', 'fullDefense'].includes(info.action)) {
      this.patchAutopilotNativeTestData(test, info.action, info);
    }

    const controlMode = info.controlMode;
    const initiativeMode = info.initiativeMode;
    const controlRig = Number(info.controlRig || 0);
    const actionKey = info.action;

    if (actionKey === 'pilot') this.prepareVehicleTestModifiers(test, info);

    if (test.data?.pool && actionKey !== 'physicalResist') {
      this.removeSR5HotSimModifiers(test.data.pool);
      const hotValue = this.hotSimBonus(controlMode, initiativeMode);
      if (hotValue) this.ensureSR5RAChange(test.data.pool, 'Hot Sim', hotValue);
      else this.removeDuplicateSR5RiggerAssistantModifier(test.data.pool, 'Hot Sim');
    }

    if (controlMode === 'rigger' && actionKey !== 'physicalResist') {
      // RiggingTestDataFlow uses the localized name and no source. Keep the
      // module's equipped-implant value and the user's checkbox exactly once.
      const nativeName = game.i18n?.localize?.('SR5.ControlRig');
      const eligible = ['pilot', 'perception', 'infiltration', 'gunnery'].includes(actionKey);
      for (const field of [test.data.pool, test.data.limit]) {
        if (!field) continue;
        field.changes = (field.changes ?? []).filter(ch =>
          ch.source || (ch.name !== 'SR5.ControlRig' && ch.name !== nativeName));
        if (eligible && controlRig > 0) this.ensureSR5RAChange(field, 'Control Rig', controlRig);
        else this.removeDuplicateSR5RiggerAssistantModifier(field, 'Control Rig');
      }
    }
    for (const field of [test.data.pool, test.data.limit]) {
      if (field) field.total = field.value = this.calcValueFieldTotal(field);
    }
    this._trace('sr5_testPrepareBaseValues:after', () => ({
      test: this.snapshotTest(test),
      action: this.snapshotActionRoll(test?.data?.action)
    }));
  }

  patchVehicleFollowupPhysicalDefenseTest(test) {
    if (!test || test.constructor?.name !== 'PhysicalDefenseTest') return false;
    const vehicle = test.actor;
    if (!vehicle || !this.actorLooksVehicleOrDrone(vehicle)) return false;
    if (!test.data?.pool) return false;

    const controlMode = this.detectControlMode(vehicle);
    let controller = null;
    let initiativeMode = 'meatspace';
    let result = null;
    let basePartNames = [];
    let limitValue = 0;
    let limitLabel = 'None';

    this.setDialogScopeForValueField(test.data.pool, test, 'pool');
    if (test.data.limit) this.setDialogScopeForValueField(test.data.limit, test, 'limit');

    // A direct Evasive Driving action starts selected. Later changes in the
    // native dialog always win, including an explicit switch back to None.
    const initial = test.data.action?.sr5RiggerAssistant;
    if (initial?.action === 'fullDefense' && !initial.finalPatched && !test.data.activeDefense) {
      test.data.activeDefense = 'full_defense';
    }
    const fullDefense = this.isFullDefenseSelectedInTest(test);
    const manualOverride = this.getManualOverrideValue(test.data.pool);

    if (controlMode === 'autopilot') {
      const ctx = {
        vehicle,
        controller: null,
        controlMode: 'autopilot',
        initiativeMode: 'meatspace',
        vehicleType: this.detectVehicleType(vehicle),
        controlRig: 0,
        dataProcessing: null,
        modifier: 0,
        options: {
          action: 'defense',
          autosoftOverride: null,
          source: 'followup-physical-defense',
          nativeActionLabel: 'Physical Defense follow-up'
        }
      };

      // Always rebuild the base as Pilot + Evasion only.  Active Defense is
      // added below as a normal pool modifier, exactly like controlled modes.
      // This keeps the dialog idempotent when the player switches
      // Full Defense -> None, and keeps manual pool overrides possible.
      result = this.buildPool('defense', ctx);
      basePartNames = ['Pilot', 'Evasion'];
      limitValue = this.getLimit(vehicle, 'handling', 0);
      limitLabel = 'Handling';
    } else if (controlMode === 'manual' || controlMode === 'remote' || controlMode === 'rigger') {
      controller = this.getController(vehicle);
      if (!controller) return false;
      initiativeMode = controlMode === 'manual' ? 'meatspace' : this.detectInitiativeMode(controller);
      const ctx = {
        vehicle,
        controller,
        controlMode,
        initiativeMode,
        vehicleType: this.detectVehicleType(vehicle),
        controlRig: this.getControlRigRating(controller),
        dataProcessing: this.getDataProcessing(controller),
        modifier: 0,
        options: {
          action: 'defense',
          source: 'followup-physical-defense',
          nativeActionLabel: 'Physical Defense follow-up'
        }
      };

      // Controlled Manual/Remote/Rigger defense is Reaction + Intuition.
      // Full Defense is always a modifier added below, never a base term.
      result = this.buildPool('defense', ctx);
      basePartNames = ['Reaction', 'Intuition'];
      limitValue = 0;
      limitLabel = 'None';
    } else {
      return false;
    }

    if (!result) return false;

    this.replaceValueFieldWithResult(test.data.pool, result, {
      fieldName: 'pool',
      basePartNames
    });

    const evasive = this.evasiveDrivingBonus({ vehicle, controller, controlMode });
    const option = test.data.activeDefenses?.full_defense;
    if (option) option.value = evasive;
    const activeDefenseValue = fullDefense ? evasive : 0;
    const activeDefenseName = activeDefenseValue
      ? (controlMode === 'autopilot' ? 'Evasive Driving / Pilot' : 'Evasive Driving / Intuition')
      : null;

    if (activeDefenseName && Number.isFinite(activeDefenseValue) && activeDefenseValue > 0) {
      this.addSR5RAChange(test.data.pool, activeDefenseName, activeDefenseValue);
    }

    this.addVehiclePoolWoundModifiers(test.data.pool, vehicle, controlMode === 'autopilot' ? null : controller, { actionKey: 'defense', controlMode });

    this.applyManualPoolOverrideDelta(test.data.pool, manualOverride);

    const total = this.calcValueFieldTotal(test.data.pool);
    test.data.pool.value = total;
    test.data.pool.total = total;

    // Keep only the true base terms in the top formula line. Situational modifiers
    // such as Reach, cover, multi-defense, Active Defense and manual overrides
    // remain in pool.changes and in the tooltip.
    this.replaceCodeTermTraces(test.data, result.parts, basePartNames);

    if (test.data.limit) {
      this.replaceLimitField(test.data.limit, limitValue, limitLabel);
    }

    const action = test.data.action ?? {};
    action.skill = '';
    if (controlMode === 'autopilot') {
      action.attribute = 'pilot';
      action.attribute2 = '';
    } else {
      action.attribute = 'reaction';
      action.attribute2 = 'intuition';
    }
    action.mod = 0;
    action.sr5RiggerAssistant = {
      ...(action.sr5RiggerAssistant ?? {}),
      patched: true,
      finalPatched: true,
      followupPhysicalDefense: true,
      action: 'defense',
      controlMode,
      initiativeMode,
      controller: controller?.name ?? null,
      controllerUuid: controller?.uuid ?? null,
      vehicleUuid: vehicle.uuid,
      fullDefenseSelected: fullDefense,
      activeDefenseName,
      activeDefenseValue,
      manualOverride,
      pool: test.data.pool?.value ?? result.pool,
      limit: limitValue,
      poolBreakdown: [
        ...(result.breakdown ?? []),
        ...(activeDefenseName && activeDefenseValue ? [`${activeDefenseName} ${activeDefenseValue}`] : [])
      ],
      timestamp: Date.now()
    };
    test.data.action = action;
    test.data.sr5RiggerAssistant = action.sr5RiggerAssistant;

    return true;
  }

  getManualOverrideValue(field) {
    if (!field) return null;
    for (const change of field.changes ?? []) {
      const name = String(change.name ?? '');
      if (!this.looksLikeManualOverrideTerm(name)) continue;
      if (change.enabled === false) continue;
      const n = Number(change.value);
      if (Number.isFinite(n)) return n;
    }
    return null;
  }

  applyManualPoolOverrideDelta(field, manualOverrideValue) {
    if (!field || manualOverrideValue === null || manualOverrideValue === undefined) return;
    const wanted = Number(manualOverrideValue);
    if (!Number.isFinite(wanted)) return;

    // If the native SR5 ManualOverride term is still present, do not convert it
    // into an additive SR5-RA delta. Let the OVERRIDE mode do exactly what SR5
    // does in normal attack dialogs. This keeps Physical Defense behavior aligned
    // with Melee/Ranged Attack dialogs and avoids mode-specific differences.
    if (this.hasManualOverrideTerm(field)) {
      const total = this.calcValueFieldTotal(field);
      field.value = total;
      field.total = total;
      return;
    }

    const current = this.calcValueFieldTotal(field);
    const delta = wanted - current;
    if (delta === 0) return;
    this.addSR5RAChange(field, 'Manual Pool Adjustment', delta);
    const total = this.calcValueFieldTotal(field);
    field.value = total;
    field.total = total;
  }

  hasManualOverrideTerm(field) {
    return Boolean((field?.changes ?? []).some(change => {
      const name = String(change.name ?? '');
      return this.looksLikeManualOverrideTerm(name) && change.enabled !== false;
    }));
  }


  isFullDefenseSelectedInTest(test) {
    const data = test?.data ?? {};
    const candidates = [
      data.activeDefense,
      data.activeDefenseLabel,
      data.action?.activeDefense,
      data.action?.activeDefenseLabel
    ].filter(v => v !== undefined && v !== null).map(v => String(v).toLowerCase());

    // The live selection takes precedence over a stale label or pool entry.
    if (candidates.length) return /full|evasive/.test(candidates[0]);

    for (const change of data.pool?.changes ?? []) {
      const name = String(change.name ?? '').toLowerCase();
      const source = String(change.source ?? '').toLowerCase();
      const value = Number(change.value ?? 0);
      if (!Number.isFinite(value) || value === 0 || change.enabled === false) continue;

      // Ignore SR5-RA's own previous Full Defense modifier. It is a result of a
      // prior recalculation, not evidence that the dropdown is still on Full Defense.
      if (this.isSR5RAChangeName(name, source)) continue;

      if (name.includes('full defense') || name.includes('evasive driving')) return true;
      if (name.includes('sr5.activedefense') || name.includes('active defense')) return true;
    }

    // Do not infer Full Defense from iniMod. SR5 can leave the initiative modifier
    // behind while the dialog is recalculating, which re-adds stale Full Defense.
    return false;
  }

  isFullDefenseInitiativeResult(test, message = null) {
    if (!test) return false;
    // Reconstructing PhysicalDefenseTest resets activeDefense. The serialized
    // selection distinguishes a cancelled defense from a legacy card with no selection.
    const saved = this.savedSR5TestData(message);
    const data = saved ?? test.data ?? {};
    const selection = data.activeDefense ?? data.action?.activeDefense;
    if (selection != null && (saved || !message || selection !== '')) {
      return this.isFullDefenseSelectedInTest({ data });
    }
    const info = data.action?.sr5RiggerAssistant ?? data.sr5RiggerAssistant;
    if (typeof info?.fullDefenseSelected === 'boolean') return info.fullDefenseSelected;
    if (data.iniMod != null && Number(data.iniMod) !== 0) return Number(data.iniMod) === -10;
    if (this.isFullDefenseSelectedInTest({ data })) return true;
    if (Number(test.initiativeModifier) === -10) return true;

    // Keep a narrow fallback for message data created by SR5 versions that render
    // the result action but don't expose iniMod through the reconstructed test.
    const content = String(message?.content ?? message?._source?.content ?? '');
    return /data-action=["']modifyCombatantInit["'][^>]*>\s*-10\s*</i.test(content);
  }


  addVehicleActionWoundModifiers(action, vehicle, controller, { actionKey = '', controlMode = '' } = {}) {
    if (!action) return;
    action.dice_pool_mod = Array.isArray(action.dice_pool_mod) ? action.dice_pool_mod : [];
    const field = { changes: action.dice_pool_mod };
    this.addVehiclePoolWoundModifiers(field, vehicle, controller, { actionKey, controlMode, actionRoll: true });
    action.dice_pool_mod = field.changes;
  }

  vehicleWoundPenalties(vehicle, controller, controlMode, actionKey) {
    if (!game.settings.get(MODULE_ID, 'applyWoundModifiers')) return null;
    return {
      driverPenalty: controlMode === 'autopilot' ? 0 : this.getCharacterWoundPenalty(controller),
      vehiclePenalty: actionKey === 'pilot' ? 0 : this.getVehicleWoundPenalty(vehicle)
    };
  }

  addVehiclePoolWoundModifiers(field, vehicle, controller, { actionKey = '', controlMode = '', actionRoll = false } = {}) {
    const penalties = field && this.vehicleWoundPenalties(vehicle, controller, controlMode, actionKey);
    if (!penalties) return;
    field.changes = field.changes ?? [];
    const preserved = this.captureSR5RAChangeStates(field);
    this.storeSR5RAChangeStates(field, preserved);

    // Remove stale SR5-RA wound modifiers on every recalculation so toggles,
    // manual pool overrides, damage changes, and mode changes are idempotent.
    field.changes = field.changes.filter(ch => {
      const name = String(ch.name ?? '');
      const source = String(ch.source ?? '');
      if (!this.isSR5RAChangeName(name, source)) return true;
      return !/driver wounds|vehicle wounds/i.test(name);
    });

    const { driverPenalty, vehiclePenalty } = penalties;

    if (driverPenalty) this.addSR5RAChange(field, 'Driver Wounds', driverPenalty);
    if (vehiclePenalty) this.addSR5RAChange(field, 'Vehicle Wounds', vehiclePenalty);

    this._trace('woundModifiers:applied', () => ({
      actionKey,
      controlMode,
      actionRoll,
      vehicle: this.snapshotActor(vehicle),
      controller: this.snapshotActor(controller),
      driverPenalty,
      vehiclePenalty,
      pool: this.snapshotValueField(field)
    }));
  }

  getCharacterWoundPenalty(actor) {
    if (!actor) return 0;
    const prepared = actor.system?.wounds?.value;
    if (Number.isFinite(prepared)) return 0 - prepared;
    const penalty = this.trackWounds(actor, 'physical') + this.trackWounds(actor, 'stun');
    return penalty ? -penalty : 0;
  }

  getVehicleWoundPenalty(actor) {
    if (!actor) return 0;
    const penalty = this.trackWounds(actor, 'physical');
    return penalty ? -penalty : 0;
  }

  trackWounds(actor, kind) {
    const track = actor.system?.track?.[kind];
    if (track?.disabled) return 0;
    const pain = Number(actor.system?.modifiers?.[`pain_tolerance_${kind}`] ?? track?.pain_tolerance ?? 0);
    return this.woundPenaltyFromBoxes(this.getDamageTrackValue(actor, kind) - pain, this.getWoundTolerance(actor));
  }

  woundPenaltyFromBoxes(boxes, tolerance = 0) {
    const damage = Number(boxes || 0);
    if (!Number.isFinite(damage) || damage <= 0) return 0;
    const tol = Number(tolerance || 0);
    return Math.floor(damage / Math.max(1, 3 + (Number.isFinite(tol) ? tol : 0)));
  }

  getDamageTrackValue(actor, kind) {
    const k = String(kind ?? '').toLowerCase();
    const candidates = k === 'stun' ? [
      'system.track.stun.value',
      'system.track.stun.damage',
      'system.tracks.stun.value',
      'system.monitor.stun.value',
      'system.monitors.stun.value',
      'system.condition_monitor.stun.value',
      'system.conditionMonitor.stun.value',
      'system.damage.stun.value',
      'system.stun.value'
    ] : [
      'system.track.physical.value',
      'system.track.physical.damage',
      'system.tracks.physical.value',
      'system.monitor.physical.value',
      'system.monitors.physical.value',
      'system.condition_monitor.physical.value',
      'system.conditionMonitor.physical.value',
      'system.damage.physical.value',
      'system.physical.value'
    ];
    const value = this.firstNumber(actor, candidates);
    return Number.isFinite(value) ? value : 0;
  }

  getWoundTolerance(actor) {
    const value = this.firstNumber(actor, [
      'system.modifiers.wound_tolerance',
      'system.modifiers.woundTolerance',
      'system.wound_tolerance',
      'system.woundTolerance',
      'system.qualities.wound_tolerance.value',
      'system.qualities.woundTolerance.value'
    ]);
    return Number.isFinite(value) ? value : 0;
  }

  normalizeControlledFullDefenseModifiers(field, controller) {
    if (!field || !controller) return;
    const intuition = this.evasiveDrivingBonus({ controller });
    let changed = false;
    for (const change of field.changes ?? []) {
      const name = String(change.name ?? '');
      const source = String(change.source ?? '');
      const text = `${name} ${game.i18n?.localize?.(name) ?? ''}`.toLowerCase();
      if (this.isSR5RAChangeName(name, source) && !/full defense|evasive driving|willpower/i.test(name)) continue;
      if (text.includes('full defense') || text.includes('evasive driving') || text.includes('sr5.activedefense') || text.includes('active defense')) {
        change.name = this.sr5raLabel('Evasive Driving / Intuition');
        change.value = intuition;
        Object.assign(change, sr5raChange());
        change.source = MODULE_ID;
        change.enabled = true;
        change.invalidated = false;
        changed = true;
      }
    }
    if (changed) {
      const total = this.calcValueFieldTotal(field);
      field.value = total;
      field.total = total;
      field.label = field.label || 'SR5.DicePool';
    }
  }


  vehicleResistanceContext(vehicle, previous) {
    const defense = previous?.action?.sr5RiggerAssistant ?? previous?.sr5RiggerAssistant;
    if (defense?.followupPhysicalDefense && defense.vehicleUuid === vehicle.uuid) {
      const { vehicleUuid, controllerUuid, controlMode, initiativeMode } = defense;
      return { vehicleUuid, controllerUuid, controlMode, initiativeMode };
    }
    const controlMode = this.detectControlMode(vehicle);
    const controller = controlMode === 'autopilot' ? null : this.getController(vehicle);
    return {
      vehicleUuid: vehicle.uuid, controllerUuid: controller?.uuid ?? null, controlMode,
      initiativeMode: controller ? this.detectInitiativeMode(controller) : 'meatspace'
    };
  }

  resolveVehicleActorForResistTest(test) {
    const defense = test?.data?.following?.action?.sr5RiggerAssistant;
    if (defense?.followupPhysicalDefense && defense.vehicleUuid) {
      if (test.actor?.uuid === defense.vehicleUuid) return test.actor;
      return this.actorFromUuidSync(defense.vehicleUuid);
    }
    if (test?.actor && this.actorLooksVehicleOrDrone(test.actor)) return test.actor;

    const uuids = new Set();
    const add = (v) => {
      if (!v) return;
      if (Array.isArray(v)) return v.forEach(add);
      if (typeof v === 'string') uuids.add(v);
    };

    add(test?.data?.targetUuids);
    add(test?.data?.against?.targetUuids);
    add(test?.data?.sourceUuid);
    add(test?.data?.against?.sourceUuid);

    for (const uuid of uuids) {
      const actor = this.actorFromUuidSync(uuid);
      if (actor && this.actorLooksVehicleOrDrone(actor)) return actor;
    }

    return null;
  }

  actorFromUuidSync(uuid) {
    try {
      if (!uuid) return null;
      if (typeof fromUuidSync === 'function') {
        const doc = fromUuidSync(uuid);
        if (doc?.actor) return doc.actor;
        if (doc?.documentName === 'Actor' || doc?.type) return doc;
      }
    } catch (_err) {}

    const text = String(uuid ?? '');
    return this.resolveEffectActor(text);
  }

  patchVehiclePhysicalResistTest(test) {
    if (!test || test.constructor?.name !== 'PhysicalResistTest') return false;
    const vehicle = this.resolveVehicleActorForResistTest(test);
    if (!vehicle || !this.actorLooksVehicleOrDrone(vehicle)) return false;
    if (!test.data?.pool) return false;

    // Keep the SR5 card and damage workflow on the vehicle/drone, even when the
    // underlying system selected the wrong token for the follow-up resist roll.
    try { test.actor = vehicle; } catch (_err) {}

    const body = this.getLimit(vehicle, 'body');
    if (!Number.isFinite(body) || body <= 0) return false;

    const armorFromPool = this.getArmorValueFromPool(test.data.pool);
    const armor = Number.isFinite(armorFromPool) ? armorFromPool : Number(this.getLimit(vehicle, 'armor', 0) ?? 0);

    const keep = [];
    let keptArmor = false;
    for (const change of test.data.pool.changes ?? []) {
      const name = String(change.name ?? '');
      const source = String(change.source ?? '');
      const text = `${name} ${game.i18n?.localize?.(name) ?? ''}`.toLowerCase();
      if (this.isSR5RAChangeName(name, source)) continue;
      // Vehicles resist physical damage with Body + Armor; SR5 native can use Willpower + Armor.
      if (text.includes('willpower') || text.includes('attrwillpower') || text.includes('body') || text.includes('attrbody')) continue;
      if (this.looksLikeArmorTerm(name)) keptArmor = true;
      keep.push(change);
    }

    test.data.pool.base = 0;
    test.data.pool.changes = keep;
    this.addSR5RAChange(test.data.pool, 'Body', body, { base: true });
    if (!keptArmor && Number.isFinite(armor) && armor !== 0) this.addSR5RAChange(test.data.pool, 'Armor', armor, { base: true });
    const total = this.calcValueFieldTotal(test.data.pool);
    test.data.pool.value = total;
    test.data.pool.total = total;
    test.data.pool.label = test.data.pool.label || 'SR5.DicePool';

    this.replaceCodeTermTraces(test.data, [
      { name: 'Body', value: body },
      { name: 'Armor', value: Number.isFinite(armor) ? armor : 0 }
    ], ['Body', 'Armor']);

    const action = test.data.action ?? {};
    action.skill = '';
    action.attribute = 'body';
    action.attribute2 = '';
    action.armor = true;
    action.mod = 0;
    action.sr5RiggerAssistant = {
      ...(action.sr5RiggerAssistant ?? {}),
      patched: true,
      finalPatched: true,
      action: 'physicalResist',
      ...this.vehicleResistanceContext(vehicle, test.data.following),
      pool: total,
      poolBreakdown: [`Body ${body}`, `Armor ${Number.isFinite(armor) ? armor : 0}`],
      timestamp: Date.now()
    };
    test.data.action = action;
    test.data.sr5RiggerAssistant = action.sr5RiggerAssistant;
    return true;
  }

  getArmorValueFromPool(field) {
    if (!field) return NaN;
    for (const change of field.changes ?? []) {
      const name = String(change.name ?? '');
      if (!this.looksLikeArmorTerm(name)) continue;
      const n = Number(change.value ?? 0);
      if (Number.isFinite(n)) return n;
    }
    return NaN;
  }

  looksLikeArmorTerm(name) {
    const text = String(name ?? '').toLowerCase();
    return text.includes('armor') || text.includes('armour') || text.includes('sr5.armor');
  }

  replaceCodeTermTraces(data, parts, basePartNames = []) {
    if (!data) return;
    const wanted = new Set(basePartNames.map(n => String(n)));
    const traces = [];
    let index = 0;
    for (const part of parts ?? []) {
      const name = String(part.name ?? '');
      if (!wanted.has(name)) continue;
      const value = Number(part.value ?? 0);
      if (!Number.isFinite(value) || value === 0) continue;
      traces.push({
        valueField: {
          value,
          base: value,
          changes: [],
          label: name,
          name,
          hidden: false
        },
        tooltipSource: `code-${index++}`
      });
    }
    if (traces.length) data.codeTermTraces = traces;
  }

  patchAutopilotMountedWeaponTestData(test, info = {}) {
    const vehicle = test?.actor;
    if (!vehicle || !test?.data?.pool || !test?.data?.limit) return;

    const item = this.isMountedRangedWeapon(test.item) ? test.item : null;
    const ctx = {
      vehicle,
      controller: null,
      controlMode: 'autopilot',
      initiativeMode: 'meatspace',
      vehicleType: this.detectVehicleType(vehicle),
      controlRig: 0,
      dataProcessing: null,
      modifier: 0,
      options: {
        action: 'gunnery',
        gunneryLimitType: 'accuracy',
        autosoftOverride: null,
        nativeWeaponName: info.nativeWeaponName ?? item?.name,
        nativeWeaponUuid: info.nativeWeaponUuid ?? item?.uuid,
        source: 'native-final-mounted-patch'
      }
    };

    const result = this.buildPool('gunnery', ctx);
    if (!result) return;
    test.__sr5RATargetingUnavailable = Boolean(result.error);
    if (result.error) {
      // A local/RCC configuration can change while the attack dialog is open.
      Object.assign(test.data.pool, { base: 0, changes: [], value: 0, total: 0 });
      ui.notifications.warn(result.error + ' Reopen the test after checking your selection.');
      return;
    }
    // The system replaces test.data at submission. Keep the initial selection on the test.
    test.__sr5RAInitialShot ??= result.shot;

    // Preserve native weapon modifiers (recoil, range, ammo, smartgun limit), but replace
    // native skill/attribute base and any old Targeting modifier with Pilot + Targeting.
    const preserved = this.captureSR5RAChangeStates(test.data.pool);
    this.storeSR5RAChangeStates(test.data.pool, preserved);
    const keep = [];
    for (const change of test.data.pool.changes ?? []) {
      const name = String(change.name ?? '');
      const source = String(change.source ?? '');
      if (this.isSR5RAChangeName(name, source)) continue;
      if (this.looksLikeAutopilotAutosoftTerm(name)) continue;
      if (this.looksLikeNativeBaseTerm(name)) continue;
      // SR5 rebuilds Active Defense/ManualOverride terms when the dialog changes.
      // SR5-RA recalculates those from the selected mode, so keeping them causes
      // cumulative pools such as Reaction + Intuition + native Full Defense.
      if (this.looksLikeNativeActiveDefenseTerm(name) || this.looksLikeManualOverrideTerm(name)) continue;
      keep.push(change);
    }
    test.data.pool.base = 0;
    test.data.pool.changes = keep;
    for (const part of result.parts ?? []) {
      const name = String(part.name ?? 'Modifier');
      const value = Number(part.value || 0);
      if (!Number.isFinite(value) || value === 0 || name === 'Modifier') continue;
      this.addSR5RAChange(test.data.pool, name, value, { base: ['Pilot', 'Targeting'].includes(name) });
    }

    const weapon = this.resolveGunneryWeapon(vehicle, result.shot).weapon;
    const smartsoft = this.getSmartsoftBonusForAttack(vehicle, weapon, test);
    if (smartsoft > 0) this.addSR5RAChange(test.data.pool, `Smartsoft +${smartsoft}`, smartsoft);

    this.addVehiclePoolWoundModifiers(test.data.pool, vehicle, null, { actionKey: 'gunnery', controlMode: 'autopilot' });

    const poolTotal = this.calcValueFieldTotal(test.data.pool);
    test.data.pool.value = poolTotal;
    test.data.pool.total = poolTotal;

    // Keep the native Accuracy/smartgun limit already in the dialog. Autopilot has no
    // Control Rig or remote Data Processing limit adjustment.
    this.cleanSR5RiggerAssistantChanges(test.data.limit, false);
    const limitTotal = this.calcValueFieldTotal(test.data.limit);
    test.data.limit.value = limitTotal;
    test.data.limit.total = limitTotal;

    const action = test.data.action ?? {};
    action.skill = '';
    action.attribute = 'pilot';
    action.attribute2 = '';
    action.mod = 0;
    action.sr5RiggerAssistant = {
      ...(action.sr5RiggerAssistant ?? {}),
      patched: true,
      finalPatched: true,
      action: 'gunnery',
      controlMode: 'autopilot',
      pool: poolTotal,
      limit: limitTotal,
      poolBreakdown: result.breakdown,
      timestamp: Date.now()
    };
    test.data.action = action;
    test.data.sr5RiggerAssistant = action.sr5RiggerAssistant;

    this._trace('sr5_testPrepareBaseValues:afterAutopilotMountedWeaponPatch', () => ({
      result: this.snapshotResult(result),
      smartsoft,
      test: this.snapshotTest(test)
    }));
  }

  patchAutopilotNativeTestData(test, actionKey, info = {}) {
    const vehicle = test?.actor;
    if (!vehicle || !test?.data?.pool) return;

    const effectiveActionKey = actionKey === 'fullDefense' ? 'defense' : actionKey;
    const ctx = {
      vehicle,
      controller: null,
      controlMode: 'autopilot',
      initiativeMode: 'meatspace',
      vehicleType: this.detectVehicleType(vehicle),
      controlRig: 0,
      dataProcessing: null,
      modifier: 0,
      options: {
        action: effectiveActionKey,
        pilotLimitType: test.data.action?.limit?.attribute || info.pilotLimitType,
        autosoftOverride: null,
        source: 'native-final-patch',
        nativeActionLabel: info.nativeActionLabel ?? info.label ?? actionKey
      }
    };

    const result = this.buildPool(effectiveActionKey, ctx);
    if (!result) return;

    const manualOverride = this.getManualOverrideValue(test.data.pool);
    const basePartNames = effectiveActionKey === 'defense'
      ? ['Pilot', 'Evasion']
      : ['Pilot', 'Maneuvering', 'Clearsight', 'Stealth'];

    this.replaceValueFieldWithResult(test.data.pool, result, {
      fieldName: 'pool',
      basePartNames
    });

    const fullDefense = effectiveActionKey === 'defense' && (actionKey === 'fullDefense' || this.isFullDefenseSelectedInTest(test));
    if (fullDefense && game.settings.get(MODULE_ID, 'allowAutopilotEvasiveDriving')) {
      const pilot = Number(this.getVehiclePilot(vehicle) || 0);
      if (Number.isFinite(pilot) && pilot > 0) this.addSR5RAChange(test.data.pool, 'Evasive Driving / Pilot', pilot);
    }

    this.addVehiclePoolWoundModifiers(test.data.pool, vehicle, null, { actionKey: effectiveActionKey, controlMode: 'autopilot' });

    this.applyManualPoolOverrideDelta(test.data.pool, manualOverride);
    const total = this.calcValueFieldTotal(test.data.pool);
    test.data.pool.value = total;
    test.data.pool.total = total;

    // Preserve the pilot's Speed/Handling selection and native limit modifiers.
    if (test.data.limit && actionKey !== 'pilot') {
      const limitKind = this.autopilotLimitKindForAction(actionKey);
      const limitValue = limitKind ? this.getLimit(vehicle, limitKind, 0) : result.limit;
      this.replaceLimitField(test.data.limit, limitValue, limitKind ? this.titleCase(limitKind) : result.limitLabel ?? 'Limit');
    }

    // Keep the internal action coherent for future hooks/chat messages.
    const action = test.data.action ?? {};
    action.skill = '';
    action.attribute = 'pilot';
    action.attribute2 = '';
    action.mod = 0;
    action.sr5RiggerAssistant = {
      ...(action.sr5RiggerAssistant ?? {}),
      patched: true,
      finalPatched: true,
      action: actionKey,
      controlMode: 'autopilot',
      fullDefenseSelected: fullDefense,
      pool: total,
      limit: result.limit,
      poolBreakdown: [
        ...(result.breakdown ?? []),
        ...(fullDefense ? [`Evasive Driving / Pilot ${this.getVehiclePilot(vehicle)}`] : [])
      ],
      timestamp: Date.now()
    };
    test.data.action = action;
    test.data.sr5RiggerAssistant = action.sr5RiggerAssistant;

    this._trace('sr5_testPrepareBaseValues:afterAutopilotFinalPatch', () => ({
      actionKey,
      result: this.snapshotResult(result),
      test: this.snapshotTest(test)
    }));
  }


  autopilotLimitKindForAction(actionKey) {
    if (actionKey === 'perception') return 'sensor';
    if (['infiltration', 'defense', 'fullDefense'].includes(actionKey)) return 'handling';
    return null;
  }

  replaceValueFieldWithResult(field, result, { fieldName = 'pool', basePartNames = [] } = {}) {
    if (!field || !result) return;
    const preserved = this.captureSR5RAChangeStates(field);
    this.storeSR5RAChangeStates(field, preserved);
    const keep = [];
    for (const change of field.changes ?? []) {
      const name = String(change.name ?? '');
      const source = String(change.source ?? '');
      if (this.isSR5RAChangeName(name, source)) continue;
      if (this.looksLikeAutopilotAutosoftTerm(name)) continue;
      if (this.looksLikeNativeBaseTerm(name)) continue;
      // SR5 rebuilds Active Defense when the dialog changes. SR5-RA reconstructs
      // Full Defense from the current dialog state, so keeping native ActiveDefense
      // terms causes stale or cumulative pools.
      if (this.looksLikeNativeActiveDefenseTerm(name)) continue;

      // IMPORTANT: keep SR5.ManualOverride terms. Native SR5 attack dialogs keep
      // manual pool edits as an OVERRIDE change; removing it makes the dialog show
      // the edited pool while the final roll silently returns to the rebuilt base.
      // This is why Melee Weapon Attack honored manual pool overrides but the
      // patched Physical Defense dialog did not.
      if (this.looksLikeManualOverrideTerm(name)) {
        keep.push(change);
        continue;
      }

      keep.push(change);
    }

    field.base = 0;
    field.changes = keep;
    for (const part of result.parts ?? []) {
      const name = String(part.name ?? 'Modifier');
      const value = Number(part.value || 0);
      if (!Number.isFinite(value) || value === 0) continue;
      if (name === 'Modifier') continue;
      const base = basePartNames.includes(name);
      this.addSR5RAChange(field, name, value, { base });
    }

    const total = this.calcValueFieldTotal(field);
    field.value = total;
    field.total = total;
    field.label = field.label || (fieldName === 'pool' ? 'SR5.DicePool' : 'SR5.Value');
  }

  replaceLimitField(field, value, label = 'Limit') {
    if (!field) return;
    const numeric = Number(value);
    const limit = Number.isFinite(numeric) ? numeric : 0;
    field.base = 0;
    field.changes = (field.changes ?? []).filter(ch => this.looksLikeManualOverrideTerm(ch.name));
    if (limit > 0) this.addSR5RAChange(field, label, limit, { base: true });
    field.total = field.value = this.calcValueFieldTotal(field);
    field.label = field.label || 'SR5.Limit';
  }

  looksLikeAutopilotAutosoftTerm(name) {
    const n = String(name ?? '').trim().toLowerCase();
    if (!n) return false;

    // SR5 vehicle/drone PhysicalDefenseTest can inject a native "Evasion" term
    // into the prepared pool before SR5-RA replaces the autopilot defense base.
    // If we keep that native term, the final pool becomes:
    //   Evasion + Pilot + Evasion
    // instead of the intended:
    //   Pilot + Evasion
    // Treat exact autosoft/base labels as replaceable autopilot terms. This keeps
    // situational user modifiers, cover, thresholds, recoil/range, etc. intact,
    // while preventing duplicate autonomous-drone skill/autosoft components.
    const exactAutopilotTerms = new Set([
      'maneuvering', 'clearsight', 'stealth', 'evasion', 'targeting',
      'maneuvering autosoft', 'clearsight autosoft', 'stealth autosoft',
      'evasion autosoft', 'targeting autosoft'
    ]);
    if (exactAutopilotTerms.has(n)) return true;

    return ['maneuvering autosoft', 'clearsight autosoft', 'stealth autosoft', 'evasion autosoft', 'targeting autosoft']
      .some(term => n.includes(term));
  }

  looksLikeNativeBaseTerm(name) {
    const n = String(name ?? '').toLowerCase();
    if (!n) return false;
    // Keep optional Active Defense / Evasive Driving entries from SR5's native
    // Physical Defense dialog. Those are user-selected modifiers, not base terms.
    if (n.includes('full defense') || n.includes('evasive driving')) return false;
    const baseTerms = [
      'pilot aircraft', 'pilot ground', 'pilot water', 'pilot walker', 'pilot aerospace', 'pilot exotic',
      'perception', 'sneaking', 'reaction', 'intuition', 'pilot',
      'physical defense'
    ];
    return baseTerms.some(term => n.includes(term));
  }

  looksLikeNativeActiveDefenseTerm(name) {
    const n = String(name ?? '').toLowerCase();
    return n.includes('sr5.activedefense')
      || n.includes('active defense')
      || n.includes('full defense')
      || n.includes('evasive driving');
  }

  looksLikeManualOverrideTerm(name) {
    const n = String(name ?? '').toLowerCase();
    return n.includes('sr5.manualoverride') || n.includes('manual override');
  }



  patchNativeMountedWeaponTest(test, result, ctx) {
    const data = test.data;
    if (!data?.pool || !data?.limit) return;
    this.setDialogScopeForValueField(data.pool, test, 'pool');
    this.setDialogScopeForValueField(data.limit, test, 'limit');

    // Remove old SR5RA changes and native base skill/attribute parts, but keep native
    // weapon modifiers such as recoil, range, smartgun, ammo and user-selected dialog effects.
    this.cleanSR5RiggerAssistantChanges(data.pool, true);
    this.cleanSR5RiggerAssistantChanges(data.limit, false);

    // Pool: replace the native Automatics/Pistols/etc + attribute base with Drone Gunnery base.
    data.pool.base = 0;
    for (const part of result.parts ?? []) {
      const value = Number(part.value || 0);
      if (!value) continue;
      const name = String(part.name ?? 'Modifier');
      if (name === 'Modifier') continue;
      const isBase = name === 'Gunnery' || ['Agility', 'Logic'].includes(name) || name.includes('defaulting');
      this.addSR5RAChange(data.pool, name, value, { base: isBase });
    }

    this.addVehiclePoolWoundModifiers(data.pool, ctx.vehicle, ctx.controlMode === 'autopilot' ? null : ctx.controller, { actionKey: 'gunnery', controlMode: ctx.controlMode });

    // Limit: keep the native Accuracy and native limit modifiers, then apply only the
    // rigging-specific adjustment needed to reach the RAW final limit.
    const currentNativeLimit = this.calcValueFieldTotal(data.limit);
    let targetLimit = currentNativeLimit;
    const controlMode = ctx.controlMode;
    if (controlMode === 'remote' && Number.isFinite(ctx.dataProcessing)) {
      targetLimit = Math.min(currentNativeLimit, ctx.dataProcessing);
    } else if (controlMode === 'rigger' && Number(ctx.controlRig || 0) > 0) {
      targetLimit = currentNativeLimit + Number(ctx.controlRig || 0);
    }

    const diff = targetLimit - currentNativeLimit;
    if (diff) {
      const label = controlMode === 'remote' ? 'Data Processing cap' : 'Control Rig';
      this.addSR5RAChange(data.limit, label, diff, { base: false });
    }

    // Mark the dialog/test for debugging and future guards.
    data.sr5RiggerAssistant = {
      patched: true,
      action: 'gunnery',
      mode: this.displayMode(ctx.controlMode, ctx.initiativeMode),
      pool: result.pool,
      poolBreakdown: result.breakdown,
      nativeWeaponName: ctx.options.nativeWeaponName
    };
  }


  removeSR5HotSimModifiers(field) {
    if (!field) return;
    field.changes = (field.changes ?? []).filter(ch => {
      const name = String(ch.name ?? '');
      const source = String(ch.source ?? '');
      const localized = game.i18n?.localize?.(name) ?? name;
      const text = `${name} ${localized} ${source}`.toLowerCase();
      // Remove native SR5 hot-sim modifiers so the dialog shows only the SR5RA RAW value.
      if (name === 'SR5.HotSim') return false;
      if (text.includes('hot sim') && !this.isSR5RAChangeName(name, source)) return false;
      if (text.includes('hotsim') && !this.isSR5RAChangeName(name, source)) return false;
      return true;
    });
  }

  removeDuplicateSR5RiggerAssistantModifier(field, shortName) {
    if (!field) return;
    const full = this.sr5raLabel(shortName);
    const oldFull = `${SR5RA_OLD_LABEL}: ${shortName}`;
    field.changes = (field.changes ?? []).filter(ch => ![full, oldFull].includes(String(ch.name ?? '')));
  }

  ensureSR5RAChange(field, shortName, value) {
    if (!field || !Number.isFinite(Number(value)) || Number(value) === 0) return;
    const full = this.sr5raLabel(shortName);
    field.changes = field.changes ?? [];
    const oldFull = `${SR5RA_OLD_LABEL}: ${shortName}`;
    const existing = field.changes.find(ch => [full, oldFull].includes(String(ch.name ?? '')));
    if (existing) {
      existing.value = Number(value);
      Object.assign(existing, sr5raChange());
      existing.source = MODULE_ID;
      existing.enabled = existing.enabled !== false;
      existing.invalidated = false;
      return;
    }
    this.addSR5RAChange(field, shortName, value);
  }

  cleanSR5RiggerAssistantChanges(field, removeNativeBase = false) {
    if (!field) return;
    const preserved = this.captureSR5RAChangeStates(field);
    this.storeSR5RAChangeStates(field, preserved);
    const basePriority = Number.MIN_SAFE_INTEGER;
    field.changes = (field.changes ?? []).filter(ch => {
      const source = String(ch.source ?? '');
      const name = String(ch.name ?? '');
      if (this.isSR5RAChangeName(name, source)) return false;
      if (removeNativeBase && Number(ch.priority) <= basePriority + 1) return false;
      return true;
    });
  }

  sr5raLabel(shortName) {
    const text = String(shortName ?? 'Modifier');
    if (text.startsWith(`${SR5RA_LABEL}:`)) return text;
    if (text.startsWith(`${SR5RA_OLD_LABEL}:`)) return text.replace(SR5RA_OLD_LABEL, SR5RA_LABEL);
    return `${SR5RA_LABEL}: ${text}`;
  }

  isSR5RAChangeName(name, source = '') {
    const text = String(name ?? '');
    return source === MODULE_ID || text.startsWith(`${SR5RA_LABEL}:`) || text.startsWith(`${SR5RA_OLD_LABEL}:`);
  }

  sr5raStateKey(name) {
    let text = String(name ?? '').trim();
    if (text.startsWith(`${SR5RA_LABEL}:`)) text = text.slice(`${SR5RA_LABEL}:`.length).trim();
    if (text.startsWith(`${SR5RA_OLD_LABEL}:`)) text = text.slice(`${SR5RA_OLD_LABEL}:`.length).trim();
    return text.toLowerCase().replace(/\s+/g, ' ');
  }

  captureSR5RAChangeStates(field) {
    const states = new Map();
    for (const change of field?.changes ?? []) {
      const name = String(change.name ?? '');
      const source = String(change.source ?? '');
      if (!this.isSR5RAChangeName(name, source)) continue;
      const key = this.sr5raStateKey(name);
      if (!key) continue;
      states.set(key, {
        enabled: change.enabled !== false,
        invalidated: change.invalidated === true
      });
    }
    return states;
  }

  storeSR5RAChangeStates(field, states) {
    if (!field) return;
    try {
      Object.defineProperty(field, '_sr5raPreservedStates', {
        value: states instanceof Map ? states : new Map(),
        writable: true,
        configurable: true,
        enumerable: false
      });
    } catch (_err) {
      field._sr5raPreservedStates = states instanceof Map ? states : new Map();
    }
  }

  getPreservedSR5RAState(field, name) {
    const key = this.sr5raStateKey(name);
    if (!key) return null;
    const states = field?._sr5raPreservedStates;
    if (states instanceof Map && states.has(key)) return states.get(key);
    return null;
  }

  addSR5RAChange(field, name, value, { base = false, enabled = null } = {}) {
    if (!field || !Number.isFinite(Number(value))) return;
    field.changes = field.changes ?? [];
    const finalName = base ? name : this.sr5raLabel(name);
    const preserved = base ? null : this.getPreservedSR5RAState(field, finalName);
    const dialogState = base ? null : this.getDialogSR5RAState(field, finalName);
    const finalEnabled = enabled !== null && enabled !== undefined
      ? Boolean(enabled)
      : (dialogState ? dialogState.enabled !== false : (preserved ? preserved.enabled !== false : true));
    field.changes.push({
      name: finalName,
      value: Number(value),
      ...sr5raChange('add', base ? Number.MIN_SAFE_INTEGER : 20),
      source: MODULE_ID,
      enabled: finalEnabled,
      invalidated: preserved ? preserved.invalidated === true : false
    });
  }

  calcValueFieldTotal(field) {
    if (!field) return NaN;
    let total = Number(field.base || 0);
    // Preview only. SR5 recalculates invalidated flags on each pass.
    const sorted = [...(field.changes ?? [])].sort((a, b) => (a.priority ?? 20) - (b.priority ?? 20));
    for (const ch of sorted) {
      if (ch.enabled === false || ch.name === 'SR5.EnforcedMaximum' || ch.name === 'SR5.EnforcedMinimum') continue;
      const type = ch.type ?? SR5RA_CHANGE_TYPES[ch.mode ?? 2];
      const value = Number(ch.value || 0);
      if (!Number.isFinite(value)) continue;
      switch (type) {
        case 'add': total += value; break;
        case 'subtract': total -= value; break;
        case 'override': total = value; break;
        case 'multiply': total *= value; break;
        case 'upgrade': total = Math.max(total, value); break;
        case 'downgrade': total = Math.min(total, value); break;
      }
    }
    return Math.max(0, Math.ceil(total));
  }

  async _handleNativeActionClick(event) {
    if (!game.settings.get(MODULE_ID, 'interceptNativeDroneActions')) return;
    if (event.defaultPrevented) return;
    if (event.target?.closest?.('.sr5-ra-dialog')) return;

    const native = this.findNativeActionFromEvent(event);
    if (!native) return;

    const { action, label, vehicle, sheetApp } = native;
    const controlMode = this.detectControlMode(vehicle);
    const controller = this.getController(vehicle);

    // Safety fallback: if a non-autopilot mode needs a controller but none can be detected,
    // do not block the native SR5 roll unless the user explicitly disabled fallback.
    if (!controller && controlMode !== 'autopilot' && game.settings.get(MODULE_ID, 'fallbackToNativeWhenUnsupported')) {
      this.debug('Native action not intercepted: controller missing; falling back to SR5 native roll.', { label, action, vehicle: vehicle?.name, controlMode });
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();

    await this.rollDroneAction({
      action,
      controlMode: 'auto',
      initiativeMode: 'auto',
      vehicleType: 'auto',
      gunneryLimitType: 'accuracy',
      accuracyOverride: null,
      dataProcessingOverride: null,
      controlRigOverride: null,
      autosoftOverride: null,
      modifier: 0,
      vehicleOverride: vehicle,
      source: 'native',
      nativeActionLabel: label,
      sheetAppId: sheetApp?.appId ?? null
    });
  }

  findNativeActionFromEvent(event) {
    const target = event.target;
    if (!target?.closest) return null;

    const appEl = target.closest('.app.window-app, .app');
    if (!appEl) return null;

    const sheetApp = this.findFoundryAppFromElement(appEl);
    const vehicle = sheetApp?.object;
    if (!vehicle || !this.actorLooksVehicleOrDrone(vehicle)) return null;

    const candidates = [];
    let node = target;
    while (node && node !== appEl && candidates.length < 8) {
      if (node.innerText) candidates.push({ element: node, text: node.innerText });
      node = node.parentElement;
    }

    // Also inspect the closest row/list item because SR5 action names often live on a row,
    // while the actual click target is an icon/button inside it.
    for (const selector of ['.item', '.action', '.list-item', 'li', 'tr']) {
      const row = target.closest(selector);
      if (row?.innerText) candidates.unshift({ element: row, text: row.innerText });
    }

    for (const candidate of candidates) {
      const found = this.matchNativeActionLabel(candidate.text);
      if (found) return { ...found, vehicle, sheetApp, element: candidate.element };
    }

    return null;
  }

  findFoundryAppFromElement(appEl) {
    const rawId = appEl?.dataset?.appid || appEl?.id?.replace(/^app-/, '');
    const appId = Number(rawId);
    if (Number.isFinite(appId) && ui.windows?.[appId]) return ui.windows[appId];

    // Fallback: look for a rendered app whose root element is the same window.
    for (const app of Object.values(ui.windows ?? {})) {
      const el = app.element?.[0] ?? app.element;
      if (el === appEl) return app;
    }
    return null;
  }

  matchNativeActionLabel(text) {
    const normalized = this.normalizeActionText(text);
    if (!normalized) return null;

    for (const [label, action] of this._supportedNativeActions.entries()) {
      if (normalized.includes(label)) return { label: this.titleCase(label), action };
    }
    return null;
  }

  normalizeActionText(text) {
    return String(text ?? '')
      .toLowerCase()
      .replace(/[\n\r\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  actorLooksVehicleOrDrone(actor) {
    if (!actor) return false;
    const type = String(actor.type ?? '').toLowerCase();
    const category = String(foundry.utils.getProperty(actor, 'system.category') ?? '').toLowerCase();
    const vehicleType = foundry.utils.getProperty(actor, 'system.vehicleType');
    const vehicleSystemType = foundry.utils.getProperty(actor, 'system.vehicle.type');

    // V0.4.0: Be intentionally strict. Earlier versions inferred "vehicle"
    // from vehicle-like stats and could wrongly intercept a metahuman actor's
    // personal weapon attack. Only actors that are actually vehicles/drones or
    // that carry SR5 vehicle metadata should be intercepted.
    return type.includes('vehicle')
      || type.includes('drone')
      || category.includes('drone')
      || category.includes('vehicle')
      || Boolean(vehicleType)
      || Boolean(vehicleSystemType);
  }



  _handleRenderApplicationDiagnostic(app, html, data) {
    try {
      if (!game.settings.get(MODULE_ID, 'diagnosticTrace')) return;
      const cname = app?.constructor?.name || '';
      const id = app?.id || app?.options?.id || '';
      if (!String(cname).includes('SR5RA') && !String(id).includes('sr5-ra') && !String(cname).includes('TestDialog')) return;
      this._trace('renderApplication:diagnostic', {
        app: this.snapshotApp(app),
        html: this.snapshotHtmlDetailed(html),
        dialogState: this.snapshotDialogElement(html),
        data: this.safeSnapshot(data)
      });
    } catch (err) {
      this._trace('renderApplication:diagnostic:error', { message: err?.message, stack: err?.stack });
    }
  }

  _handleBiofeedbackDialogRenderDiagnostic(app, html, data) {
    try {
      if (!game.settings.get(MODULE_ID, 'diagnosticTrace')) return;
      this._trace('renderSR5RABiofeedbackDialog:diagnostic', {
        app: this.snapshotApp(app),
        html: this.snapshotHtmlDetailed(html),
        dialogState: this.snapshotDialogElement(html),
        data: this.safeSnapshot(data)
      });
    } catch (err) {
      this._trace('renderSR5RABiofeedbackDialog:diagnostic:error', { message: err?.message, stack: err?.stack });
    }
  }

  inspectBiofeedbackDialog() {
    const selectors = [
      '#sr5-ra-biofeedback-test-dialog',
      '.sr5-ra-biofeedback-test-dialog',
      '[id*="sr5-ra-biofeedback"]',
      '.window-app:has(.sr5-ra-biofeedback-test-form)',
      '.application:has(.sr5-ra-biofeedback-test-form)',
      'form.sr5-ra-biofeedback-test-form'
    ];
    const found = [];
    for (const selector of selectors) {
      try {
        for (const el of document.querySelectorAll(selector)) found.push({ selector, element: this.snapshotHtmlDetailed(el), dialogState: this.snapshotDialogElement(el) });
      } catch (err) {
        found.push({ selector, error: err?.message });
      }
    }
    const payload = { found, applications: this.snapshotOpenApplications() };
    this._trace('manualInspectBiofeedbackDialog', payload);
    console.log(`${MODULE_ID} DIAG | inspectBiofeedbackDialog`, payload);
    return payload;
  }

  snapshotOpenApplications() {
    const out = [];
    try {
      const apps = ui?.windows ? Object.values(ui.windows) : [];
      for (const app of apps) {
        const cname = app?.constructor?.name || '';
        const id = app?.id || app?.options?.id || '';
        if (String(cname).includes('SR5') || String(cname).includes('TestDialog') || String(id).includes('sr5') || String(id).includes('test-dialog')) {
          out.push({ app: this.snapshotApp(app), element: this.snapshotHtmlDetailed(app.element) });
        }
      }
    } catch (err) {
      out.push({ error: err?.message });
    }
    return out;
  }

  _handleRenderTestDialogDiagnostic(app, html, data) {
    const test = this.getTestFromDialogApp(app);
    if (!game.settings.get(MODULE_ID, 'diagnosticTrace') && !this.actorLooksVehicleOrDrone(test?.actor)) return;
    const element = this.normalizeHtmlElement(html);
    this.patchControlledPhysicalDefenseActiveDefenseLabels(app, element);
    this.patchNativeVehiclePushTheLimitDialog(app, element);
    this._trace('renderTestDialog', () => ({
      app: this.snapshotApp(app),
      html: this.snapshotHtml(element),
      dialogState: this.snapshotDialogElement(element),
      data: this.safeSnapshot(data)
    }));

    // Track SR5-RA modifier checkbox states before SR5 rebuilds the dialog.
    // Native SR5 modifier state is stored in form data, but SR5-RA rebuilds its
    // own pool changes every prepare pass.  We therefore remember checkbox state
    // from the DOM and re-apply it when SR5-RA re-injects the modifier.
    if (!element || element.dataset?.sr5RaDiagBound === '1') return;
    try { element.dataset.sr5RaDiagBound = '1'; } catch (_err) { /* ignore */ }

    const onFormEvent = ev => {
      this.rememberDialogSR5RAModifierToggle(app, ev);
      if (!game.settings.get(MODULE_ID, 'diagnosticTrace')) return;
      if (ev.type === 'click') {
        const text = String(ev.target?.innerText ?? ev.target?.title ?? ev.target?.ariaLabel ?? '').trim();
        const cls = String(ev.target?.className ?? '');
        if (!/roll|defense|result|submit/i.test(text) && !/roll|submit|dialog-button/i.test(cls)) return;
      }
      const eventName = ev.type === 'change' ? 'formChange' : ev.type === 'input' ? 'formInput' : 'click';
      window.setTimeout(() => {
        this._trace(`renderTestDialog:${eventName}`, () => ({
          event: {
            type: ev.type,
            targetTag: ev.target?.tagName,
            targetName: ev.target?.name,
            targetValue: ev.target?.value,
            targetChecked: ev.target?.checked,
            targetText: ev.target?.innerText
          },
          app: this.snapshotApp(app),
          dialogState: this.snapshotDialogElement(element)
        }));
      }, 0);
    };

    for (const type of ['change', 'input', 'click']) element.addEventListener(type, onFormEvent, true);
  }


  rememberDialogSR5RAModifierToggle(app, ev) {
    try {
      const target = ev?.target;
      if (!target || target.tagName !== 'INPUT' || target.type !== 'checkbox') return;
      const name = String(target.name ?? '');
      const match = name.match(/^test\.data\.(pool|limit)\.changes\.(\d+)\.enabled$/);
      if (!match) return;

      const fieldName = match[1];
      const index = Number(match[2]);
      const test = this.getTestFromDialogApp(app);
      const field = test?.data?.[fieldName];
      const change = field?.changes?.[index];
      if (!change || !this.isSR5RAChangeName(change.name, change.source)) return;
      const label = change.name;
      const scope = this.dialogScopeFromTest(test, fieldName);
      const checked = Boolean(target.checked);
      this.setDialogSR5RAState(scope, label, checked);

      change.enabled = checked;
      const total = this.calcValueFieldTotal(field);
      field.value = total;
      field.total = total;

      // SR5 compares the input with the recalculated total to detect manual
      // overrides. Sync the displayed number unless the user is editing it.
      const root = target.closest?.('form') ?? target.closest?.('.application') ?? document;
      const valueInput = root?.querySelector?.(`input[type="number"][name="test.data.${fieldName}"]`);
      if (valueInput && document.activeElement !== valueInput) {
        valueInput.value = String(total);
        valueInput.setAttribute('value', String(total));
      }

      this._trace('sr5raModifierToggleCaptured', {
        scope,
        fieldName,
        index,
        label,
        checked,
        eventType: ev.type
      });
    } catch (err) {
      console.warn(`${MODULE_ID} | failed to remember SR5-RA modifier toggle`, err);
    }
  }

  dialogScopeFromTest(test, fieldName = 'pool') {
    const data = test?.data ?? {};
    const parts = [
      test?.constructor?.name ?? 'Test',
      data.previousMessageId ?? data.messageUuid ?? data.sourceItemUuid ?? data.sourceUuid ?? '',
      test?.actor?.uuid ?? data.targetUuids?.[0] ?? '',
      fieldName
    ].filter(Boolean);
    return parts.join('|') || `${fieldName}|global`;
  }

  setDialogScopeForValueField(field, test, fieldName = 'pool') {
    if (!field) return;
    const scope = this.dialogScopeFromTest(test, fieldName);
    try {
      Object.defineProperty(field, '_sr5raDialogScope', {
        value: scope,
        writable: true,
        configurable: true,
        enumerable: false
      });
    } catch (_err) {
      field._sr5raDialogScope = scope;
    }
  }

  dialogSR5RAStateKey(scope, name) {
    return `${scope}|${this.sr5raStateKey(name)}`;
  }

  setDialogSR5RAState(scope, name, enabled) {
    if (!scope || !name) return;
    this._dialogSR5RAChangeStates.set(this.dialogSR5RAStateKey(scope, name), {
      enabled: enabled !== false,
      timestamp: Date.now()
    });
  }

  getDialogSR5RAState(field, name) {
    const scope = field?._sr5raDialogScope;
    if (!scope || !name) return null;
    const state = this._dialogSR5RAChangeStates.get(this.dialogSR5RAStateKey(scope, name));
    return state ?? null;
  }

  normalizeHtmlElement(html) {
    if (!html) return null;
    if (html instanceof HTMLElement) return html;
    if (html?.[0] instanceof HTMLElement) return html[0];
    if (html?.element instanceof HTMLElement) return html.element;
    if (html?.element?.[0] instanceof HTMLElement) return html.element[0];
    return null;
  }

  getTestFromDialogApp(app) {
    return app?.test ?? app?._test ?? app?.successTest ?? app?._successTest ?? app?.object?.test ?? app?.object?._test ?? null;
  }

  patchControlledPhysicalDefenseActiveDefenseLabels(app, element) {
    try {
      if (!element) return;
      const test = this.getTestFromDialogApp(app);
      if (!test || test.constructor?.name !== 'PhysicalDefenseTest') return;
      const vehicle = test.actor;
      if (!vehicle || !this.actorLooksVehicleOrDrone(vehicle)) return;
      const controlMode = this.detectControlMode(vehicle);
      const bonus = this.evasiveDrivingBonus({ vehicle, controlMode, controller: this.getController(vehicle) });

      const update = () => {
        for (const select of Array.from(element.querySelectorAll('select'))) {
          for (const option of Array.from(select.options ?? [])) {
            const text = String(option.textContent ?? '');
            if (option.value !== 'full_defense' && !/full\s+defense/i.test(text)) continue;
            option.title = 'Evasive Driving costs 10 Initiative and cannot be used against ramming (SR5 p. 205).';
            option.textContent = `(+${bonus}) ${text.replace(/^\s*\([+-]?\d+\)\s*/, '')}`;
          }
        }
      };

      update();
      window.setTimeout(update, 0);
      window.setTimeout(update, 50);
    } catch (err) {
      console.warn(`${MODULE_ID} | failed to patch Active Defense labels`, err);
    }
  }

  // SR5 rebuilds a fresh test from the chat card. Its Edge actions skip
  // prepareBaseValues, so the dialog's instance wrappers are no longer present.
  patchChatEdgeOptions(options) {
    const methods = new Map([
      [game.i18n.localize('SR5.SecondChance'), 'executeWithSecondChance'],
      [game.i18n.localize('SR5.PushTheLimit'), 'executeWithPushTheLimit']
    ]);
    const assistant = this;
    for (const option of options ?? []) {
      const execute = methods.get(option?.name);
      const original = option?.callback;
      if (!execute || typeof original !== 'function' || original.sr5RAEdge) continue;
      option.callback = async function(entry, ...args) {
        const id = entry?.dataset?.messageId ?? entry?.[0]?.dataset?.messageId
          ?? (typeof entry?.data === 'function' ? entry.data('messageId') : undefined);
        const message = game.messages?.get(id);
        const data = assistant.savedSR5TestData(message);
        const info = data?.action?.sr5RiggerAssistant ?? data?.sr5RiggerAssistant;
        if (!info?.patched || !['pilot', 'perception', 'infiltration', 'gunnery', 'defense', 'fullDefense'].includes(info.action)) {
          return original.call(this, entry, ...args);
        }
        return assistant.rerollVehicleEdge(message, data, info, execute);
      };
      option.callback.sr5RAEdge = true;
    }
  }

  // SR5 0.36 can restore the bar's mode instead of the card's. Use the
  // actual Foundry audience, including private subsets of the GM accounts.
  preserveChatEdgeAudience(test, message) {
    const ids = message.whisper ?? message._source?.whisper ?? [];
    const blind = Boolean(message.blind ?? message._source?.blind);
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id)) return false;
    const prepare = test._prepareMessageData;
    if (typeof prepare !== 'function') return !blind && !ids.length;

    let whisper = ids.slice();
    if (whisper.length && !message.isAuthor) {
      // Foundry grants authors implicit visibility, except blind players.
      // When the GM takes over, that author becomes an ordinary recipient.
      const authorId = message.author?.id ?? message._source?.author;
      if (!authorId) return false;
      if (blind && !message.author?.isGM) whisper = whisper.filter(id => id !== authorId);
      else if (!whisper.includes(authorId)) whisper.push(authorId);
    }
    if (blind && !whisper.length) return false;
    const speaker = message.speaker ?? message._source?.speaker;
    const originalSpeaker = speaker && { ...speaker };
    const self = whisper.length === 1 && whisper[0] === game.user.id;
    const rollMode = blind ? 'blind' : !whisper.length ? 'public' : self ? 'self' : 'gm';
    test.data.options = { ...test.data.options, rollMode };

    // Restore these fields after SR5's preparation. Suppress the second
    // application of a mode by ChatMessage.create on this reroll alone.
    Object.defineProperty(test, '_rollMode', { configurable: true, value: undefined });
    test._prepareMessageData = async function(...args) {
      const data = await prepare.apply(this, args);
      data.whisper = whisper.slice();
      data.blind = blind;
      if (originalSpeaker) data.speaker = { ...originalSpeaker };
      if (message.style !== undefined) data.style = message.style;
      return data;
    };
    // SR5 reconstructs a separate Dice So Nice audience from the mode.
    // It cannot express a restricted list of recipients.
    if (whisper.length) test.rollDiceSoNice = () => {};
    return true;
  }

  // Each writer adds a distinct, non-numeric key. Foundry merges the paths on
  // the server. A read after the write gives both tabs the same first key in
  // server insertion order, even when their local collections lag behind.
  async readChatEdgeDocument(doc) {
    const cls = doc.constructor;
    const [fresh] = await cls.database.get(cls, { query: { _id: doc.id } }, game.user);
    if (!fresh || fresh.id !== doc.id) throw new Error('Edge document unavailable.');
    return fresh;
  }

  currentChatEdgeClaim(message) {
    const claims = message.getFlag(MODULE_ID, 'chatEdgeClaims');
    let id = 'start', userId;
    // A successor is permitted only after an interruption. Never expire a
    // live writer on a timer, even when the dice animation takes a long time.
    for (let i = 0; claims?.[id]; i++) {
      const next = Object.keys(claims[id])[0];
      if (!next || i >= Object.keys(claims).length) throw new Error('Invalid Edge claim.');
      userId = claims[id][next];
      id = next;
    }
    return { id, userId };
  }

  async claimChatEdge(message, previous, driver, execute) {
    const id = 'c' + foundry.utils.randomID();
    await message.setFlag(MODULE_ID, 'chatEdgeClaims.' + previous.id + '.' + id, game.user.id);
    const fresh = await this.readChatEdgeDocument(message);
    const prior = fresh.getFlag(MODULE_ID, 'chatEdgeSpent');
    if (this.currentChatEdgeClaim(fresh).id !== id || prior?.status === 'applied') return null;
    if (prior && (prior.version !== 2 || prior.execute !== execute || prior.controllerUuid !== driver.uuid)) return null;
    const receipt = { status: 'applying', version: 2, id, userId: game.user.id, controllerUuid: driver.uuid, execute };
    await message.setFlag(MODULE_ID, 'chatEdgeSpent', receipt);
    return receipt;
  }

  async ownsChatEdgeClaim(message, receipt) {
    const fresh = await this.readChatEdgeDocument(message);
    const state = fresh.getFlag(MODULE_ID, 'chatEdgeSpent');
    return this.currentChatEdgeClaim(fresh).id === receipt.id && state?.id === receipt.id && state.status === 'applying';
  }

  async debitChatEdge(driver, message, receipt) {
    // Different cards can draw on the same balance. Only the first request
    // on this actor may submit an absolute SR5 Edge value. A retry of an
    // interrupted card reuses its slot, including after a change of author.
    const slot = 'c' + message.id;
    const key = 'chatEdgeQueue.' + slot;
    const debit = 'chatEdgeDebits.' + message.id;
    const prefix = 'flags.' + MODULE_ID + '.';
    await driver.setFlag(MODULE_ID, key, receipt.id);
    try {
      const account = driver.isToken ? driver : await this.readChatEdgeDocument(driver);
      const queue = account.getFlag(MODULE_ID, 'chatEdgeQueue') ?? {};
      if (queue[slot] !== receipt.id || !await this.ownsChatEdgeClaim(message, receipt)) return false;
      if (account.getFlag(MODULE_ID, debit)) return false;
      const { value } = this.getAvailableEdge(driver);
      const { uses } = this.getAvailableEdge(account);
      if (Object.keys(queue)[0] !== slot || !(value > 0 && uses > 0)) {
        await message.setFlag(MODULE_ID, 'chatEdgeSpent', { ...receipt, status: 'deferred' });
        return false;
      }
      // SR5Actor.useEdge(-1), payment proof and slot release in ONE update.
      // A stale local balance must not suppress the authoritative change.
      await driver.update({
        system: { attributes: { edge: { uses: Math.min(value, uses - 1) } } },
        [prefix + debit]: { execute: receipt.execute, id: receipt.id },
        [prefix + 'chatEdgeQueue.-=' + slot]: null
      }, { diff: false });
      return driver.getFlag(MODULE_ID, debit)?.id === receipt.id;
    } finally {
      if (driver.getFlag(MODULE_ID, key) === receipt.id) await driver.unsetFlag(MODULE_ID, key);
    }
  }

  chatEdgeResult(message) {
    for (const result of game.messages.values()) {
      if (result.getFlag?.(MODULE_ID, 'chatEdgeSource') === message.id) return result;
    }
  }

  async finishChatEdge(message, driver, receipt, result) {
    if (!result || !await this.ownsChatEdgeClaim(message, receipt)) return false;
    await message.setFlag(MODULE_ID, 'chatEdgeSpent', { ...receipt, status: 'applied', resultId: result.id });
    const saved = (await this.readChatEdgeDocument(message)).getFlag(MODULE_ID, 'chatEdgeSpent');
    if (saved?.status !== 'applied' || saved.resultId !== result.id) return false;
    await driver.unsetFlag(MODULE_ID, 'chatEdgeDebits.' + message.id);
    return true;
  }

  async rerollVehicleEdge(message, data, info, execute) {
    // On secure origins, a second tab of this browser can distinguish a
    // running request from a reconnect without showing a recovery prompt.
    const locks = globalThis.navigator?.locks;
    if (locks) {
      const name = [MODULE_ID, game.world.id, 'chat-edge', message.id].join('/');
      return locks.request(name, { ifAvailable: true }, lock => lock
        ? this.performVehicleEdgeReroll(message, data, info, execute)
        : ui.notifications.warn('SR5-RA: Another tab is already handling this roll.'));
    }
    return this.performVehicleEdgeReroll(message, data, info, execute);
  }

  async performVehicleEdgeReroll(message, data, info, execute) {
    const warn = text => ui.notifications.warn('SR5-RA: ' + text);
    const busy = () => warn('Edge was already used or is pending for this test.');
    if (info.controlMode === 'autopilot' || !info.controllerUuid) return warn('No original controller is recorded for this test.');
    const canSubmit = () => message.isContentVisible !== false && (message.isAuthor ||
      (game.user.isGM && this.primaryActiveGM()?.id === game.user.id &&
        (message.author?.active === false || (message.blind && message.author?.isGM === false))));
    if (!canSubmit()) return warn('Only the original roller, or the primary GM for a blind or disconnected roller, can spend Edge here.');
    this._pendingChatEdge ??= new Set();
    if (this._pendingChatEdge.has(message.id) || message.getFlag(MODULE_ID, 'chatEdgeSource') ||
        data.pushTheLimit || data.secondChance ||
        data.pool?.changes?.some(c => c.name === 'SR5.SecondChance' || c.name === 'SR5.PushTheLimit')) return busy();
    this._pendingChatEdge.add(message.id);
    try {
      const fresh = await this.readChatEdgeDocument(message);
      const previous = this.currentChatEdgeClaim(fresh);
      const prior = fresh.getFlag(MODULE_ID, 'chatEdgeSpent');
      if (fresh.isContentVisible === false) return busy();
      if (prior?.status === 'applied') {
        // A disconnect can also land between confirmation and cleanup.
        const actor = game.actors.get(info.controllerUuid.split('.').at(-1));
        const key = 'chatEdgeDebits.' + message.id;
        if (prior.version === 2 && prior.resultId && actor?.uuid === prior.controllerUuid &&
            (actor.isOwner || game.user.isGM) && actor.getFlag(MODULE_ID, key)?.execute === prior.execute) {
          await actor.unsetFlag(MODULE_ID, key);
        }
        return busy();
      }
      if (prior && (!['applying', 'deferred'].includes(prior.status) || prior.version !== 2 || prior.controllerUuid !== info.controllerUuid ||
          prior.execute !== execute || !previous.userId)) return busy();
      const deferred = prior?.status === 'deferred' && prior.id === previous.id;
      const resumeSelf = !deferred && previous.userId === game.user.id;
      if (previous.userId && !deferred && !resumeSelf &&
          !Array.from(game.users).some(u => u.id === previous.userId && u.active === false)) return busy();

      const test = message.test;
      if (typeof test?.[execute] !== 'function' || typeof test.populateDocuments !== 'function' ||
          typeof test._prepareMessageData !== 'function' || !this.preserveChatEdgeAudience(test, fresh)) {
        return warn('SR5 could not restore the original test or its audience.');
      }
      const last = test.rolls?.at(-1);
      if (execute === 'executeWithSecondChance' && last && last.poolThrown <= last.hits) {
        return warn('There are no failed dice to reroll.');
      }
      await test.populateDocuments();
      const vehicle = test.actor;
      if (!vehicle || !this.actorLooksVehicleOrDrone(vehicle) || vehicle.uuid !== info.vehicleUuid ||
          (info.nativeWeaponUuid && test.item?.uuid !== info.nativeWeaponUuid)) return warn('The original vehicle or weapon is unavailable.');
      const driver = this.getController(vehicle);
      const authorized = () => driver?.uuid === info.controllerUuid && this.getController(vehicle)?.uuid === driver.uuid &&
        (game.user.isGM || (vehicle.isOwner && driver.isOwner)) && message.isContentVisible !== false;
      if (!authorized()) return warn('Check the original controller and ownership.');
      const account = prior && !driver.isToken ? await this.readChatEdgeDocument(driver) : driver;
      const proof = account.getFlag(MODULE_ID, 'chatEdgeDebits.' + message.id);
      if (proof && (!prior || proof.execute !== execute)) return busy();
      const existing = prior && this.chatEdgeResult(message);
      if (existing && canSubmit()) {
        if (!proof || !await this.finishChatEdge(message, driver, prior, existing)) return busy();
        return existing;
      }
      if (resumeSelf) {
        // A reconnect and a second live session have the same Foundry user.
        // Never infer a disconnection from elapsed time or take over silently.
        const DialogV2 = foundry.applications?.api?.DialogV2;
        if (!DialogV2?.confirm || !await DialogV2.confirm({
          window: { title: 'Resume interrupted vehicle Edge?' },
          content: '<p>Only continue if the previous roll has stopped and its window is closed. ' +
            'Check that no result has appeared in chat.</p><p>' +
            (proof ? 'The point is already paid. Resume without spending again?' : 'No payment is recorded. Resume and spend one Edge?') + '</p>',
          rejectClose: false
        })) return busy();
        const current = await this.readChatEdgeDocument(message);
        if (current.isContentVisible === false || this.currentChatEdgeClaim(current).id !== previous.id ||
            current.getFlag(MODULE_ID, 'chatEdgeSpent')?.status === 'applied' || this.chatEdgeResult(message)) return busy();
      }
      if (!proof && !(this.getAvailableEdge(driver).uses > 0)) return warn('Check the original controller’s available Edge.');
      // A paid defense does not need another ten initiative to spend Edge.
      const paid = message.getFlag(MODULE_ID, 'fullDefenseInitiativeApplied');
      if (data.type === 'PhysicalDefenseTest' && paid?.status === 'applied' &&
          paid.vehicleUuid === vehicle.uuid && paid.initiativeActorUuid === driver.uuid &&
          this.isFullDefenseInitiativeResult(test, message)) {
        test.data.iniMod = 0;
        test.data.activeDefense = '';
      }
      this.configureNativeVehicleControllerEdge(test, info);
      if (proof) {
        // The last point may already be paid. Supply it only to SR5's
        // synchronous eligibility check, preserving all other native checks.
        test.__sr5RAEdgeController = new Proxy(driver, { get(target, key) {
          return key === 'getEdge' ? () => ({ value: target.getEdge().value, uses: 1 }) : Reflect.get(target, key, target);
        } });
      }
      let receipt;
      const prepare = test._prepareMessageData.bind(test);
      test._prepareMessageData = async (...args) => {
        const card = await prepare(...args);
        if (!receipt || !await this.ownsChatEdgeClaim(message, receipt)) throw new Error('Edge reservation lost.');
        card.flags ??= {};
        (card.flags[MODULE_ID] ??= {}).chatEdgeSource = message.id;
        return card;
      };
      // Only reserve after SR5 has accepted the roll. Never pay for ammo,
      // progressive recoil or initiative a second time.
      test.consumeDocumentRessources = async () => {
        if (receipt || !canSubmit() || !authorized() || test.actor?.uuid !== vehicle.uuid ||
            !(test.data?.pushTheLimit || test.data?.secondChance)) return false;
        receipt = await this.claimChatEdge(message, previous, driver, execute);
        if (!receipt || !await this.ownsChatEdgeClaim(message, receipt) || !authorized()) return false;
        if (!proof && !await this.debitChatEdge(driver, message, receipt)) {
          receipt = null;
          warn('Controller busy or out of Edge. Check the last roll before retrying.');
          return false;
        }
        if (execute === 'executeWithPushTheLimit' && test.data.pushTheLimit && test.data.limit) {
          test.data.limit = { ...test.data.limit, base: 0, value: 0, total: 0, changes: [] };
        }
        return true;
      };
      // SR5 already counted this attack on the original defense. Suppress only
      // the counter update on this restored test, leaving new attacks alone.
      if (data.type === 'PhysicalDefenseTest') test.applyActorEffectsForDefense = async () => {};
      const outcome = await test[execute]();
      if (receipt && !await this.finishChatEdge(message, driver, receipt, this.chatEdgeResult(message))) {
        return warn('Edge pending. Check the controller and the chat result before resuming.');
      }
      return outcome;
    } catch (error) {
      console.warn(MODULE_ID + ' | Could not complete chat Edge action', error);
      warn('Check the controller’s Edge and the chat result before retrying.');
    } finally {
      this._pendingChatEdge.delete(message.id);
    }
  }

  configureNativeVehicleControllerEdge(test, info = null) {
    const vehicle = test?.actor;
    if (!vehicle || !this.actorLooksVehicleOrDrone(vehicle)) return;

    const context = info ?? test.data?.action?.sr5RiggerAssistant ?? test.data?.sr5RiggerAssistant ?? {};
    const controlMode = context.controlMode ?? this.detectControlMode(vehicle);
    const controller = controlMode === 'autopilot' ? null : this.getController(vehicle);
    test.__sr5RAEdgeControlMode = controlMode;
    test.__sr5RAEdgeController = controller;

    if (controlMode === 'autopilot') {
      test.data.pushTheLimit = false;
      if (test.data?.pool?.changes) {
        test.data.pool.changes = test.data.pool.changes.filter(change => {
          const name = String(change.name ?? change.label ?? '');
          return !name.includes('PushTheLimit') && !name.toLowerCase().includes('push the limit');
        });
      }
    }

    if (test.__sr5RAControllerEdgeWrapped) return;
    test.__sr5RAControllerEdgeWrapped = true;

    const wrapSync = (methodName) => {
      const original = test[methodName];
      if (typeof original !== 'function') return;
      test[methodName] = function(...args) {
        const edgeActor = this.__sr5RAEdgeController;
        if (!edgeActor || this.__sr5RAEdgeControlMode === 'autopilot') return original.apply(this, args);
        const vehicleActor = this.actor;
        try {
          this.actor = edgeActor;
          return original.apply(this, args);
        } finally {
          this.actor = vehicleActor;
        }
      };
    };

    wrapSync('applyPushTheLimit');
    wrapSync('canConsumeDocumentResources');

    // RangedAttackTest also consumes ammo and adds progressive recoil in this
    // method. Never swap test.actor across an await or charge recoil to a driver.
    const consume = test.consumeDocumentRessources;
    if (typeof consume !== 'function') return;
    const assistant = this;
    test.consumeDocumentRessources = async function(...args) {
      // The drone may have lost its shared Targeting while the dialog was open.
      if (this.__sr5RATargetingUnavailable) return false;
      if (!assistant.validateRollInputs(this.actor, { ...context, ...this.__sr5RAInitialShot }, this.item)) return false;
      const spendsEdge = this.hasPushTheLimit || this.hasSecondChance || this.data?.pushTheLimit || this.data?.secondChance;
      if (!spendsEdge) return consume.apply(this, args);
      const driver = this.__sr5RAEdgeController;
      if (!driver || this.__sr5RAEdgeControlMode === 'autopilot') return false;

      // Route only the two Edge methods. Bind other methods to the real Foundry
      // document so native updates, including recoil, retain their receiver.
      const actor = new Proxy(this.actor, {
        get(vehicle, key) {
          const owner = key === 'getEdge' || key === 'useEdge' ? driver : vehicle;
          const value = owner[key];
          return typeof value === 'function' ? value.bind(owner) : value;
        }
      });
      const scopedTest = Object.create(this, { actor: { value: actor } });
      return consume.apply(scopedTest, args);
    };
  }

  patchNativeVehiclePushTheLimitDialog(app, element) {
    try {
      const test = this.getTestFromDialogApp(app);
      const vehicle = test?.actor;
      if (!test || !vehicle || !this.actorLooksVehicleOrDrone(vehicle)) return;
      const info = test.data?.action?.sr5RiggerAssistant ?? test.data?.sr5RiggerAssistant;
      if (!info?.patched && !info?.sequenceTargetUuids?.length) return;

      this.configureNativeVehicleControllerEdge(test, info);
      const input = element?.querySelector?.('input[name="test.data.pushTheLimit"]');
      if (!input) return;

      const controlMode = test.__sr5RAEdgeControlMode ?? this.detectControlMode(vehicle);
      const controller = test.__sr5RAEdgeController;
      const row = input.closest?.('.form-group, .toggle-checkbox-row, li, div');
      const label = row?.querySelector?.('label');

      if (controlMode === 'autopilot' || !controller) {
        input.checked = false;
        input.disabled = true;
        input.setAttribute('data-tooltip', 'SR5-RA: Push The Limit is unavailable in autopilot mode.');
        test.data.pushTheLimit = false;
        if (label) label.textContent = 'Push The Limit (unavailable in autopilot)';
        return;
      }

      const edge = this.getAvailableEdge(controller);
      input.disabled = false;
      input.removeAttribute('data-tooltip');
      if (label) {
        const base = String(label.textContent ?? 'Push The Limit').replace(/\s*\([^)]*\)\s*$/, '').trim();
        label.textContent = `${base} (${edge.uses}/${edge.value})`;
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | failed to patch native vehicle Push The Limit controls`, err);
    }
  }

  snapshotHtml(html) {
    const el = this.normalizeHtmlElement(html);
    if (!el) return null;
    return {
      tag: el.tagName,
      id: el.id,
      className: String(el.className ?? ''),
      text: String(el.innerText ?? '').slice(0, 1200),
      dataset: this.safeSnapshot(el.dataset ? Object.fromEntries(Object.entries(el.dataset)) : {})
    };
  }

  snapshotHtmlDetailed(html) {
    const el = this.normalizeHtmlElement(html);
    if (!el) return null;
    let rect = null;
    let computed = null;
    try {
      const r = el.getBoundingClientRect?.();
      rect = r ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null;
    } catch (err) { rect = { error: err?.message }; }
    try {
      const cs = globalThis.getComputedStyle ? getComputedStyle(el) : null;
      computed = cs ? {
        display: cs.display,
        position: cs.position,
        resize: cs.resize,
        overflow: cs.overflow,
        overflowX: cs.overflowX,
        overflowY: cs.overflowY,
        width: cs.width,
        height: cs.height,
        minWidth: cs.minWidth,
        minHeight: cs.minHeight,
        padding: cs.padding,
        background: cs.backgroundColor,
        color: cs.color
      } : null;
    } catch (err) { computed = { error: err?.message }; }
    const parent = el.parentElement;
    const win = el.closest?.('.window-app, .application, [id^="test-dialog"], [id*="sr5-ra"]');
    return {
      tag: el.tagName,
      id: el.id,
      className: String(el.className ?? ''),
      text: String(el.innerText ?? el.textContent ?? '').slice(0, 2000),
      dataset: this.safeSnapshot(el.dataset ? Object.fromEntries(Object.entries(el.dataset)) : {}),
      rect,
      computed,
      parent: parent ? { tag: parent.tagName, id: parent.id, className: String(parent.className ?? '') } : null,
      closestWindow: win && win !== el ? { tag: win.tagName, id: win.id, className: String(win.className ?? ''), text: String(win.innerText ?? '').slice(0, 600) } : null,
      htmlStart: String(el.outerHTML ?? '').slice(0, 3000)
    };
  }

  snapshotDialogElement(html) {
    const el = this.normalizeHtmlElement(html);
    if (!el) return null;
    const fields = [];
    for (const input of Array.from(el.querySelectorAll('input, select, textarea, button')).slice(0, 120)) {
      fields.push({
        tag: input.tagName,
        type: input.type,
        name: input.name,
        value: input.value,
        checked: input.checked,
        disabled: input.disabled,
        className: String(input.className ?? ''),
        title: input.title,
        text: String(input.innerText ?? input.textContent ?? '').trim().slice(0, 300),
        selectedText: input.tagName === 'SELECT' ? String(input.selectedOptions?.[0]?.textContent ?? '').trim() : undefined
      });
    }
    const sections = [];
    for (const heading of Array.from(el.querySelectorAll('h1,h2,h3,h4,label,.title,.form-group,.window-title')).slice(0, 80)) {
      const text = String(heading.innerText ?? heading.textContent ?? '').trim();
      if (text) sections.push(text.slice(0, 300));
    }
    return { fields, sections };
  }

  snapshotChatHook(document, data = null, options = null, userId = null) {
    return {
      userId,
      document: this.snapshotChatMessage(document),
      data: this.safeSnapshot(data),
      options: this.safeSnapshot(options)
    };
  }

  snapshotChatMessage(message) {
    if (!message) return null;
    const flags = message.flags ?? message._source?.flags ?? {};
    const speaker = message.speaker ?? message._source?.speaker ?? null;
    const content = message.content ?? message._source?.content ?? '';
    return {
      id: message.id,
      uuid: message.uuid,
      type: message.type,
      speaker: this.safeSnapshot(speaker),
      contentText: String(content).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000),
      contentHtmlStart: String(content).slice(0, 2000),
      flags: this.safeSnapshot(flags)
    };
  }

  exportDiagnosticTraceFile(filename = null) {
    const payload = this.diagnosticTraceSnapshot();
    const text = JSON.stringify(payload, null, 2);
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || `sr5-rigger-opposed-defense-trace-${new Date().toISOString().replaceAll(':', '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    console.log(`${MODULE_ID} DIAG | trace file exported`, a.download, payload);
    return payload;
  }

  // Hot hooks can defer expensive document and DOM snapshots until tracing is enabled.
  _trace(stage, data = {}) {
    try {
      if (!game.settings.get(MODULE_ID, 'diagnosticTrace')) return;
      const entry = {
        time: new Date().toISOString(),
        stage,
        data: this.safeSnapshot(typeof data === 'function' ? data() : data)
      };
      this._diagnosticTrace.push(entry);
      if (this._diagnosticTrace.length > 1000) this._diagnosticTrace.shift();
      console.groupCollapsed(`${MODULE_ID} DIAG | ${stage}`);
      console.log(entry.data);
      console.groupEnd();
    } catch (err) {
      console.warn(`${MODULE_ID} DIAG | trace failed`, stage, err);
    }
  }

  diagnosticTraceSnapshot() {
    // safeSnapshot bounds nested arrays at 50. Preserve every entry in the
    // already bounded trace, including the latest event that prompted export.
    return this._diagnosticTrace.map(entry => this.safeSnapshot(entry));
  }

  exportDiagnosticTrace() {
    const payload = this.diagnosticTraceSnapshot();
    console.log(`${MODULE_ID} DIAG | export`, payload);
    return payload;
  }

  clearDiagnosticTrace() {
    this._diagnosticTrace = [];
    this._biofeedbackPromptedMessages = new Set();
    console.log(`${MODULE_ID} DIAG | trace cleared`);
  }

  safeSnapshot(value, depth = 0, seen = new WeakSet()) {
    if (value === null || value === undefined) return value;
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
    if (depth > 5) return '[MaxDepth]';
    if (typeof value !== 'object') return String(value);
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    if (Array.isArray(value)) return value.slice(0, 50).map(v => this.safeSnapshot(v, depth + 1, seen));
    if (value instanceof Map) return Array.from(value.entries()).slice(0, 50).map(([k, v]) => [this.safeSnapshot(k, depth + 1, seen), this.safeSnapshot(v, depth + 1, seen)]);
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 80)) {
      if (['parent','sheet','apps','children','_source'].includes(k)) continue;
      out[k] = this.safeSnapshot(v, depth + 1, seen);
    }
    return out;
  }

  snapshotActor(actor) {
    if (!actor) return null;
    return {
      uuid: actor.uuid,
      id: actor.id,
      name: actor.name,
      type: actor.type,
      category: foundry.utils.getProperty(actor, 'system.category'),
      vehicleType: foundry.utils.getProperty(actor, 'system.vehicleType'),
      controlMode: this.detectControlMode(actor),
      controller: this.getController(actor)?.name ?? null,
      stats: {
        pilot: this.getVehiclePilot(actor),
        handling: this.getLimit(actor, 'handling', null),
        speed: this.getLimit(actor, 'speed', null),
        sensor: this.getLimit(actor, 'sensor', null),
        body: this.getLimit(actor, 'body', null),
        armor: this.getLimit(actor, 'armor', null)
      },
      autosofts: this.snapshotAutosofts(actor)
    };
  }

  snapshotAutosofts(actor) {
    const names = ['maneuvering','clearsight','stealth','evasion','targeting'];
    const out = {};
    for (const n of names) out[n] = this.getAutosoftRating(actor, n);
    return out;
  }

  snapshotItem(item) {
    if (!item) return null;
    return {
      uuid: item.uuid,
      id: item.id,
      name: item.name,
      type: item.type,
      actionType: foundry.utils.getProperty(item, 'system.action.type'),
      actionCategory: foundry.utils.getProperty(item, 'system.action.category'),
      actionSkill: foundry.utils.getProperty(item, 'system.action.skill'),
      actionAttribute: foundry.utils.getProperty(item, 'system.action.attribute'),
      systemType: foundry.utils.getProperty(item, 'system.type'),
      category: foundry.utils.getProperty(item, 'system.category'),
      accuracy: this.getWeaponAccuracyFromItem(item),
      rating: this.firstNumber(item, ['system.technology.rating','system.rating','system.rating.value'])
    };
  }

  snapshotActionRoll(action) {
    if (!action) return null;
    return {
      test: action.test,
      type: action.type,
      skill: action.skill,
      spec: action.spec,
      attribute: action.attribute,
      attribute2: action.attribute2,
      limit: this.safeSnapshot(action.limit),
      threshold: this.safeSnapshot(action.threshold),
      mod: action.mod,
      dice_pool_mod: this.safeSnapshot(action.dice_pool_mod),
      sr5RiggerAssistant: this.safeSnapshot(action.sr5RiggerAssistant)
    };
  }

  snapshotTest(test) {
    if (!test) return null;
    return {
      className: test.constructor?.name,
      ownKeys: Object.keys(test).slice(0, 100),
      protoKeys: Object.getOwnPropertyNames(Object.getPrototypeOf(test) ?? {}).slice(0, 100),
      actor: this.snapshotActor(test.actor),
      item: this.snapshotItem(test.item),
      opposed: this.safeSnapshot(test.opposed ?? test._opposed ?? test.againstData ?? test._againstData ?? null),
      data: {
        title: test.data?.title,
        action: this.snapshotActionRoll(test.data?.action),
        pool: this.snapshotValueField(test.data?.pool),
        limit: this.snapshotValueField(test.data?.limit),
        threshold: this.snapshotValueField(test.data?.threshold),
        values: this.safeSnapshot(test.data?.values),
        against: this.safeSnapshot(test.data?.against),
        againstData: this.safeSnapshot(test.data?.againstData),
        opposed: this.safeSnapshot(test.data?.opposed),
        activeDefense: this.safeSnapshot(test.data?.activeDefense),
        iniMod: this.safeSnapshot(test.data?.iniMod),
        initiativeModifier: this.safeSnapshot(test.initiativeModifier),
        cover: this.safeSnapshot(test.data?.cover),
        selectedTargets: this.safeSnapshot(test.data?.selectedTargets),
        incomingDamage: this.safeSnapshot(test.data?.incomingDamage)
      }
    };
  }

  snapshotValueField(field) {
    if (!field) return null;
    return {
      base: field.base,
      value: field.value,
      total: this.calcValueFieldTotal(field),
      label: field.label,
      attribute: field.attribute,
      changes: this.safeSnapshot(field.changes)
    };
  }

  snapshotResult(result) {
    if (!result) return null;
    return {
      pool: result.pool,
      limit: result.limit,
      threshold: result.threshold,
      breakdown: result.breakdown,
      parts: this.safeSnapshot(result.parts)
    };
  }

  snapshotContext(ctx) {
    if (!ctx) return null;
    return {
      vehicle: this.snapshotActor(ctx.vehicle),
      controller: this.snapshotActor(ctx.controller),
      controlMode: ctx.controlMode,
      initiativeMode: ctx.initiativeMode,
      vehicleType: ctx.vehicleType,
      controlRig: ctx.controlRig,
      dataProcessing: ctx.dataProcessing,
      options: this.safeSnapshot(ctx.options)
    };
  }

  snapshotApp(app) {
    if (!app) return null;
    const test = app.test ?? app._test ?? app.successTest ?? app._successTest ?? app.object?.test ?? app.object?._test ?? null;
    const actor = app.actor ?? test?.actor ?? app.object?.actor ?? app.object ?? null;
    const item = app.item ?? test?.item ?? app.object?.item ?? null;
    return {
      id: app.id,
      appId: app.appId,
      title: app.title,
      constructor: app.constructor?.name,
      ownKeys: Object.keys(app).slice(0, 80),
      protoKeys: Object.getOwnPropertyNames(Object.getPrototypeOf(app) ?? {}).slice(0, 80),
      actor: this.snapshotActor(actor),
      item: this.snapshotItem(item),
      test: this.snapshotTest(test),
      objectType: app.object?.constructor?.name,
      object: this.safeSnapshot(app.object),
      data: this.safeSnapshot(app.data),
      options: this.safeSnapshot(app.options)
    };
  }

  pendingSummary(map, actor) {
    if (!map) return [];
    const now = Date.now();
    return Array.from(map.entries()).map(([key, entry]) => ({
      key,
      action: entry.action,
      itemName: entry.itemName,
      actorMatch: actor ? entry.actorUuid === actor.uuid : false,
      ageMs: now - Number(entry.timestamp || 0)
    }));
  }

  debug(message, data = {}) {
    if (!game.settings.get(MODULE_ID, 'debugLogging')) return;
    console.log(`${MODULE_ID} | ${message}`, data);
  }

  titleCase(text) {
    return String(text ?? '').replace(/\b\w/g, c => c.toUpperCase());
  }

  async openDialog() {
    const vehicle = this.getSelectedActor();
    if (!vehicle) {
      ui.notifications.warn('Select the drone or vehicle token.');
      return;
    }
    if (!this.actorLooksVehicleOrDrone(vehicle)) {
      ui.notifications.warn('SR5-RA: The selected token must be a drone or vehicle.');
      return;
    }
    const controller = this.getController(vehicle);
    const weapons = [...(vehicle.items ?? [])].filter(item => this.isMountedRangedWeapon(item));

    const content = `
      <div class="sr5-ra-dialog">
        <div class="form-group">
          <label>Action</label>
          <select name="action">
            <option value="pilot">Drone Pilot Vehicle</option>
            <option value="perception">Drone Perception</option>
            <option value="infiltration">Drone Infiltration</option>
            <option value="gunnery">Drone Gunnery</option>
            <option value="defense">Drone Defense</option>
            <option value="fullDefense" title="Unavailable against ramming (SR5 p. 205)">Drone Full Defense / Evasive Driving</option>
          </select>
        </div>
        <div class="form-group">
          <label>Control Mode</label>
          <select name="controlMode">
            ${this.option('auto', 'Auto-detect', true)}
            ${this.option('manual', 'Manual / local controls')}
            ${this.option('remote', 'Remote / Control Device')}
            ${this.option('rigger', 'Rigger / Jumped-in')}
            ${this.option('autopilot', 'Autopilot')}
          </select>
        </div>
        <div class="form-group">
          <label>Controller initiative/interface</label>
          <select name="initiativeMode">
            ${this.option('auto', 'Auto-detect', true)}
            ${this.option('meatspace', 'Meatspace / AR')}
            ${this.option('cold', 'Cold Sim VR')}
            ${this.option('hot', 'Hot Sim VR')}
          </select>
        </div>
        <div class="form-group">
          <label>Vehicle type</label>
          <select name="vehicleType">
            ${this.option('auto', 'Auto-detect', true)}
            ${this.option('aircraft', 'Aircraft')}
            ${this.option('ground', 'Ground Craft')}
            ${this.option('watercraft', 'Watercraft')}
            ${this.option('walker', 'Walker')}
            ${this.option('aerospace', 'Aerospace')}
            ${this.option('exotic', 'Exotic Vehicle')}
          </select>
        </div>
        <hr/>
        ${weapons.length > 1 ? `<div class="form-group">
          <label>Mounted weapon</label>
          <select name="autopilotWeapon">
            <option value="">Select for Gunnery</option>
            ${weapons.map(item => {
              const duplicate = weapons.some(other => other !== item && other.name === item.name);
              const label = duplicate ? `${item.name} (Accuracy ${this.getWeaponAccuracyFromItem(item) ?? '?'}, ${item.id})` : item.name;
              return this.option(this.escapeHtml(item.id), this.escapeHtml(label));
            }).join('')}
          </select>
        </div>` : ''}
        <div class="form-group" data-pilot-option>
          <label>Vehicle test limit</label>
          <select name="pilotLimitType">
            ${this.option('auto', 'Vehicle environment', true)}
            ${this.option('handling', 'Handling')}
            ${this.option('speed', 'Speed')}
          </select>
        </div>
        <div class="form-group" data-pilot-option>
          <label>Driving assistance</label>
          <select name="pilotAssist">
            ${this.option('auto', 'Auto (manual assumes no AR)', true)}
            ${this.option('none', 'None')}
            ${this.option('ar', 'AR (+1 limit)')}
            ${this.option('vr', 'VR (+2 limit)')}
          </select>
        </div>
        <div class="form-group">
          <label>Gunnery limit</label>
          <select name="gunneryLimitType">
            ${this.option('accuracy', 'Weapon Accuracy', true)}
            ${this.option('sensor', 'Passive sensor targeting')}
          </select>
        </div>
        <div class="form-group" data-signature-option hidden>
          <label>Target signature</label>
          <select name="signatureModifier">
            ${this.option('0', 'Standard (0)', true)}
            ${this.option('3', 'Large or oversized vehicle (+3)')}
            ${this.option('-3', 'Electric vehicle, metahuman, critter or drone (−3)')}
            ${this.option('-6', 'Microdrone (−6)')}
          </select>
        </div>
        <div class="form-group">
          <label>Weapon Accuracy override</label>
          <input name="accuracyOverride" type="number" placeholder="blank = auto/none" />
        </div>
        <div class="form-group">
          <label>Data Processing override</label>
          <input name="dataProcessingOverride" type="number" placeholder="blank = auto" />
        </div>
        <div class="form-group">
          <label>Control Rig rating override</label>
          <input name="controlRigOverride" type="number" placeholder="blank = auto" />
        </div>
        <div class="form-group">
          <label>Autosoft rating override</label>
          <input name="autosoftOverride" type="number" placeholder="blank = auto" />
        </div>
        <div class="form-group">
          <label>Situational modifier</label>
          <input name="modifier" type="number" value="0" />
        </div>
        <p><strong>Vehicle:</strong> ${vehicle?.name ?? 'None selected'}<br/><strong>Controller:</strong> ${controller?.name ?? 'None detected'}</p>
      </div>`;

    return this.renderDialogV2({
      id: 'sr5-ra-action-dialog',
      title: 'SR5 Rigger Assistant',
      content,
      width: 420,
      onRender: root => {
        const action = root.querySelector('[name="action"]');
        const targeting = root.querySelector('[name="gunneryLimitType"]');
        const updateOptions = () => {
          for (const row of root.querySelectorAll('[data-pilot-option]')) row.hidden = action.value !== 'pilot';
          root.querySelector('[data-signature-option]').hidden = action.value !== 'gunnery' || targeting.value !== 'sensor';
        };
        action.addEventListener('change', updateOptions);
        targeting.addEventListener('change', updateOptions);
        updateOptions();
      },
      onSubmit: async (form) => {
        const data = Object.fromEntries(new FormData(form).entries());
        const weapon = data.action === 'gunnery'
          ? weapons.find(item => item.id === data.autopilotWeapon) ?? (weapons.length === 1 ? weapons[0] : null)
          : null;
        await this.rollDroneAction({
          action: data.action,
          vehicleOverride: vehicle,
          nativeWeaponName: weapon?.name,
          nativeWeaponUuid: weapon?.uuid,
          controlMode: data.controlMode,
          initiativeMode: data.initiativeMode,
          vehicleType: data.vehicleType,
          pilotLimitType: data.pilotLimitType,
          pilotAssist: data.pilotAssist,
          gunneryLimitType: data.gunneryLimitType,
          signatureModifier: Number(data.signatureModifier || 0),
          accuracyOverride: this.parseOptionalNumber(data.accuracyOverride),
          dataProcessingOverride: this.parseOptionalNumber(data.dataProcessingOverride),
          controlRigOverride: this.parseOptionalNumber(data.controlRigOverride),
          autosoftOverride: this.parseOptionalNumber(data.autosoftOverride),
          modifier: Number(data.modifier || 0)
        });
      }
    });
  }

  async renderDialogV2({ id, title, content, width = 400, onSubmit, onRender = null }) {
    const DialogV2 = foundry?.applications?.api?.DialogV2;
    if (!DialogV2) throw new Error('Foundry DialogV2 API is unavailable.');

    const contentElement = document.createElement('div');
    contentElement.innerHTML = content;
    const dialog = new DialogV2({
      id,
      window: { title, resizable: true },
      position: { width, height: 'auto' },
      content: contentElement,
      buttons: [
        {
          action: 'roll',
          icon: 'fas fa-dice-six',
          label: 'Roll',
          default: true,
          callback: async (_event, button, app) => {
            const form = button?.form ?? app?.form ?? app?.element?.querySelector?.('form');
            if (!form) throw new Error(`${title}: DialogV2 form not found.`);
            await onSubmit(form, app);
            return 'roll';
          }
        },
        { action: 'cancel', label: 'Cancel' }
      ]
    });
    await dialog.render({ force: true });
    if (onRender) onRender(dialog.element, dialog);
    this._trace('dialogV2:rendered', {
      id,
      title,
      app: this.snapshotApp(dialog),
      dialogState: this.snapshotDialogElement(dialog.element)
    });
    return dialog;
  }

  option(value, label, selected = false) {
    return `<option value="${value}" ${selected ? 'selected' : ''}>${label}</option>`;
  }

  parseOptionalNumber(value) {
    if (value === undefined || value === null || String(value).trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  getSelectedActor() {
    // V0.2: require an explicitly selected drone/vehicle token.
    // Falling back to game.user.character made the dialog open with the wrong actor.
    return canvas?.tokens?.controlled?.[0]?.actor ?? null;
  }


  normalizeActorLike(value) {
    if (!value) return null;

    // Prefer a real Actor document whenever possible. SR5 getVehicleDriver() can
    // return a lightweight driver/controller object which exposes name/system
    // enough for Reaction/Intuition, but not all primary attributes such as
    // Willpower. Resolving the actual actor first keeps Full Defense and
    // biofeedback using the same controller data source.
    for (const candidate of [value.actor, value.document?.actor, value.token?.actor]) {
      if (candidate?.system) return candidate;
    }

    // A synthetic driver shares an ID with its world actor. Never substitute
    // that actor when a token-scoped UUID is available.
    const synthetic = [value.uuid, value.document?.uuid, value.token?.actor?.uuid]
      .find(uuid => typeof uuid === 'string' && uuid.startsWith('Scene.'));
    if (synthetic) return this.resolveEffectActor(synthetic) ?? (value.system ? value : null);
    const rawIds = [value.uuid, value.id, value.actorId, value.document?.uuid, value.token?.actor?.uuid].filter(Boolean);
    for (const rawId of rawIds) {
      const id = String(rawId);
      try {
        const byUuid = typeof fromUuidSync === 'function' ? fromUuidSync(id) : null;
        if (byUuid?.actor?.system) return byUuid.actor;
        if (byUuid?.system) return byUuid;
      } catch (_err) {}

      const byId = game.actors?.get?.(id);
      if (byId?.system) return byId;
    }

    const name = String(value.name ?? value.actorName ?? value.label ?? '').trim();
    if (name) {
      const byName = game.actors?.getName?.(name)
        ?? game.actors?.contents?.find?.(a => String(a.name ?? '').trim() === name);
      if (byName?.system) return byName;
    }

    // Last resort: keep actor-like token/driver objects. This preserves older
    // behavior for scenes where the controller is an unlinked embedded actor or
    // a custom actor-like object.
    if (value.system && value.name) return value;

    return null;
  }

  getController(vehicle) {
    if (!vehicle) return null;

    try {
      if (typeof vehicle.getVehicleDriver === 'function') {
        const driver = vehicle.getVehicleDriver();
        const normalized = this.normalizeActorLike(driver);
        if (normalized) return normalized;
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | getVehicleDriver failed`, err);
    }

    const ids = [
      foundry.utils.getProperty(vehicle, 'system.driver.id'),
      foundry.utils.getProperty(vehicle, 'system.driver.actorId'),
      foundry.utils.getProperty(vehicle, 'system.vehicle.driver.id'),
      foundry.utils.getProperty(vehicle, 'system.vehicle.driver.actorId'),
      foundry.utils.getProperty(vehicle, 'system.rigger.id'),
      foundry.utils.getProperty(vehicle, 'system.rigger.actorId')
    ].filter(Boolean);

    for (const id of ids) {
      const actor = game.actors.get(id);
      if (actor) return actor;
    }

    return null;
  }

  detectControlMode(vehicle) {
    if (!vehicle) return 'autopilot';

    const raw = [
      foundry.utils.getProperty(vehicle, 'system.controlMode'),
      foundry.utils.getProperty(vehicle, 'system.control.mode'),
      foundry.utils.getProperty(vehicle, 'system.vehicle.controlMode'),
      foundry.utils.getProperty(vehicle, 'system.vehicle.control.mode'),
      foundry.utils.getProperty(vehicle, 'system.driver.controlMode')
    ].find(v => v !== undefined && v !== null);

    const text = String(raw ?? '').toLowerCase();
    if (text.includes('rigger') || text.includes('jump')) return 'rigger';
    if (text.includes('remote')) return 'remote';
    if (text.includes('manual')) return 'manual';
    if (text.includes('auto') || text.includes('pilot')) return 'autopilot';

    try {
      if (typeof vehicle.isControlledByDriver === 'function' && vehicle.isControlledByDriver()) return 'rigger';
    } catch (_) {}

    return 'autopilot';
  }

  detectInitiativeMode(controller) {
    if (!controller) return 'meatspace';

    // V0.2.2: Use the SR5 system's real persisted fields instead of scraping the
    // visible actor sheet. In SR5 v13/v14 the selector shown in actor/header.hbs
    // is built from initiativePerception, which itself is derived from:
    //   system.initiative.perception
    //   system.matrix.hot_sim
    // See SR5BaseActorSheet._prepareInitiativePresence() and SR5Actor.setInitiativeMode().
    const perception = String(foundry.utils.getProperty(controller, 'system.initiative.perception') ?? '').toLowerCase();
    const matrixData = foundry.utils.getProperty(controller, 'system.matrix') ?? {};
    const vr = Boolean(matrixData.vr);
    const hotSim = Boolean(matrixData.hot_sim);

    // SR5 stores both Cold Sim and Hot Sim as initiative.perception = 'matrix'.
    // The hot/cold distinction is system.matrix.hot_sim.
    if (perception === 'matrix' || perception === 'cold_sim' || perception === 'hot_sim') {
      if (perception === 'hot_sim') return 'hot';
      if (perception === 'cold_sim') return 'cold';
      return hotSim ? 'hot' : 'cold';
    }

    // Some migrated/older actors may have matrix.vr set even if perception wasn't updated.
    if (vr) return hotSim ? 'hot' : 'cold';

    if (perception === 'meatspace' || perception === 'physical' || perception === 'ar') return 'meatspace';

    // Keep a narrow fallback only for legacy/custom data, but do not scrape all open
    // windows: the previous version could read this module's own select options and
    // falsely detect Hot Sim.
    const found = this.findInitiativeModeInObject(controller.system);
    return found ?? 'meatspace';
  }

  detectInitiativeModeFromOpenSheet(_controller) {
    // Deprecated in V0.2.2. Kept as no-op for compatibility with any external macros.
    return null;
  }

  findInitiativeModeInElement(root, actorName = '') {
    // Deprecated in V0.2.2. Avoid DOM scraping because it can read the module dialog's
    // own option list instead of the actor sheet's current selected value.
    return null;
  }

  initiativeModeFromValue(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value === 'object') {
      for (const k of ['value', 'label', 'name', 'mode', 'type', 'id', 'key']) {
        const found = this.initiativeModeFromValue(value[k]);
        if (found) return found;
      }
      return null;
    }
    const text = String(value).toLowerCase().replace(/[_-]/g, ' ');
    if (text.includes('hot')) return 'hot';
    if (text.includes('cold')) return 'cold';
    if (text.includes('matrix')) return null; // matrix alone is not enough; need hot_sim.
    if (text.includes('meat') || text.includes('physical') || text.includes('ar')) return 'meatspace';
    return null;
  }

  findInitiativeModeInObject(obj) {
    if (!obj || typeof obj !== 'object') return null;

    const perception = String(foundry.utils.getProperty({ system: obj }, 'system.initiative.perception') ?? '').toLowerCase();
    const matrix = foundry.utils.getProperty({ system: obj }, 'system.matrix') ?? {};
    if (perception === 'matrix') return Boolean(matrix.hot_sim) ? 'hot' : 'cold';
    if (perception === 'hot_sim') return 'hot';
    if (perception === 'cold_sim') return 'cold';
    if (perception === 'meatspace' || perception === 'physical' || perception === 'ar') return 'meatspace';
    if (Boolean(matrix.vr)) return Boolean(matrix.hot_sim) ? 'hot' : 'cold';

    return null;
  }

  detectVehicleType(vehicle) {
    if (!vehicle) return 'ground';

    const rawCandidates = [
      foundry.utils.getProperty(vehicle, 'system.vehicleType'),
      foundry.utils.getProperty(vehicle, 'system.vehicle.type'),
      foundry.utils.getProperty(vehicle, 'system.vehicleType.value'),
      foundry.utils.getProperty(vehicle, 'system.type'),
      foundry.utils.getProperty(vehicle, 'system.category'),
      foundry.utils.getProperty(vehicle, 'system.vehicle.category'),
      foundry.utils.getProperty(vehicle, 'system.vehicle.subtype')
    ];

    for (const raw of rawCandidates) {
      const mapped = this.mapVehicleType(raw);
      if (mapped) return mapped;
    }

    return 'ground';
  }

  mapVehicleType(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    if (typeof raw === 'object') {
      for (const k of ['value', 'label', 'name', 'type', 'id', 'key']) {
        const mapped = this.mapVehicleType(raw[k]);
        if (mapped) return mapped;
      }
      return null;
    }

    const text = String(raw).toLowerCase().replace(/[_-]/g, ' ').trim();
    if (!text) return null;

    // Exact/internal values used by the SR5 system.
    if (['air', 'aircraft', 'mini aircraft', 'rotorcraft', 'plane', 'vtol'].includes(text)) return 'aircraft';
    if (['ground', 'ground craft', 'car', 'truck', 'bike', 'wheeled'].includes(text)) return 'ground';
    if (['water', 'watercraft', 'boat', 'marine', 'nautical'].includes(text)) return 'watercraft';
    if (['walker', 'walkers'].includes(text)) return 'walker';
    if (['aerospace', 'space'].includes(text)) return 'aerospace';
    if (['exotic', 'exotic vehicle'].includes(text)) return 'exotic';

    // Fuzzy display-name fallback.
    if (text.includes('aerospace')) return 'aerospace';
    if (text.includes('air') || text.includes('rotor') || text.includes('zeppelin') || text.includes('vtol') || text.includes('wing')) return 'aircraft';
    if (text.includes('water') || text.includes('boat') || text.includes('marine') || text.includes('nautical')) return 'watercraft';
    if (text.includes('walker')) return 'walker';
    if (text.includes('exotic')) return 'exotic';
    if (text.includes('ground') || text.includes('car') || text.includes('truck') || text.includes('bike')) return 'ground';

    return null;
  }

  pilotSkillFor(vehicleType) {
    const map = {
      aerospace: 'pilot_aerospace',
      aircraft: 'pilot_aircraft',
      ground: 'pilot_ground_craft',
      watercraft: 'pilot_watercraft',
      walker: 'pilot_walker',
      exotic: 'pilot_exotic_vehicle'
    };
    return map[vehicleType] ?? 'pilot_ground_craft';
  }


  isPhysicalDamageResistChatMessage(message) {
    try {
      const testName = String(message?.test?.constructor?.name ?? '');
      if (testName === 'PhysicalResistTest') return true;
    } catch (_err) {}

    const root = document.createElement('div');
    root.innerHTML = String(message?.content ?? '');
    const heading = String(root.querySelector('.test-name')?.textContent ?? '').trim();
    if (/^Physical Damage Resist$/i.test(heading)) return true;

    const title = String(root.querySelector('.card-header--title, .card-title, h3')?.textContent ?? '').trim();
    return /^Physical Damage Resist$/i.test(title);
  }


  escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  sr5RaChatButton(label, extraAttrs = '') {
    return `<a class="button sr5-ra-chat-button ${extraAttrs.includes('sr5-ra-biofeedback-resist') ? 'sr5-ra-biofeedback-resist' : ''}${extraAttrs.includes('sr5-ra-apply-biofeedback-damage') ? ' sr5-ra-apply-biofeedback-damage' : ''}" ${extraAttrs}>${this.escapeHtml(label)}</a>`;
  }

  buildSR5RADamage(value, typeLabel = 'S') {
    const valueNumber = Math.max(0, Number(value || 0));
    const type = String(typeLabel || 'S').toUpperCase().startsWith('P') ? 'physical' : 'stun';
    return {
      value: valueNumber,
      base: valueNumber,
      changes: [],
      attribute: '',
      base_formula_operator: 'add',
      type: { base: type, value: type },
      element: { base: '', value: '' },
      ap: { value: 0, base: 0, changes: [], attribute: '', base_formula_operator: 'add' },
      biofeedback: 'biofeedback'
    };
  }

  actorTokenForSpeaker(actor) {
    const token = this.findTokenForActor(actor);
    return token ? { id: token.id, uuid: token.document?.uuid ?? token.uuid, name: token.name, img: token.document?.texture?.src ?? token.texture?.src ?? actor?.img } : { id: '', uuid: actor?.uuid, name: actor?.name, img: actor?.img };
  }

  sr5RaNativeButton(label, classes, extraAttrs = '') {
    return `<div class="card-buttons card-buttons--actions"><div class="button ${classes}" ${extraAttrs}>${this.escapeHtml(label)}</div></div>`;
  }

  damageTypeLetterFromObject(damage) {
    const type = String(damage?.type?.value ?? damage?.type?.base ?? damage?.type ?? '').toLowerCase();
    return type.startsWith('physical') ? 'P' : 'S';
  }

  sr5RaDamagePill(label, classes = '', extraAttrs = '') {
    return `<span class="button ${classes}" ${extraAttrs}>${this.escapeHtml(label)}<i class="far fa-heart-circle-bolt icon" data-tooltip="SR5.BiofeedbackDamage"></i></span>`;
  }

  async renderSR5NativeStyleCard({ title, actor, item, codeTerms = [], pool = 0, hits = '', incomingDamage = null, modifiedDamage = null, damage = null, targets = [], rolls = [], successLabel = 'SR5.TestResults.Results', showMetrics = true, buttonHtml = '', damageButtonHtml = '' }) {
    // The native SR5 success-test template is excellent for normal SR5 tests, but
    // biofeedback is a synthetic follow-up: it has no real SR5 Test instance and
    // the native template leaves several custom document/action fields hard to
    // read.  Keep the SR5 card structure/classes, but render a dedicated compact
    // result block that mirrors Physical Damage Resist.
    return this.renderSR5RABiofeedbackFallback({ title, actor, item, codeTerms, pool, hits, incomingDamage, modifiedDamage, damage, targets, rolls, successLabel, showMetrics, buttonHtml, damageButtonHtml });
  }

  renderSR5RABiofeedbackFallback({ title, actor, item, codeTerms = [], pool = 0, hits = '', incomingDamage = null, modifiedDamage = null, damage = null, targets = [], rolls = [], successLabel = '', showMetrics = true, buttonHtml = '', damageButtonHtml = '' }) {
    const docRow = (doc, selectable = false) => {
      if (!doc) return '';
      const img = this.escapeHtml(doc.img || 'icons/svg/mystery-man.svg');
      const name = this.escapeHtml(doc.name || '');
      const uuid = this.escapeHtml(doc.uuid || '');
      const id = this.escapeHtml(doc.id || '');
      const image = selectable && id
        ? `<a class="chat-select-link" data-token-id="${id}"><img src="${img}" class="entity-selectable" data-tooltip="${name}" /></a>`
        : `<img src="${img}" data-tooltip="${name}" />`;
      const label = uuid
        ? `<a class="chat-document-link" data-uuid="${uuid}">${name}</a>`
        : `<span class="sr5-ra-document-label">${name}</span>`;
      return `<div class="container__row">
        <div class="container__col">
          <div class="document">
            ${image}
            <h3 class="header-name">${label}</h3>
          </div>
        </div>
      </div>`;
    };

    const formula = codeTerms.length
      ? `<div class="card-content card-content--code">
          <div class="test-line"><span class="test-code">${codeTerms.map(x => `<span class="test-code-term">${this.escapeHtml(x)}</span>`).join(' + ')}</span></div>
        </div>`
      : '';

    const metrics = showMetrics
      ? `<div class="card-content card-content--metrics">
          <div class="left-side"></div>
          <div class="right-side">
            <div class="test-value metric-row"><span class="value">Pool:</span><span class="value-result">${this.escapeHtml(pool)}</span></div>
            <div class="test-value metric-row"><span class="value">Hits:</span><span class="value-result">${this.escapeHtml(hits)}</span></div>
          </div>
        </div>`
      : '';

    const rollHtml = rolls?.length
      ? rolls.map(r => {
          const rollFormula = this.escapeHtml(r.formula ?? r._formula ?? '');
          const total = this.escapeHtml(r.total ?? '');
          return `<div class="card-content card-content--metrics sr5-ra-roll-details">
            <div class="left-side"><div class="test-value metric-row"><span class="value sr5-ra-roll-formula">${rollFormula}</span></div></div>
            <div class="right-side"><div class="test-value metric-row"><span class="value-result">${total}</span></div></div>
          </div>`;
        }).join('')
      : '';

    let damageHtml = '';
    if (incomingDamage && modifiedDamage) {
      const inText = `${Number(incomingDamage.value || 0)}${this.damageTypeLetterFromObject(incomingDamage)}`;
      const outText = `${Number(modifiedDamage.value || 0)}${this.damageTypeLetterFromObject(modifiedDamage)}`;
      const outPill = damageButtonHtml || this.sr5RaDamagePill(outText);
      damageHtml = `<div class="card-content card-content--damage">
        <div class="left-side">
          <div class="test-value test-value--damage-pair">
            <span class="value">Damage:</span>
            <span class="value-result value-result--damage-pair">${this.sr5RaDamagePill(inText, 'incoming-damage')}<span class="damage-arrow" aria-hidden="true">→</span>${outPill}</span>
          </div>
        </div>
      </div>`;
    } else if (damage) {
      const text = `${Number(damage.value || 0)}${this.damageTypeLetterFromObject(damage)}`;
      damageHtml = `<div class="card-content card-content--damage">
        <div class="left-side">
          <div class="test-value"><span class="value">Damage:</span><span class="value-result">${this.sr5RaDamagePill(text, 'incoming-damage')}</span></div>
        </div>
      </div>`;
    }

    const resultHtml = successLabel
      ? `<div class="card-test-content card-test-content--status"><div class="glitch-content"><div class="glitch">${this.escapeHtml(successLabel)}</div></div></div>`
      : '';

    const targetHtml = targets?.length
      ? `<div class="test-line test-line--targets"><span class="test-name">Selected Targets</span></div>
        <div class="card-title card-header card-header--targets"><div class="container container--fluid">${targets.map(t => docRow(t, true)).join('')}</div></div>`
      : '';

    return `<div class="sr5 chat-card roll-card sr5-roll-card-v2 sr5-ra-bio-card">
      <div class="card-title card-header card-header--title"><span class="test-name">${this.escapeHtml(title)}</span></div>
      <div class="card-title card-header card-header--entities"><div class="container container--fluid">${docRow(actor)}${docRow(item)}</div></div>
      <div class="card-main-content">
        ${formula}
        ${metrics}
        ${rollHtml}
        ${damageHtml}
        ${resultHtml}
      </div>
      ${targetHtml}
      ${buttonHtml || ''}
    </div>`;
  }

  renderSR5RADocument(actorOrName, img = '') {
    const name = typeof actorOrName === 'string' ? actorOrName : actorOrName?.name;
    const image = img || (typeof actorOrName === 'string' ? '' : actorOrName?.img);
    return { name: name || '', img: image || '', uuid: typeof actorOrName === 'string' ? '' : (actorOrName?.uuid || ''), id: typeof actorOrName === 'string' ? '' : (actorOrName?.id || '') };
  }

  async renderJumpedInBiofeedbackPromptCard({ vehicle, controller, finalDamage, bioDv, bioType, willpower, firewall }) {
    const vehicleName = vehicle?.name ?? 'Vehicle';
    const buttonAttrs = `data-controller-uuid="${this.escapeHtml(controller?.uuid || '')}" data-vehicle-name="${this.escapeHtml(vehicleName)}" data-vehicle-img="${this.escapeHtml(vehicle?.img || '')}" data-dv="${this.escapeHtml(bioDv)}" data-damage-type="${this.escapeHtml(bioType)}"`;
    const vehicleItem = this.renderSR5RADocument(vehicle);
    const damage = this.buildSR5RADamage(bioDv, bioType);
    const buttonHtml = this.sr5RaNativeButton(`${SR5RA_LABEL}: Biofeedback Resist`, `sr5-ra-biofeedback-resist`, buttonAttrs);
    return this.renderSR5NativeStyleCard({
      title: `${SR5RA_LABEL}: Jumped-in Biofeedback`,
      actor: controller,
      item: vehicleItem,
      codeTerms: [`Willpower ${willpower}`, `Firewall ${Number.isFinite(firewall) ? firewall : '?'}`],
      damage,
      showMetrics: false,
      targets: vehicle ? [this.actorTokenForSpeaker(vehicle)] : [],
      successLabel: `${vehicleName} took ${finalDamage?.value ?? 0}${finalDamage?.type ?? ''}; resist ${bioDv}${bioType} biofeedback`,
      buttonHtml
    });
  }

  async renderBiofeedbackResistCard({ controller, vehicleName, vehicleImg, willpower, firewall, pool, dv, damageType, hits, damageTaken, sr5DamageType, roll = null, edgeBonus = 0 }) {
    const damageLabel = `${damageTaken}${damageType}`;
    const result = damageTaken > 0 ? 'DAMAGE TAKEN!' : 'NO DAMAGE TAKEN!';
    const applyAttrs = `data-tooltip="Apply to rigger" data-controller-uuid="${this.escapeHtml(controller?.uuid || '')}" data-damage-value="${this.escapeHtml(damageTaken)}" data-damage-type="${this.escapeHtml(sr5DamageType)}" data-damage-label="${this.escapeHtml(damageLabel)}"`;
    const vehicleItem = this.renderSR5RADocument(vehicleName, vehicleImg);
    const incomingDamage = this.buildSR5RADamage(dv, damageType);
    const modifiedDamage = this.buildSR5RADamage(damageTaken, damageType);
    const damageButtonHtml = damageTaken > 0 ? this.sr5RaDamagePill(damageLabel, 'sr5-ra-apply-biofeedback-damage', applyAttrs) : '';
    return this.renderSR5NativeStyleCard({
      title: `${SR5RA_LABEL}: Biofeedback Resist`,
      actor: controller,
      item: vehicleItem,
      codeTerms: [`Willpower ${willpower}`, `Firewall ${Number.isFinite(firewall) ? firewall : 0}`, ...(edgeBonus > 0 ? [`Edge ${edgeBonus}`] : [])],
      pool,
      hits,
      incomingDamage,
      modifiedDamage,
      targets: controller ? [this.actorTokenForSpeaker(controller)] : [],
      rolls: roll ? [roll] : [],
      successLabel: result,
      damageButtonHtml
    });
  }

  savedSR5TestData(message) {
    // Read the original values before SR5 rebuilds a test and resets its inputs.
    return message?.getFlag?.('shadowrun5e', 'TestData')?.data
      ?? message?.flags?.shadowrun5e?.TestData?.data
      ?? message?._source?.flags?.shadowrun5e?.TestData?.data;
  }

  biofeedbackAudience(message) {
    const whisper = message?.whisper ?? message?._source?.whisper ?? [];
    const blind = Boolean(message?.blind ?? message?._source?.blind);
    if (!blind && !whisper.length) return null;
    const mode = blind ? 'blind' : (whisper.length === 1 && whisper[0] === game.user?.id ? 'self' : 'gm');
    return { mode, recipients: { whisper: whisper.slice(), blind } };
  }

  async maybeCreateJumpedInBiofeedbackPrompt(message) {
    try {
      if (!game.settings.get(MODULE_ID, 'jumpedInBiofeedbackPrompt')) return;
      if (!message?.id || this._biofeedbackPromptedMessages.has(message.id)) return;
      const content = String(message.content ?? '');
      // Only trigger after the actual Physical Damage Resist result card.
      // Defense cards contain a "Physical Damage Resist" button, so a broad text
      // search here incorrectly prompted biofeedback before the vehicle resisted damage.
      const data = this.savedSR5TestData(message);
      if (data?.type ? data.type !== 'PhysicalResistTest' : !this.isPhysicalDamageResistChatMessage(message)) return;
      const defense = data?.following?.action?.sr5RiggerAssistant ?? data?.following?.sr5RiggerAssistant;
      const info = data?.action?.sr5RiggerAssistant ?? data?.sr5RiggerAssistant;
      const actor = this.actorFromChatMessage(message, defense?.vehicleUuid ?? info?.vehicleUuid);
      if (!actor || !this.actorLooksVehicleOrDrone(actor)) return;
      if ((defense?.controlMode ?? info?.controlMode ?? this.detectControlMode(actor)) !== 'rigger') return;

      const damage = data?.modifiedDamage;
      const finalDamage = damage?.value != null
        ? { value: Number(damage.value), type: String(damage.type?.value ?? damage.type ?? '').toUpperCase() }
        : this.extractFinalDamageFromChatContent(content);
      if (!Number.isSafeInteger(finalDamage?.value) || finalDamage.value <= 0 || !['P', 'PHYSICAL'].includes(finalDamage.type)) return;
      finalDamage.type = 'P';

      const controllerUuid = defense?.controllerUuid ?? info?.controllerUuid;
      if (!controllerUuid && (defense?.controllerUuid === null || info?.controllerUuid === null)) return;
      const controller = controllerUuid ? this.resolveEffectActor(controllerUuid) : this.getController(actor);
      if (!controller) return;
      const initiativeMode = defense?.initiativeMode ?? info?.initiativeMode ?? this.detectInitiativeMode(controller);
      const bioDv = Math.ceil(finalDamage.value / 2);
      const bioType = initiativeMode === 'hot' ? 'P' : 'S';
      const firewall = this.getFirewall(controller);
      const willpower = this.getWillpower(controller);

      this._biofeedbackPromptedMessages.add(message.id);
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: controller }),
        ...this.biofeedbackAudience(message)?.recipients,
        content: await this.renderJumpedInBiofeedbackPromptCard({ vehicle: actor, controller, finalDamage, bioDv, bioType, willpower, firewall }),
        flags: { [MODULE_ID]: { biofeedbackPrompt: true, sourceMessageId: message.id, vehicleUuid: actor.uuid, controllerUuid: controller.uuid, dv: bioDv, damageType: bioType } }
      });
    } catch (err) {
      this._biofeedbackPromptedMessages.delete(message?.id);
      console.warn(`${MODULE_ID} | failed to create jumped-in biofeedback prompt`, err);
    }
  }


  getFoundryRollModeSafe() {
    const valid = new Set(['public', 'gm', 'blind', 'self', 'ic', 'ooc']);
    const candidates = [];
    try { candidates.push(game?.settings?.get?.('core', 'messageMode')); } catch (err) {}
    try { candidates.push(game?.settings?.get?.('core', 'rollMode')); } catch (err) {}
    try { candidates.push(document?.querySelector?.('.roll-type-select')?.value); } catch (err) {}
    try { candidates.push(document?.querySelector?.('select[name="rollMode"]')?.value); } catch (err) {}
    for (const value of candidates) {
      const mode = this.normalizeMessageMode(value);
      if (valid.has(mode)) return mode;
    }
    return 'public';
  }

  normalizeMessageMode(value) {
    const mode = String(value || '').trim();
    return ({ publicroll: 'public', gmroll: 'gm', blindroll: 'blind', selfroll: 'self' })[mode] ?? mode;
  }

  getFoundryMessageModes() {
    const configured = CONFIG?.ChatMessage?.modes;
    if (configured && Object.keys(configured).length) return configured;
    return {
      public: { label: 'Public Roll', icon: 'fa-solid fa-globe' },
      gm: { label: 'Private GM Roll', icon: 'fa-solid fa-user-secret' },
      blind: { label: 'Blind GM Roll', icon: 'fa-solid fa-eye-slash' },
      self: { label: 'Self Roll', icon: 'fa-solid fa-user' }
    };
  }

  messageModeSelectOptions({ includeDefault = true } = {}) {
    const current = this.getFoundryRollModeSafe();
    const options = includeDefault ? '<option value="">Default</option>' : '';
    return options + Object.entries(this.getFoundryMessageModes()).map(([mode, config]) => {
      const labelKey = config?.label;
      const label = labelKey && game?.i18n?.has?.(labelKey) ? game.i18n.localize(labelKey) : (labelKey || this.titleCase(mode));
      return `<option value="${this.escapeHtml(mode)}" ${mode === current ? 'selected' : ''}>${this.escapeHtml(label)}</option>`;
    }).join('');
  }

  applyMessageMode(messageData, mode) {
    const normalized = this.normalizeMessageMode(mode || this.getFoundryRollModeSafe());
    if (typeof ChatMessage.applyMode === 'function') ChatMessage.applyMode(messageData, normalized);
    return normalized;
  }

  bindBiofeedbackButtons(html, message = null) {
    const root = this.normalizeHtmlElement(html);
    if (!root) return;
    for (const button of root.querySelectorAll?.('.sr5-ra-biofeedback-resist') ?? []) {
      if (button.dataset.bound === '1') continue;
      button.dataset.bound = '1';
      button.addEventListener('click', ev => this.rollBiofeedbackResistFromButton(ev.currentTarget, message));
    }
    for (const button of root.querySelectorAll?.('.sr5-ra-apply-biofeedback-damage') ?? []) {
      const applied = message?.getFlag?.(MODULE_ID, 'biofeedbackDamageApplied');
      if (applied?.status === 'applied' || applied?.status === 'applying') {
        button.classList.add('disabled');
        button.setAttribute('aria-disabled', 'true');
        button.dataset.applied = '1';
        button.textContent = applied.status === 'applied' ? (applied.label || 'Biofeedback damage applied')
          : (Date.now() - applied.timestamp > 30000 ? 'Check damage tracks before correcting manually' : 'Applying biofeedback damage…');
        continue;
      }
      if (button.dataset.bound === '1') continue;
      button.dataset.bound = '1';
      button.addEventListener('click', ev => this.applyBiofeedbackDamageFromButton(ev.currentTarget, message));
    }
  }

  async rollBiofeedbackResistFromButton(button, message = null) {
    return this.openBiofeedbackResistDialog(button, message);
  }

  async openBiofeedbackResistDialog(button, message = null) {
    const controller = await fromUuid(message?.getFlag?.(MODULE_ID, 'controllerUuid') ?? button.dataset.controllerUuid);
    const dv = Number(message?.getFlag?.(MODULE_ID, 'dv') ?? button.dataset.dv);
    const damageType = String(message?.getFlag?.(MODULE_ID, 'damageType') ?? button.dataset.damageType ?? 'S').toUpperCase().startsWith('P') ? 'P' : 'S';
    const vehicleName = button.dataset.vehicleName || 'vehicle/drone';
    const vehicleImg = button.dataset.vehicleImg || '';
    if (!controller || !dv) return ui.notifications.warn('SR5-RA: Biofeedback data missing.');

    const willpower = this.getWillpower(controller);
    const firewall = this.getFirewall(controller);
    if (!Number.isFinite(firewall)) ui.notifications.warn('SR5-RA: Firewall was not detected; the roll will use Firewall 0.');
    const basePool = Math.max(0, Number(willpower || 0) + (Number.isFinite(firewall) ? Number(firewall) : 0));

    const context = { controller, vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType,
      audience: this.biofeedbackAudience(message), promptId: message?.id };
    this._trace('biofeedbackDialog:request', { context: this.safeSnapshot({ controller: this.snapshotActor(controller), vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType }) });
    const nativeOpened = await this.openBiofeedbackResistNativeDialog(context);
    this._trace('biofeedbackDialog:nativeResult', { nativeOpened });
    if (nativeOpened) return nativeOpened;
    return this.openBiofeedbackResistLegacyDialog(context);
  }

  async openBiofeedbackResistNativeDialog({ controller, vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType, audience, promptId }) {
    try {
      const api = foundry?.applications?.api;
      const AppV2 = api?.ApplicationV2;
      const HbsMixin = api?.HandlebarsApplicationMixin;
      this._trace('biofeedbackDialog:native:start', {
        foundryVersion: game?.version,
        systemId: game?.system?.id,
        systemVersion: game?.system?.version,
        hasApplicationV2: Boolean(AppV2),
        applicationV2Name: AppV2?.name,
        hasHandlebarsMixin: Boolean(HbsMixin),
        handlebarsMixinType: typeof HbsMixin,
        moduleTemplatePath: `modules/${MODULE_ID}/templates/biofeedback-resist-dialog.hbs`,
        sr5TemplatePath: 'systems/shadowrun5e/dist/templates/apps/dialogs/physical-resist-test-dialog.hbs',
        coreRollMode: this.getFoundryRollModeSafe(),
        controller: this.snapshotActor(controller),
        input: { vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType }
      });
      if (!AppV2 || !HbsMixin) {
        this._trace('biofeedbackDialog:native:missingApi', { hasApplicationV2: Boolean(AppV2), hasHandlebarsMixin: Boolean(HbsMixin) });
        return false;
      }

      const outerThis = this;
      const sr5DamageType = damageType === 'P' ? 'physical' : 'stun';
      const contextData = {
        controller,
        controllerUuid: controller?.uuid || '',
        controllerName: controller?.name || 'Rigger',
        controllerImg: controller?.img || 'icons/svg/mystery-man.svg',
        vehicleName: vehicleName || 'Vehicle',
        vehicleImg: vehicleImg || 'icons/svg/mystery-man.svg',
        willpower: Number(willpower || 0),
        firewall: Number(firewall || 0),
        pool: Math.max(0, Number(basePool || 0)),
        dv: Math.max(0, Number(dv || 0)),
        damageType: sr5DamageType,
        damageTypeOptions: [
          { value: 'stun', label: 'SR5.DmgTypeStun' },
          { value: 'physical', label: 'SR5.DmgTypePhysical' }
        ],
        elementOptions: [
          { value: '', label: 'SR5.None' },
          { value: 'fire', label: 'SR5.Element.Fire' },
          { value: 'cold', label: 'SR5.Element.Cold' },
          { value: 'acid', label: 'SR5.Element.Acid' },
          { value: 'electricity', label: 'SR5.Element.Electricity' },
          { value: 'pollutant', label: 'SR5.Element.Pollutant' },
          { value: 'radiation', label: 'SR5.Element.Radiation' },
          { value: 'water', label: 'SR5.Element.Water' }
        ],
        edgeUses: Math.max(0, Number(foundry.utils.getProperty(controller, 'system.attributes.edge.uses') || 0)),
        edgeValue: Math.max(0, Number(foundry.utils.getProperty(controller, 'system.attributes.edge.value') || 0)),
        currentRollMode: audience?.mode ?? outerThis.getFoundryRollModeSafe(),
        rollModes: audience ? { [audience.mode]: outerThis.getFoundryMessageModes()[audience.mode] } : outerThis.getFoundryMessageModes()
      };

      const readValue = (form, names, fallback = '') => {
        for (const name of names) {
          const el = form.querySelector(`[name="${CSS.escape(name)}"]`);
          if (el) return el.type === 'checkbox' ? el.checked : el.value;
        }
        return fallback;
      };
      const readRollMode = (form) => {
        const pressed = form.querySelector('.roll-mode-button[aria-pressed="true"], .roll-mode-button.active');
        return pressed?.dataset?.rollMode || contextData.currentRollMode;
      };
      const setRollModeButton = (form, mode) => {
        for (const b of form.querySelectorAll('.roll-mode-button')) {
          const active = b.dataset.rollMode === mode;
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
          b.classList.toggle('active', active);
        }
      };
      const submit = async (dialog) => {
        const form = dialog?.element?.querySelector?.('form.sr5-ra-biofeedback-test-form') ?? dialog?.element?.querySelector?.('form');
        if (!form) return ui.notifications.warn('SR5-RA: Biofeedback dialog form missing.');
        const rawType = String(readValue(form, ['test.data.incomingDamage.type.value'], sr5DamageType)).toLowerCase();
        const finalType = rawType.startsWith('physical') || rawType === 'p' ? 'P' : 'S';
        await outerThis.executeBiofeedbackResist({
          controller,
          vehicleName,
          vehicleImg,
          willpower,
          firewall,
          pool: Math.max(0, Number(readValue(form, ['test.data.pool'], contextData.pool) || 0)),
          dv: Math.max(0, Number(readValue(form, ['test.data.incomingDamage.value'], contextData.dv) || 0)),
          damageType: finalType,
          buyHits: Boolean(readValue(form, ['test.data.buyHits'], false)),
          pushTheLimit: Boolean(readValue(form, ['test.data.pushTheLimit'], false)),
          rollMode: readRollMode(form), audience, promptId
        });
      };

      class SR5RABiofeedbackDialog extends HbsMixin(AppV2) {
        static DEFAULT_OPTIONS = {
          id: 'sr5-ra-biofeedback-test-dialog',
          classes: ['sr5v2', 'sr5', 'form-dialog', 'sr5-ra-biofeedback-test-dialog'],
          window: {
            title: 'Biofeedback Resist',
            resizable: true
          },
          form: { submitOnChange: false, closeOnSubmit: false },
          position: { width: 300, height: 'auto' },
          actions: {
            roll: async function(event, target) {
              event.preventDefault();
              await submit(this);
              await this.close();
            },
            cancel: async function(event, target) {
              event.preventDefault();
              await this.close();
            },
            rollMode: function(event, target) {
              event.preventDefault();
              const form = this.element?.querySelector?.('form.sr5-ra-biofeedback-test-form') ?? this.element?.querySelector?.('form');
              const mode = target?.dataset?.rollMode;
              if (form && mode) setRollModeButton(form, mode);
            },
            toggleModifyRoll: function(event, target) {
              event.preventDefault();
              const section = this.element?.querySelector?.('.modify-roll-section');
              section?.classList.toggle('expanded');
            }
          }
        };

        static PARTS = {
          content: {
            template: `modules/${MODULE_ID}/templates/biofeedback-resist-dialog.hbs`
          },
          footer: {
            template: 'systems/shadowrun5e/dist/templates/v2/dialogs/test-dialog/footer.hbs'
          }
        };

        constructor(context, options = {}) {
          super(options);
          this.sr5raContext = context;
        }

        async _prepareContext(options) {
          const base = await super._prepareContext(options);
          const merged = foundry.utils.mergeObject(base, this.sr5raContext, { inplace: false });
          outerThis._trace('biofeedbackDialog:native:prepareContext', {
            options: outerThis.safeSnapshot(options),
            baseContextKeys: Object.keys(base || {}),
            mergedKeys: Object.keys(merged || {}),
            parts: outerThis.safeSnapshot(this.constructor.PARTS),
            app: outerThis.snapshotApp(this)
          });
          return merged;
        }

        _onRender(context, options) {
          super._onRender(context, options);
          const form = this.element?.querySelector?.('form.sr5-ra-biofeedback-test-form') ?? this.element?.querySelector?.('form');
          outerThis._trace('biofeedbackDialog:native:onRender', {
            context: outerThis.safeSnapshot(context),
            options: outerThis.safeSnapshot(options),
            app: outerThis.snapshotApp(this),
            element: outerThis.snapshotHtmlDetailed(this.element),
            dialogState: outerThis.snapshotDialogElement(this.element),
            formFound: Boolean(form)
          });
          if (!form) return;
          setRollModeButton(form, this.sr5raContext.currentRollMode);
        }
      }

      const app = new SR5RABiofeedbackDialog(contextData);
      this._trace('biofeedbackDialog:native:beforeRender', { app: this.snapshotApp(app), contextData: this.safeSnapshot(contextData) });
      const renderResult = await app.render(true);
      this._trace('biofeedbackDialog:native:afterRender', {
        renderResult: this.safeSnapshot(renderResult),
        app: this.snapshotApp(app),
        element: this.snapshotHtmlDetailed(app.element),
        dialogState: this.snapshotDialogElement(app.element),
        openApplications: this.snapshotOpenApplications()
      });
      window.setTimeout(() => this._trace('biofeedbackDialog:native:afterRenderTimeout0', { app: this.snapshotApp(app), element: this.snapshotHtmlDetailed(app.element), dialogState: this.snapshotDialogElement(app.element), openApplications: this.snapshotOpenApplications() }), 0);
      window.setTimeout(() => this._trace('biofeedbackDialog:native:afterRenderTimeout100', { app: this.snapshotApp(app), element: this.snapshotHtmlDetailed(app.element), dialogState: this.snapshotDialogElement(app.element), openApplications: this.snapshotOpenApplications() }), 100);
      return true;
    } catch (err) {
      this._trace('biofeedbackDialog:native:error', { message: err?.message, stack: err?.stack, name: err?.name });
      console.warn(`${MODULE_ID} | native-style biofeedback resist dialog failed, using legacy fallback`, err);
      return false;
    }
  }

  async openBiofeedbackResistLegacyDialog({ controller, vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType, audience, promptId }) {
    this._trace('biofeedbackDialog:legacy:start', { controller: this.snapshotActor(controller), vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType });
    const escapedVehicle = this.escapeHtml(vehicleName);
    const controllerName = this.escapeHtml(controller?.name || 'Rigger');
    const controllerImg = this.escapeHtml(controller?.img || 'icons/svg/mystery-man.svg');
    const vehicleIcon = this.escapeHtml(vehicleImg || 'icons/svg/mystery-man.svg');
    const content = `
      <div class="sr5-ra-biofeedback-dialog sr5v2 sr5">
        <style>
          .sr5-ra-biofeedback-dialog{min-width:300px;}
          .sr5-ra-biofeedback-dialog .sr5-ra-doc{display:flex;align-items:center;gap:8px;margin:4px 0;color:#fff;font-weight:800;}
          .sr5-ra-biofeedback-dialog .sr5-ra-doc img{width:30px;height:30px;object-fit:contain;border:1px solid rgba(255,255,255,.35);border-radius:3px;background:rgba(0,0,0,.35);}
          .sr5-ra-biofeedback-dialog hr{border:0;border-top:1px solid #c90;margin:8px 0;}
          .sr5-ra-biofeedback-dialog .form-group{display:grid;grid-template-columns:1fr 110px;align-items:center;gap:8px;margin:5px 0;}
          .sr5-ra-biofeedback-dialog .form-group label{color:#fff;font-weight:800;}
          .sr5-ra-biofeedback-dialog input[type="number"], .sr5-ra-biofeedback-dialog select{width:100%;}
          .sr5-ra-biofeedback-dialog .sr5-ra-code{text-align:center;color:#fff;font-weight:900;margin:7px 0;}
          .sr5-ra-biofeedback-dialog .sr5-ra-section-title{font-weight:900;color:#fff;margin:8px 0 3px;}
          .sr5-ra-biofeedback-dialog .sr5-ra-toggle-row{display:grid;grid-template-columns:1fr 24px;align-items:center;gap:8px;margin:8px 0;}
          .sr5-ra-biofeedback-dialog .sr5-ra-toggle-row label{color:#fff;font-weight:700;}
        </style>
        <div class="sr5-ra-doc"><img src="${controllerImg}"/><span>${controllerName}</span></div>
        <div class="sr5-ra-doc"><img src="${vehicleIcon}"/><span>${escapedVehicle}</span></div>
        <hr/>
        <div class="form-group"><label>Incoming Damage</label><input type="number" name="incomingDamage" value="${Number(dv || 0)}" min="0" data-dtype="Number"/></div>
        <div class="form-group"><label>Type</label><select name="damageType"><option value="S" ${damageType === 'S' ? 'selected' : ''}>Stun</option><option value="P" ${damageType === 'P' ? 'selected' : ''}>Physical</option></select></div>
        <div class="form-group"><label>AP</label><input type="number" name="ap" value="0" data-dtype="Number"/></div>
        <div class="form-group"><label>Element</label><select name="element"><option value="">None</option><option value="fire">Fire</option><option value="cold">Cold</option><option value="acid">Acid</option><option value="electricity">Electricity</option><option value="pollutant">Pollutant</option><option value="radiation">Radiation</option><option value="water">Water</option></select></div>
        <hr/>
        <div class="sr5-ra-code">Willpower ${this.escapeHtml(willpower)} + Firewall ${this.escapeHtml(Number.isFinite(firewall) ? firewall : 0)}</div>
        <hr/>
        <div class="form-group"><label>Pool</label><input type="number" name="pool" value="${basePool}" min="0" data-dtype="Number"/></div>
        <div class="form-group"><label>Limit</label><input type="number" name="limit" value="0" data-dtype="Number"/></div>
        <div class="form-group"><label>Threshold</label><input type="number" name="threshold" value="0" data-dtype="Number"/></div>
        <hr/>
        <div class="sr5-ra-section-title">Modify Roll</div>
        <div class="sr5-ra-toggle-row"><label>Buy Hits</label><input type="checkbox" name="buyHits"/></div>
        <div class="sr5-ra-toggle-row"><label>Push The Limit</label><input type="checkbox" name="pushTheLimit"/></div>
        <div class="form-group"><label>Roll Mode</label>${audience ? 'Private (inherited)' : `<select name="rollMode">${this.messageModeSelectOptions()}</select>`}</div>
      </div>`;

    return this.renderDialogV2({
      id: 'sr5-ra-biofeedback-fallback-dialog',
      title: 'Biofeedback Resist',
      content,
      width: 360,
      onSubmit: async (form) => {
        const data = Object.fromEntries(new FormData(form).entries());
        await this.executeBiofeedbackResist({
          controller,
          vehicleName,
          vehicleImg,
          willpower,
          firewall,
          pool: Math.max(0, Number(data.pool || 0)),
          dv: Math.max(0, Number(data.incomingDamage || 0)),
          damageType: String(data.damageType || damageType).toUpperCase().startsWith('P') ? 'P' : 'S',
          buyHits: Boolean(data.buyHits),
          pushTheLimit: Boolean(data.pushTheLimit),
          rollMode: data.rollMode || null, audience, promptId
        });
      }
    });
  }

  async executeBiofeedbackResist(options) {
    const { promptId, controller } = options;
    if (controller?.isOwner === false) return ui.notifications.warn('SR5-RA: You do not control this rigger.');
    if (!promptId) return this.rollBiofeedbackResult(options);
    const locks = this._pendingBiofeedbackRolls ??= new Set();
    const hasResult = game.messages?.some?.(m => m.flags?.[MODULE_ID]?.biofeedbackResult?.promptId === promptId);
    if (locks.has(promptId) || hasResult) return ui.notifications.warn('SR5-RA: This biofeedback roll was already submitted.');
    locks.add(promptId);
    try {
      return await this.rollBiofeedbackResult(options);
    } finally {
      locks.delete(promptId);
    }
  }

  async rollBiofeedbackResult({ controller, vehicleName, vehicleImg, willpower, firewall, pool, dv, damageType, buyHits = false, pushTheLimit = false, rollMode = null, audience, promptId }) {
    if (buyHits && pushTheLimit) {
      ui.notifications.warn('SR5-RA: Buy Hits and Push The Limit cannot be combined.');
      return null;
    }

    let edgeBonus = 0;
    if (pushTheLimit) {
      const edge = this.getAvailableEdge(controller);
      if (edge.uses <= 0 || edge.value <= 0) {
        ui.notifications.warn('SR5-RA: No Edge is available to Push The Limit.');
        return null;
      }
      edgeBonus = edge.value;
      await this.consumeEdge(controller, edge);
    }

    const finalPool = Math.max(0, Number(pool || 0)) + edgeBonus;
    let roll = null;
    let hits = 0;
    if (buyHits) {
      hits = Math.floor(finalPool / 4);
    } else {
      roll = await new Roll(`${finalPool}d6${pushTheLimit ? 'x6' : ''}cs>=5`).evaluate();
      hits = Number(roll.total || 0);
    }
    const damageTaken = Math.max(0, Number(dv || 0) - hits);
    const sr5DamageType = damageType === 'P' ? 'physical' : 'stun';
    const flavor = await this.renderBiofeedbackResistCard({ controller, vehicleName, vehicleImg, willpower, firewall, pool: finalPool, dv, damageType, hits, damageTaken, sr5DamageType, roll, edgeBonus });
    const messageData = {
      speaker: ChatMessage.getSpeaker({ actor: controller }),
      flags: { [MODULE_ID]: { biofeedbackResult: { promptId, controllerUuid: controller.uuid, value: damageTaken, type: sr5DamageType } } }
    };
    // Do not let Roll.toMessage recompute an inherited private audience from
    // the rolling user's current preferences. Preserve exact recipient IDs.
    if (audience) Object.assign(messageData, audience.recipients);
    else this.applyMessageMode(messageData, rollMode);
    if (roll) Object.assign(messageData, { flavor, rolls: [roll], content: await roll.render() });
    else messageData.content = flavor;
    await ChatMessage.create(messageData);
    return { roll, hits, damageTaken, pool: finalPool, edgeBonus };
  }

  getAvailableEdge(actor) {
    if (!actor) return { value: 0, uses: 0 };
    let edge = null;
    try { edge = typeof actor.getEdge === 'function' ? actor.getEdge() : null; } catch (_err) {}
    edge ??= foundry.utils.getProperty(actor, 'system.attributes.edge') ?? {};
    const value = Math.max(0, Number(edge.value ?? edge.base ?? 0));
    const rawUses = Number(edge.uses);
    const uses = Math.max(0, Number.isFinite(rawUses) ? rawUses : value);
    return { value, uses };
  }

  async consumeEdge(actor, edge = this.getAvailableEdge(actor)) {
    if (!actor || edge.uses <= 0) throw new Error('No Edge is available.');
    if (typeof actor.useEdge === 'function') {
      await actor.useEdge();
      return;
    }
    await actor.update({ 'system.attributes.edge.uses': Math.max(0, edge.uses - 1) });
  }


  // An application may include several SR5 updates (overflow, initiative). Once
  // those begin, an exception is not evidence that none of them committed.
  async applyCombatEffectOnce(message, key, details, apply) {
    if (!message) return apply();
    const pending = { ...details, timestamp: Date.now(), userId: game.user?.id, status: 'applying' };
    await message.setFlag(MODULE_ID, key, pending);
    await apply();
    const done = { ...pending, status: 'applied' };
    try {
      await message.setFlag(MODULE_ID, key, done);
    } catch {
      // Retry only the receipt. Retain the persistent lock on an uncertain write.
      if (message.getFlag(MODULE_ID, key)?.status !== 'applied') await message.setFlag(MODULE_ID, key, done);
    }
  }

  async applyRiggerDamage(controller, value, type) {
    if (type === 'stun' && controller.isGrunt?.()) type = 'physical';
    if (typeof controller.addDamage === 'function') {
      return controller.addDamage(this.buildSR5RADamage(value, type));
    }

    // Legacy actors without SR5Actor.addDamage. Apply both tracks in one update.
    const track = controller.system?.track;
    const changes = {};
    const fill = (monitor, path, boxes) => {
      const current = Number(monitor?.value);
      const max = Number(monitor?.max ?? Infinity);
      if (!Number.isFinite(current) || !(max >= current)) throw new Error('Invalid rigger damage monitor.');
      const applied = Math.min(boxes, max - current);
      if (applied > 0) changes[path] = current + applied;
      return boxes - applied;
    };
    if (type === 'stun') value = Math.floor(fill(track?.stun, 'system.track.stun.value', value) / 2);
    if (value > 0) value = fill(track?.physical, 'system.track.physical.value', value);
    if (value > 0) fill(track?.physical?.overflow, 'system.track.physical.overflow.value', value);
    if (Object.keys(changes).length) await controller.update(changes);
  }

  async applyBiofeedbackDamageFromButton(button, message = null) {
    if (button.dataset.applied === '1' || button.dataset.applied === 'pending') return;
    const key = 'biofeedbackDamageApplied';
    const locks = this._pendingBiofeedbackDamage ??= new Set();
    const lockId = message?.id ?? button;
    if (locks.has(lockId)) return;
    if (message) {
      if (!message.isAuthor && (message.author?.active || !game.user?.isGM || !this.isAutomationAuthority())) {
        return ui.notifications.warn('SR5-RA: Only the author or the primary GM after disconnection can apply this damage.');
      }
      if (['applying', 'applied'].includes(message.getFlag?.(MODULE_ID, key)?.status)) {
        return ui.notifications.info('SR5-RA: This biofeedback damage was already submitted.');
      }
    }
    const result = message?.getFlag?.(MODULE_ID, 'biofeedbackResult') ?? button.dataset;
    const value = Number(result.value ?? result.damageValue);
    const type = result.type ?? result.damageType;
    if (!Number.isSafeInteger(value) || value <= 0 || !['physical', 'stun'].includes(type)) return;
    locks.add(lockId);
    button.dataset.applied = 'pending';
    try {
      const controller = await fromUuid(result.controllerUuid);
      if (!controller || controller.isOwner === false) throw new Error('Cannot update the original rigger.');
      const label = `Applied ${value}${type === 'physical' ? 'P' : 'S'} to ${controller.name}`;
      await this.applyCombatEffectOnce(message, key, { controllerUuid: controller.uuid, value, type, label },
        () => this.applyRiggerDamage(controller, value, type));
      button.dataset.applied = '1';
      button.classList.add('disabled');
      button.setAttribute('aria-disabled', 'true');
      button.textContent = label;
      ui.notifications.info(`${SR5RA_LABEL}: ${label}.`);
    } catch (err) {
      const locked = ['applying', 'applied'].includes(message?.getFlag?.(MODULE_ID, key)?.status);
      button.dataset.applied = locked ? '1' : '0';
      console.warn(`${MODULE_ID} | failed to apply or confirm biofeedback damage`, err);
      ui.notifications.warn(locked ? 'SR5-RA: Check the rigger damage tracks before any manual correction.' : `SR5-RA: ${err.message}`);
    } finally {
      locks.delete(lockId);
    }
  }

  findTokenForActor(actor) {
    if (!actor || !canvas?.tokens) return null;
    return canvas.tokens.placeables?.find?.(t => t.actor === actor || (actor.uuid && t.actor?.uuid === actor.uuid)) ?? null;
  }

  async maybeMoveRiggerFullDefenseInitiative(message, { fromGMRequest = false } = {}) {
    const key = 'fullDefenseInitiativeApplied';
    if (!message?.id || this._initiativeAdjustedMessages.has(message.id)) return;
    try {
      const existing = message.getFlag?.(MODULE_ID, key);
      if (['applying', 'applied'].includes(existing?.status)) return;
      const data = this.savedSR5TestData(message);
      const test = data?.type ? { data } : message.test;
      if ((data?.type ?? test?.constructor?.name) !== 'PhysicalDefenseTest') return;
      if (!this.isFullDefenseInitiativeResult(test, message)) return;
      const info = test.data?.action?.sr5RiggerAssistant ?? test.data?.sr5RiggerAssistant ?? {};
      const actor = this.actorFromChatMessage(message, info.vehicleUuid) ?? (!message.speaker?.token && !info.vehicleUuid ? test.actor : null);
      if (!actor || !this.actorLooksVehicleOrDrone(actor)) return;
      const controlMode = info.controlMode ?? this.detectControlMode(actor);
      if (!['autopilot', 'manual', 'remote', 'rigger'].includes(controlMode)) return;
      if (controlMode !== 'autopilot' && info.controllerUuid === null) return;
      const initiativeActor = controlMode === 'autopilot' ? actor
        : (info.controllerUuid ? this.resolveEffectActor(info.controllerUuid) : this.getController(actor));
      const combat = game.combat;
      if (!initiativeActor || !combat) return;
      const speakerToken = controlMode === 'autopilot' ? (actor.token?.id ?? message.speaker?.token) : null;
      const combatant = this.findCombatantForActor(initiativeActor, speakerToken);
      if (!combatant || !Number.isFinite(combatant.initiative)) return;
      const previousInitiative = combatant.initiative;
      const finalInitiative = previousInitiative - 10;
      if (finalInitiative < 0) return ui.notifications.warn('SR5-RA: Insufficient initiative for Full Defense.');
      const primaryGM = this.primaryActiveGM();
      const details = {
        controlMode, combatId: combat.id, combatantId: combatant.id, vehicleUuid: actor.uuid,
        initiativeActorUuid: initiativeActor.uuid, initiativeActorName: initiativeActor.name
      };
      if (fromGMRequest) {
        // Only the active GM may fulfill a matching request on the author's own roll.
        const author = message.author;
        if (!game.user?.isGM || primaryGM?.id !== game.user.id || !author || !data) return;
        if (existing?.status !== 'requested' || existing.userId !== author.id ||
            existing.combatId !== combat.id || existing.combatantId !== combatant.id ||
            existing.initiativeActorUuid !== initiativeActor.uuid || existing.vehicleUuid !== actor.uuid) return;
        if (!author.isGM && (!actor.testUserPermission?.(author, 'OWNER') ||
            !initiativeActor.testUserPermission?.(author, 'OWNER'))) return;
      } else if (!game.user?.isGM && primaryGM && game.socket?.emit) {
        if (existing?.status === 'requested') return;
        await message.setFlag(MODULE_ID, key, {
          ...details, status: 'requested', timestamp: Date.now(), userId: game.user.id, gmUserId: primaryGM.id
        });
        game.socket.emit(`module.${MODULE_ID}`, {
          type: 'applyFullDefenseInitiative', messageId: message.id, requestedBy: game.user.id
        });
        return;
      } else if (!game.user?.isGM && !combatant.isOwner) {
        return;
      }

      this._initiativeAdjustedMessages.add(message.id);
      const receipt = { ...details, previousInitiative, finalInitiative };
      await this.applyCombatEffectOnce(message, key, receipt, () => combat.setInitiative(combatant.id, finalInitiative));
      this._trace('fullDefenseInitiative:applied', { messageId: message.id, ...receipt });
      ui.notifications.info(`${SR5RA_LABEL}: Full Defense initiative applied to ${initiativeActor.name}.`);
    } catch (err) {
      const status = message.getFlag?.(MODULE_ID, key)?.status;
      if (!['applying', 'applied'].includes(status)) this._initiativeAdjustedMessages.delete(message.id);
      console.warn(`${MODULE_ID} | failed to apply or confirm Full Defense initiative`, err);
      ui.notifications.warn('SR5-RA: Check the initiative tracker before any manual correction.');
    }
  }

  hideAppliedFullDefenseInitiativeButton(html, messageLike = null) {
    try {
      const root = this.normalizeHtmlElement(html);
      const card = root?.closest?.('.chat-message') ?? root?.querySelector?.('.chat-message') ?? root;
      const messageId = card?.dataset?.messageId ?? card?.getAttribute?.('data-message-id');
      const message = messageLike?.documentName === 'ChatMessage' || typeof messageLike?.getFlag === 'function'
        ? messageLike
        : (messageLike?.document?.documentName === 'ChatMessage'
          ? messageLike.document
          : (messageLike?.object?.documentName === 'ChatMessage' ? messageLike.object : game.messages?.get?.(messageId)));
      const applied = message?.getFlag?.(MODULE_ID, 'fullDefenseInitiativeApplied');
      const test = message?.test;
      const actor = test?.actor ?? this.actorFromChatMessage(message);
      const managedFullDefense = test?.constructor?.name === 'PhysicalDefenseTest'
        && actor && this.actorLooksVehicleOrDrone(actor)
        && this.isFullDefenseInitiativeResult(test, message)
        && this.isSR5RASequenceData(test.data);
      if (!managedFullDefense && !['requested', 'applying', 'applied'].includes(applied?.status)) return;

      let statusLabel = 'Scheduled';
      let statusTarget = 'Automatic application';
      let statusTransition = '';
      if (applied?.status === 'requested') {
        statusLabel = 'Awaiting GM application';
        statusTarget = `For ${applied.initiativeActorName || 'the controller'}`;
      } else if (applied?.status === 'applying') {
        statusLabel = Date.now() - applied.timestamp > 30000 ? 'Check initiative before correcting manually' : 'Applying...';
        statusTarget = `For ${applied.initiativeActorName || 'the controller'}`;
      } else if (applied?.status === 'applied') {
        statusLabel = 'Initiative: -10';
        statusTarget = `Applied to ${applied.initiativeActorName || 'the controller'}`;
        statusTransition = Number.isFinite(Number(applied.previousInitiative)) && Number.isFinite(Number(applied.finalInitiative))
          ? `${applied.previousInitiative} → ${applied.finalInitiative}`
          : '';
      }

      for (const button of root?.querySelectorAll?.('.result-action[data-action="modifyCombatantInit"]') ?? []) {
        const row = button.closest?.('.test-value');
        row?.classList?.add?.('sr5-ra-initiative-row');
        button.classList?.remove?.('button', 'result-action');
        button.classList?.add?.('sr5-ra-initiative-status');
        button.removeAttribute?.('data-action');
        button.setAttribute?.('data-sr5-ra-initiative-status', applied?.status ?? 'scheduled');
        const document = button.ownerDocument ?? globalThis.document;
        if (!document?.createElement || !button.replaceChildren) {
          button.textContent = [statusLabel, statusTarget, statusTransition].filter(Boolean).join('\n');
          continue;
        }
        const lines = [statusLabel, statusTarget, statusTransition].filter(Boolean).map((text, index) => {
          const line = document.createElement('span');
          line.className = `sr5-ra-initiative-line sr5-ra-initiative-line-${index + 1}`;
          line.textContent = text;
          return line;
        });
        button.replaceChildren(...lines);
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | failed to hide automatically applied Full Defense initiative button`, err);
    }
  }

  findCombatantForActor(actor, tokenId = null) {
    if (!actor || !game.combat) return null;
    const matches = Array.from(game.combat.combatants ?? []).filter(combatant => {
      const candidate = combatant.actor ?? combatant.token?.actor;
      return candidate === actor || (actor.uuid && candidate?.uuid === actor.uuid);
    });
    if (tokenId) {
      const exact = matches.find(c => (c.tokenId ?? c.token?.id) === tokenId);
      if (exact) return exact;
      if (matches.some(c => c.tokenId || c.token?.id)) return null;
    }
    return matches.length === 1 ? matches[0] : null;
  }

  resolveEffectActor(uuid) {
    if (!/^(?:Actor\.[^.]+|Scene\.[^.]+\.Token\.[^.]+(?:\.Actor\.[^.]+)?)$/.test(uuid)) return null;
    try {
      if (typeof fromUuidSync === 'function') {
        const document = fromUuidSync(uuid);
        if (document) return document.actor ?? document;
      }
    } catch (_err) { /* Resolve world and scene documents from their collections below. */ }
    const world = /^Actor\.([^.]+)$/.exec(uuid);
    if (world) return game.actors?.get?.(world[1]) ?? null;
    const token = /^Scene\.([^.]+)\.Token\.([^.]+)(?:\.Actor\.([^.]+))?$/.exec(uuid);
    if (!token) return null;
    const scene = game.scenes?.get?.(token[1]) ?? (canvas?.scene?.id === token[1] ? canvas.scene : null);
    const actor = scene?.tokens?.get?.(token[2])?.actor;
    return actor && (!token[3] || actor.id === token[3]) ? actor : null;
  }

  actorFromChatMessage(message, vehicleUuid = null) {
    const speaker = message?.speaker ?? message?._source?.speaker;
    const data = this.savedSR5TestData(message);
    const source = vehicleUuid ?? data?.sourceActorUuid ?? data?.sourceUuid;
    // Never collapse an unresolved synthetic Actor to its world base ID.
    if (source?.startsWith('Scene.')) return this.resolveEffectActor(source);
    if (speaker?.token) {
      const sceneId = speaker.scene ?? canvas?.scene?.id;
      const tokenActor = this.resolveEffectActor('Scene.' + sceneId + '.Token.' + speaker.token);
      if (!tokenActor || (speaker.actor && tokenActor.id !== speaker.actor)) return null;
      if (vehicleUuid && tokenActor.uuid !== vehicleUuid) return null;
      return tokenActor;
    }
    if (source?.startsWith('Actor.')) return this.resolveEffectActor(source);
    return speaker?.actor ? game.actors?.get?.(speaker.actor) ?? null : null;
  }

  extractFinalDamageFromChatContent(content) {
    const root = document.createElement('div');
    root.innerHTML = content || '';
    const text = String(root.textContent ?? '').replace(/\s+/g, ' ');
    const matches = Array.from(text.matchAll(/(?:Damage|Dégâts)\s*:\s*(\d+)\s*([PS])\s*(?:→|->|=>|to|à)\s*(\d+)\s*([PS])/gi));
    const m = matches.at(-1);
    if (!m) return null;
    return { original: Number(m[1]), originalType: m[2].toUpperCase(), value: Number(m[3]), type: m[4].toUpperCase() };
  }

  getFirewall(actor) {
    if (!actor) return NaN;
    const direct = this.firstNumber(actor, [
      'system.matrix.firewall.value',
      'system.matrix.firewall',
      'system.matrix.attributes.firewall.value',
      'system.technology.firewall.value',
      'system.technology.firewall'
    ]);
    if (Number.isFinite(direct)) return direct;
    const activeDevice = this.getActiveMatrixDevice(actor);
    if (activeDevice) {
      const fw = this.firstNumber(activeDevice, [
        'system.atts.firewall.value',
        'system.attributes.firewall.value',
        'system.matrix.firewall.value',
        'system.technology.firewall.value',
        'system.firewall.value',
        'system.firewall'
      ]);
      if (Number.isFinite(fw)) return fw;
    }
    let best = NaN;
    for (const item of actor.items ?? []) {
      if (!this.itemLooksMatrixDevice(item)) continue;
      if (!this.itemLooksEquippedOrOnline(item)) continue;
      const fw = this.firstNumber(item, [
        'system.atts.firewall.value',
        'system.attributes.firewall.value',
        'system.matrix.firewall.value',
        'system.technology.firewall.value',
        'system.firewall.value',
        'system.firewall'
      ]);
      if (Number.isFinite(fw)) best = Math.max(Number.isFinite(best) ? best : 0, fw);
    }
    return best;
  }

  macroNoiseModifier(action, { vehicle, controller, controlMode }) {
    // Match Noise Manager's native rigging hook, including its missing-driver fallback.
    if (!['remote', 'rigger'].includes(controlMode) || ['defense', 'fullDefense'].includes(action)) return 0;
    if (!game.modules?.get('sr5-noise-manager')?.active || typeof game.sr5NoiseManager?.calculateForActor !== 'function') return 0;
    try {
      const modifier = game.sr5NoiseManager.calculateForActor(controller ?? vehicle)?.nativeModifier;
      return Number.isInteger(modifier) && modifier < 0 ? modifier : 0;
    } catch (error) {
      console.warn(`${MODULE_ID} | Could not calculate Noise for this roll.`, error);
      return 0;
    }
  }

  // Standalone rolls bypass SR5 test preparation. Keep buildPool free of these
  // adjustments so native tests still receive each modifier exactly once.
  withMacroModifiers(base, action, context) {
    const wounds = this.vehicleWoundPenalties(context.vehicle, context.controller, context.controlMode, action);
    const noise = this.macroNoiseModifier(action, context);
    if (!wounds?.driverPenalty && !wounds?.vehiclePenalty && !noise) return base;
    const parts = base.parts.map(({ name, value }) => [name, value]);
    if (wounds?.driverPenalty) parts.push(['Driver Wounds', wounds.driverPenalty]);
    if (wounds?.vehiclePenalty) parts.push(['Vehicle Wounds', wounds.vehiclePenalty]);
    if (noise) parts.push(['Noise', noise]);
    return { ...base, ...this.result(base.label, parts, base.limit, base.limitLabel, base.limitParts) };
  }

  async rollDroneAction(options = {}) {
    const vehicle = options.vehicleOverride ?? this.getSelectedActor();
    if (!vehicle) {
      ui.notifications.warn('Select the drone or vehicle token.');
      return null;
    }
    if (!this.actorLooksVehicleOrDrone(vehicle)) {
      ui.notifications.warn('SR5-RA: The selected token must be a drone or vehicle.');
      return null;
    }

    const controller = this.getController(vehicle);
    const controlMode = options.controlMode && options.controlMode !== 'auto' ? options.controlMode : this.detectControlMode(vehicle);
    const initiativeMode = options.initiativeMode && options.initiativeMode !== 'auto' ? options.initiativeMode : this.detectInitiativeMode(controller);
    const vehicleType = options.vehicleType && options.vehicleType !== 'auto' ? options.vehicleType : this.detectVehicleType(vehicle);
    const controlRig = options.controlRigOverride ?? this.getControlRigRating(controller);
    const dataProcessing = options.dataProcessingOverride ?? this.getDataProcessing(controller);
    const modifier = Number(options.modifier ?? 0);

    const context = { vehicle, controller, controlMode, initiativeMode, vehicleType, controlRig, dataProcessing, modifier, options };
    const action = options.action ?? 'perception';
    const base = this.buildPool(action, context);
    if (!base) return ui.notifications.warn('Unknown action.');
    if (base.error) return ui.notifications.warn(base.error);
    const result = this.withMacroModifiers(base, action, context);
    if (game.settings.get(MODULE_ID, 'debugLogging')) this.debug('Roll context', this.debugContext(context, result));
    if (result.pool <= 0) return ui.notifications.warn(`Invalid pool: ${result.pool}. Check the drone and controller data.`);

    if (controlMode === 'remote' && game.settings.get(MODULE_ID, 'warnMissingRemoteDataProcessing') && !Number.isFinite(dataProcessing)) {
      ui.notifications.warn('Remote/Control Device: Data Processing was not detected. Provide an override to apply the RAW limit.');
    }

    const rollData = { vehicle, controller, controlMode, initiativeMode, vehicleType, controlRig, dataProcessing, result,
      options: { ...options, ...result.shot } };

    if (game.settings.get(MODULE_ID, 'showRollDialog') && !options.skipRollDialog) {
      return this.openRollDialog(rollData);
    }

    const threshold = this.pilotThreshold(options.threshold, this.pilotThresholdReduction(rollData));
    return this.executeRoll(rollData, { pool: result.pool, limit: result.limit, threshold, buyHits: false, pushTheLimit: false, extended: false, rollMode: null });
  }

  async openRollDialog(rollData) {
    const { vehicle, controller, controlMode, initiativeMode, result, options } = rollData;
    const canPushTheLimit = Boolean(controller) && ['manual', 'remote', 'rigger'].includes(controlMode);
    const poolAdjustments = this.rollDialogPoolAdjustments(result);
    const limitAdjustments = this.rollDialogLimitAdjustments(result);
    const reduction = this.pilotThresholdReduction(rollData);
    const rawThreshold = Math.max(0, Number(options.threshold) || 0);
    const basePool = this.sumAdjustmentValues(poolAdjustments, true);
    const baseLimit = Number.isFinite(result.limit) ? this.sumAdjustmentValues(limitAdjustments, true) : '';

    const content = `
      <div class="sr5-ra-roll-dialog">
        <style>
          .sr5-ra-roll-dialog .sr5-ra-header{border-bottom:1px solid #c90;margin-bottom:8px;padding-bottom:6px;}
          .sr5-ra-roll-dialog .sr5-ra-line{display:flex;gap:8px;align-items:center;margin:4px 0;}
          .sr5-ra-roll-dialog .sr5-ra-line label{flex:1;}
          .sr5-ra-roll-dialog input[type="number"]{width:72px;}
          .sr5-ra-roll-dialog .sr5-ra-section{border-top:1px solid #c90;margin-top:8px;padding-top:6px;}
          .sr5-ra-roll-dialog .sr5-ra-section h4{margin:2px 0 6px 0;}
          .sr5-ra-roll-dialog .sr5-ra-mod{display:grid;grid-template-columns: 1fr 70px 26px;gap:6px;align-items:center;margin:3px 0;}
          .sr5-ra-roll-dialog .sr5-ra-total{font-weight:bold;border-top:1px solid #555;margin-top:4px;padding-top:4px;}
          .sr5-ra-roll-dialog .sr5-ra-hint{opacity:.8;font-size:0.9em;}
        </style>
        <div class="sr5-ra-header">
          <h3>${result.label}</h3>
          <div><strong>${vehicle.name}</strong>${controller ? ` — controller: <strong>${controller.name}</strong>` : ''}</div>
          <div>Mode: <strong>${this.displayMode(controlMode, initiativeMode)}</strong></div>
          ${options.nativeWeaponName ? `<div>Mounted weapon: <strong>${this.escapeHtml(options.nativeWeaponName)}</strong></div>` : ''}
          ${options.source === 'native' ? `<div class="sr5-ra-hint">Native action intercepted: ${options.nativeActionLabel ?? result.label}</div>` : ''}
        </div>

        <div class="sr5-ra-section" data-section="pool">
          <h4>Pool</h4>
          ${poolAdjustments.map((adj, idx) => this.adjustmentRow('pool', adj, idx)).join('')}
          <div class="sr5-ra-line">
            <label>Situational modifier</label>
            <input type="number" name="poolCustom" value="0" data-affects="pool" />
            <span></span>
          </div>
          <div class="sr5-ra-line sr5-ra-total">
            <label>Pool final</label>
            <input type="number" name="poolFinal" value="${basePool}" />
            <span></span>
          </div>
        </div>

        <div class="sr5-ra-section" data-section="limit">
          <h4>Limit</h4>
          ${Number.isFinite(result.limit) ? limitAdjustments.map((adj, idx) => this.adjustmentRow('limit', adj, idx)).join('') : '<div>None</div>'}
          ${Number.isFinite(result.limit) ? `
          <div class="sr5-ra-line">
            <label>Limit modifier</label>
            <input type="number" name="limitCustom" value="0" data-affects="limit" />
            <span></span>
          </div>
          <div class="sr5-ra-line sr5-ra-total">
            <label>Limit finale</label>
            <input type="number" name="limitFinal" value="${baseLimit}" />
            <span></span>
          </div>` : '<input type="hidden" name="limitFinal" value="" />'}
        </div>

        <div class="sr5-ra-section" data-section="threshold">
          <h4>Threshold</h4>
          <div class="sr5-ra-line">
            <label>${reduction ? `Threshold with terrain (Control Rig −${reduction}, minimum 1)` : 'Threshold modifier'}</label>
            <input type="number" name="thresholdCustom" value="${rawThreshold}" data-affects="threshold" min="0" />
            <span></span>
          </div>
          <div class="sr5-ra-line sr5-ra-total">
            <label>Threshold final</label>
            <input type="number" name="thresholdFinal" value="${this.pilotThreshold(rawThreshold, reduction)}" min="0" />
            <span></span>
          </div>
        </div>

        <div class="sr5-ra-section">
          <h4>Modify Roll</h4>
          <div class="sr5-ra-line"><label>Buy Hits</label><input type="checkbox" name="buyHits" /></div>
          <div class="sr5-ra-line"${canPushTheLimit ? '' : ' data-tooltip="Push The Limit requires Manual, Remote or Rigger control and uses the controller’s Edge."'}><label>Push The Limit</label><input type="checkbox" name="pushTheLimit" ${canPushTheLimit ? '' : 'disabled'} /></div>
          <div class="sr5-ra-line" data-tooltip="Extended tests are handled by native SR5 SuccessTest dialogs when the test type supports them."><label>Extended (native SR5)</label><input type="checkbox" name="extended" disabled /></div>
          <div class="sr5-ra-line"><label>Roll Mode</label><select name="rollMode">${this.messageModeSelectOptions()}</select></div>
        </div>
      </div>`;

    return this.renderDialogV2({
      id: 'sr5-ra-roll-dialog',
      title: `${result.label} Test`,
      content,
      width: 430,
      onSubmit: async (form) => {
        const data = Object.fromEntries(new FormData(form).entries());
        await this.executeRoll(rollData, {
          pool: Number(data.poolFinal || 0),
          limit: data.limitFinal === '' ? null : Number(data.limitFinal),
          threshold: Number(data.thresholdFinal || 0),
          buyHits: Boolean(data.buyHits),
          pushTheLimit: Boolean(data.pushTheLimit),
          extended: false,
          rollMode: data.rollMode || null,
          customPool: Number(data.poolCustom || 0),
          customLimit: Number(data.limitCustom || 0),
          customThreshold: Number(data.thresholdCustom || 0)
        });
      },
      onRender: (element) => this.activateRollDialogListeners(element, reduction)
    });
  }

  adjustmentRow(kind, adj, idx) {
    const checked = adj.enabled === false ? '' : 'checked';
    const disabled = adj.locked ? 'disabled' : '';
    return `<div class="sr5-ra-mod" data-kind="${kind}">
      <label>${adj.label}</label>
      <input type="number" name="${kind}Adj${idx}" value="${Number(adj.value || 0)}" data-affects="${kind}" ${disabled}/>
      <input type="checkbox" name="${kind}AdjEnabled${idx}" data-affects="${kind}" ${checked} ${disabled}/>
    </div>`;
  }

  activateRollDialogListeners(html, reduction = 0) {
    const root = html[0] ?? html;
    const recompute = event => {
      for (const kind of ['pool', 'limit']) {
        const section = root.querySelector(`[data-section="${kind}"]`);
        if (!section) continue;
        let total = 0;
        for (const row of section.querySelectorAll('.sr5-ra-mod')) {
          const cb = row.querySelector('input[type="checkbox"]');
          const input = row.querySelector('input[type="number"]');
          if (!cb || cb.checked) total += Number(input?.value || 0);
        }
        total += Number(section.querySelector(`[name="${kind}Custom"]`)?.value || 0);
        const final = section.querySelector(`[name="${kind}Final"]`);
        if (final) final.value = String(total);
      }
      const thresholdSection = root.querySelector('[data-section="threshold"]');
      if (thresholdSection && (!event || event.target?.name === 'thresholdCustom')) {
        const total = Number(thresholdSection.querySelector('[name="thresholdCustom"]')?.value || 0);
        const final = thresholdSection.querySelector('[name="thresholdFinal"]');
        if (final) final.value = String(this.pilotThreshold(total, reduction));
      }
    };

    root.querySelectorAll('[data-affects], input[type="checkbox"]').forEach(el => {
      el.addEventListener('change', recompute);
      el.addEventListener('input', recompute);
    });
    recompute();
  }

  rollDialogPoolAdjustments(result) {
    return (result.parts ?? []).map(p => ({ label: p.name, value: p.value, enabled: true }));
  }

  rollDialogLimitAdjustments(result) {
    if (!Number.isFinite(result.limit)) return [];
    if (Array.isArray(result.limitParts) && result.limitParts.length) return result.limitParts.map(p => ({ label: p.name, value: p.value, enabled: true }));
    return [{ label: result.limitLabel || 'Limit', value: result.limit, enabled: true }];
  }

  sumAdjustmentValues(adjustments, enabledOnly = true) {
    return adjustments.reduce((sum, a) => sum + ((enabledOnly && a.enabled === false) ? 0 : Number(a.value || 0)), 0);
  }

  async executeRoll(rollData, finalData) {
    const { vehicle, controller, controlMode, initiativeMode, vehicleType, controlRig, dataProcessing, result, options } = rollData;
    if (!this.validateRollInputs(vehicle, { ...options, action: options.action ?? 'perception', controlMode, dataProcessing })) return null;
    const pool = Math.max(0, Number(finalData.pool || 0));
    const limit = Number.isFinite(finalData.limit) ? Number(finalData.limit) : null;
    const threshold = Math.max(0, Number(finalData.threshold || 0));

    if (finalData.buyHits && finalData.pushTheLimit) {
      ui.notifications.warn('SR5-RA: Buy Hits and Push The Limit cannot be combined.');
      return null;
    }

    let edgeBonus = 0;
    if (finalData.pushTheLimit) {
      if (!controller || !['manual', 'remote', 'rigger'].includes(controlMode)) {
        ui.notifications.warn('SR5-RA: Push The Limit requires Manual, Remote or Rigger control and a controller with available Edge.');
        return null;
      }
      const edge = this.getAvailableEdge(controller);
      if (edge.uses <= 0 || edge.value <= 0) {
        ui.notifications.warn('SR5-RA: No Edge is available to Push The Limit.');
        return null;
      }
      edgeBonus = edge.value;
      await this.consumeEdge(controller, edge);
    }

    const finalPool = pool + edgeBonus;

    let hits, roll = null, limitedHits;
    if (finalData.buyHits) {
      hits = Math.floor(finalPool / 4);
    } else {
      roll = await new Roll(`${finalPool}d6${finalData.pushTheLimit ? 'x6' : ''}cs>=5`).evaluate();
      hits = roll.total;
    }
    limitedHits = Number.isFinite(limit) && limit > 0 && !finalData.pushTheLimit ? Math.min(hits, limit) : hits;
    const successText = threshold > 0 ? (limitedHits >= threshold ? 'Success' : 'Failure') : '';

    const details = this.buildChatDetails({ vehicle, controller, controlMode, initiativeMode, vehicleType, controlRig, dataProcessing, result, options });
    const dialogMeta = this.buildDialogAdjustmentDetails(result, finalData);
    const flavor = `
      <h3>SR5 Rigger Assistant — ${result.label}</h3>
      ${options.source === 'native' && game.settings.get(MODULE_ID, 'showInterceptionMetadata') ? `<p><em>Native SR5 action intercepted: ${options.nativeActionLabel ?? result.label}. Native roll replaced.</em></p>` : ''}
      <p><strong>Drone/Vehicle:</strong> ${vehicle.name}<br/>
      <strong>Controller:</strong> ${controller?.name ?? 'None / Autopilot'}<br/>
      <strong>Mode:</strong> ${this.displayMode(controlMode, initiativeMode)}<br/>
      <strong>Pool:</strong> ${result.breakdown.join(' + ')}${finalData.customPool ? ` + Custom ${finalData.customPool}` : ''}${edgeBonus ? ` + Edge ${edgeBonus}` : ''} = <strong>${finalPool}</strong><br/>
      <strong>Limit:</strong> ${result.limitLabel}${Number.isFinite(limit) ? ` = <strong>${limit}</strong>` : ''}<br/>
      <strong>Threshold:</strong> ${threshold}<br/>
      <strong>Limited Hits:</strong> ${limitedHits}${successText ? ` — <strong>${successText}</strong>` : ''}</p>
      ${dialogMeta}
      ${game.settings.get(MODULE_ID, 'chatCalculationDetails') ? details : ''}`;

    const messageData = { speaker: ChatMessage.getSpeaker({ actor: vehicle }), flavor };
    const messageMode = this.applyMessageMode(messageData, finalData.rollMode);
    if (roll) await roll.toMessage(messageData, { rollMode: messageMode });
    else await ChatMessage.create({ ...messageData, content: `${flavor}<p><strong>Buy Hits:</strong> ${hits}</p>` });
    return { roll, hits, limitedHits, ...result, pool: finalPool, limit, threshold, edgeBonus };
  }

  buildDialogAdjustmentDetails(result, finalData) {
    if (!game.settings.get(MODULE_ID, 'chatCalculationDetails')) return '';
    const rows = [];
    if (finalData.customPool) rows.push(['Custom pool modifier', finalData.customPool]);
    if (finalData.customLimit) rows.push(['Custom limit modifier', finalData.customLimit]);
    if (finalData.customThreshold) rows.push(['Custom threshold modifier', finalData.customThreshold]);
    if (finalData.buyHits) rows.push(['Buy Hits', 'yes']);
    if (finalData.pushTheLimit) rows.push(['Push The Limit', 'yes']);
    if (finalData.extended) rows.push(['Extended', 'yes']);
    if (!rows.length) return '';
    return `<details class="sr5-ra-details"><summary>Manual roll adjustments</summary><table>${rows.map(([k, v]) => `<tr><td><strong>${k}</strong></td><td>${v}</td></tr>`).join('')}</table></details>`;
  }

  buildChatDetails(ctx) {
    const activeDevice = this.getActiveMatrixDevice(ctx.controller);
    const rows = [];
    rows.push(['Action source', ctx.options.source === 'native' ? 'Native SR5 intercepted' : 'Macro / Dialog']);
    rows.push(['Vehicle type', ctx.vehicleType]);
    rows.push(['Control mode', ctx.controlMode]);
    rows.push(['Interface', ctx.controlMode === 'manual' || ctx.controlMode === 'autopilot' ? 'ignored' : ctx.initiativeMode]);
    if (ctx.controller) rows.push(['Active Matrix device', activeDevice?.name ?? 'not detected']);
    if (ctx.options?.nativeWeaponName) rows.push(['Mounted weapon', this.escapeHtml(ctx.options.nativeWeaponName)]);
    if (Number.isFinite(ctx.dataProcessing)) rows.push(['Data Processing', ctx.dataProcessing]);
    if (Number.isFinite(ctx.controlRig)) rows.push(['Control Rig', ctx.controlRig]);

    return `<details class="sr5-ra-details"><summary>SR5 Rigger Assistant details</summary>
      <table>${rows.map(([k, v]) => `<tr><td><strong>${k}</strong></td><td>${v}</td></tr>`).join('')}</table>
    </details>`;
  }

  debugContext(ctx, result) {
    return {
      source: ctx.options?.source ?? 'dialog',
      nativeActionLabel: ctx.options?.nativeActionLabel ?? null,
      action: ctx.options?.action,
      vehicle: ctx.vehicle?.name,
      controller: ctx.controller?.name,
      controlMode: ctx.controlMode,
      initiativeMode: ctx.initiativeMode,
      vehicleType: ctx.vehicleType,
      activeMatrixDevice: this.getActiveMatrixDevice(ctx.controller)?.name ?? null,
      dataProcessing: ctx.dataProcessing,
      controlRig: ctx.controlRig,
      pool: result?.pool,
      breakdown: result?.breakdown,
      limit: result?.limit,
      limitLabel: result?.limitLabel
    };
  }

  buildPool(action, ctx) {
    switch (action) {
      case 'pilot': return this.poolPilot(ctx);
      case 'perception': return this.poolPerception(ctx);
      case 'infiltration': return this.poolInfiltration(ctx);
      case 'gunnery': return this.poolGunnery(ctx);
      case 'defense': return this.poolDefense(ctx, false);
      case 'fullDefense': return this.poolDefense(ctx, true);
      default: return null;
    }
  }

  pilotLimitKind(vehicle, selected) {
    if (selected === 'speed' || selected === 'handling') return selected;
    return vehicle?.system?.environment === 'speed' ? 'speed' : 'handling';
  }

  // SR5 pp. 199, 201. Physical initiative alone cannot establish AR use
  // at the wheel. Remote Control Device uses AR unless the driver is in VR.
  pilotAssistance({ controlMode, initiativeMode, controller, options }) {
    if (controlMode === 'autopilot') return 0;
    if (options?.pilotAssist === 'none') return 0;
    if (options?.pilotAssist === 'ar') return 1;
    if (options?.pilotAssist === 'vr') return 2;
    if (controlMode === 'rigger') return 2;
    if (controlMode === 'remote') return ['cold', 'hot'].includes(initiativeMode) ? 2 : 1;
    return controller?.system?.initiative?.perception === 'ar' ? 1 : 0;
  }

  pilotHandlingPenalty(vehicle, kind) {
    if (kind !== 'handling') return 0;
    const base = this.getLimit(vehicle, kind);
    return base > 0 ? Math.max(1 - base, this.getVehicleWoundPenalty(vehicle)) : 0;
  }

  // SR5 pp. 201, 452. Zero means no threshold. Apply the rig after terrain.
  pilotThresholdReduction({ options, controlMode, controlRig }) {
    return options?.action === 'pilot' && !options.opposed && controlMode === 'rigger' ? Number(controlRig) || 0 : 0;
  }

  pilotThreshold(value, rating) {
    const base = Math.max(0, Number(value) || 0);
    return base > 0 ? Math.max(1, base - Math.max(0, Number(rating) || 0)) : 0;
  }

  prepareVehicleTestModifiers(test, info) {
    const { action, limit, threshold, following } = test.data;
    const kind = action.limit?.attribute || info.pilotLimitType;
    if (limit) {
      // SR5 0.38.1 may already supply this term. Keep a single penalty
      // based on undamaged Handling, even after changing the selected limit.
      const name = 'SR5.Vehicle.DamagedVehicle';
      const damage = this.pilotHandlingPenalty(test.actor, kind);
      const existing = limit.changes?.find(change => change.name === name);
      if (damage && existing) existing.value = damage;
      else if (damage) (limit.changes ??= []).push({ name, value: damage, enabled: true, ...sr5raChange() });
      else if (existing) limit.changes = limit.changes.filter(change => change.name !== name);
    }
    if (!threshold || info.controlMode !== 'rigger' || following?.against || action.opposed?.test) return;
    // Never feed a previously reduced threshold back into this calculation.
    // A typed native ManualOverride is the user's final number.
    const label = 'Control Rig threshold';
    const changes = (threshold.changes ?? []).filter(change => change.name !== this.sr5raLabel(label));
    const raw = this.calcValueFieldTotal({ ...threshold, changes });
    const delta = this.pilotThreshold(raw, info.controlRig) - raw;
    if (delta && !this.hasManualOverrideTerm(threshold)) this.ensureSR5RAChange(threshold, label, delta);
    else threshold.changes = changes;
    threshold.total = threshold.value = this.calcValueFieldTotal(threshold);
  }

  poolPilot(ctx) {
    const { vehicle, controller, controlMode, initiativeMode, vehicleType, controlRig, dataProcessing, modifier } = ctx;
    const kind = this.pilotLimitKind(vehicle, ctx.options?.pilotLimitType);
    const rig = controlMode === 'rigger' ? Number(controlRig) || 0 : 0;
    const assist = this.pilotAssistance(ctx);
    const damage = this.pilotHandlingPenalty(vehicle, kind);
    const normalLimit = this.getLimit(vehicle, kind, rig + assist + damage);
    const limit = this.applyRemoteLimit(normalLimit, dataProcessing, controlMode);
    const baseLabel = this.titleCase(kind) + (damage ? ` ${damage} damage` : '')
      + (assist ? ` + ${assist === 2 ? 'VR' : 'AR'} ${assist}` : '');
    const limitLabel = this.limitLabel(baseLabel, controlMode, dataProcessing, rig);
    const skillName = this.pilotSkillFor(vehicleType);

    if (controlMode === 'autopilot') {
      const pilot = this.getVehiclePilot(vehicle);
      const soft = ctx.options.autosoftOverride ?? this.getAutosoftRating(vehicle, 'maneuvering');
      return this.result('Drone Pilot Vehicle', [ ['Pilot', pilot], ['Maneuvering', soft], ['Modifier', modifier] ], normalLimit, limitLabel);
    }

    let attrName = 'reaction';
    if (controlMode === 'rigger' || (controlMode === 'remote' && (initiativeMode === 'cold' || initiativeMode === 'hot'))) attrName = 'intuition';

    const attr = this.getAttribute(controller, attrName);
    const skillParts = this.skillParts(controller, skillName, attrName, this.canDefaultPilot(controller, skillName));
    if (!skillParts) return { pool: 0, error: `${this.labelSkill(skillName)} cannot be defaulted.` };
    const hot = this.hotSimBonus(controlMode, initiativeMode);
    return this.result('Drone Pilot Vehicle', [ ...skillParts, [this.labelAttr(attrName), attr], ['Control Rig', rig], ['Hot Sim', hot], ['Modifier', modifier] ], limit, limitLabel);
  }

  poolPerception(ctx) {
    const { vehicle, controller, controlMode, initiativeMode, controlRig, dataProcessing, modifier } = ctx;
    const normalLimit = this.getLimit(vehicle, 'sensor', controlMode === 'rigger' ? controlRig : 0);
    const limit = this.applyRemoteLimit(normalLimit, dataProcessing, controlMode);
    const limitLabel = this.limitLabel('Sensor', controlMode, dataProcessing, controlMode === 'rigger' ? controlRig : 0);

    if (controlMode === 'autopilot') {
      const pilot = this.getVehiclePilot(vehicle);
      const soft = ctx.options.autosoftOverride ?? this.getAutosoftRating(vehicle, 'clearsight');
      return this.result('Drone Perception', [ ['Pilot', pilot], ['Clearsight', soft], ['Modifier', modifier] ], normalLimit, 'Sensor');
    }

    const attr = this.getAttribute(controller, 'intuition');
    const skillParts = this.skillParts(controller, 'perception', 'intuition', true);
    const hot = this.hotSimBonus(controlMode, initiativeMode);
    const rig = controlMode === 'rigger' ? controlRig : 0;
    return this.result('Drone Perception', [ ...skillParts, ['Intuition', attr], ['Control Rig', rig], ['Hot Sim', hot], ['Modifier', modifier] ], limit, limitLabel);
  }

  poolInfiltration(ctx) {
    const { vehicle, controller, controlMode, initiativeMode, controlRig, dataProcessing, modifier } = ctx;
    const normalLimit = this.getLimit(vehicle, 'handling', controlMode === 'rigger' ? controlRig : 0);
    const limit = this.applyRemoteLimit(normalLimit, dataProcessing, controlMode);
    const limitLabel = this.limitLabel('Handling', controlMode, dataProcessing, controlMode === 'rigger' ? controlRig : 0);

    if (controlMode === 'autopilot') {
      const pilot = this.getVehiclePilot(vehicle);
      const soft = ctx.options.autosoftOverride ?? this.getAutosoftRating(vehicle, 'stealth');
      return this.result('Drone Infiltration', [ ['Pilot', pilot], ['Stealth', soft], ['Modifier', modifier] ], normalLimit, 'Handling');
    }

    const attr = this.getAttribute(controller, 'intuition');
    const skillParts = this.skillParts(controller, 'sneaking', 'intuition', true);
    const hot = this.hotSimBonus(controlMode, initiativeMode);
    const rig = controlMode === 'rigger' ? controlRig : 0;
    return this.result('Drone Infiltration', [ ...skillParts, ['Intuition', attr], ['Control Rig', rig], ['Hot Sim', hot], ['Modifier', modifier] ], limit, limitLabel);
  }

  isMountedRangedWeapon(item) {
    if (typeof item?.isRangedWeapon === 'function') return item.isRangedWeapon();
    if (item?.type !== 'weapon') return false;
    return !item.system?.category || item.system.category === 'range';
  }

  resolveGunneryWeapon(vehicle, options, requireSelection = true) {
    const weapons = [...(vehicle.items ?? [])].filter(item => this.isMountedRangedWeapon(item));
    const { nativeWeaponUuid: uuid, nativeWeaponName: name } = options;
    // The original weapon may have been removed. Never substitute a namesake.
    if (uuid) {
      const weapon = weapons.find(item => item.uuid === uuid || item.id === uuid);
      return weapon ? { weapon } : { error: 'SR5-RA: The selected mounted weapon is no longer available.' };
    }
    const matches = name ? weapons.filter(item => item.name === name) : weapons;
    if (matches.length === 1) return { weapon: matches[0] };
    if (weapons.length && (name || requireSelection)) {
      return { error: 'SR5-RA: Select a specific mounted weapon or roll it from the vehicle sheet.' };
    }
    return { weapon: null };
  }

  resolveAutopilotTargeting(vehicle, options) {
    const requiresWeapon = options.autosoftOverride == null
      || (options.gunneryLimitType !== 'sensor' && options.accuracyOverride == null);
    const { weapon, error } = this.resolveGunneryWeapon(vehicle, options, requiresWeapon);
    if (error) return { error };
    const name = weapon?.name ?? options.nativeWeaponName;
    const rating = options.autosoftOverride ?? this.getAutosoftRating(vehicle, 'targeting', name);
    if (!(rating > 0)) {
      return { error: 'SR5-RA: Autonomous fire requires active Targeting for this weapon model. Check local programs, the RCC link and available slots, or enter a rating override.' };
    }
    return { weapon, rating };
  }

  validateRollInputs(vehicle, options, item = null) {
    const { controlMode, action, dataProcessing, nativeWeaponUuid, nativeWeaponName } = options;
    const cancel = reason => {
      ui.notifications.warn(`SR5-RA: ${reason} Reopen the test to review the updated values.`);
      return false;
    };
    if (action === 'pilot' && options.pilotUnavailable) return cancel('This Pilot skill requires training.');
    if (controlMode === 'remote' && options.dataProcessingOverride == null
      && ['pilot', 'perception', 'infiltration', 'gunnery'].includes(action)) {
      const current = this.getDataProcessing(this.getController(vehicle));
      if (Number.isFinite(current) !== Number.isFinite(dataProcessing)
        || (Number.isFinite(current) && current !== dataProcessing)) return cancel('Data Processing changed.');
    }
    if (action !== 'gunnery') return true;
    const shot = controlMode === 'autopilot' ? this.resolveAutopilotTargeting(vehicle, options) : null;
    if (shot?.error) return cancel('The selected weapon or Targeting is unavailable.');
    if (shot && shot.rating !== options.targetingRating) return cancel('Targeting changed.');
    if (nativeWeaponUuid) {
      const { weapon } = shot ?? this.resolveGunneryWeapon(vehicle, options);
      if (!weapon || (nativeWeaponName && weapon.name !== nativeWeaponName)
        || (this.isMountedRangedWeapon(item) && item.uuid !== weapon.uuid)) return cancel('The selected weapon changed.');
    }
    return true;
  }

  poolGunnery(ctx) {
    const { vehicle, controller, controlMode, initiativeMode, controlRig, dataProcessing, modifier, options } = ctx;
    const limitType = options.gunneryLimitType ?? 'accuracy';
    // SR5 p. 184. Target size and propulsion aren't reliable on imported
    // tokens. Use the selected signature only for passive targeting.
    const sensor = limitType === 'sensor';
    const signature = sensor ? [['Target signature', Number(options.signatureModifier) || 0]] : [];
    if (controlMode === 'autopilot') {
      const shot = this.resolveAutopilotTargeting(vehicle, options);
      if (shot.error) return { pool: 0, error: shot.error };
      const limit = sensor ? this.getLimit(vehicle, 'sensor', 0)
        : options.accuracyOverride ?? (shot.weapon ? this.getWeaponAccuracyFromItem(shot.weapon) : this.getWeaponAccuracy(vehicle));
      const result = this.result('Drone Gunnery', [
        ['Pilot', this.getVehiclePilot(vehicle)], ['Targeting', shot.rating], ...signature, ['Modifier', modifier]
      ], limit, sensor ? 'Sensor' : 'Accuracy');
      result.shot = { nativeWeaponUuid: shot.weapon?.uuid, nativeWeaponName: shot.weapon?.name ?? options.nativeWeaponName,
        targetingRating: shot.rating };
      return result;
    }
    const { weapon, error } = this.resolveGunneryWeapon(vehicle, options, limitType !== 'sensor' && options.accuracyOverride == null);
    if (error) return { pool: 0, error };
    let normalLimit;
    let baseLimitLabel;
    if (limitType === 'sensor') {
      normalLimit = this.getLimit(vehicle, 'sensor', controlMode === 'rigger' ? controlRig : 0);
      baseLimitLabel = 'Sensor';
    } else {
      const baseAccuracy = options.accuracyOverride ?? (weapon ? this.getWeaponAccuracyFromItem(weapon) : this.getWeaponAccuracy(vehicle));
      normalLimit = Number.isFinite(baseAccuracy) ? baseAccuracy + (controlMode === 'rigger' ? controlRig : 0) : baseAccuracy;
      baseLimitLabel = 'Accuracy';
    }
    const limit = this.applyRemoteLimit(normalLimit, dataProcessing, controlMode);
    const limitLabel = this.limitLabel(baseLimitLabel, controlMode, dataProcessing, controlMode === 'rigger' ? controlRig : 0);

    let attrName = 'agility';
    if (sensor || controlMode === 'rigger' || (controlMode === 'remote' && (initiativeMode === 'cold' || initiativeMode === 'hot'))) attrName = 'logic';
    const attr = this.getAttribute(controller, attrName);
    const skillParts = this.skillParts(controller, 'gunnery', attrName, true);
    const hot = this.hotSimBonus(controlMode, initiativeMode);
    const rig = controlMode === 'rigger' ? controlRig : 0;
    const result = this.result('Drone Gunnery', [ ...skillParts, [this.labelAttr(attrName), attr], ...signature, ['Control Rig', rig], ['Hot Sim', hot], ['Modifier', modifier] ], limit, limitLabel);
    if (weapon) result.shot = { nativeWeaponUuid: weapon.uuid, nativeWeaponName: weapon.name };
    return result;
  }

  // SR5 p. 205. The optional second Pilot is the table's autonomous-drone rule.
  evasiveDrivingBonus({ vehicle, controller, controlMode }) {
    if (controlMode === 'autopilot') {
      return game.settings.get(MODULE_ID, 'allowAutopilotEvasiveDriving') ? this.getVehiclePilot(vehicle) : 0;
    }
    return this.getAttribute(controller, 'intuition');
  }

  poolDefense(ctx, fullDefense) {
    const { vehicle, controller, controlMode, initiativeMode, modifier } = ctx;

    if (controlMode === 'autopilot') {
      const pilot = this.getVehiclePilot(vehicle);
      const soft = ctx.options.autosoftOverride ?? this.getAutosoftRating(vehicle, 'evasion');
      const allowEvasive = game.settings.get(MODULE_ID, 'allowAutopilotEvasiveDriving');
      const evasive = fullDefense ? this.evasiveDrivingBonus(ctx) : 0;
      const note = fullDefense && !allowEvasive ? 'Autopilot Evasive Driving bonus disabled' : 'Modifier';
      const normalLimit = this.getLimit(vehicle, 'handling', 0);
      return this.result(fullDefense ? 'Drone Full Defense' : 'Drone Defense', [ ['Pilot', pilot], ['Evasion', soft], ['Evasive Driving / Pilot', evasive], [note, modifier] ], normalLimit, 'Handling');
    }

    const reaction = this.getAttribute(controller, 'reaction');
    const intuition = this.getAttribute(controller, 'intuition');
    const evasive = fullDefense ? this.evasiveDrivingBonus(ctx) : 0;
    // RAW strict: Control Rig adds to Vehicle skill tests and vehicle limits, not to the normal Reaction + Intuition defense pool.
    const hot = this.hotSimBonus(controlMode, initiativeMode);
    return this.result(fullDefense ? 'Drone Full Defense' : 'Drone Defense', [ ['Reaction', reaction], ['Intuition', intuition], ['Evasive Driving / Intuition', evasive], ['Hot Sim', hot], ['Modifier', modifier] ], null, 'None');
  }

  skillParts(actor, skillKey, attrKey, defaultable = true) {
    const rating = this.getSkill(actor, skillKey);
    const label = this.labelSkill(skillKey);
    if (Number(rating) > 0) return [[label, rating]];

    // SR5 defaulting: untrained defaultable skills use Attribute - 1.
    // We keep the attribute as a separate part and add the -1 here for clear chat breakdown.
    if (defaultable) return [[`${label} defaulting`, -1]];

    return null;
  }

  result(label, parts, limit, limitLabel, limitParts = null) {
    const breakdown = [];
    const normalizedParts = [];
    let pool = 0;
    for (const [name, value] of parts) {
      const n = Number(value || 0);
      normalizedParts.push({ name, value: n });
      if (n !== 0 || !['Modifier', 'Hot Sim', 'Control Rig', 'Willpower', 'Full Defense/Pilot', 'Evasive Driving'].includes(name)) breakdown.push(`${name} ${n}`);
      pool += n;
    }
    return { label, pool, breakdown, parts: normalizedParts, limit, limitLabel, limitParts };
  }

  applyRemoteLimit(normalLimit, dataProcessing, controlMode) {
    if (controlMode !== 'remote') return normalLimit;
    if (!Number.isFinite(normalLimit)) return Number.isFinite(dataProcessing) ? dataProcessing : normalLimit;
    if (!Number.isFinite(dataProcessing)) return normalLimit;
    return Math.min(normalLimit, dataProcessing);
  }

  limitLabel(baseLabel, controlMode, dataProcessing, rigBonus = 0) {
    const normal = controlMode === 'rigger' && Number(rigBonus || 0) > 0 ? `${baseLabel} + Control Rig ${rigBonus}` : baseLabel;
    if (controlMode === 'remote') {
      return Number.isFinite(dataProcessing) ? `min(${baseLabel}, Data Processing ${dataProcessing})` : `min(${baseLabel}, Data Processing missing)`;
    }
    return normal;
  }

  displayMode(controlMode, initiativeMode) {
    if (controlMode === 'autopilot') return 'autopilot';
    if (controlMode === 'manual') return 'manual';
    return `${controlMode} / ${initiativeMode}`;
  }

  hotSimBonus(controlMode, initiativeMode) {
    if (initiativeMode !== 'hot' || !['remote', 'rigger'].includes(controlMode)) return 0;
    const mode = game.settings.get(MODULE_ID, 'hotSimRiggingMode');
    if (mode === 'unifiedMatrix') return 2;
    if (mode === 'conservativeVehicle') return 1;
    if (controlMode === 'rigger') return 1;
    if (controlMode === 'remote') return 2;
    return 0;
  }

  getControlRigRating(actor) {
    if (!actor) return 0;
    let best = 0;
    for (const item of actor.items ?? []) {
      const name = String(item.name ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const identifiers = [
        foundry.utils.getProperty(item, 'system.category'),
        foundry.utils.getProperty(item, 'system.subtype'),
        foundry.utils.getProperty(item, 'system.technology.type')
      ].map(value => String(value ?? '').toLowerCase().replace(/[\s_-]+/g, '')).join(' ');
      const nameMatches = name.includes('control rig') || name.includes('rig de controle');
      const dataMatches = identifiers.includes('controlrig');
      if (!nameMatches && !dataMatches) continue;
      if (!this.isItemEquipped(item)) continue;
      best = Math.max(best, this.getItemRating(item));
    }
    return best;
  }

  isItemEquipped(item) {
    if (!item) return false;
    try {
      if (typeof item.isEquipped === 'function') return Boolean(item.isEquipped());
    } catch (err) {
      console.warn(`${MODULE_ID} | item.isEquipped failed`, { item: item.name, error: err?.message });
    }
    const equipped = foundry.utils.getProperty(item, 'system.technology.equipped')
      ?? foundry.utils.getProperty(item, 'system.equipped');
    return equipped === undefined || equipped === null ? false : this.toBoolean(equipped);
  }

  getDataProcessing(actor) {
    if (!actor) return NaN;
    const direct = this.firstNumber(actor, [
      'system.matrix.data_processing.value',
      'system.matrix.dataProcessing.value',
      'system.matrix.data_processing',
      'system.matrix.dataProcessing',
      'system.matrix.attributes.data_processing.value',
      'system.matrix.attributes.dataProcessing.value',
      'system.technology.data_processing.value',
      'system.technology.dataProcessing.value'
    ]);
    if (Number.isFinite(direct)) return direct;

    const activeDevice = this.getActiveMatrixDevice(actor);
    if (activeDevice) {
      const activeDp = this.getItemDataProcessing(activeDevice);
      if (Number.isFinite(activeDp)) return activeDp;
    }

    // Fallback: try equipped/online matrix devices on the controller.
    let best = NaN;
    for (const item of actor.items ?? []) {
      if (!this.itemLooksMatrixDevice(item)) continue;
      if (!this.itemLooksEquippedOrOnline(item)) continue;
      const dp = this.getItemDataProcessing(item);
      if (Number.isFinite(dp)) best = Math.max(Number.isFinite(best) ? best : 0, dp);
    }
    return best;
  }

  getActiveMatrixDevice(actor) {
    if (!actor) return null;
    const refs = [
      'system.matrix.device',
      'system.matrix.device.id',
      'system.matrix.device._id',
      'system.matrix.deviceId',
      'system.matrix.activeDevice',
      'system.matrix.activeDevice.id',
      'system.matrix.activeDeviceId',
      'system.matrix.persona.device',
      'system.matrix.persona.deviceId',
      'system.matrix.persona.id',
      'system.matrix.currentDevice',
      'system.matrix.currentDeviceId',
      'system.technology.activeDevice',
      'system.technology.activeDeviceId'
    ].map(path => foundry.utils.getProperty(actor, path)).filter(v => v !== undefined && v !== null && v !== '');

    for (const ref of refs) {
      const refText = typeof ref === 'object' ? String(ref.id ?? ref._id ?? ref.name ?? '') : String(ref);
      if (!refText) continue;
      const byId = actor.items?.get?.(refText);
      if (byId) return byId;
      const byName = actor.items?.find?.(item => item.name === refText || item.id === refText || item._id === refText);
      if (byName) return byName;
    }

    // Some SR5 sheets mark the active persona device directly on the item.
    return actor.items?.find?.(item => this.itemLooksMatrixDevice(item) && this.itemLooksActivePersona(item)) ?? null;
  }

  itemLooksActivePersona(item) {
    const flags = [
      'system.active',
      'system.persona',
      'system.matrix.active',
      'system.matrix.persona',
      'system.matrix.isPersona',
      'system.technology.active',
      'system.technology.persona',
      'system.technology.isPersona'
    ];
    return flags.some(path => Boolean(foundry.utils.getProperty(item, path)));
  }

  getItemDataProcessing(item) {
    return this.firstNumber(item, [
      'system.atts.dataprocessing.value',
      'system.atts.data_processing.value',
      'system.attributes.data_processing.value',
      'system.attributes.dataProcessing.value',
      'system.matrix.data_processing.value',
      'system.matrix.dataProcessing.value',
      'system.technology.data_processing.value',
      'system.technology.dataProcessing.value',
      'system.data_processing.value',
      'system.dataProcessing.value',
      'system.dataprocessing.value',
      'system.data_processing',
      'system.dataProcessing',
      'system.dataprocessing'
    ]);
  }

  itemLooksMatrixDevice(item) {
    const name = String(item.name ?? '').toLowerCase();
    const type = String(item.type ?? '').toLowerCase();
    return ['cyberdeck', 'rcc', 'commlink', 'deck', 'console', 'device'].some(s => name.includes(s) || type.includes(s));
  }

  itemLooksEquippedOrOnline(item) {
    const candidates = [
      foundry.utils.getProperty(item, 'system.equipped'),
      foundry.utils.getProperty(item, 'system.technology.equipped'),
      foundry.utils.getProperty(item, 'system.matrix.online'),
      foundry.utils.getProperty(item, 'system.technology.online'),
      foundry.utils.getProperty(item, 'system.online')
    ].filter(v => v !== undefined && v !== null);
    if (!candidates.length) return true;
    return candidates.some(v => this.toBoolean(v));
  }

  getSmartsoftBonusForAttack(vehicle, weapon, test = null) {
    const mode = game.settings.get(MODULE_ID, 'smartsoftBonusMode');
    if (mode === 'off') return 0;

    const rating = this.getAutosoftRating(vehicle, 'smartsoft');
    if (Number(rating || 0) <= 0) return 0;

    // v0.4.15: the most reliable sign that SR5 recognizes a mounted weapon as
    // smartgun-compatible is often the native limit modifier in the roll dialog
    // (e.g. "Smartgun System, Internal +2"), not the raw weapon system data.
    // Check both the item data and the prepared test modifiers.
    if (!this.weaponLooksSmartgun(weapon, test)) return 0;
    return mode === 'plus2' ? 2 : 1;
  }

  weaponLooksSmartgun(weapon, test = null) {
    // Unicode-escaped localized aliases preserve matching for imported French-language world data.
    const needles = ['smartgun', 'smart gun', 'smartlink', 'smartlink system', 'syst\u00e8me smartgun', 'arme intelligente'];

    const haystacks = [];
    if (weapon) {
      haystacks.push(String(weapon.name ?? ''));
      try { haystacks.push(JSON.stringify(weapon.system ?? {})); } catch (e) { /* ignore */ }
      try { haystacks.push(JSON.stringify(weapon.flags ?? {})); } catch (e) { /* ignore */ }
    }

    for (const field of [test?.data?.pool, test?.data?.limit, test?.data?.threshold]) {
      for (const change of field?.changes ?? []) {
        haystacks.push(String(change.name ?? ''));
        haystacks.push(String(change.label ?? ''));
        haystacks.push(String(change.source ?? ''));
        try { haystacks.push(JSON.stringify(change)); } catch (e) { /* ignore */ }
      }
    }

    const text = haystacks.join(' ').toLowerCase();
    return needles.some(n => text.includes(n));
  }

  getAutosoftRating(vehicle, kind, weaponName = '') {
    const helpers = globalThis.SR5RAAutosoftSharing;
    if (!vehicle || !helpers || !this.actorLooksVehicleOrDrone(vehicle)) return 0;
    const family = String(kind).toLowerCase();
    const local = this.getSoftwareItems(vehicle).filter(item => this.isProgramUsable(item));
    if (local.length) {
      // SR5 pp. 269–270 and Rigger 5.0 p. 127. Any local software precludes RCC sharing.
      const pilot = this.getVehiclePilot(vehicle);
      const capacity = Math.ceil((vehicle.system?.matrix?.rating ?? pilot) / 2);
      const software = local.map(item => ({
        id: item.id, name: item.name, kind: this.getSoftwareKind(item),
        rating: this.getItemRating(item), active: true,
        virtualMachine: /^virtual machine$/i.test(String(item.name ?? '').trim())
      }));
      const state = helpers.deriveRccSoftwareState({
        baseProgramCapacity: capacity, noiseReductionEligible: false, software,
        sharedAutosoftIds: software.filter(record => record.kind === 'autosoft').map(record => record.id)
      });
      if (state.overCapacity) return 0;
      return helpers.applicableAutosoftRating(
        state.sharedAutosofts.filter(record => record.rating <= pilot), family, vehicle.name, weaponName
      );
    }

    // SR5's NetworkStorage can differ from the legacy system.master field.
    const master = 'master' in vehicle ? vehicle.master : vehicle.system?.master;
    if (!master) return 0;
    const owner = master.actor ?? master.parent ?? this.getController(vehicle);
    const rcc = this.getActiveRcc(owner);
    if (!rcc || (master !== rcc && (!rcc.uuid || (master.uuid ?? master) !== rcc.uuid))) return 0;
    const state = this.getRccSharingState(owner);
    return state.overCapacity ? 0
      : helpers.applicableAutosoftRating(state.sharedAutosofts, family, vehicle.name, weaponName);
  }

  isProgramUsable(item) {
    const mustRun = game.settings.get(MODULE_ID, 'countAutosoftsOnlyWhenRunning');

    // v0.4.14: keep equipped/active detection strict enough to ignore unchecked
    // autosofts, but do not treat wireless/offline as "not equipped". In SR5 0.34.x
    // imported equipment commonly has wireless=false even when the right-side item
    // checkbox is enabled, which caused v0.4.13 to reject every autosoft.
    if (!this.itemLooksEquippedForAutosoft(item)) return false;

    if (!mustRun) return true;

    // Running/active is optional in the SR5 data model. If the item has no explicit
    // running flag, count it once it passed the equipped/active test above.
    const runningCandidates = [
      foundry.utils.getProperty(item, 'system.technology.running'),
      foundry.utils.getProperty(item, 'system.technology.running.value'),
      foundry.utils.getProperty(item, 'system.matrix.running'),
      foundry.utils.getProperty(item, 'system.matrix.running.value'),
      foundry.utils.getProperty(item, 'system.running'),
      foundry.utils.getProperty(item, 'system.running.value'),
      foundry.utils.getProperty(item, 'system.isRunning'),
      foundry.utils.getProperty(item, 'system.program.running'),
      foundry.utils.getProperty(item, 'system.program.running.value')
    ].filter(v => v !== undefined && v !== null);
    if (!runningCandidates.length) return true;
    return runningCandidates.some(v => this.toBoolean(v));
  }

  itemLooksEquippedForAutosoft(item) {
    if (!item) return false;

    const candidates = [
      foundry.utils.getProperty(item, 'system.equipped'),
      foundry.utils.getProperty(item, 'system.equipped.value'),
      foundry.utils.getProperty(item, 'system.technology.equipped'),
      foundry.utils.getProperty(item, 'system.technology.equipped.value'),
      foundry.utils.getProperty(item, 'system.technology.active'),
      foundry.utils.getProperty(item, 'system.technology.active.value'),
      foundry.utils.getProperty(item, 'system.active'),
      foundry.utils.getProperty(item, 'system.active.value'),
      foundry.utils.getProperty(item, 'system.isActive'),
      foundry.utils.getProperty(item, 'system.isActive.value')
    ].filter(v => v !== undefined && v !== null);

    // Older/imported items may not expose the sheet checkbox in data. In that case,
    // keep the pre-v0.4.13 behavior and count the autosoft rather than breaking all
    // autopilot rolls. If the checkbox is present, require at least one truthy value.
    if (!candidates.length) return true;
    return candidates.some(v => this.toBoolean(v));
  }

  getItemRating(item) {
    return this.firstNumber(item, [
      'system.technology.rating', 'system.rating', 'system.matrix.rating', 'system.program.rating', 'system.level'
    ]) ?? this.findNamedNumber(item?.system, ['rating', 'level']) ?? 0;
  }

  getVehiclePilot(vehicle) {
    return this.firstNumber(vehicle, [
      'system.vehicle_stats.pilot.value',
      'system.vehicle.pilot', 'system.pilot', 'system.attributes.pilot.value', 'system.technology.rating', 'system.rating'
    ]) ?? this.findNamedNumber(vehicle?.system, ['pilot']) ?? 0;
  }

  getLimit(vehicle, key, bonus = 0) {
    if (key === 'body') {
      // modificationCategories.body counts slots, even when the attribute is missing.
      const body = this.toNumber(vehicle?.system?.attributes?.body ?? vehicle?.getAttribute?.('body'));
      return Number.isFinite(body) ? body + Number(bonus || 0) : null;
    }
    if (['handling', 'speed', 'sensor'].includes(key)) {
      const prepared = this.toNumber(vehicle?.getLimit?.(key) ?? vehicle?.system?.limits?.[key]);
      if (Number.isFinite(prepared)) return prepared + Number(bonus || 0);
      const offRoad = vehicle?.system?.isOffRoad && key !== 'sensor';
      const stat = this.toNumber(vehicle?.system?.vehicle_stats?.[offRoad ? 'off_road_' + key : key]);
      if (Number.isFinite(stat)) return stat + Number(bonus || 0);
    }
    const paths = {
      handling: ['system.vehicle.handling.value', 'system.vehicle.handling', 'system.handling.value', 'system.handling', 'system.attributes.handling.value'],
      sensor: ['system.vehicle.sensor.value', 'system.vehicle.sensor', 'system.sensor.value', 'system.sensor', 'system.attributes.sensor.value'],
      speed: ['system.vehicle.speed.value', 'system.vehicle.speed', 'system.speed.value', 'system.speed', 'system.attributes.speed.value']
    }[key] ?? [];
    const base = this.firstNumber(vehicle, paths) ?? this.findNamedNumber(vehicle?.system, [key]) ?? null;
    return Number.isFinite(base) ? base + Number(bonus || 0) : null;
  }

  itemLooksWeapon(item) {
    if (!item) return false;
    const type = String(item.type ?? '').toLowerCase();
    const name = String(item.name ?? '').toLowerCase();
    if (type.includes('weapon')) return true;

    // SR5 weapon items usually expose damage / accuracy / ammo fields even if a
    // migration changed the item type. Keep this broad enough for Chummer imports,
    // but narrow enough to avoid intercepting armor, programs, autosofts, etc.
    const hasWeaponData = [
      'system.weapon',
      'system.damage',
      'system.accuracy',
      'system.ammo',
      'system.range',
      'system.category'
    ].some(path => foundry.utils.getProperty(item, path) !== undefined);

    const looksLikeWeaponName = ['pistol', 'rifle', 'smg', 'shotgun', 'launcher', 'gun', 'crusader', 'ares', 'ak-', 'colt', 'remington'].some(k => name.includes(k));
    return hasWeaponData && looksLikeWeaponName;
  }

  getWeaponAccuracyFromItem(item) {
    const acc = this.firstNumber(item, [
      'system.accuracy.value',
      'system.accuracy.total',
      'system.accuracy.base',
      'system.accuracy',
      'system.weapon.accuracy.value',
      'system.weapon.accuracy.total',
      'system.weapon.accuracy.base',
      'system.weapon.accuracy',
      'system.range.accuracy.value',
      'system.range.accuracy',
      'system.technology.accuracy.value',
      'system.technology.accuracy',
      'system.action.limit.base'
    ]);
    return Number.isFinite(acc) ? acc : null;
  }

  getWeaponAccuracy(vehicle) {
    const acc = this.firstNumber(vehicle, [
      'system.weapon.accuracy', 'system.activeWeapon.accuracy', 'system.accuracy', 'system.vehicle.weapon.accuracy'
    ]);
    if (Number.isFinite(acc)) return acc;

    let best = null;
    for (const item of vehicle?.items ?? []) {
      const type = String(item.type ?? '').toLowerCase();
      if (!type.includes('weapon')) continue;
      const itemAcc = this.getWeaponAccuracyFromItem(item);
      if (Number.isFinite(itemAcc)) best = Math.max(best ?? 0, itemAcc);
    }
    return best;
  }

  getAttribute(actor, key) {
    if (!actor) return 0;
    const aliases = this.attributeAliases(key);
    const candidates = [];
    for (const alias of aliases) {
      candidates.push(
        `system.attributes.${alias}.augmented.value`,
        `system.attributes.${alias}.total`,
        `system.attributes.${alias}.value`,
        `system.attributes.${alias}.base`,
        `system.${alias}.value`,
        `system.${alias}`
      );
    }
    return this.firstNumber(actor, candidates) ?? this.findNamedNumber(actor.system, aliases) ?? 0;
  }

  attributeAliases(key) {
    const k = String(key ?? '').toLowerCase();
    const map = {
      body: ['body', 'bod'],
      agility: ['agility', 'agi'],
      reaction: ['reaction', 'rea'],
      strength: ['strength', 'str'],
      willpower: ['willpower', 'will', 'wil'],
      logic: ['logic', 'log'],
      intuition: ['intuition', 'int'],
      charisma: ['charisma', 'cha']
    };
    return map[k] ?? [k];
  }

  getWillpower(actor) {
    return this.getAttribute(actor, 'willpower');
  }

  skillRecord(actor, key) {
    return actor?.getSkill?.(key) ?? actor?.system?.skills?.active?.[key] ?? actor?.system?.skills?.[key];
  }

  canDefaultPilot(actor, key) {
    return ['pilot_ground_craft', 'pilot_watercraft'].includes(key) && this.skillRecord(actor, key)?.canDefault !== false;
  }

  pilotSkillUnavailable(vehicle) {
    const actor = this.getController(vehicle);
    const key = this.pilotSkillFor(this.detectVehicleType(vehicle));
    if (!actor || this.getSkill(actor, key) > 0 || this.canDefaultPilot(actor, key)) return false;
    ui.notifications.warn(`${this.labelSkill(key)} cannot be defaulted.`);
    return true;
  }

  getSkill(actor, key) {
    if (!actor) return 0;
    const prepared = this.toNumber(this.skillRecord(actor, key));
    if (Number.isFinite(prepared)) return prepared;
    const candidates = [
      `system.skills.active.${key}.total`,
      `system.skills.active.${key}.value`,
      `system.skills.${key}.total`,
      `system.skills.${key}.value`,
      `system.skills.${key}.base`,
      `system.${key}.value`,
      `system.${key}`
    ];
    return this.firstNumber(actor, candidates) ?? this.findNamedNumber(actor.system, [key]) ?? 0;
  }

  firstNumber(doc, paths) {
    for (const path of paths) {
      const raw = foundry.utils.getProperty(doc, path);
      const n = this.toNumber(raw);
      if (Number.isFinite(n)) return n;
    }
    return null;
  }

  toBoolean(raw) {
    if (raw === undefined || raw === null) return false;
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'number') return raw !== 0;
    if (typeof raw === 'string') {
      const v = raw.trim().toLowerCase();
      if (!v) return false;
      if (['true', 'yes', 'y', 'on', '1', 'enabled', 'active', 'equipped', 'carried'].includes(v)) return true;
      if (['false', 'no', 'n', 'off', '0', 'disabled', 'inactive', 'unequipped', 'unavailable'].includes(v)) return false;
      return Boolean(v);
    }
    if (typeof raw === 'object') {
      for (const k of ['value', 'checked', 'active', 'equipped', 'running', 'enabled']) {
        if (raw[k] !== undefined && raw[k] !== null) return this.toBoolean(raw[k]);
      }
      return Boolean(raw);
    }
    return Boolean(raw);
  }

  toNumber(raw) {
    if (raw === undefined || raw === null || raw === '') return NaN;
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'object') {
      for (const k of ['value', 'total', 'base', 'rating']) {
        const n = this.toNumber(raw[k]);
        if (Number.isFinite(n)) return n;
      }
      return NaN;
    }
    const n = Number(raw);
    return Number.isFinite(n) ? n : NaN;
  }

  findNamedNumber(obj, keys) {
    if (!obj || typeof obj !== 'object') return null;
    const wanted = new Set(keys.map(k => String(k).toLowerCase()))
    const stack = [obj];
    const seen = new Set();
    while (stack.length) {
      const current = stack.pop();
      if (!current || typeof current !== 'object' || seen.has(current)) continue;
      seen.add(current);
      for (const [k, v] of Object.entries(current)) {
        if (wanted.has(String(k).toLowerCase())) {
          const n = this.toNumber(v);
          if (Number.isFinite(n)) return n;
        }
        if (v && typeof v === 'object') stack.push(v);
      }
    }
    return null;
  }

  labelAttr(key) {
    const labels = { agility: 'Agility', logic: 'Logic', intuition: 'Intuition', reaction: 'Reaction', willpower: 'Willpower' };
    return labels[key] ?? key;
  }

  labelSkill(key) {
    const labels = {
      pilot_aerospace: 'Pilot Aerospace', pilot_aircraft: 'Pilot Aircraft', pilot_ground_craft: 'Pilot Ground Craft',
      pilot_watercraft: 'Pilot Watercraft', pilot_walker: 'Pilot Walker', pilot_exotic_vehicle: 'Pilot Exotic Vehicle',
      perception: 'Perception', sneaking: 'Sneaking', gunnery: 'Gunnery'
    };
    return labels[key] ?? key;
  }
}
