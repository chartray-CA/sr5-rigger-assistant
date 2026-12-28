# Changelog

All notable changes to SR5 Rigger Assistant are documented here.

## 1.3.0

Verified on Foundry VTT 14.371 and Shadowrun 5e 0.38.1. The minimum requirements remain Foundry 14 and SR5 0.36.3. Direct upgrades from 1.0.0 and 1.2.0 preserved all 14 world settings on Foundry 14.364 with SR5 0.36.3.

### Vehicle tests and macros

- Preserved direct Speed and Handling selections. Added `pilotLimitType` and `pilotAssist` to the standalone macro. AR adds 1 to the limit and VR adds 2. Vehicle damage lowers Handling to a minimum of 1.
- Reduced positive, unopposed jumped-in Pilot thresholds by the Control Rig rating after terrain, minimum 1. Preserved zero thresholds and manual overrides.
- Added passive targeting to standalone Gunnery with `gunneryLimitType: 'sensor'` and `signatureModifier`. Controlled fire uses Logic and Sensor. Autonomous fire still requires matching Targeting.
- Updated controlled vehicle Evasive Driving to use Intuition twice (*Shadowrun, Fifth Edition*, p. 205). Personal Full Defense and the autonomous Pilot option are unchanged.
- Unified hot-sim handling across the macro and native defense. Updated SR5 modifiers, remote caps, equipped Control Rig, off-road limits, wound tolerance and Pilot defaulting.
- Applied standalone wound and optional Noise Manager penalties once. Clarified the limits of sheet interception and hid `showInterceptionMetadata` and `fallbackToNativeWhenUnsupported` while retaining stored values.

### Attacks, chat and resources

- Count each vehicle defense once for the multiple-defense penalty, including when rerolled with Second Chance or Push the Limit.
- Bind biofeedback buttons and display existing damage and initiative receipts on the first chat render after a reload.
- Use the vehicle's prepared Body attribute for physical resistance even when its modification slots are listed first.
- Resolved mounted ranged attacks from the source item on the rolling actor, including direct casts, item macros and chat actions. Removed the five-second mounted weapon click cache.
- Rechecked weapon identity, autonomous Targeting and detected remote Data Processing before resource use. Preserved intentional overrides and distinguished duplicate weapon names in the selector.
- Registered the Edge context menu hook at `setup` so the first chat menu can route Second Chance and Push the Limit to the original controller. A reroll leaves ammunition and recoil unchanged.
- Refused managed chat Edge actions for Autopilot, older cards missing `controllerUuid`, changed documents, insufficient permissions, exhausted Edge or repeated requests.
- Reserved a visible reroll for the connected author. The primary GM can take over a blind player roll or a disconnected author's visible card.
- Coordinated competing chat Edge requests across tabs and across different cards using the same controller. Recorded the debit and its receipt together so an interrupted reroll can resume without spending again.
- Preserved the original chat audience on vehicle rerolls, including SR5 0.36.3 and GM takeovers. Skipped the separate Dice So Nice animation for private rerolls.
- Allowed Edge after a confirmed Full Defense payment even when the pilot has fewer than ten initiative left.
- Removed the obsolete limit from Push the Limit result cards and retained the original limit on Second Chance.
- Preserved the original defender and controller, protected initiative and damage retries, and retained private biofeedback recipients.
- Limited Running Silent updates to the active device and reduced diagnostics overhead.

### Matrix software

- Checked local and shared autosofts, weapon-specific Targeting and Virtual Machine's native slot requirement.
- Extended Active and Available program grouping to actors whose active Matrix device is not an RCC.
- Applied Virtual Machine's two additional program slots to the native Programs capacity of cyberdecks and other non-RCC Matrix devices.
- Kept non-RCC program capacity separate from RCC Noise Reduction; Virtual Machine never grants Noise Reduction outside the RCC calculation.
- Kept software icons and names on the same compact row by moving metadata into the expandable details area.
- Added native-style expandable autosoft rows with original descriptions while preserving the original Item reference.

## 1.2.0 — 2026-08-25

- Replaced the separate Shared Autosofts panel with one native-style Programs list.
- Added flat Active and Available groups containing cyberprograms, original autosoft references, and agents.
- Added software type, Rating, source, model, and weapon metadata without copying or converting Items.
- Deduplicated software references by UUID and retained each RCC's Item-ID-based autosoft selection.
- Counted active cyberprograms, shared autosofts, and valid agents in the RCC software total.
- Added separate base-slot and additional-slot accounting, including non-stacking Virtual Machine capacity.
- Calculated maximum RCC Noise Reduction from occupied base slots and exposed the complete state through API version 2.
- Preserved the native SR5 Programs interface unchanged when the active Matrix device is not an RCC.

## 1.1.0 — 2026-08-24

- Added a `Shared Autosofts` panel to the Matrix Programs area for characters and vehicles using an active RCC.
- Added separate Equipped and Shared controls without changing SR5 Item types or ordinary program capacity.
- Stored shared-autosoft selections by Item ID on each RCC, allowing different configurations for different RCCs.
- Added Sharing, inactive, Device Rating, and maximum Noise Reduction summaries with capacity validation.
- Exposed the optional versioned `getRccSharingState(actor)` API and `sr5RiggerAssistantRccSharingChanged` hook.
- Allowed existing vehicle and drone workflows to resolve applicable autosofts shared by a linked controller's RCC.
- Added dependency-free tests for normalization, recognition, duplicate names, unusable selections, and capacity state.
- Updated the compatibility target to Foundry 14.365 and SR5 0.36.3 after a source-level integration audit.

## 1.0.0 — 2026-07-06

- First public release verified for Foundry VTT 14.364 and Shadowrun 5e 0.36.1.
- Migrated module-owned dialogs to Foundry DialogV2.
- Added vehicle and drone action handling for all supported control modes.
- Preserved original targets across attack, defense, and damage workflows.
- Added jumped-in biofeedback resistance and controller damage handling.
- Added automatic Full Defense initiative costs with player-to-GM delegation.
- Added controller Edge and equipped Control Rig handling.
- Added SR5-styled dialogs and chat cards.
