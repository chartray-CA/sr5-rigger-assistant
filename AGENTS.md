# AGENTS.md — sr5-rigger-assistant

## Project

This repository contains the Foundry VTT module `sr5-rigger-assistant`.

The module is designed to:

- assist with Shadowrun 5e drone, vehicle, rigger, and mounted-weapon tests;
- integrate with the Foundry SR5 system without modifying that system;
- intercept or supplement selected native SR5 dialogs and tests;
- apply consistent SR5 RAW behavior for each vehicle or drone control mode.

Current release:

- module version: `1.0.0`;
- Foundry VTT target: `14.364`;
- SR5 system target: `0.36.1`;
- previous stable Foundry 13 release: `0.4.47`.

## Primary working rule

Always make targeted, cautious changes.

Before changing code:

1. Inspect the relevant files.
2. Explain the likely cause of the problem.
3. Identify the exact files that need changes.
4. Apply only the smallest appropriate correction.
5. Provide a diff summary.
6. Provide a manual Foundry test plan.

Do not perform a broad architectural refactor unless explicitly requested.

## Important conventions

- Do not modify the SR5 system directly.
- Do not alter personal, non-rigger tests.
- Do not globally intercept every weapon test.
- Limit module behavior to:
  - drones;
  - vehicles;
  - mounted weapons;
  - rigger actions;
  - RCC-related actions;
  - vehicle and drone defense;
  - Matrix resistance or biofeedback related to a rigger or their interface.
- Preserve existing working behavior.
- Verify all usages before changing public names, important files, or functions.
- Do not add external dependencies unless explicitly requested.
- Keep source code, comments, user-facing text, and project documentation in English.
- Localized lookup aliases may be retained when they are required to recognize existing imported world data.

## Validated behavior in 1.0.0

The release candidate promoted to 1.0.0 was tested with Foundry 14.364 and SR5 0.36.1 as both Game Master and player.

Validated areas include:

- DialogV2 opening, closing, reopening, resizing, and submission;
- native SR5 action interception for supported vehicle and drone actions;
- attack, defense, damage-resistance, and biofeedback sequences;
- original-target persistence across multi-user workflows;
- automatic Full Defense initiative costs with GM authority when required;
- controller Edge and Push the Limit behavior;
- equipped Control Rig detection;
- mounted weapons, RCC data, autosofts, and vehicle limits;
- SR5-style chat cards;
- public, GM, blind, and self chat modes;
- preservation of native personal non-rigger tests.

## Compatibility architecture

- The three module-owned dialogs use Foundry `DialogV2`.
- Foundry 14 chat modes and `core.messageMode` are used.
- The SR5 `sr5_afterPrepareTestDataWithAction` hook uses the SR5 0.36.1 signature.
- Sequence context preserves the original target instead of relying on the current user's selected or targeted token.
- Permission-sensitive effects are sent to the active GM through the module socket.

## Release validation

Before publishing a new version:

1. Run a JavaScript syntax check.
2. Validate `module.json` and its compatibility declarations.
3. Confirm no legacy Dialog V1 construction remains.
4. Run the complete GM and player manual test plan in Foundry.
5. Confirm ordinary non-rigger SR5 tests remain native.
6. Package only the files required by the installed module.
