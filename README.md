# SR5 Rigger Assistant v1.0.0

SR5 Rigger Assistant is a Foundry VTT module for Shadowrun 5th Edition vehicle, drone, mounted-weapon, and rigger workflows.

> Take command of the Matrix. Streamlined drone, vehicle, mounted-weapon, and rigger workflows for Shadowrun 5e on Foundry VTT.

## Installation

Install the module from Foundry's Add-on Modules browser once it is accepted into the official package registry, or use this manifest URL:

```text
https://github.com/chartray-CA/sr5-rigger-assistant/releases/latest/download/module.json
```

The module requires the Shadowrun 5e system.

## Compatibility

- Foundry VTT: 14.364
- Shadowrun 5e system: 0.36.1
- Previous stable release for Foundry 13: 0.4.47

Version 1.0.0 was validated with both Game Master and player clients.

## Features

- Integrates with native SR5 tests without modifying the SR5 system.
- Supports Manual, Remote, Rigger/Jumped-In, and Autopilot control modes.
- Handles drone and vehicle Pilot, Perception, Infiltration, Gunnery, Defense, and Full Defense tests.
- Supports mounted-weapon attacks while preserving the native SR5 workflow.
- Preserves the original target through attack, defense, and damage-resistance sequences.
- Applies jumped-in biofeedback to the vehicle controller rather than the vehicle.
- Uses the equipped Control Rig, controller Edge, RCC attributes, autosofts, and vehicle limits where applicable.
- Applies the Full Defense initiative cost automatically and idempotently.
- Produces SR5-styled dialogs and chat cards.

## Foundry 14 migration

Version 1.0.0 includes the compatibility work validated in 0.4.48-rc1:

- Migrated the remaining legacy Dialog V1 windows to DialogV2.
- Uses Foundry 14 chat modes (`public`, `gm`, `blind`, and `self`) and `core.messageMode`.
- Corrected the `sr5_afterPrepareTestDataWithAction` hook signature.
- Added `dialogV2:rendered` diagnostics for dialog rendering tests.

## Important behavior

### Target persistence

The target recorded by the initial attack remains authoritative throughout the sequence. Changing selected or targeted tokens before defense or damage resistance does not replace it.

### Biofeedback

Biofeedback damage is applied to the controller of the vehicle or drone from the original sequence. The resistance pool uses Willpower + Firewall.

### Full Defense

- Autopilot: the initiative cost is applied to the vehicle or drone.
- Manual, Remote, or Rigger control: the initiative cost is applied to the controller.
- The cost applies whether the defense succeeds or fails.
- Player requests are relayed to the active GM when elevated permissions are required.

### Push the Limit

- Available only in Manual, Remote, and Rigger modes.
- Uses and consumes the controller's Edge.
- Disabled in Autopilot because vehicles and drones do not have Edge.

### Control Rig

The Control Rig bonus is applied only when the matching cyberware is equipped. Unrelated cyberware names such as `Right Cyberarm` are not treated as a Control Rig.

## Settings

The module provides world settings for native action interception, diagnostic tracing, chat calculation details, wound modifiers, Smartsoft behavior, remote Data Processing warnings, and hot-sim interpretation.

## Diagnostics

Enable the diagnostic trace setting before reproducing a problem. The trace can be exported from the browser console with:

```js
game.sr5RiggerAssistant.exportDiagnosticTraceFile();
```

Useful diagnostic stages include:

- `SR5_PreActorItemRoll:*`
- `sr5_beforePrepareTestDataWithAction:*`
- `sr5_testPrepareBaseValues:*`
- `sequence:*`
- `biofeedbackDialog:*`
- `fullDefenseInitiative:*`
- `dialogV2:rendered`

## Manual release checks

Before publishing a new release, test the following as both GM and player:

1. Open, close, reopen, resize, and submit every module dialog.
2. Run each supported action in every control mode.
3. Complete attack, defense, damage resistance, and biofeedback sequences.
4. Change token selection and targets during a sequence and verify target persistence.
5. Verify Full Defense initiative costs and Push the Limit Edge consumption.
6. Verify public, GM, blind, and self chat modes.
7. Run ordinary non-rigger SR5 tests and confirm that they remain native.

## Release history

### 1.0.0

- First release verified for Foundry 14.364 and SR5 0.36.1.
- Promotes the fully tested 0.4.48-rc1 compatibility build.
- Standardizes source comments, user-facing text, and project documentation in English.

### 0.4.47

- Final stable release for Foundry 13.
- Completed target persistence, biofeedback, Control Rig, controller Edge, Full Defense initiative, socket authority, dialog rendering, and SR5-style chat-card work.

## Scope

The module intentionally affects only drones, vehicles, mounted weapons, RCC/rigger actions, vehicle defense, and rigger-related Matrix or biofeedback workflows. Personal non-rigger tests remain under native SR5 control.

## License

SR5 Rigger Assistant is released under the MIT License. See [LICENSE](LICENSE).
