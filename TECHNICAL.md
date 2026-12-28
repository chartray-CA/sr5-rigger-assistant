# SR5 Rigger Assistant — Technical Maintenance Guide

## Purpose

This document explains how SR5 Rigger Assistant works, where its behavior is implemented, and how to modify it safely. It is intended for maintainers who need to review, diagnose, test, or extend the module.

The module supplements selected Shadowrun 5e vehicle, drone, mounted-weapon, and rigger workflows. It does not modify the SR5 system on disk. Runtime patches are deliberately limited to supported vehicle sequences, while unsupported and personal non-rigger tests remain native.

## Supported platform

Version 1.3.0 supports Foundry VTT 14 and requires Shadowrun 5e 0.36.3 or later. The manifest records Foundry 14.371 and SR5 0.38.1 as verified. The two classic scripts load in manifest order, with autosoft sharing first. Noise Manager and Dice So Nice are optional.

The multiplayer checks used one GM and two players on Foundry 14.371 with SR5 0.38.1. Separate installation and direct upgrade checks from 1.0.0 and 1.2.0 ran on Foundry 14.364 with SR5 0.36.3. Offline checks also exercise numeric and string modifier formats against both system versions.

On each setup, the privacy check used public rolls before and after six private mounted shots and six Edge rerolls. With Dice So Nice 6.4.6 set to show all dice, the observer saw only the two public results and their animations. Foundry may still show a generic notice identifying the roller. When repeating this test, keep the observer window visible and verify both public animations before interpreting the absence of private dice.

## Repository map

| File | Responsibility |
| --- | --- |
| `module.json` | Foundry package identity, compatibility, system relationship, release URLs, scripts, and styles. |
| `scripts/autosoft-sharing.js` | Software selection, RCC slot accounting and Noise Reduction calculations. |
| `scripts/sr5-rigger-assistant.js` | Runtime behavior, SR5 integration, calculations, dialogs, chat cards, automation, and diagnostics. |
| `tests/*.test.mjs` | Dependency-free Node tests for calculations, hooks and permission checks. |
| `templates/biofeedback-resist-dialog.hbs` | ApplicationV2/Handlebars body for the native-style biofeedback resistance dialog. |
| `styles.css` | Module dialog and chat-card styling. |
| `README.md` | User-facing overview, installation, behavior, settings, and release checks. |
| `AUTOSOFT-SHARING-INTEGRATION.md` | Accepted design and cross-module contract for RCC-shared autosofts and optional Noise Manager consumption. |
| `CHANGELOG.md` | Public release history. |
| `AGENTS.md` | Project scope and safe-change rules for contributors and coding assistants. |
| `LICENSE` | MIT License. |

## Runtime lifecycle

### Initialization

1. `init` registers the world settings. The module reads them at runtime.
2. `setup` creates the assistant and registers `getChatMessageContextOptions` after system initialization. Foundry builds the persistent chat menu during `initializeUI()`, before `ready`. Registering at `ready` misses that menu.
3. `ready` exposes the same instance as `game.sr5RiggerAssistant`. Its `installNativeInterception()` method installs the remaining SR5 and chat hooks, sequence patches, socket listener and diagnostics.

### Public maintenance and diagnostic entry points

The following methods are available in the browser console after `ready`.

```js
game.sr5RiggerAssistant.openDialog();
game.sr5RiggerAssistant.exportDiagnosticTrace();
game.sr5RiggerAssistant.exportDiagnosticTraceFile();
game.sr5RiggerAssistant.clearDiagnosticTrace();
game.sr5RiggerAssistant.inspectBiofeedbackDialog();
```

The diagnostic methods are maintenance tools. The versioned RCC integration has its own [API contract](AUTOSOFT-SHARING-INTEGRATION.md).

## High-level architecture

```text
SR5 actor/item interaction
        |
        v
SR5_PreActorItemRoll (sheet actions) / SR5_CastItemAction (weapons)
        |
        +-- unsupported or non-vehicle ----------> native SR5 behavior
        |
        +-- supported action --------------------> remember/prime action
                                                     |
                                                     v
sr5_beforePrepareTestDataWithAction ----------> patch ActionRoll data
                                                     |
                                                     v
sr5_testPrepareBaseValues --------------------> normalize prepared Test data
                                                     |
                                                     v
native SR5 dialog and roll -------------------> SR5 chat message
                                                     |
                     +-------------------------------+------------------+
                     |                                                  |
                     v                                                  v
        stored sequence target                              post-roll automation
        defense -> resistance                         biofeedback / Full Defense
```

The module uses two related execution paths:

1. **Native interception path** — preferred for actor-sheet actions and mounted weapons. It lets SR5 build and execute its normal test while the module replaces only the vehicle-specific pool, limit, target, or metadata.
2. **Module roll path** — used by the module dialog and synthetic biofeedback workflow. It calculates the pool itself, displays a DialogV2 form, rolls dice, and creates an SR5-styled chat card.

## Core integration points

### `SR5_PreActorItemRoll`

Handled by `_handlePreActorItemRoll(actor, item)`.

Responsibilities:

- reject actors that are not vehicles or drones;
- identify supported action names;
- leave weapons to the item cast and test preparation hooks;
- prime incomplete SR5 compendium actions with safe action metadata;
- fall back to native SR5 when a controlled vehicle requires a controller that cannot be resolved.

This hook is the first scope boundary. Do not remove the vehicle/drone check or turn it into a global weapon interception.

### `SR5_CastItemAction`

SR5 calls this hook for sheet attacks, item hotbar macros and chat item actions. For an autonomous vehicle's ranged weapon, return `false` if the matching Targeting software is unavailable. The cast hook does not modify dice or store a pending weapon. The native shortcut `rollItemMacro(name)` picks the first matching name before calling this hook. To disambiguate duplicate names, select the exact item on the sheet or in the module dialog.

### `sr5_beforePrepareTestDataWithAction`

Handled by `_handleBeforePrepareTestDataWithAction(action, document, againstData)`.

Responsibilities:

- match a pending generic action or resolve a mounted `RangedAttackTest` from `action.damage.source` on the supplied vehicle actor;
- resolve vehicle, controller, control mode, initiative mode, Control Rig, RCC Data Processing, autosoft, and weapon data;
- patch the SR5 `ActionRoll` pool and limit changes;
- attach `sr5RiggerAssistant` metadata used later in the pipeline;
- record original target UUIDs for opposed sequences.

The function must remain conservative: if required context cannot be established, it should allow SR5 to continue natively.

For mounted fire, verify the source actor ID and resolve the embedded weapon by item ID on that actor. Unlinked tokens may have the same base actor and item IDs. Never substitute a selected token, a weapon name or a previous sheet click. Skip opposed follow-ups and actions already patched.

### `sr5_afterPrepareTestDataWithAction`

Handled by `_handleAfterPrepareTestDataWithAction(data, action, document, againstData)` using the SR5 0.36.3 hook signature.

This stage primarily traces and verifies the prepared data. Re-check the hook signature whenever SR5 changes its test pipeline.

### `sr5_testPrepareBaseValues`

Handled by `_handleSR5TestPrepareBaseValues(test)`.

Responsibilities:

- normalize prepared native test fields after SR5 creates them;
- remove duplicate SR5 or SR5-RA modifiers;
- patch native mounted-weapon and autonomous-action tests;
- configure controller Edge for Push the Limit;
- patch follow-up vehicle defense and physical resistance;
- keep repeated preparation idempotent.

Idempotency is essential because SR5 may prepare or render the same test more than once. Modifier helpers therefore identify existing changes by stable SR5-RA labels before adding or replacing them.

### Dialog render hooks

`renderTestDialog`, `renderTestDialogHTML`, `renderApplication`, and `renderApplicationV2` support diagnostics and small native-dialog adjustments. They must not become broad DOM interception points.

### Chat hooks

- `preCreateChatMessage` and `updateChatMessage` record diagnostic snapshots.
- `createChatMessage` starts post-roll automation under a single automation authority.
- `renderChatMessage` and `renderChatMessageHTML` bind module buttons and hide an already-applied Full Defense action.

## Supported action mapping

Action names are normalized by `normalizeActionText()` and matched by `matchNativeActionLabel()` against `_supportedNativeActions`.

| SR5 action | Internal action key |
| --- | --- |
| Drone Pilot Vehicle / Pilot Vehicle | `pilot` |
| Drone Perception | `perception` |
| Drone Infiltration | `infiltration` |
| Drone Gunnery | `gunnery` |
| Drone Defense / Physical Defense | `defense` |
| Drone Full Defense / Full Defense / Evasive Driving | `fullDefense` |

Mounted weapons are detected separately by `isMountedRangedWeapon()` and continue through the native SR5 ranged-attack workflow. Direct Handling and Speed clicks bypass the sheet item hook. The module recognizes a vehicle `PilotVehicleTest` or a `SkillTest` with both the expected vehicle Pilot skill and a Handling or Speed limit. A matching skill alone is insufficient.

When adding an action:

1. Add the normalized label mapping.
2. Prime any missing native action fields in `primeNativeActionItemForSR5()`.
3. Implement both ActionRoll and prepared-Test handling if the action can use either path.
4. Define pool and limit behavior for every control mode.
5. Add diagnostics and manual tests.
6. Confirm unrelated actor actions remain native.

## Control modes and pool rules

Control mode is resolved by `detectControlMode(vehicle)`. The effective controller comes from `getController(vehicle)`. Initiative mode is resolved by `detectInitiativeMode(controller)`.

The main module-path calculators are `buildPool()` and the `pool*()` methods.

| Action | Autopilot | Controlled modes |
| --- | --- | --- |
| Pilot Vehicle | Pilot + Maneuvering | Pilot skill + Reaction outside VR or Intuition in VR, plus eligible bonuses |
| Perception | Pilot + Clearsight | Perception + Intuition, plus eligible bonuses |
| Infiltration | Pilot + Stealth | Sneaking + Intuition, plus eligible bonuses |
| Gunnery | Pilot + matching Targeting | Gunnery + Agility or Logic, plus eligible bonuses |
| Defense | Pilot + Evasion | Reaction + Intuition |
| Full Defense / Evasive Driving | Pilot + Evasion + optional Pilot | Reaction + Intuition + Intuition |

The 2026-12-25 table decision supersedes the 0.4.28 Willpower convention for a driver defending a vehicle. Use the specific Evasive Driving rule (SR5, p. 205) in Manual, Remote and Rigger modes. Personal Full Defense (pp. 168 and 191) and biofeedback still use Willpower. The Free Action and the exclusion for ramming are adjudicated at the table. The module charges each qualifying native defense message once. It does not infer a turn-long effect or charge a standalone macro roll.

The optional second Pilot is a separate interpretation. A factory autopilot recovering an uncontrolled vehicle does not take evasive action under the advanced vehicle rules (Rigger 5.0, p. 174).

Important distinctions:

- **Manual** normally uses meatspace attributes and the controller's skills.
- **Remote** may use Logic for Matrix-controlled actions and caps applicable limits at Data Processing.
- **Rigger/Jumped-In** uses eligible Control Rig and hot-sim bonuses.
- **Autopilot** uses vehicle Pilot and an applicable autosoft. It has no Edge and no controller-derived pool.
- The Control Rig does not increase the ordinary Reaction + Intuition defense pool.
- Untrained defaultable skills add a visible `-1` term through `skillParts()`.

The macro and prepared native tests use `hotSimBonus()` for the selected interpretation of SR5 pp. 230–231 and 266. Remote and jumped-in bonuses are respectively +2/+1 in `rawSpecific`, +2/+2 in `unifiedMatrix` and +1/+1 in `conservativeVehicle`. These apply to eligible hot-sim tests, including controlled defense by table convention. The two book values never stack. Manual, autonomous and physical resistance rolls receive no hot-sim bonus.

Pilot Aircraft, Aerospace, Walker and Exotic Vehicle require training. For untrained Ground Craft and Watercraft, respect the sheet's `canDefault`. SR5 already applies the defaulting penalty to a skill record at zero.

### Standalone macro options

Select a vehicle token before calling `game.sr5RiggerAssistant.rollDroneAction(options)`. A provided `vehicleOverride` takes precedence. These examples are separate script macros. Each prepares one test. The default action when omitted is Perception.

```js
await game.sr5RiggerAssistant.rollDroneAction({
  action: 'pilot', pilotLimitType: 'handling', pilotAssist: 'auto', threshold: 5
});
```

```js
await game.sr5RiggerAssistant.rollDroneAction({
  action: 'gunnery', gunneryLimitType: 'sensor', signatureModifier: -3
});
```

| Option | Meaning |
| --- | --- |
| `pilotLimitType` | `auto` follows the vehicle environment, with Handling as fallback. Use `handling` or `speed` to choose explicitly. |
| `pilotAssist` | `auto` infers the interface. Use `none`, `ar` or `vr` to set the assistance bonus. Autopilot ignores this option. |
| `threshold`, `opposed` | Supply the threshold including terrain. Set `opposed: true` to exclude a Pilot test from rig threshold reduction. This flag does not create an opposed sequence. |
| `gunneryLimitType` | `accuracy` is the default. `sensor` enables passive targeting. |
| `signatureModifier` | Numeric pool adjustment for passive targeting only. Defaults to 0. |
| `nativeWeaponUuid` | Select the exact mounted item. Provide its UUID when several weapons share a name. |
| `skipRollDialog` | When true, submit immediately with the calculated pool, limit and threshold. |

For an ordinary Accuracy attack, the table uses Agility for Manual and remote AR, and Logic for remote VR and jumped-in control. The standalone passive targeting option uses Logic in every controlled mode and replaces Accuracy with Sensor. The autonomous pool still requires matching Targeting. Apply the chosen signature to the pool once. The choices are +3 for large or oversized vehicles, 0 for standard targets, −3 for electric vehicles, metahumans, critters or drones, and −6 for microdrones (*Shadowrun, Fifth Edition*, p. 184). The assistant does not infer size or propulsion from a token or automate an active sensor lock.

### Dice penalties and changed inputs

`buildPool()` supplies base terms for both workflows. Standalone rolls bypass SR5 test preparation, so `withMacroModifiers()` adds selectable penalties once, before the dialog or immediate roll. Native tests apply wound terms during preparation. Combining driver and vehicle wounds on non-Pilot tests is a configurable house rule. Autopilot ignores driver wounds.

When SR5 Noise Manager is active, `macroNoiseModifier()` reads `game.sr5NoiseManager.calculateForActor(controller ?? vehicle).nativeModifier`. Only Remote and Rigger Pilot, Perception, Infiltration and Gunnery use this adjustment. Manual, Autopilot and both defenses skip the lookup. The companion handles native Noise separately. An absent or unavailable API leaves the standalone pool without an automatic Noise penalty.

Before resources are consumed, `validateRollInputs()` checks the recorded weapon, autonomous Targeting availability and rating, and detected Remote Data Processing on applicable actions. Reopen a stale test. Explicit `autosoftOverride` and `dataProcessingOverride` values remain deliberate table inputs. A standalone Gunnery roll does not execute the native weapon attack.

## Limits

Vehicle limit access is centralized in `getLimit(vehicle, key, bonus)`.

- Pilot uses the selected Handling or Speed. Infiltration uses Handling.
- Perception normally uses Sensor.
- Gunnery uses weapon Accuracy or Sensor depending on the test.
- Remote limits use `min(normal limit, Data Processing)` through `applyRemoteLimit()`.
- Eligible jumped-in tests add the Control Rig rating to the vehicle limit.
- Normal controlled defense has no standard vehicle limit in the module calculator.

The native path performs equivalent changes through `setActionVehicleLimit()`, `replaceLimitField()`, and the prepared-test patch functions.

The prepared limit on the actor takes precedence over raw road statistics. `sr5raChange()` emits a string `type` for SR5 0.37+ and preserves numeric `mode` for the earlier format. Data Processing uses `downgrade`. The preview follows priority order and the native system calculates the final roll. The equipped Control Rig replaces the corresponding native contribution once. The companion Noise Manager needs its matching change format for a rigging penalty to survive recalculation.

### Pilot limits and thresholds

1. Use the clicked limit or the macro selection before falling back to the vehicle environment. When SR5 supplies the prepared limit attribute, leave the numeric base at zero so `TestCreator` counts it once.
2. Vehicle physical damage lowers positive Handling to a minimum of 1. Speed is unaffected. Keep one `SR5.Vehicle.DamagedVehicle` term, removing it when switching to Speed. On Pilot tests, only driver wounds affect the dice pool. The Handling adjustment is independent of the wound setting.
3. AR assistance adds 1 to the limit and VR adds 2. Auto assumes VR when jumped in or remote in cold/hot sim, and AR for other remote driving. Manual requires an explicit `initiative.perception` value of `ar` or a macro override. Physical initiative alone gives no assistance. Autopilot gets neither assistance nor rig bonuses. Apply the eligible rig limit bonus, then cap Remote limits at Data Processing.
4. Only an unopposed jumped-in Pilot test gets a Control Rig threshold reduction. After terrain, subtract the rating from a positive threshold, minimum 1. Zero stays zero. A native `SR5.ManualOverride` or the macro's final threshold is already final. Recompute from the original input when terrain changes so repeated preparations never compound the reduction.

These rules follow *Shadowrun, Fifth Edition*, pp. 199, 201, 266 and 452. Automatic interface detection is an implementation choice. For example, with Handling 5, a damage penalty of 1, VR assistance and an equipped rating 2 rig, a jumped-in driver gets limit 8 and reduces a terrain-adjusted threshold of 5 to 3.

## Equipment and actor-data resolution

SR5 data has changed across versions and imported worlds may use several field layouts. Accessors therefore search a controlled list of known paths instead of assuming one schema.

Key accessors include:

- `getControlRigRating()` — accepts only matching, equipped Control Rig cyberware;
- `getDataProcessing()` and `getActiveMatrixDevice()` — resolve RCC/deck/device Data Processing;
- `getAutosoftRating()` and `isProgramUsable()` — resolve usable autosofts;
- `getSmartsoftBonusForAttack()` — applies the configured optional Smartsoft interpretation;
- `getAttribute()`, `getSkill()`, and `firstNumber()` — normalize SR5 actor values;
- `toBoolean()` and `toNumber()` — normalize imported field representations.

Localized aliases are data-compatibility lookups, not user-facing localization. Preserve an alias if removing it would stop recognition of existing imported items.

When SR5 changes its schema, update the narrow accessor rather than scattering new paths throughout calculation code.

The [RCC software contract](AUTOSOFT-SHARING-INTEGRATION.md) describes API version 2. Each RCC stores its own autosoft Item IDs. The module deduplicates references by UUID, counts base and additional slots separately and emits a change hook. Virtual Machine capacity on other Matrix devices grants no RCC Noise Reduction.

## Original-target persistence

The module patches `PhysicalDefenseTest.executeMessageAction` and `PhysicalResistTest.executeMessageAction` at runtime in `installSR5MessageActionSequencePatches()`.

The original SR5 methods are saved on their classes and are still called for sequences outside module scope.

For managed vehicle sequences:

1. `markSR5RASequenceData()` stores the authoritative target UUIDs in both test-level and action-level metadata.
2. `getSR5RASequenceTargetUuids()` follows nested `against` and `following` data to recover them.
3. `executeSR5RAOpposedMessageAction()` opens defense for the stored target.
4. `executeSR5RAResistMessageAction()` opens resistance for that same defender.
5. Current token selection and current user targets are never substituted if the original target cannot be resolved.

This invariant prevents a GM's and player's different selections from changing the defender during attack -> defense -> damage resistance.

Biofeedback is the deliberate exception in damage application: the vehicle remains the sequence target, but jumped-in biofeedback is resisted and applied by its controller.

## Full Defense initiative automation

`maybeMoveRiggerFullDefenseInitiative()` applies the `-10` initiative cost after a qualifying Full Defense result, whether the defense succeeds or fails.

Recipient rules:

- Autopilot: vehicle or drone combatant.
- Manual, Remote, or Rigger: controller combatant.

Permission model:

1. The originating client reads the saved selection, vehicle and controller. Explicit deselection takes precedence over a stale initiative modifier.
2. A player with an active GM records a request and emits `applyFullDefenseInitiative` on `module.sr5-rigger-assistant`.
3. The primary GM checks the combat, original target, author and ownership of both vehicle and controller. Ambiguous token identities stop the update.
4. GM rolls and permitted updates without an active GM use the local client.

Both initiative and damage write an `applying` flag before updating the document. An uncertain result stays locked. Only the confirmation is retried. The GM must compare the tracker or monitors with the recorded values before a manual correction.

## Push the Limit and Edge

`configureNativeVehicleControllerEdge()` and `patchNativeVehiclePushTheLimitDialog()` redirect native vehicle Push the Limit behavior to the controller.

Rules enforced by the module:

- available in Manual, Remote, and Rigger modes;
- disabled in Autopilot;
- extra dice use the controller's Edge value;
- Edge consumption updates the controller, not the vehicle;
- a missing controller disables the option.

The module-owned roll path applies the same restriction in `openRollDialog()`, `executeRoll()`, `getAvailableEdge()`, and `consumeEdge()`.

### Native chat Edge actions

SR5 rebuilds a test from the card and can skip the preparation that wrapped the original dialog. During `setup`, the module registers the context hook. When the menu is built, `patchChatEdgeOptions()` wraps the localized **Second Chance** and **Push the Limit** callbacks once. It delegates unmarked cards, personal rolls and unrelated actions to the original callbacks.

For a marked Pilot, Perception, Infiltration, Gunnery, Defense or Full Defense card, `rerollVehicleEdge()` applies these checks.

1. Require a recorded `controllerUuid` and a controlled roll. **Older managed cards without this UUID are refused.** Never substitute the currently selected actor or infer a driver from a replacement vehicle.
2. Check content visibility. A connected author handles their own card. Only the primary active GM may take over for an offline author or a player who made a blind roll. Recheck this authority at resource consumption. A player needs ownership of both vehicle and driver. Restore the test with `populateDocuments()` and match the original vehicle, weapon (when recorded) and driver UUIDs. Require Edge remaining unless the original payment is recorded on the driver.
3. Reject previously spent Edge, a pending request on this client, a stale or missing document, or Second Chance with no failed dice. Leave the native SR5 eligibility checks in place.
4. For a recorded Full Defense with a matching `fullDefenseInitiativeApplied` receipt in the `applied` state, clear `iniMod` and `activeDefense` on the reroll copy. Check both the vehicle and pilot. This prevents SR5 from requiring ten more initiative after the original payment.
5. Call the native reroll method. Only after SR5 accepts the action does the replacement `consumeDocumentRessources()` spend controller Edge. The original attack has already paid ammunition and recoil. SR5 resets `pushTheLimit` before it renders the new card. Store a zero limit and empty limit terms on the accepted Push the Limit copy so the card reflects the uncapped result. Keep the source and Second Chance limits intact.

### Chat Edge recovery

The local pending set and Web Locks, where available, suppress duplicate requests on the client. Each contender also appends a unique key to `chatEdgeClaims` on the source. The first key in a fresh server read wins. This relies on Foundry merging dotted paths and preserving the insertion order of non-numeric keys. A successor can take over after the writer disconnects. A reconnect by the same account requires explicit confirmation that the previous client stopped. Never approve while it could still publish a result.

The source receipt `chatEdgeSpent` starts as `applying`. A short queue on the controller protects its balance across different sources. Only the first slot can debit. A busy or exhausted controller defers the competing request. A single actor update writes the SR5 Edge balance, removes that slot and records `chatEdgeDebits` for the source. It contains no dice or chat content. A resumed request checks the recorded payment and the action instead of inferring payment from the current balance. Linked drivers are read back from the server. Synthetic drivers use their token actor.

The result carries `chatEdgeSource` from creation. A retry checks for an existing card before rolling. After the card exists, the source becomes `applied` with its result ID. The driver proof is cleared after confirmation. Keep both cards until recovery finishes. Never clear older or ambiguous pending receipts automatically. A client lost during an unpaid queue reservation may require resuming that original action first. Foundry does not commit multiple documents as one transaction.

The reroll instance uses the readers and speaker on the stored card. For a GM takeover, preserve the non-blind author's implicit access. Keep a blind player's result hidden. Do not let the chat bar override the recipients or let Dice So Nice reconstruct a larger audience. The initial native roll remains under SR5 control.

## Biofeedback workflow

`maybeCreateJumpedInBiofeedbackPrompt()` watches completed vehicle Physical Damage Resistance messages.

Preconditions include:

- biofeedback setting enabled;
- message is the final resistance result, not the earlier incoming-damage card;
- actor is a vehicle or drone;
- control mode is jumped-in/rigger;
- controller can be resolved;
- final damage is greater than zero.

The workflow is:

1. Calculate biofeedback DV from final vehicle damage.
2. Determine Stun or Physical from cold-sim or hot-sim.
3. Create a native-style prompt card.
4. Open the ApplicationV2/Handlebars resistance dialog.
5. Roll Willpower + Firewall, optionally using controller Edge.
6. Create the result card.
7. Apply remaining damage to the controller when authorized.

Read the serialized final damage first. The fallback supports English and French damage lines. The prompt and result retain the original private recipients and blind flag. Use `SR5Actor.addDamage` when available so SR5 handles overflow and initiative effects. The legacy monitor fallback only updates the tracks.

`openBiofeedbackResistNativeDialog()` is the supported Foundry 14 implementation. `openBiofeedbackResistLegacyDialog()` remains as a compatibility/fallback implementation but must not be treated as proof of compatibility with a future core version.

## Dialog architecture

Module-owned generic dialogs use `renderDialogV2()`, which wraps Foundry's `foundry.applications.api.DialogV2`.

The biofeedback dialog uses ApplicationV2 with `HandlebarsApplicationMixin` and `templates/biofeedback-resist-dialog.hbs` to reproduce native SR5 structure and styling more closely.

Every dialog change must be tested for:

- initial opening;
- closing without submission;
- reopening while the roll is unresolved;
- resizing;
- field editing;
- modifier toggling;
- submission;
- keyboard and button submission where applicable;
- both GM and player ownership contexts.

Do not reintroduce Foundry Dialog V1.

## Chat rendering

`renderSR5NativeStyleCard()` obtains native SR5 rendering where possible. `renderSR5RABiofeedbackFallback()` provides controlled fallback markup using SR5-compatible class names.

Helpers such as `sr5RaDamagePill()`, `renderSR5RADocument()`, and `sr5RaNativeButton()` keep repeated chat markup consistent.

All dynamic names and values inserted into HTML must pass through `escapeHtml()` unless they are trusted markup produced by a dedicated renderer.

Chat mode handling is centralized in:

- `getFoundryRollModeSafe()`;
- `normalizeMessageMode()`;
- `getFoundryMessageModes()`;
- `applyMessageMode()`.

These functions use Foundry 14 message modes and `core.messageMode`.

## Settings reference

| Setting | Purpose |
| --- | --- |
| `hotSimRiggingMode` | Selects the table interpretation for hot-sim bonuses. |
| `countAutosoftsOnlyWhenRunning` | Checks running state for local software when the field exists. RCC autosoft selection is stored separately. |
| `warnMissingRemoteDataProcessing` | Warns when a standalone Remote roll has no detected or supplied Data Processing. |
| `allowAutopilotEvasiveDriving` | Enables the optional second Pilot contribution for autonomous Full Defense. |
| `interceptNativeDroneActions` | Gates the sheet, cast and pre-action hooks, including direct Pilot detection and autonomous Targeting checks. Separate defense, resistance, initiative, Edge and biofeedback hooks remain registered. |
| `chatCalculationDetails` | Adds device and manual adjustment details to standalone cards. The controller, mode, pool and limit remain visible to recipients. |
| `debugLogging` | Enables concise console debugging. |
| `diagnosticTrace` | Records up to 1,000 recent events per client, independently of debug logging. |
| `showInterceptionMetadata` | Hidden. Retained for legacy integrations that mark standalone cards as intercepted. |
| `fallbackToNativeWhenUnsupported` | Hidden. Only the legacy click handler reads it. The current hooks use their own eligibility checks. |
| `showRollDialog` | Shows the standalone roll confirmation unless `skipRollDialog` is true. Native dialogs have their own settings. |
| `smartsoftBonusMode` | Configures the optional autonomous Smartsoft bonus. |
| `jumpedInBiofeedbackPrompt` | Enables jumped-in biofeedback follow-up prompts. |
| `applyWoundModifiers` | Controls wound dice penalties. Vehicle damage to Handling on Pilot tests applies independently. |

The hidden settings remain registered with `config: false` so worlds keep their values. The module no longer installs the legacy click handler.

## Diagnostics

Enable `diagnosticTrace` before reproducing a problem. Run this command on the affected client before reloading. Review actor and chat information before sharing the export.

```js
game.sr5RiggerAssistant.exportDiagnosticTraceFile();
```

Useful stage families include:

- `SR5_PreActorItemRoll:*`;
- `sr5_beforePrepareTestDataWithAction:*`;
- `sr5_afterPrepareTestDataWithAction`;
- `sr5_testPrepareBaseValues:*`;
- `sequence:*`;
- `biofeedbackDialog:*`;
- `fullDefenseInitiative:*`;
- dialog and chat render snapshots.

When adding behavior, trace decisions and identifiers rather than entire live Foundry documents. `safeSnapshot()` and the `snapshot*()` helpers produce bounded, serializable data and avoid circular references.

Keep warning logs for:

- unavailable SR5 APIs or classes;
- unresolved stored target UUIDs;
- failed socket or permission-sensitive effects;
- failed item API calls;
- dialog construction or rendering failures.

Routine successful rolls should not generate noisy console output unless debugging is enabled.

## Safe modification workflow

1. Identify whether the change belongs to interception, prepared-test normalization, calculation, rendering, or automation.
2. Reproduce the current behavior with `diagnosticTrace` enabled.
3. Change the narrowest helper that owns the behavior.
4. Preserve fallback-to-native behavior.
5. Preserve idempotency for hooks that can run repeatedly.
6. Run a syntax check:

   ```powershell
   node --check scripts/sr5-rigger-assistant.js
   ```

7. Validate `module.json` as JSON.
8. Confirm no `new Dialog(...)` or other Dialog V1 construction was introduced.
9. Run the focused manual scenario as GM and player.
10. Run regression tests for ordinary non-rigger SR5 actions.
11. Update this guide, README, and CHANGELOG when public behavior or architecture changes.

## Required regression matrix

For each supported action, test relevant control modes:

- Manual;
- Remote in meatspace, cold-sim, and hot-sim as applicable;
- Rigger/Jumped-In in cold-sim and hot-sim;
- Autopilot.

At minimum, verify:

1. Pilot Vehicle, Perception, Infiltration, Gunnery, Defense, and Full Defense.
2. Mounted-weapon attack through the native SR5 dialog. Select a single unlinked vehicle token and compare its sheet attack, `item.castAction(undefined, actor)`, the SR5 item shortcut and the item card in chat. Check skill, attribute, modifiers, limit and ammunition. Cancel and switch tokens, then confirm autonomous fire without matching Targeting is blocked and personal attacks stay native.
3. Attack -> defense -> damage resistance with target changes between users.
4. Biofeedback resistance and damage application to the controller.
5. Full Defense initiative cost on success and failure, as GM and player.
6. Push the Limit in the original dialog, then chat Second Chance and Push the Limit on separate eligible rolls. Check first load, reload, repeated requests, ownership changes, missing or changed UUIDs, no failed dice and zero Edge. Only eligible rolls may spend Edge. Ammunition and recoil must remain unchanged on a reroll.
7. Equipped and unequipped Control Rig behavior.
8. Missing controller, Data Processing, autosoft, and target fallbacks.
9. Public, GM, blind, and self chat modes.
10. Dialog open, close, reopen, resize, and submit behavior.
11. Ordinary character skills, weapons, defense, and resistance remaining native.
12. Direct Handling and Speed clicks versus the macro, including vehicle damage, AR, VR, terrain, manual thresholds, opposed tests and an unequipped rig.
13. Passive targeting versus ordinary fire, including each signature, a remote cap and duplicate weapon names. Change RCC, Targeting and detected Data Processing before confirmation and check for cancellation before resource use.
14. Compare standalone and native wound terms and Noise with the companion enabled, disabled and absent. Confirm defense receives no automatic Noise penalty.
15. Use one session each for the primary GM, a player who owns the vehicle and pilot, and a second player. Have the owner fire a mounted weapon. Choose Push the Limit from the chat menu. Keep the original limit on the first card and omit it on the new card. Verify that the opposing defense uses all hits. Repeat with Second Chance on a separate shot and check that the limit still applies.
16. On a fresh public shot, try the second player's request, then the owner's request after changing drivers. Both should fail without a charge. Restore the driver and trigger the GM and owner actions together. Expect one result, one Edge spent and no change to recoil or ammunition. Check the primary GM fallback separately with a blind player roll and an offline author.
17. In an isolated test world with strict resource checks enabled, pay for Full Defense from 15 initiative. At 5 initiative, spend Edge on that card. Expect one reroll, no further initiative loss and no change to any other combatant. Repeat with the other Edge action on a fresh defense. Confirm that a pending or mismatched receipt cannot waive the cost.
18. Start the same reroll in two tabs. Expect one result and one debit. Race two distinct shots with one point left on their shared driver. Check the losing card and retry it only after replenishing Edge.
19. Interrupt before reservation, after debit and after card creation. Resume the same action as the primary GM with the player offline. Reconnect the player and try again. Expect one charge and one result in total. For Self and Blind, interrupt the only eligible writer, decline recovery once, then resume with that same account after the first client has stopped.
20. Switch the chat bar to Public after private, blind and self rolls. Compare the readers before and after each type of reroll on all clients. Include SR5 0.36.3 and verify that private dice are never animated for bystanders.

## Compatibility review checklist

When Foundry changes:

- verify DialogV2 and ApplicationV2 APIs;
- verify render hook names and callback arguments;
- verify chat message mode constants and `core.messageMode`;
- verify socket behavior and document update permissions;
- verify chat-card rendering helpers.

When SR5 changes:

- inspect the signatures of the three SR5 preparation hooks;
- inspect `PhysicalDefenseTest` and `PhysicalResistTest` message-action methods;
- compare `ActionRoll`, Test data, pool changes, limits, and damage structures;
- check actor, item, equipped, Matrix device, autosoft, and combatant schemas;
- compare native dialog and chat-card markup;
- confirm native non-rigger tests remain unaffected.

Do not declare a new version verified based only on successful module loading. Complete the relevant GM/player workflow tests.

## Release procedure

Run `node --test tests/*.test.mjs` for the dependency-free suite. Before raising the verified versions, recheck the minimum system and complete the live GM and player matrix on the proposed target.

Build and inspect the two distribution files from the module directory with PowerShell and Node.js.

```powershell
./tools/build-release.ps1 -ExpectedVersion 1.3.0
./tools/build-release.ps1 -ExpectedVersion 1.3.0 -VerifyOnly
```

The two local assets are written to `tmp/release/1.3.0/`. Verification reopens the archive and compares all seven entries and the standalone manifest with their sources. Both commands work offline. Local validation requires no Git tag or GitHub release.

1. Update versions and compatibility in `module.json` and the source header.
2. Update the README, including its versioned documentation links, the changelog and this guide.
3. Complete static and manual validation.
4. Commit the exact source to be released.
5. Build and verify `sr5-rigger-assistant.zip` with `module.json` at the archive root from a clean checkout.
6. When publishing, create and push a matching tag such as `v1.3.0`.
7. Attach both `module.json` and `sr5-rigger-assistant.zip` to the GitHub release.
8. Confirm the manifest's version-specific `download` URL matches the release tag.
9. Download both public assets and validate them independently.
10. Install through the public `releases/latest/download/module.json` URL in a clean Foundry environment.

Never replace the contents of an existing published version silently. Publish a new semantic version so Foundry and users can identify the change.

## Maintenance responsibility

The human maintainer remains responsible for every published behavior, regardless of whether development tools or AI assistance were used. Before accepting a change, the maintainer should be able to:

- identify the hook or workflow being changed;
- explain the pool, limit, target, permission, and damage consequences;
- reproduce the behavior in Foundry;
- recognize the native fallback path;
- review the resulting diff;
- execute the relevant regression tests;
- revert or correct the change if a release causes a regression.

This guide supports that responsibility, but it does not replace source review and hands-on validation.
