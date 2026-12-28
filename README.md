# SR5 Rigger Assistant v1.3.0

SR5 Rigger Assistant is a Foundry VTT module for Shadowrun 5th Edition vehicle, drone, mounted-weapon, and rigger workflows.

## Installation

In Foundry's Add-on Modules browser, use the manifest URL for the latest published build.

```text
https://github.com/chartray-CA/sr5-rigger-assistant/releases/latest/download/module.json
```

The module requires the Shadowrun 5e system. For a manual installation, stop Foundry and extract `sr5-rigger-assistant.zip` into `Data/modules/sr5-rigger-assistant`. Check that `module.json` is directly inside that folder. Restart Foundry and enable **SR5 Rigger Assistant** in the world's module settings.

Back up your world before upgrading. Direct upgrades from 1.0.0 and 1.2.0 preserve the existing world settings. Older managed chat cards without a controller ID may need a GM to resolve Edge manually.

## Compatibility

| Platform | Minimum | Verified |
| --- | --- | --- |
| Foundry VTT | 14 | 14.371 |
| Shadowrun 5e | 0.36.3 | 0.38.1 |

Multiplayer tests on Foundry 14.371 with SR5 0.38.1 covered mounted fire, Edge, initiative, damage, biofeedback and RCC changes during a roll. Upgrade tests ran on Foundry 14.364 with SR5 0.36.3. On both setups, the observer saw the public dice rolls. Private results and their dice animations stayed hidden from that player. Dice So Nice is optional.

For Foundry 13, use the earlier 0.4.47 release.

## Features

- Integrates with native SR5 tests without modifying the SR5 system.
- Supports Manual, Remote, Rigger/Jumped-In, and Autopilot control modes.
- Handles drone and vehicle Pilot, Perception, Infiltration, Gunnery, Defense, and Full Defense tests.
- Supports mounted-weapon attacks while preserving the native SR5 workflow.
- Preserves the original target through attack, defense, and damage-resistance sequences.
- Prompts the jumped-in controller to resist biofeedback and lets an authorized user apply the remaining damage.
- Uses the equipped Control Rig, controller Edge, RCC attributes, autosofts, and vehicle limits where applicable.
- Extends the existing Matrix `Programs` list for the active Matrix device while preserving native cyberprogram and agent activation.
- Groups cyberprograms and agents into compact `Active` and `Available` groups, adding original autosoft references only for an active RCC.
- Applies Virtual Machine's two additional slots to RCC and non-RCC program capacities while keeping RCC Noise Reduction separate.
- Keeps icons and names on one compact row and provides native-style expandable details for autosofts.
- Identifies every software row by type, Rating, source, and applicable model or weapon without copying Items.
- Preserves a separate autosoft activation selection on every RCC and exposes complete base-slot, additional-slot, and Noise Reduction state through an optional public API.
- Applies the Full Defense initiative cost automatically and idempotently.
- Produces SR5-styled dialogs and chat cards.

## Using the assistant

Use the vehicle sheet for a native attack with ammunition, recoil and follow-up buttons. For a standalone test, select the vehicle token and run this script macro.

```js
game.sr5RiggerAssistant.openDialog();
```

### Pilot Vehicle

Choose **Vehicle test limit** to follow the vehicle environment or select **Handling** or **Speed**. A direct click on the sheet's Handling or Speed uses the clicked value. Vehicle damage reduces Handling to a minimum of 1. Driver wounds can reduce the dice pool.

**Driving assistance** adds to the limit. Auto uses +1 for remote AR, +2 for remote VR or jumped-in control, and zero for Autopilot. In Manual, Auto requires an explicit AR indication. Choose **AR** if you are using an overlay that the sheet cannot detect. The other choices are **None** and **VR**. Remote control caps the adjusted limit at Data Processing.

For an unopposed jumped-in Pilot test, enter the threshold **including terrain**. The assistant subtracts the Control Rig rating once, with a minimum of 1. A threshold of zero means no threshold. For example, a threshold of 5 with a rating 2 rig becomes 3. Use **Threshold final** for a ruling that already includes the reduction. See *Shadowrun, Fifth Edition*, pp. 199, 201 and 452.

### Passive sensor targeting

For **Drone Gunnery**, choose **Passive sensor targeting** under **Gunnery limit**. This standalone option uses Gunnery + Logic [Sensor] for a driver, or Pilot + matching Targeting [Sensor] for an autonomous drone. Choose the target signature yourself (*Shadowrun, Fifth Edition*, p. 184).

| Target | Dice modifier |
| --- | ---: |
| Standard | 0 |
| Large or oversized vehicle | +3 |
| Electric vehicle, metahuman, critter or drone | −3 |
| Microdrone | −6 |

Ordinary mounted fire uses weapon Accuracy and ignores this selector. The table uses Agility for Manual and remote AR fire, and Logic for remote VR and jumped-in fire. Resolve active sensor locks separately.

## Important behavior

### Target persistence

The target recorded by the initial attack remains authoritative throughout the sequence. Changing selected or targeted tokens before defense or damage resistance does not replace it.

### Biofeedback

Biofeedback damage is applied to the controller of the vehicle or drone from the original sequence. The resistance pool uses Willpower + Firewall.

### Full Defense

- When a driver defends the vehicle, **Full Defense** means **Evasive Driving**. Use Reaction + Intuition + Intuition before applicable modifiers (SR5, p. 205). It costs a Free Action and 10 Initiative. Do not select it against ramming. The module cannot reliably identify a ram from the native attack data.
- Personal Full Defense still uses the normal SR5 rules. Autonomous drones retain the optional second Pilot bonus.
- Autopilot: the initiative cost is applied to the vehicle or drone.
- Manual, Remote, or Rigger control: the initiative cost is applied to the controller.
- The cost applies whether the defense succeeds or fails.
- Player requests are relayed to the active GM when elevated permissions are required.

Automatic payment requires a qualifying native Physical Defense result in combat. For a standalone macro roll, track the cost manually. An unresolved payment or damage receipt stays locked. Check the combat tracker or the character's monitors before correcting it.

### Autosofts and Virtual Machine

Select the mounted weapon for autonomous fire. Targeting must match its model. A local program prevents sharing, and a linked driver alone does not establish an RCC network. For renamed imports, verify the weapon and model assignments. A positive manual override is a table decision.

Virtual Machine occupies one native slot and supplies two additional slots. A device with one slot can run Virtual Machine and two other programs. A device with zero slots cannot start it. Unused extra slots never increase Noise Reduction. Track the additional unresisted box of Matrix damage manually when the persona takes Matrix damage (SR5, pp. 245 and 269).

### Edge from the dialog and chat

Manual, Remote and Rigger tests use the controller's Edge. Autopilot has no Edge. On supported native vehicle cards, use the chat context menu for **Second Chance** or **Push the Limit**. A successful Edge action spends one point from the original controller. A reroll does not consume more ammunition or add recoil.

For a visible card, the original roller spends Edge while connected. A player must own both the vehicle and the controller. The primary active GM can take over a visible card when the roller is offline or when a player made a blind roll. Rerolls keep the source card's readers, including private recipients. Private rerolls skip the separate Dice So Nice animation to avoid broadcasting dice to other users.

If a connection drops, check the chat for a result. Close the interrupted client before retrying the **same action on the original card**. When prompted, confirm only if that client has stopped. The original controller must still be linked. A recorded payment can be resumed even at zero Edge. If two different cards need the same controller at once, let the first roll finish before retrying the other. Older managed cards without a controller ID or with an ambiguous payment require manual GM review.

On SR5 0.36.3, check the chat bar before the first private roll. Its mode can override a selection in the SR5 dialog. The assistant preserves the audience that actually received the original card.

After Full Defense has charged the correct pilot, the reroll requires no additional initiative. **Push the Limit** removes the limit from the result card. **Second Chance** keeps the original limit. Both preserve the original card.

### Control Rig

The Control Rig bonus is applied only when the matching cyberware is equipped. Unrelated cyberware names such as `Right Cyberarm` are not treated as a Control Rig.

## Settings

- **Intercept native SR5 drone actions** controls the preparation of supported actions and mounted attacks, including autonomous Targeting checks. Separate defense, resistance, initiative and biofeedback hooks remain installed when it is off.
- **Apply SR5-RA wound modifiers** controls dice penalties. Combining driver and vehicle penalties on non-Pilot rolls is a house rule. Handling damage on Pilot tests applies independently.
- **Show roll dialog before rolling**, **Warn when Remote Data Processing is missing** and **Add calculation details to chat cards** apply to the assistant's standalone rolls. Use Foundry's message mode to control who receives a roll.
- An active **SR5 Noise Manager** can supply Noise for remote and jumped-in Pilot, Perception, Infiltration and Gunnery rolls. Defenses are excluded. The companion is optional.

Two obsolete click settings are hidden. Their stored values remain available for legacy integrations. See the [settings reference](https://github.com/chartray-CA/sr5-rigger-assistant/blob/v1.3.0/TECHNICAL.md#settings-reference) for exact keys and table options.

## Diagnostics

Enable the diagnostic trace setting before reproducing a problem. Each client keeps its own last 1,000 events. Run this command in the affected browser's console and review the exported actor and chat data before sharing.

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

## Technical documentation

The [technical guide](https://github.com/chartray-CA/sr5-rigger-assistant/blob/v1.3.0/TECHNICAL.md) covers the architecture, SR5 and Foundry integration points, rules implementation, diagnostics, regression tests and release procedure.

The [RCC integration guide](https://github.com/chartray-CA/sr5-rigger-assistant/blob/v1.3.0/AUTOSOFT-SHARING-INTEGRATION.md) documents autosoft sharing and optional SR5 Noise Manager integration. Neither module requires the other in its manifest.

The API version 2 read interface is available after Foundry is ready:

```js
game.sr5RiggerAssistant.getRccSharingState(actor);
```

## Manual release checks

Before publishing a new release, test the following as both GM and player:

1. Open, close, reopen, resize, and submit every module dialog.
2. Run each supported action in every control mode.
3. Complete attack, defense, damage resistance, and biofeedback sequences.
4. Change token selection and targets during a sequence and verify target persistence.
5. Verify Full Defense initiative costs and controller Edge in the dialog and chat. Repeat a reroll request and try an older card with no controller ID.
6. Verify public, GM, blind, and self chat modes.
7. Run ordinary non-rigger SR5 tests and confirm that they remain native.
8. Switch between two RCCs and confirm that each restores its own active autosofts.
9. Activate and deactivate cyberprograms, autosofts, and a valid agent from Matrix Programs as both GM and actor owner.
10. Confirm that Active and Available remain flat and responsive and that every row opens the original Item.
11. Enable Virtual Machine on an RCC and confirm that its two additional slots are shown separately and never increase maximum RCC Noise Reduction.
12. Enable Virtual Machine on a cyberdeck or other non-RCC Matrix device and confirm that the native program capacity increases by two without producing Noise Reduction.
13. Expand cyberprogram and autosoft rows; confirm that icon and name remain on one line and that autosoft metadata and description are visible.
14. With SR5 Noise Manager enabled, confirm that occupied base slots and effective Noise update immediately.
15. Compare Handling and Speed on a damaged vehicle, toggle driving assistance and check terrain-adjusted thresholds with and without a Control Rig.
16. Compare Accuracy with passive Sensor targeting, including each signature modifier and the remote Data Processing cap.

## Release history

### 1.3.0

- Handles SR5 0.38.1 modifier types, weapon shortcuts, original targets, private biofeedback results and controller resources.
- Uses Intuition for Evasive Driving with a driver. Personal Full Defense still uses Willpower.
- Preserves the original audience for Edge rerolls even after changing the chat bar to Public. Private rerolls skip the separate Dice So Nice animation.
- Routes eligible chat Edge actions to the recorded driver and refuses ambiguous older cards.
- Rechecks the selected weapon and Targeting for autonomous fire and the remote Data Processing cap at submission. Reopen the test if the relevant values change. For identically named weapons use the item sheet or the module selector. The SR5 name-based shortcut resolves the first match before the module runs.
- Includes applicable wounds and optional Noise Manager penalties in standalone rolls. Noise Manager remains a separate installation.
- Adds assisted pilot limits, threshold reduction for eligible jumped-in tests and a target signature modifier for passive sensor targeting. See the technical guide for the scope of each rule.

### 1.2.0

- Unifies all RCC software in the native Programs list, adds API version 2 slot accounting, and delegates the calculated RCC Noise Reduction to Noise Manager.

### 1.1.0

- Adds per-RCC Shared Autosofts controls, API version 1, optional Noise Manager integration, and SR5 0.36.3 compatibility targeting.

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
