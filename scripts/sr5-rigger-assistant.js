/* SR5 Rigger Assistant v1.0.0
 * Companion module for SR5 FoundryVTT.
 * RAW-oriented drone/vehicle action rolls for Manual, Remote, Rigger/Jumped-in and Autopilot modes.
 *
 * Macro usage:
 *   game.sr5RiggerAssistant.openDialog();
 */

const MODULE_ID = 'sr5-rigger-assistant';
const SR5RA_LABEL = 'SR5-RA';
const SR5RA_OLD_LABEL = 'SR5 Rigger Assistant';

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
    hint: 'Remote Control Device actions should be limited by the lower of normal limit and Data Processing. Warn when Data Processing cannot be detected or supplied.',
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
    hint: 'Experimental. When enabled, clicking supported native drone/vehicle actions on an SR5 actor sheet is replaced by SR5 Rigger Assistant rolls.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'chatCalculationDetails', {
    name: 'Add calculation details to chat cards',
    hint: 'Shows control mode, controller, active matrix device, Data Processing, Control Rig, vehicle type, and interception metadata in chat cards.',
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
    hint: 'Diagnostic version. Logs the SR5 roll pipeline state, including opposed/follow-up defense dialogs and TestDialog form changes. Use game.sr5RiggerAssistant.exportDiagnosticTrace() or exportDiagnosticTraceFile() in the console.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, 'showInterceptionMetadata', {
    name: 'Show native interception metadata',
    hint: 'Adds a visible note to chat cards when a native SR5 action was intercepted and replaced.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, 'fallbackToNativeWhenUnsupported', {
    name: 'Fallback to native roll when unsupported',
    hint: 'If an action cannot be safely resolved by SR5 Rigger Assistant, the module lets the original SR5 click proceed instead of blocking it.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });


  game.settings.register(MODULE_ID, 'showRollDialog', {
    name: 'Show roll dialog before rolling',
    hint: 'Opens a confirmation dialog for all SR5 Rigger Assistant rolls so players can adjust pool, limit, threshold, buy hits, push the limit, and situational modifiers before rolling.',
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
    hint: 'Adds separate, selectable Driver Wounds and Vehicle Wounds modifiers to SR5-RA vehicle/drone attack and defense dialogs. Driver wounds use physical+stun damage; vehicle wounds use vehicle physical damage only.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  });
});

Hooks.once('ready', () => {
  game.sr5RiggerAssistant = new SR5RiggerAssistant();
  game.sr5RiggerAssistant.installNativeInterception();
  console.log(`${MODULE_ID} | ready`, game.sr5RiggerAssistant);
});

class SR5RiggerAssistant {
  constructor() {
    this._nativeInterceptionInstalled = false;
    this._socketListenerInstalled = false;
    this._pendingMountedWeaponActions = new Map();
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

  installNativeInterception() {
    if (this._nativeInterceptionInstalled) return;
    this._nativeInterceptionInstalled = true;
    this.installSR5MessageActionSequencePatches();
    this.installSocketListener();

    // SR5 v0.35.1 rolls action items through SR5BaseActorSheet._handleRollItem,
    // which calls Hooks.call('SR5_PreActorItemRoll', actor, item) immediately
    // before item.castAction(event, actor). Hooking here is less fragile than
    // scraping DOM clicks and lets SR5 keep all unsupported rolls untouched.
    Hooks.on('SR5_PreActorItemRoll', (actor, item) => this._handlePreActorItemRoll(actor, item));
    Hooks.on('sr5_beforePrepareTestDataWithAction', (action, document, againstData) => this._handleBeforePrepareTestDataWithAction(action, document, againstData));
    Hooks.on('sr5_afterPrepareTestDataWithAction', (data, action, document, againstData) => this._handleAfterPrepareTestDataWithAction(data, action, document, againstData));
    Hooks.on('sr5_testPrepareBaseValues', (test) => this._handleSR5TestPrepareBaseValues(test));
    Hooks.on('renderTestDialog', (app, html, data) => this._handleRenderTestDialogDiagnostic(app, html, data));
    Hooks.on('renderTestDialogHTML', (app, html, data) => this._handleRenderTestDialogDiagnostic(app, html, data));
    Hooks.on('renderApplication', (app, html, data) => this._handleRenderApplicationDiagnostic(app, html, data));
    Hooks.on('renderApplicationV2', (app, html, data) => this._handleRenderApplicationDiagnostic(app, html, data));
    Hooks.on('renderSR5RABiofeedbackDialog', (app, html, data) => this._handleBiofeedbackDialogRenderDiagnostic(app, html, data));
    Hooks.on('renderSR5RABiofeedbackDialogHTML', (app, html, data) => this._handleBiofeedbackDialogRenderDiagnostic(app, html, data));
    Hooks.on('preCreateChatMessage', (document, data, options, userId) => this._trace('preCreateChatMessage', this.snapshotChatHook(document, data, options, userId)));
    Hooks.on('createChatMessage', (document, options, userId) => {
      this._trace('createChatMessage', this.snapshotChatHook(document, null, options, userId));
      if (!this.isAutomationAuthority(userId)) return;
      void this.maybeCreateJumpedInBiofeedbackPrompt(document);
      void this.maybeMoveRiggerFullDefenseInitiative(document);
    });
    Hooks.on('updateChatMessage', (document, changes, options, userId) => this._trace('updateChatMessage', this.snapshotChatHook(document, changes, options, userId)));
    Hooks.on('renderChatMessage', (app, html, data) => {
      this._trace('renderChatMessage', { app: this.snapshotApp(app), html: this.snapshotHtml(html), data: this.safeSnapshot(data) });
      this.bindBiofeedbackButtons(html, app);
      this.hideAppliedFullDefenseInitiativeButton(html, app);
    });
    Hooks.on('renderChatMessageHTML', (app, html, data) => {
      this._trace('renderChatMessageHTML', { app: this.snapshotApp(app), html: this.snapshotHtml(html), data: this.safeSnapshot(data) });
      this.bindBiofeedbackButtons(html, app);
      this.hideAppliedFullDefenseInitiativeButton(html, app);
    });

    console.log(`${MODULE_ID} | native interception installed using SR5_PreActorItemRoll + sr5_beforePrepareTestDataWithAction + sr5_testPrepareBaseValues + opposed defense diagnostics`);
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

  _handlePreActorItemRoll(actor, item) {
    this._trace('SR5_PreActorItemRoll:start', {
      actor: this.snapshotActor(actor),
      item: this.snapshotItem(item),
      actorLooksVehicleOrDrone: this.actorLooksVehicleOrDrone(actor),
      matchedAction: this.matchNativeActionLabel(item?.name),
      itemLooksWeapon: this.itemLooksWeapon(item)
    });
    if (!game.settings.get(MODULE_ID, 'interceptNativeDroneActions')) return;
    if (!actor || !item) return;
    if (!this.actorLooksVehicleOrDrone(actor)) return;

    let found = this.matchNativeActionLabel(item.name);
    const weaponItem = !found && this.itemLooksWeapon(item) ? item : null;

    // Mounted weapon attacks keep the native SR5 ranged-attack dialog. Store a
    // breadcrumb here, then patch the ActionRoll in sr5_beforePrepareTestDataWithAction.
    if (weaponItem) {
      this.rememberMountedWeaponAction(actor, weaponItem);
      return;
    }
    if (!found) return;

    const vehicle = actor;
    const controlMode = this.detectControlMode(vehicle);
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
      : ['pilot', 'infiltration', 'defense', 'fullDefense'].includes(actionKey) ? 'handling'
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
      set('limit.base', Number(this.getLimit(actor, limitKind, 0) || 0));
      set('limit.value', 0);
      set('limit.changes', []);
    }

    this._trace('SR5_PreActorItemRoll:primedNativeActionItem', {
      actor: this.snapshotActor(actor),
      item: this.snapshotItem(item),
      actionKey,
      controlMode,
      limitKind
    });
  }

  rememberMountedWeaponAction(actor, item) {
    if (!actor || !item) return;
    const key = this.pendingMountedWeaponKey(actor, item);
    this._pendingMountedWeaponActions.set(key, {
      actorUuid: actor.uuid,
      itemUuid: item.uuid,
      itemName: item.name,
      timestamp: Date.now()
    });
    this.debug('Mounted weapon action remembered for native SR5 dialog patch.', {
      actor: actor.name,
      item: item.name,
      key
    });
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
    const key = this.pendingMountedWeaponKey(actor, item);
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

  pendingMountedWeaponKey(actor, item) {
    return `${actor?.uuid ?? actor?.id ?? 'actor'}::${item?.uuid ?? item?.id ?? item?.name ?? 'item'}`;
  }

  _handleBeforePrepareTestDataWithAction(action, document, againstData) {
    const actor = document;
    this._trace('sr5_beforePrepareTestDataWithAction:start', {
      actor: this.snapshotActor(actor),
      action: this.snapshotActionRoll(action),
      againstData: this.safeSnapshot(againstData),
      pendingMounted: this.pendingSummary(this._pendingMountedWeaponActions, actor),
      pendingNative: this.pendingSummary(this._pendingNativeActionItems, actor)
    });
    if (!game.settings.get(MODULE_ID, 'interceptNativeDroneActions')) return;
    if (!actor || !this.actorLooksVehicleOrDrone(actor)) return;

    // Follow-up damage resistance from SR5 chat cards is prepared from an ActionRoll.
    // Patch it as early as possible so SR5 builds the native PhysicalResistTest from
    // Body + Armor instead of the metahuman default Willpower + Armor.
    if (this.patchVehiclePhysicalResistActionRoll(action, actor)) {
      this._trace('sr5_beforePrepareTestDataWithAction:afterPhysicalResistActionPatch', {
        actor: this.snapshotActor(actor),
        action: this.snapshotActionRoll(action),
        againstData: this.safeSnapshot(againstData)
      });
      return;
    }

    // Match the most recent weapon item clicked for this vehicle/drone. The SR5 hook
    // does not provide the item, so we use the PreActorItemRoll hook as a safe breadcrumb.
    let pendingKey = null;
    let pendingEntry = null;
    let pendingItem = null;
    for (const [key, entry] of this._pendingMountedWeaponActions.entries()) {
      if (entry.actorUuid !== actor.uuid) continue;
      if (Date.now() - Number(entry.timestamp || 0) > 5000) {
        this._pendingMountedWeaponActions.delete(key);
        continue;
      }
      pendingKey = key;
      pendingEntry = entry;
      pendingItem = actor.items?.find?.(i => i.uuid === entry.itemUuid || i.name === entry.itemName);
      break;
    }
    if (!pendingEntry || !pendingItem || !this.itemLooksWeapon(pendingItem)) {
      this.patchNativeActionItemRollIfPending(action, actor);
      return;
    }

    const testName = String(action?.test ?? '').toLowerCase();
    const looksRangedAttack = testName.includes('ranged') || Boolean(pendingItem.system?.range) || String(pendingItem.system?.category ?? '').toLowerCase() === 'range';
    if (!looksRangedAttack) return;

    const controlMode = this.detectControlMode(actor);
    const controller = this.getController(actor);
    if (!controller && controlMode !== 'autopilot') return;

    const initiativeMode = this.detectInitiativeMode(controller);
    const dataProcessing = this.getDataProcessing(controller);
    const accuracy = this.getWeaponAccuracyFromItem(pendingItem);
    const targeting = this.getAutosoftRating(actor, 'targeting');
    const controlRig = this.getControlRigRating(controller);

    this.patchMountedWeaponActionRoll(action, {
      vehicle: actor,
      weapon: pendingItem,
      controlMode,
      controller,
      initiativeMode,
      dataProcessing,
      accuracy,
      targeting,
      controlRig
    });

    action.sr5RiggerAssistant = {
      patched: true,
      action: 'gunnery',
      nativeWeaponName: pendingItem.name,
      controlMode,
      initiativeMode,
      controlRig,
      dataProcessing,
      timestamp: Date.now()
    };

    if (pendingKey) this._pendingMountedWeaponActions.delete(pendingKey);

    this._trace('sr5_beforePrepareTestDataWithAction:afterMountedWeaponPatch', {
      actor: this.snapshotActor(actor),
      weapon: this.snapshotItem(pendingItem),
      action: this.snapshotActionRoll(action)
    });
    this.debug('Mounted weapon ActionRoll patched before SR5 test data preparation.', {
      weapon: pendingItem.name,
      vehicle: actor.name,
      mode: this.displayMode(controlMode, initiativeMode),
      skill: action.skill,
      attribute: action.attribute,
      dice_pool_mod: action.dice_pool_mod,
      limit: action.limit
    });
    return;
  }

  patchVehiclePhysicalResistActionRoll(action, actor) {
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
      controlMode: this.detectControlMode(actor),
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
    const { pendingKey, pendingEntry } = this.findPendingNativeActionItem(actor);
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
    if (!result) return false;

    this.patchGenericNativeActionRoll(action, result, ctx, pendingEntry);
    action.sr5RiggerAssistant = {
      patched: true,
      action: pendingEntry.action,
      nativeActionLabel: pendingEntry.label,
      controlMode,
      initiativeMode,
      controlRig,
      dataProcessing,
      timestamp: Date.now()
    };

    if (pendingKey) this._pendingNativeActionItems.delete(pendingKey);
    this._trace('sr5_beforePrepareTestDataWithAction:afterNativeActionPatch', {
      pendingEntry: this.safeSnapshot(pendingEntry),
      result: this.snapshotResult(result),
      ctx: this.snapshotContext(ctx),
      action: this.snapshotActionRoll(action)
    });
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
    const { controlMode, initiativeMode, dataProcessing, accuracy, targeting, controlRig } = ctx;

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
      this.addActionLimitMod(action, 'SR5-RA: Data Proc.', Number(dataProcessing), CONST.ACTIVE_EFFECT_MODES.DOWNGRADE, Number.MAX_SAFE_INTEGER);
    }
  }

  patchGenericNativeActionRoll(action, result, ctx, pendingEntry) {
    if (!action || !result) return;

    action.dice_pool_mod = [];
    action.limit = action.limit || {};
    action.limit.changes = [];
    action.mod = 0;
    action.spec = false;
    action.armor = false;
    action.attribute2 = '';

    const actionKey = pendingEntry.action;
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
      this.setActionVehicleLimit(action, ctx, 'handling');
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
        if (actionKey === 'fullDefense') this.addActionPoolMod(action, 'Full Defense / Willpower', this.getAttribute(ctx.controller, 'willpower'));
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

    if (initiativeMode === 'hot') {
      const hotValue = controlMode === 'rigger' ? this.hotSimBonus('rigger', 'hot') : this.hotSimBonus(controlMode, 'hot');
      if (hotValue) this.addActionPoolMod(action, 'SR5-RA: Hot Sim', hotValue);
    }

    if (controlMode === 'rigger' && controlRig > 0 && ['pilot', 'perception', 'infiltration', 'gunnery'].includes(actionKey)) {
      this.addActionPoolMod(action, 'SR5-RA: Control Rig', controlRig);
      this.addActionLimitMod(action, 'SR5-RA: Control Rig', controlRig);
    }

    if (controlMode === 'remote' && Number.isFinite(Number(dataProcessing)) && ['pilot', 'perception', 'infiltration', 'gunnery'].includes(actionKey)) {
      this.addActionLimitMod(action, 'SR5-RA: Data Proc.', Number(dataProcessing), CONST.ACTIVE_EFFECT_MODES.DOWNGRADE, Number.MAX_SAFE_INTEGER);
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
    const rating = this.getSkill(actor, skillKey);
    if (Number(rating) > 0) return;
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
    if (existing) existing.value = Number(value);
    else action.dice_pool_mod.push({ name, value: Number(value), mode: CONST.ACTIVE_EFFECT_MODES.ADD, priority: 20 });
  }

  addActionLimitMod(action, name, value, mode = CONST.ACTIVE_EFFECT_MODES.ADD, priority = 20) {
    if (!Number.isFinite(Number(value))) return;
    action.limit = action.limit || {};
    action.limit.changes = Array.isArray(action.limit.changes) ? action.limit.changes : [];
    const existing = action.limit.changes.find(m => m.name === name);
    if (existing) {
      existing.value = Number(value);
      existing.mode = mode;
      existing.priority = priority;
    } else {
      action.limit.changes.push({ name, value: Number(value), mode, priority });
    }
  }


  _handleAfterPrepareTestDataWithAction(data, action, document, againstData) {
    this._trace('sr5_afterPrepareTestDataWithAction', {
      actor: this.snapshotActor(document),
      data: this.safeSnapshot(data),
      action: this.snapshotActionRoll(action),
      againstData: this.safeSnapshot(againstData)
    });
  }

  _handleSR5TestPrepareBaseValues(test) {
    this._trace('sr5_testPrepareBaseValues:before', {
      test: this.snapshotTest(test),
      action: this.snapshotActionRoll(test?.data?.action)
    });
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
    // SR5-RA's controller Willpower rule.  The patch is idempotent: it removes old
    // SR5-RA/base/native ActiveDefense terms before rebuilding the pool.
    if (this.patchVehicleFollowupPhysicalDefenseTest(test)) {
      this._trace('sr5_testPrepareBaseValues:afterVehicleFollowupPhysicalDefensePatch', {
        test: this.snapshotTest(test),
        action: this.snapshotActionRoll(test?.data?.action)
      });
    }

    if (!info?.patched && this.patchVehiclePhysicalResistTest(test)) {
      this._trace('sr5_testPrepareBaseValues:afterVehiclePhysicalResistPatch', {
        test: this.snapshotTest(test),
        action: this.snapshotActionRoll(test?.data?.action)
      });
    }

    // Follow-up vehicle tests can receive their SR5-RA context in one of the
    // patches above. Refresh the reference before deciding whether to continue.
    info = test?.data?.action?.sr5RiggerAssistant ?? info;
    if (test?.actor && this.actorLooksVehicleOrDrone(test.actor) && info?.patched) {
      this.configureNativeVehicleControllerEdge(test, info);
    }

    if (!info?.patched) return;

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
    if (info.controlMode === 'autopilot' && ['pilot', 'perception', 'infiltration', 'defense', 'fullDefense'].includes(info.action)) {
      this.patchAutopilotNativeTestData(test, info.action, info);
    }

    const controlMode = info.controlMode;
    const initiativeMode = info.initiativeMode;
    const controlRig = Number(info.controlRig || 0);
    const actionKey = info.action;

    if (test.data?.pool) {
      this.removeSR5HotSimModifiers(test.data.pool);
      this.removeDuplicateSR5RiggerAssistantModifier(test.data.pool, 'Hot Sim');
      if (initiativeMode === 'hot') {
        const hotValue = controlMode === 'rigger' ? this.hotSimBonus('rigger', 'hot') : this.hotSimBonus(controlMode, 'hot');
        if (hotValue) this.addSR5RAChange(test.data.pool, 'Hot Sim', hotValue);
      }
      if (controlMode === 'rigger' && ['pilot', 'perception', 'infiltration', 'gunnery'].includes(actionKey)) {
        if (controlRig > 0) this.ensureSR5RAChange(test.data.pool, 'Control Rig', controlRig);
        else this.removeDuplicateSR5RiggerAssistantModifier(test.data.pool, 'Control Rig');
      }
    }

    if (test.data?.limit && controlMode === 'rigger' && ['pilot', 'perception', 'infiltration', 'gunnery'].includes(actionKey)) {
      if (controlRig > 0) this.ensureSR5RAChange(test.data.limit, 'Control Rig', controlRig);
      else this.removeDuplicateSR5RiggerAssistantModifier(test.data.limit, 'Control Rig');
    }
    this._trace('sr5_testPrepareBaseValues:after', {
      test: this.snapshotTest(test),
      action: this.snapshotActionRoll(test?.data?.action)
    });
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

    let activeDefenseName = null;
    let activeDefenseValue = 0;
    if (fullDefense && controlMode === 'autopilot') {
      const allowEvasive = game.settings.get(MODULE_ID, 'allowAutopilotEvasiveDriving');
      if (allowEvasive) {
        activeDefenseName = 'Evasive Driving / Pilot';
        activeDefenseValue = Number(this.getVehiclePilot(vehicle) || 0);
      }
    } else if (fullDefense && (controlMode === 'manual' || controlMode === 'remote' || controlMode === 'rigger')) {
      activeDefenseName = 'Full Defense / Willpower';
      activeDefenseValue = Number(this.getWillpower(controller) || this.getAttribute(controller, 'willpower') || 0);
    }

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

    // Prefer the current SR5 dialog state when it exists. This is important when
    // the player selects Full Defense and then changes back to None: old SR5-RA
    // pool modifiers may still be present during SR5 recalculation, but they must
    // not be treated as the current selected Active Defense.
    if (candidates.some(v => v.includes('full') || v.includes('evasive'))) return true;
    if (candidates.some(v => v.includes('none') || v === '0' || v === 'false' || v === '')) return false;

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
      if (source.includes('active') && value !== 0) return true;
    }

    // Do not infer Full Defense from iniMod. SR5 can leave the initiative modifier
    // behind while the dialog is recalculating, which re-adds stale Full Defense.
    return false;
  }

  isFullDefenseInitiativeResult(test, message = null) {
    if (!test) return false;
    if (this.isFullDefenseSelectedInTest(test)) return true;

    // PhysicalDefenseTest._prepareData resets activeDefense when a test is
    // reconstructed from a ChatMessage, but SR5 persists the calculated iniMod.
    const modifiers = [test.data?.iniMod, test.initiativeModifier]
      .map(value => Number(value))
      .filter(Number.isFinite);
    if (modifiers.some(value => value === -10)) return true;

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

  addVehiclePoolWoundModifiers(field, vehicle, controller, { actionKey = '', controlMode = '', actionRoll = false } = {}) {
    if (!field || !game.settings.get(MODULE_ID, 'applyWoundModifiers')) return;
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

    // Driver wounds apply only when a controller/rigger supplies the pool.
    // Autopilot has no driver pool, so only vehicle wounds apply there.
    const driverPenalty = controller ? this.getCharacterWoundPenalty(controller) : 0;
    const vehiclePenalty = vehicle ? this.getVehicleWoundPenalty(vehicle) : 0;

    if (driverPenalty) this.addSR5RAChange(field, 'Driver Wounds', driverPenalty);
    if (vehiclePenalty) this.addSR5RAChange(field, 'Vehicle Wounds', vehiclePenalty);

    this._trace('woundModifiers:applied', {
      actionKey,
      controlMode,
      actionRoll,
      vehicle: this.snapshotActor(vehicle),
      controller: this.snapshotActor(controller),
      driverPenalty,
      vehiclePenalty,
      pool: this.snapshotValueField(field)
    });
  }

  getCharacterWoundPenalty(actor) {
    if (!actor) return 0;
    const physical = this.getDamageTrackValue(actor, 'physical');
    const stun = this.getDamageTrackValue(actor, 'stun');
    const tolerance = this.getWoundTolerance(actor);
    const penalty = this.woundPenaltyFromBoxes(physical, tolerance) + this.woundPenaltyFromBoxes(stun, tolerance);
    return penalty ? -penalty : 0;
  }

  getVehicleWoundPenalty(actor) {
    if (!actor) return 0;
    const physical = this.getDamageTrackValue(actor, 'physical');
    const tolerance = this.getWoundTolerance(actor);
    const penalty = this.woundPenaltyFromBoxes(physical, tolerance);
    return penalty ? -penalty : 0;
  }

  woundPenaltyFromBoxes(boxes, tolerance = 0) {
    const damage = Number(boxes || 0);
    if (!Number.isFinite(damage) || damage <= 0) return 0;
    const raw = Math.floor(damage / 3);
    const tol = Number(tolerance || 0);
    return Math.max(0, raw - (Number.isFinite(tol) ? tol : 0));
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
    const willpower = Number(this.getAttribute(controller, 'willpower') || 0);
    if (!Number.isFinite(willpower)) return;
    let changed = false;
    for (const change of field.changes ?? []) {
      const name = String(change.name ?? '');
      const source = String(change.source ?? '');
      const text = `${name} ${game.i18n?.localize?.(name) ?? ''}`.toLowerCase();
      if (this.isSR5RAChangeName(name, source) && !/full defense|evasive driving|willpower/i.test(name)) continue;
      if (text.includes('full defense') || text.includes('evasive driving') || text.includes('sr5.activedefense') || text.includes('active defense')) {
        change.name = this.sr5raLabel('Full Defense / Willpower');
        change.value = willpower;
        change.mode = CONST.ACTIVE_EFFECT_MODES.ADD;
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


  resolveVehicleActorForResistTest(test) {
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
    const actorMatch = text.match(/Actor\.([A-Za-z0-9]+)/);
    if (actorMatch) {
      const actor = game.actors?.get?.(actorMatch[1]);
      if (actor) return actor;
    }

    const tokenMatch = text.match(/Token\.([A-Za-z0-9]+)/);
    if (tokenMatch && canvas?.tokens) {
      const token = canvas.tokens.get(tokenMatch[1]) ?? canvas.tokens.placeables?.find?.(t => t.id === tokenMatch[1] || t.document?.id === tokenMatch[1]);
      if (token?.actor) return token.actor;
    }

    return null;
  }

  patchVehiclePhysicalResistTest(test) {
    if (!test || test.constructor?.name !== 'PhysicalResistTest') return false;
    const vehicle = this.resolveVehicleActorForResistTest(test);
    if (!vehicle || !this.actorLooksVehicleOrDrone(vehicle)) return false;
    if (!test.data?.pool) return false;

    // Keep the SR5 card and damage workflow on the vehicle/drone, even when the
    // underlying system selected the wrong token for the follow-up resist roll.
    try { test.actor = vehicle; } catch (_err) {}

    const body = Number(this.getLimit(vehicle, 'body', 0) ?? this.getAttribute(vehicle, 'body') ?? 0);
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
      controlMode: this.detectControlMode(vehicle),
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

    const weapon = this.findActorItemByNameOrUuid(vehicle, info.nativeWeaponName, info.nativeWeaponUuid);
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
        accuracyOverride: weapon ? this.getWeaponAccuracyFromItem(weapon) : null,
        autosoftOverride: null,
        nativeWeaponName: info.nativeWeaponName ?? weapon?.name,
        source: 'native-final-mounted-patch'
      }
    };

    const result = this.buildPool('gunnery', ctx);
    if (!result) return;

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

    this._trace('sr5_testPrepareBaseValues:afterAutopilotMountedWeaponPatch', {
      result: this.snapshotResult(result),
      smartsoft,
      test: this.snapshotTest(test)
    });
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

    if (test.data.limit) {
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
      limit: this.autopilotLimitKindForAction(actionKey) ? this.getLimit(vehicle, this.autopilotLimitKindForAction(actionKey), 0) : result.limit,
      poolBreakdown: [
        ...(result.breakdown ?? []),
        ...(fullDefense ? [`Evasive Driving / Pilot ${this.getVehiclePilot(vehicle)}`] : [])
      ],
      timestamp: Date.now()
    };
    test.data.action = action;
    test.data.sr5RiggerAssistant = action.sr5RiggerAssistant;

    this._trace('sr5_testPrepareBaseValues:afterAutopilotFinalPatch', {
      actionKey,
      result: this.snapshotResult(result),
      test: this.snapshotTest(test)
    });
  }


  autopilotLimitKindForAction(actionKey) {
    if (actionKey === 'perception') return 'sensor';
    if (['pilot', 'infiltration', 'defense', 'fullDefense'].includes(actionKey)) return 'handling';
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
    field.changes = [];
    if (limit > 0) this.addSR5RAChange(field, label, limit, { base: true });
    field.value = limit;
    field.total = limit;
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
      existing.mode = CONST.ACTIVE_EFFECT_MODES.ADD;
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
      mode: CONST.ACTIVE_EFFECT_MODES.ADD,
      priority: base ? Number.MIN_SAFE_INTEGER : 20,
      source: MODULE_ID,
      enabled: finalEnabled,
      invalidated: preserved ? preserved.invalidated === true : false
    });
  }

  calcValueFieldTotal(field) {
    if (!field) return NaN;
    let total = Number(field.base || 0);
    for (const ch of field.changes ?? []) {
      if (ch.enabled === false || ch.invalidated === true) continue;
      const mode = Number(ch.mode ?? CONST.ACTIVE_EFFECT_MODES.ADD);
      const value = Number(ch.value || 0);
      if (!Number.isFinite(value)) continue;
      if (mode === CONST.ACTIVE_EFFECT_MODES.OVERRIDE) total = value;
      else if (mode === CONST.ACTIVE_EFFECT_MODES.MULTIPLY) total *= value;
      else total += value;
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
    const element = this.normalizeHtmlElement(html);
    this.patchControlledPhysicalDefenseActiveDefenseLabels(app, element);
    this.patchNativeVehiclePushTheLimitDialog(app, element);
    this._trace('renderTestDialog', {
      app: this.snapshotApp(app),
      html: this.snapshotHtml(element),
      dialogState: this.snapshotDialogElement(element),
      data: this.safeSnapshot(data)
    });

    // Track SR5-RA modifier checkbox states before SR5 rebuilds the dialog.
    // Native SR5 modifier state is stored in form data, but SR5-RA rebuilds its
    // own pool changes every prepare pass.  We therefore remember checkbox state
    // from the DOM and re-apply it when SR5-RA re-injects the modifier.
    if (!element || element.dataset?.sr5RaDiagBound === '1') return;
    try { element.dataset.sr5RaDiagBound = '1'; } catch (_err) { /* ignore */ }

    const rememberModifierToggle = (ev) => this.rememberDialogSR5RAModifierToggle(app, ev);
    element.addEventListener('change', rememberModifierToggle, true);
    element.addEventListener('input', rememberModifierToggle, true);
    element.addEventListener('click', rememberModifierToggle, true);

    const traceForm = (eventName, ev = null) => {
      window.setTimeout(() => {
        this._trace(`renderTestDialog:${eventName}`, {
          event: ev ? {
            type: ev.type,
            targetTag: ev.target?.tagName,
            targetName: ev.target?.name,
            targetValue: ev.target?.value,
            targetChecked: ev.target?.checked,
            targetText: ev.target?.innerText
          } : null,
          app: this.snapshotApp(app),
          dialogState: this.snapshotDialogElement(element)
        });
      }, 0);
    };

    element.addEventListener('change', ev => traceForm('formChange', ev), true);
    element.addEventListener('input', ev => traceForm('formInput', ev), true);
    element.addEventListener('click', ev => {
      const text = String(ev.target?.innerText ?? ev.target?.title ?? ev.target?.ariaLabel ?? '').trim();
      const cls = String(ev.target?.className ?? '');
      if (/roll|defense|result|submit/i.test(text) || /roll|submit|dialog-button/i.test(cls)) traceForm('click', ev);
    }, true);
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
      const row = target.closest?.('.breakdown-entry, li');
      const label = String(row?.querySelector?.('.mod-name')?.textContent ?? '').trim();
      if (!label || !this.isSR5RAChangeName(label, MODULE_ID)) return;

      const scope = this.dialogScopeFromTest(app?.test, fieldName);
      const checked = Boolean(target.checked);
      this.setDialogSR5RAState(scope, label, checked);

      const field = foundry.utils.getProperty(app, `test.data.${fieldName}`);
      const change = field?.changes?.[index];
      if (change && this.isSR5RAChangeName(change.name, change.source)) {
        change.enabled = checked;
        const total = this.calcValueFieldTotal(field);
        field.value = total;
        field.total = total;

        // SR5 detects manual pool/limit overrides by comparing the visible
        // numeric input value with the recalculated field total during the
        // same form update cycle.  When SR5-RA checkboxes are toggled, the
        // native dialog does not know that our custom modifier changed the
        // total, so the input can still contain the previous value (for
        // example 5).  SR5 then creates a spurious native "Result Override"
        // entry.  Keep the visible input synchronized before SR5 reads the
        // form, unless the user edited that numeric input directly.
        const root = target.closest?.('form') ?? target.closest?.('.application') ?? document;
        const valueInput = root?.querySelector?.(`input[type=\"number\"][name=\"test.data.${fieldName}\"]`);
        if (valueInput && document.activeElement !== valueInput) {
          valueInput.value = String(total);
          valueInput.setAttribute('value', String(total));
        }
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
      let bonus = 0;
      if (controlMode === 'autopilot') {
        bonus = game.settings.get(MODULE_ID, 'allowAutopilotEvasiveDriving') ? Number(this.getVehiclePilot(vehicle) || 0) : 0;
      } else if (controlMode === 'manual' || controlMode === 'remote' || controlMode === 'rigger') {
        const controller = this.getController(vehicle);
        bonus = Number(this.getWillpower(controller) || 0);
      } else {
        return;
      }
      if (!Number.isFinite(bonus) || bonus <= 0) return;

      const update = () => {
        for (const select of Array.from(element.querySelectorAll('select'))) {
          for (const option of Array.from(select.options ?? [])) {
            const text = String(option.textContent ?? '');
            if (!/full\s+defense/i.test(text)) continue;
            const replaced = text.replace(/\([+-]?\d+\)\s*Full\s+Defense/i, `(+${bonus}) Full Defense`);
            option.textContent = replaced === text ? `(+${bonus}) Full Defense` : replaced;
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

    const wrapAsync = (methodName) => {
      const original = test[methodName];
      if (typeof original !== 'function') return;
      test[methodName] = async function(...args) {
        const edgeActor = this.__sr5RAEdgeController;
        if (!edgeActor || this.__sr5RAEdgeControlMode === 'autopilot') return original.apply(this, args);
        const vehicleActor = this.actor;
        try {
          this.actor = edgeActor;
          return await original.apply(this, args);
        } finally {
          this.actor = vehicleActor;
        }
      };
    };

    wrapSync('applyPushTheLimit');
    wrapSync('canConsumeDocumentResources');
    wrapAsync('consumeDocumentRessources');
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
    const payload = this.safeSnapshot(this._diagnosticTrace);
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

  _trace(stage, data = {}) {
    try {
      if (!game.settings.get(MODULE_ID, 'diagnosticTrace')) return;
      const entry = {
        time: new Date().toISOString(),
        stage,
        data: this.safeSnapshot(data)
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

  exportDiagnosticTrace() {
    const payload = this.safeSnapshot(this._diagnosticTrace);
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
            <option value="fullDefense">Drone Full Defense</option>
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
        <div class="form-group">
          <label>Gunnery limit</label>
          <select name="gunneryLimitType">
            ${this.option('accuracy', 'Weapon Accuracy', true)}
            ${this.option('sensor', 'Sensor Targeting')}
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
      onSubmit: async (form) => {
        const data = Object.fromEntries(new FormData(form).entries());
        await this.rollDroneAction({
          action: data.action,
          controlMode: data.controlMode,
          initiativeMode: data.initiativeMode,
          vehicleType: data.vehicleType,
          gunneryLimitType: data.gunneryLimitType,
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

  async maybeCreateJumpedInBiofeedbackPrompt(message) {
    try {
      if (!game.settings.get(MODULE_ID, 'jumpedInBiofeedbackPrompt')) return;
      if (!message?.id || this._biofeedbackPromptedMessages.has(message.id)) return;
      const content = String(message.content ?? '');
      // Only trigger after the actual Physical Damage Resist result card.
      // Defense cards contain a "Physical Damage Resist" button, so a broad text
      // search here incorrectly prompted biofeedback before the vehicle resisted damage.
      if (!this.isPhysicalDamageResistChatMessage(message)) return;

      const actor = this.actorFromChatMessage(message);
      if (!actor || !this.actorLooksVehicleOrDrone(actor)) return;
      if (this.detectControlMode(actor) !== 'rigger') return;

      const finalDamage = this.extractFinalDamageFromChatContent(content);
      if (!finalDamage || finalDamage.value <= 0) return;

      const controller = this.getController(actor);
      if (!controller) return;
      const initiativeMode = this.detectInitiativeMode(controller);
      const bioDv = Math.ceil(finalDamage.value / 2);
      const bioType = initiativeMode === 'hot' ? 'P' : 'S';
      const firewall = this.getFirewall(controller);
      const willpower = this.getWillpower(controller);

      this._biofeedbackPromptedMessages.add(message.id);
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: controller }),
        content: await this.renderJumpedInBiofeedbackPromptCard({ vehicle: actor, controller, finalDamage, bioDv, bioType, willpower, firewall }),
        flags: { [MODULE_ID]: { biofeedbackPrompt: true, sourceMessageId: message.id, vehicleUuid: actor.uuid, controllerUuid: controller.uuid, dv: bioDv, damageType: bioType } }
      });
    } catch (err) {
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
      button.addEventListener('click', ev => this.rollBiofeedbackResistFromButton(ev.currentTarget));
    }
    for (const button of root.querySelectorAll?.('.sr5-ra-apply-biofeedback-damage') ?? []) {
      const applied = message?.getFlag?.(MODULE_ID, 'biofeedbackDamageApplied');
      const applyingIsFresh = applied?.status === 'applying' && Date.now() - Number(applied.timestamp || 0) < 30000;
      if (applied?.status === 'applied' || applyingIsFresh) {
        button.classList.add('disabled');
        button.setAttribute('aria-disabled', 'true');
        button.dataset.applied = '1';
        button.textContent = applied.status === 'applied' ? (applied.label || 'Biofeedback damage applied') : 'Applying biofeedback damage…';
        continue;
      }
      if (button.dataset.bound === '1') continue;
      button.dataset.bound = '1';
      // Capture first so the correct rigger token is selected before any native
      // damage handler can complain about missing selection.
      button.addEventListener('click', ev => this.applyBiofeedbackDamageFromButton(ev.currentTarget, message), { capture: true });
    }
  }

  async rollBiofeedbackResistFromButton(button) {
    return this.openBiofeedbackResistDialog(button);
  }

  async openBiofeedbackResistDialog(button) {
    const controller = await fromUuid(button.dataset.controllerUuid);
    const dv = Number(button.dataset.dv || 0);
    const damageType = String(button.dataset.damageType || 'S').toUpperCase().startsWith('P') ? 'P' : 'S';
    const vehicleName = button.dataset.vehicleName || 'vehicle/drone';
    const vehicleImg = button.dataset.vehicleImg || '';
    if (!controller || !dv) return ui.notifications.warn('SR5-RA: Biofeedback data missing.');

    const willpower = this.getWillpower(controller);
    const firewall = this.getFirewall(controller);
    if (!Number.isFinite(firewall)) ui.notifications.warn('SR5-RA: Firewall was not detected; the roll will use Firewall 0.');
    const basePool = Math.max(0, Number(willpower || 0) + (Number.isFinite(firewall) ? Number(firewall) : 0));

    const context = { controller, vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType };
    this._trace('biofeedbackDialog:request', { context: this.safeSnapshot({ controller: this.snapshotActor(controller), vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType }) });
    const nativeOpened = await this.openBiofeedbackResistNativeDialog(context);
    this._trace('biofeedbackDialog:nativeResult', { nativeOpened });
    if (nativeOpened) return nativeOpened;
    return this.openBiofeedbackResistLegacyDialog(context);
  }

  async openBiofeedbackResistNativeDialog({ controller, vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType }) {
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
        currentRollMode: outerThis.getFoundryRollModeSafe(),
        rollModes: outerThis.getFoundryMessageModes()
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
          rollMode: readRollMode(form)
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

  async openBiofeedbackResistLegacyDialog({ controller, vehicleName, vehicleImg, willpower, firewall, basePool, dv, damageType }) {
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
        <div class="form-group"><label>Roll Mode</label><select name="rollMode">${this.messageModeSelectOptions()}</select></div>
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
          rollMode: data.rollMode || null
        });
      }
    });
  }

  async executeBiofeedbackResist({ controller, vehicleName, vehicleImg, willpower, firewall, pool, dv, damageType, buyHits = false, pushTheLimit = false, rollMode = null }) {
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
    const messageData = { speaker: ChatMessage.getSpeaker({ actor: controller }), flavor };
    const messageMode = this.applyMessageMode(messageData, rollMode);
    if (roll) await roll.toMessage(messageData, { rollMode: messageMode });
    else await ChatMessage.create({ ...messageData, content: flavor });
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


  async applyBiofeedbackDamageFromButton(button, message = null) {
    if (button.dataset.applied === '1' || button.dataset.applied === 'pending') return;
    const controller = await fromUuid(button.dataset.controllerUuid);
    const value = Number(button.dataset.damageValue || 0);
    const type = String(button.dataset.damageType || 'stun').toLowerCase();
    if (!controller) return ui.notifications.warn('SR5-RA: Rigger not found for biofeedback damage.');
    if (!Number.isFinite(value) || value <= 0) return ui.notifications.info('SR5-RA: No biofeedback damage to apply.');

    if (message) {
      const authorIsActive = Boolean(message.author?.active);
      if (!message.isAuthor && (authorIsActive || !this.isAutomationAuthority())) {
        return ui.notifications.warn('SR5-RA: Only the message author can apply this biofeedback damage while they are connected.');
      }
      const existing = message.getFlag?.(MODULE_ID, 'biofeedbackDamageApplied');
      if (existing?.status === 'applied') {
        button.classList.add('disabled');
        button.setAttribute('aria-disabled', 'true');
        button.dataset.applied = '1';
        button.textContent = existing.label || 'Biofeedback damage applied';
        return ui.notifications.info('SR5-RA: This biofeedback damage was already applied.');
      }
    }

    button.dataset.applied = 'pending';
    button.classList.add('disabled');
    button.setAttribute('aria-disabled', 'true');
    const appliedLabel = `Applied ${value}${type === 'physical' ? 'P' : 'S'} to ${controller.name}`;
    let flagLocked = false;

    try {
      if (message) {
        await message.setFlag(MODULE_ID, 'biofeedbackDamageApplied', {
          status: 'applying',
          timestamp: Date.now(),
          userId: game.user?.id ?? null,
          controllerUuid: controller.uuid,
          value,
          type,
          label: appliedLabel
        });
        flagLocked = true;
      }

      const token = this.findTokenForActor(controller);
      if (token) {
        try { token.control({ releaseOthers: true }); } catch (_err) {}
      }

      const path = type === 'physical' ? 'system.track.physical.value' : 'system.track.stun.value';
      const current = Number(foundry.utils.getProperty(controller, path) ?? 0);
      if (!Number.isFinite(current)) throw new Error('Could not detect the rigger damage track path.');
      await controller.update({ [path]: Math.max(0, current + value) });
      if (message) {
        await message.setFlag(MODULE_ID, 'biofeedbackDamageApplied', {
          status: 'applied',
          timestamp: Date.now(),
          userId: game.user?.id ?? null,
          controllerUuid: controller.uuid,
          value,
          type,
          label: appliedLabel
        });
      }
      ui.notifications.info(`${SR5RA_LABEL}: Applied ${value}${type === 'physical' ? 'P' : 'S'} biofeedback to ${controller.name}.`);
      button.dataset.applied = '1';
      button.textContent = appliedLabel;
      return;
    } catch (err) {
      if (message && flagLocked) {
        try { await message.unsetFlag(MODULE_ID, 'biofeedbackDamageApplied'); } catch (_flagErr) {}
      }
      button.dataset.applied = '0';
      button.classList.remove('disabled');
      button.removeAttribute('aria-disabled');
      console.warn(`${MODULE_ID} | failed to apply biofeedback damage`, err);
      return ui.notifications.warn(`SR5-RA: ${err?.message || 'Could not apply biofeedback damage.'}`);
    }
  }

  findTokenForActor(actor) {
    if (!actor || !canvas?.tokens) return null;
    return canvas.tokens.placeables?.find?.(t => t.actor?.uuid === actor.uuid || t.actor?.id === actor.id) ?? null;
  }

  async maybeMoveRiggerFullDefenseInitiative(message, { fromGMRequest = false } = {}) {
    try {
      if (!message?.id || this._initiativeAdjustedMessages.has(message.id)) return;
      const existing = message.getFlag?.(MODULE_ID, 'fullDefenseInitiativeApplied');
      if (existing?.status === 'applying' || existing?.status === 'applied') return;
      const test = message.test;
      if (!test || test.constructor?.name !== 'PhysicalDefenseTest') return;
      const actor = test.actor ?? this.actorFromChatMessage(message);
      if (!actor || !this.actorLooksVehicleOrDrone(actor)) return;
      if (!this.isFullDefenseInitiativeResult(test, message)) return;

      const info = test.data?.action?.sr5RiggerAssistant ?? test.data?.sr5RiggerAssistant ?? {};
      const controlMode = info.controlMode ?? this.detectControlMode(actor);
      let initiativeActor = null;
      if (controlMode === 'autopilot') {
        initiativeActor = actor;
      } else if (controlMode === 'manual' || controlMode === 'remote' || controlMode === 'rigger') {
        initiativeActor = this.getController(actor);
      } else {
        return;
      }
      if (!initiativeActor) return;

      const primaryGM = this.primaryActiveGM();
      if (!fromGMRequest && !game.user?.isGM && primaryGM && game.socket?.emit) {
        try {
          await message.setFlag?.(MODULE_ID, 'fullDefenseInitiativeApplied', {
            status: 'requested',
            timestamp: Date.now(),
            userId: game.user?.id ?? null,
            gmUserId: primaryGM.id,
            controlMode,
            vehicleUuid: actor.uuid,
            initiativeActorUuid: initiativeActor.uuid,
            initiativeActorName: initiativeActor.name
          });
        } catch (err) {
          console.warn(`${MODULE_ID} | could not persist pending Full Defense initiative request`, err);
        }
        this._trace('fullDefenseInitiative:socketRequested', {
          messageId: message.id,
          requestedBy: game.user?.id ?? null,
          gmUserId: primaryGM.id,
          controlMode,
          vehicleUuid: actor.uuid,
          initiativeActorUuid: initiativeActor.uuid
        });
        game.socket.emit(`module.${MODULE_ID}`, {
          type: 'applyFullDefenseInitiative',
          messageId: message.id,
          requestedBy: game.user?.id ?? null
        });
        return;
      }

      if (!game.combat) return;

      const combatant = this.findCombatantForActor(initiativeActor);
      const currentInitiative = Number(combatant?.initiative);
      if (!combatant || !Number.isFinite(currentInitiative)) return;

      this._initiativeAdjustedMessages.add(message.id);
      const finalInitiative = currentInitiative - 10;
      if (message.setFlag) {
        await message.setFlag(MODULE_ID, 'fullDefenseInitiativeApplied', {
          status: 'applying',
          timestamp: Date.now(),
          userId: game.user?.id ?? null,
          controlMode,
          vehicleUuid: actor.uuid,
          initiativeActorUuid: initiativeActor.uuid,
          initiativeActorName: initiativeActor.name,
          previousInitiative: currentInitiative,
          finalInitiative
        });
      }

      await game.combat.setInitiative(combatant.id, finalInitiative);

      if (message.setFlag) {
        await message.setFlag(MODULE_ID, 'fullDefenseInitiativeApplied', {
          status: 'applied',
          timestamp: Date.now(),
          userId: game.user?.id ?? null,
          controlMode,
          vehicleUuid: actor.uuid,
          initiativeActorUuid: initiativeActor.uuid,
          initiativeActorName: initiativeActor.name,
          previousInitiative: currentInitiative,
          finalInitiative
        });
      }

      this._trace('fullDefenseInitiative:applied', {
        messageId: message.id,
        controlMode,
        vehicle: this.snapshotActor(actor),
        initiativeActor: this.snapshotActor(initiativeActor),
        combatantId: combatant.id,
        previousInitiative: currentInitiative,
        finalInitiative
      });
      ui.notifications.info(`${SR5RA_LABEL}: Full Defense initiative applied to ${initiativeActor.name}.`);
    } catch (err) {
      if (message?.id) this._initiativeAdjustedMessages.delete(message.id);
      try { await message?.unsetFlag?.(MODULE_ID, 'fullDefenseInitiativeApplied'); } catch (_flagErr) {}
      console.warn(`${MODULE_ID} | failed to apply Full Defense initiative`, err);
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
        statusTarget = `Applied to ${applied.initiativeActorName || 'the controller'}`;
      } else if (applied?.status === 'applying') {
        statusLabel = 'Applying...';
        statusTarget = `Applied to ${applied.initiativeActorName || 'the controller'}`;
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

  findCombatantForActor(actor) {
    if (!actor || !game.combat) return null;
    return game.combat.combatants?.find?.(c => c.actor?.uuid === actor.uuid || c.actor?.id === actor.id || c.token?.actor?.uuid === actor.uuid || c.token?.actor?.id === actor.id) ?? null;
  }

  actorFromChatMessage(message) {
    const speaker = message?.speaker ?? message?._source?.speaker;
    if (!speaker) return null;
    if (speaker.actor) {
      const actor = game.actors?.get?.(speaker.actor);
      if (actor) return actor;
    }
    if (speaker.token && canvas?.scene) {
      const tokenDoc = canvas.scene.tokens?.get?.(speaker.token);
      if (tokenDoc?.actor) return tokenDoc.actor;
    }
    return null;
  }

  extractFinalDamageFromChatContent(content) {
    const root = document.createElement('div');
    root.innerHTML = content || '';
    const text = String(root.textContent ?? '').replace(/\s+/g, ' ');
    const matches = Array.from(text.matchAll(/Damage:\s*(\d+)\s*([PS])\s*(?:→|->|=>|to)\s*(\d+)\s*([PS])/gi));
    if (!matches.length) return null;
    const m = matches[matches.length - 1];
    return { original: Number(m[1]), originalType: m[2], value: Number(m[3]), type: m[4] };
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
    const result = this.buildPool(options.action ?? 'perception', context);

    this.debug('Roll context', this.debugContext(context, result));

    if (!result) return ui.notifications.warn('Unknown action.');
    if (result.pool <= 0) return ui.notifications.warn(`Invalid pool: ${result.pool}. Check the drone and controller data.`);

    if (controlMode === 'remote' && game.settings.get(MODULE_ID, 'warnMissingRemoteDataProcessing') && !Number.isFinite(dataProcessing)) {
      ui.notifications.warn('Remote/Control Device: Data Processing was not detected. Provide an override to apply the RAW limit.');
    }

    const rollData = { vehicle, controller, controlMode, initiativeMode, vehicleType, controlRig, dataProcessing, result, options };

    if (game.settings.get(MODULE_ID, 'showRollDialog') && !options.skipRollDialog) {
      return this.openRollDialog(rollData);
    }

    return this.executeRoll(rollData, { pool: result.pool, limit: result.limit, threshold: 0, buyHits: false, pushTheLimit: false, extended: false, rollMode: null });
  }

  async openRollDialog(rollData) {
    const { vehicle, controller, controlMode, initiativeMode, result, options } = rollData;
    const canPushTheLimit = Boolean(controller) && ['manual', 'remote', 'rigger'].includes(controlMode);
    const poolAdjustments = this.rollDialogPoolAdjustments(result);
    const limitAdjustments = this.rollDialogLimitAdjustments(result);
    const thresholdAdjustments = [];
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
          ${options.nativeWeaponName ? `<div>Mounted weapon: <strong>${options.nativeWeaponName}</strong></div>` : ''}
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
            <label>Threshold modifier</label>
            <input type="number" name="thresholdCustom" value="0" data-affects="threshold" />
            <span></span>
          </div>
          <div class="sr5-ra-line sr5-ra-total">
            <label>Threshold final</label>
            <input type="number" name="thresholdFinal" value="0" />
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
      onRender: (element) => this.activateRollDialogListeners(element)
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

  activateRollDialogListeners(html) {
    const root = html[0] ?? html;
    const recompute = () => {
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
      if (thresholdSection) {
        const total = Number(thresholdSection.querySelector('[name="thresholdCustom"]')?.value || 0);
        const final = thresholdSection.querySelector('[name="thresholdFinal"]');
        if (final) final.value = String(total);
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
    if (ctx.options?.nativeWeaponName) rows.push(['Mounted weapon', ctx.options.nativeWeaponName]);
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

  poolPilot(ctx) {
    const { vehicle, controller, controlMode, initiativeMode, vehicleType, controlRig, dataProcessing, modifier } = ctx;
    const normalLimit = this.getLimit(vehicle, 'handling', controlMode === 'rigger' ? controlRig : 0);
    const limit = this.applyRemoteLimit(normalLimit, dataProcessing, controlMode);
    const limitLabel = this.limitLabel('Handling', controlMode, dataProcessing, controlMode === 'rigger' ? controlRig : 0);
    const skillName = this.pilotSkillFor(vehicleType);

    if (controlMode === 'autopilot') {
      const pilot = this.getVehiclePilot(vehicle);
      const soft = ctx.options.autosoftOverride ?? this.getAutosoftRating(vehicle, 'maneuvering');
      return this.result('Drone Pilot Vehicle', [ ['Pilot', pilot], ['Maneuvering', soft], ['Modifier', modifier] ], normalLimit, 'Handling');
    }

    let attrName = 'reaction';
    if (controlMode === 'rigger' || (controlMode === 'remote' && (initiativeMode === 'cold' || initiativeMode === 'hot'))) attrName = 'intuition';

    const attr = this.getAttribute(controller, attrName);
    const skillParts = this.skillParts(controller, skillName, attrName, true);
    const hot = this.hotSimBonus(controlMode, initiativeMode);
    const rig = controlMode === 'rigger' ? controlRig : 0;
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

  poolGunnery(ctx) {
    const { vehicle, controller, controlMode, initiativeMode, controlRig, dataProcessing, modifier, options } = ctx;
    const limitType = options.gunneryLimitType ?? 'accuracy';
    let normalLimit;
    let baseLimitLabel;
    if (limitType === 'sensor') {
      normalLimit = this.getLimit(vehicle, 'sensor', controlMode === 'rigger' ? controlRig : 0);
      baseLimitLabel = 'Sensor';
    } else {
      const baseAccuracy = options.accuracyOverride ?? this.getWeaponAccuracy(vehicle);
      normalLimit = Number.isFinite(baseAccuracy) ? baseAccuracy + (controlMode === 'rigger' ? controlRig : 0) : baseAccuracy;
      baseLimitLabel = 'Accuracy';
    }
    const limit = this.applyRemoteLimit(normalLimit, dataProcessing, controlMode);
    const limitLabel = this.limitLabel(baseLimitLabel, controlMode, dataProcessing, controlMode === 'rigger' ? controlRig : 0);

    if (controlMode === 'autopilot') {
      const pilot = this.getVehiclePilot(vehicle);
      const soft = options.autosoftOverride ?? this.getAutosoftRating(vehicle, 'targeting');
      // Autopilot is not jumped-in; no control rig limit increase.
      const autoLimit = limitType === 'sensor' ? this.getLimit(vehicle, 'sensor', 0) : (options.accuracyOverride ?? this.getWeaponAccuracy(vehicle));
      return this.result('Drone Gunnery', [ ['Pilot', pilot], ['Targeting', soft], ['Modifier', modifier] ], autoLimit, baseLimitLabel);
    }

    let attrName = 'agility';
    if (controlMode === 'rigger' || (controlMode === 'remote' && (initiativeMode === 'cold' || initiativeMode === 'hot'))) attrName = 'logic';
    const attr = this.getAttribute(controller, attrName);
    const skillParts = this.skillParts(controller, 'gunnery', attrName, true);
    const hot = this.hotSimBonus(controlMode, initiativeMode);
    const rig = controlMode === 'rigger' ? controlRig : 0;
    return this.result('Drone Gunnery', [ ...skillParts, [this.labelAttr(attrName), attr], ['Control Rig', rig], ['Hot Sim', hot], ['Modifier', modifier] ], limit, limitLabel);
  }

  poolDefense(ctx, fullDefense) {
    const { vehicle, controller, controlMode, initiativeMode, modifier } = ctx;

    if (controlMode === 'autopilot') {
      const pilot = this.getVehiclePilot(vehicle);
      const soft = ctx.options.autosoftOverride ?? this.getAutosoftRating(vehicle, 'evasion');
      const allowEvasive = game.settings.get(MODULE_ID, 'allowAutopilotEvasiveDriving');
      const evasive = fullDefense && allowEvasive ? pilot : 0;
      const note = fullDefense && !allowEvasive ? 'Autopilot Evasive Driving bonus disabled' : 'Modifier';
      const normalLimit = this.getLimit(vehicle, 'handling', 0);
      return this.result(fullDefense ? 'Drone Full Defense' : 'Drone Defense', [ ['Pilot', pilot], ['Evasion', soft], ['Evasive Driving / Pilot', evasive], [note, modifier] ], normalLimit, 'Handling');
    }

    const reaction = this.getAttribute(controller, 'reaction');
    const intuition = this.getAttribute(controller, 'intuition');
    // Controlled vehicle/drone active Full Defense uses the controller's Willpower.
    // Autopilot remains the only special case where SR5-RA can add Pilot a second time.
    const willpower = this.getWillpower(controller);
    const evasive = fullDefense ? willpower : 0;
    // RAW strict: Control Rig adds to Vehicle skill tests and vehicle limits, not to the normal Reaction + Intuition defense pool.
    const hot = controlMode === 'rigger' && initiativeMode === 'hot' ? 1 : 0;
    return this.result(fullDefense ? 'Drone Full Defense' : 'Drone Defense', [ ['Reaction', reaction], ['Intuition', intuition], ['Full Defense / Willpower', evasive], ['Hot Sim', hot], ['Modifier', modifier] ], null, 'None');
  }

  skillParts(actor, skillKey, attrKey, defaultable = true) {
    const rating = this.getSkill(actor, skillKey);
    const label = this.labelSkill(skillKey);
    if (Number(rating) > 0) return [[label, rating]];

    // SR5 defaulting: untrained defaultable skills use Attribute - 1.
    // We keep the attribute as a separate part and add the -1 here for clear chat breakdown.
    if (defaultable) return [[`${label} defaulting`, -1]];

    ui.notifications.warn(`${label} cannot be defaulted.`);
    return [[`${label} unavailable`, -999]];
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
    if (initiativeMode !== 'hot') return 0;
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

  findActorItemByNameOrUuid(actor, name = null, uuid = null) {
    if (!actor?.items) return null;
    if (uuid) {
      const byUuid = actor.items.find?.(i => i.uuid === uuid || i.id === uuid || i._id === uuid);
      if (byUuid) return byUuid;
    }
    if (name) {
      const byName = actor.items.find?.(i => i.name === name);
      if (byName) return byName;
    }
    return null;
  }

  getAutosoftRating(vehicle, kind) {
    if (!vehicle) return 0;
    const kindLower = String(kind).toLowerCase();
    let best = 0;
    for (const item of vehicle.items ?? []) {
      const name = String(item.name ?? '').toLowerCase();
      const type = String(item.type ?? '').toLowerCase();
      const isAutosoft = name.includes(kindLower) || type.includes('program') || type.includes('autosoft');
      if (!isAutosoft || !name.includes(kindLower)) continue;
      if (!this.isProgramUsable(item)) continue;
      best = Math.max(best, this.getItemRating(item));
    }
    return best;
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
      'system.vehicle.pilot', 'system.pilot', 'system.attributes.pilot.value', 'system.technology.rating', 'system.rating'
    ]) ?? this.findNamedNumber(vehicle?.system, ['pilot']) ?? 0;
  }

  getLimit(vehicle, key, bonus = 0) {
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
      'system.technology.accuracy'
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

  getSkill(actor, key) {
    if (!actor) return 0;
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
