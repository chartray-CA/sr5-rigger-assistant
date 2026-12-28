# RCC Software and Noise Manager Integration

## Decision

SR5 Rigger Assistant 1.2.0 and SR5 Noise Manager 0.7.0 implemented the integration agreed on 2026-08-25. Rigger Assistant 1.3.0 retains API version 2 and extends Virtual Machine capacity to other Matrix devices.

SR5 Rigger Assistant owns RCC software discovery, activation, slot accounting, and persistence. SR5 Noise Manager consumes the calculated state through an optional public API and hook. Neither manifest requires the other module.

Existing SR5 Items remain authoritative. The modules do not register a custom Item subtype, copy software Items, convert autosofts into Programs, or modify the Shadowrun 5e system.

## Matrix interface

The actor sheet retains the single native `Programs` section.

When the active Matrix device is an RCC, Rigger Assistant:

- preserves native SR5 cyberprogram and agent rows;
- adds references to recognized original autosoft Items;
- deduplicates displayed software by UUID;
- groups all rows into flat `Active` and `Available` groups;
- identifies each row as `Cyberprogram`, `Autosoft`, or `Agent`;
- displays Rating, source, and applicable model or weapon metadata;
- opens the original Item sheet from an injected autosoft row;
- uses the native SR5 circle and checked-circle visual language.

When the active Matrix device is not an RCC, Rigger Assistant groups the original cyberprogram and agent rows into `Active` and `Available`, preserves native activation, and applies Virtual Machine to the device's native `system.programs` capacity. Autosofts and RCC Noise Reduction remain RCC-only.

## Activation semantics

- A cyberprogram uses the native SR5 `system.technology.equipped` state.
- An autosoft is active when its original Item ID is present in the active RCC's `sharedAutosoftIds` flag.
- An agent is active only when it is equipped and passes the supported RCC validation.
- Changing the active RCC restores that RCC's own autosoft selection.
- Activating an autosoft does not rewrite its native Equipped field.

The shared selection remains stored on the RCC Item:

```js
rcc.getFlag("sr5-rigger-assistant", "sharedAutosoftIds")
```

The value is a normalized array of owned autosoft Item IDs. Derived counts are never persisted.

## Slot accounting

The accepted implementation decision counts every active software slot:

- active cyberprograms;
- autosofts run and shared by the active RCC;
- active agents that pass RCC validation.

The current conservative agent validation requires a positive Agent Rating no greater than the active RCC Device Rating. An equipped agent that fails this check remains visible in `Available`, displays the reason, and consumes no slot.

`Virtual Machine` is recognized by its canonical English program name:

- one active copy provides two additional software slots if the device has at least one native slot;
- the Virtual Machine program itself always consumes a base slot;
- its bonus does not stack;
- eligible active software uses additional slots before base slots;
- unused additional slots never become Noise Reduction.

With zero native slots the requested selection remains visible, capacity stays zero and the state reports an overload. One native slot permits Virtual Machine plus two other programs. The shared software budget is the project's RCC allocation convention. The extra unresisted Matrix damage is handled at the table (SR5, pp. 245 and 269).

For a drone to consume shared software, its network master must be the active RCC and the drone must have no local program running. Local autosofts are capped by Pilot and the local software capacity is half Device Rating rounded up. Shared software can exceed those limits (SR5, pp. 267 and 269–270, Rigger 5.0, p. 127). Swarm is adjudicated separately. Selection changes are serialized per RCC within one client. Edits from multiple clients still require coordination.

Derived values:

```text
activeSoftwareCount = active cyberprograms + shared autosofts + valid active agents
baseSlotsOccupied = activeSoftwareCount - additionalSlotsUsed
maximumRccNoiseReduction = max(0, Device Rating - baseSlotsOccupied)
```

Capacity validation uses `Device Rating + additional slot capacity`.

For a non-RCC Matrix device, capacity validation instead uses `system.programs + additional slot capacity`. The extra slots affect only program capacity; `maxNoiseReduction` remains zero because RCC Noise Reduction is unavailable.

This is an explicit implementation decision. RAW terminology still uses `Sharing` specifically for autosofts; the API therefore preserves a separate `sharing` count while exposing complete slot accounting.

## Public API version 2

```js
game.sr5RiggerAssistant.getRccSharingState(actor)
```

Representative result:

```js
{
  apiVersion: 2,
  actorId: "actor-id",
  rccId: "active-rcc-item-id",
  deviceRating: 6,
  configuredAutosoftIds: ["autosoft-item-id"],
  sharedAutosoftIds: ["autosoft-item-id"],
  sharing: 1,
  activeSoftwareCount: 4,
  baseSlotsOccupied: 2,
  additionalSlots: {
    capacity: 2,
    used: 2,
    sourceId: "virtual-machine-item-id",
    sourceName: "Virtual Machine"
  },
  programCapacity: 8,
  maxNoiseReduction: 4,
  activeSoftware: [],
  availableSoftware: [],
  sharedAutosofts: [],
  overCapacity: false
}
```

Software entries include the original Item ID and UUID, type, Rating, source, target metadata, validity, activation state, and validation reason.

The API returns a safe empty state when no RCC is active.

After an autosoft activation change, Rigger Assistant emits:

```js
Hooks.callAll("sr5RiggerAssistantRccSharingChanged", {
  actor,
  rcc,
  state: game.sr5RiggerAssistant.getRccSharingState(actor)
});
```

## Noise Manager consumption

Noise Manager uses this priority:

1. Matching Rigger Assistant API version 2 state: use `baseSlotsOccupied` and `maxNoiseReduction` directly.
2. Matching API version 1 state: retain the legacy Sharing-based compatibility behavior.
3. Missing, inactive, incompatible, or wrong-RCC state: use the manual occupied-base-slot and Noise Reduction fallback.

Noise Manager does not infer active RCC software, write Rigger Assistant flags, or recalculate additional-slot allocation.

The persisted Noise Manager field key `rccSharing` is retained for profile compatibility, but version 0.7.0 labels it `Base software slots occupied`.

## Required live tests

The complete matrix below passed under SR5 0.37.1 in Foundry on 2026-08-27. Retain it as the regression checklist for future releases.

- Confirm a cyberdeck or other program-capable non-RCC device groups native software into Active and Available.
- Confirm Virtual Machine adds two slots to its native Programs capacity without producing RCC Noise Reduction.
- Confirm one RCC produces flat Active and Available groups.
- Confirm cyberprograms retain native equip behavior.
- Confirm autosoft circles update only the active RCC flag.
- Confirm every autosoft row opens its original Item and repeated references are deduplicated by UUID.
- Confirm autosoft names expand native-style metadata and original descriptions while their image opens the original Item.
- Confirm row metadata for type, Rating, source, model, and weapon.
- Switch between two RCCs and confirm each restores its own autosofts.
- Confirm an Agent Rating no greater than Device Rating counts and an invalid agent does not.
- Confirm Virtual Machine supplies two separate additional slots, occupies one base slot, and never raises Noise Reduction above Device Rating.
- Confirm over-capacity state is visible and a new autosoft cannot be activated beyond capacity.
- Confirm Noise Manager immediately receives occupied base slots and calculated RCC Noise Reduction.
- Test as both GM and actor owner, with both modules together and each module alone.

## Release boundary

The integrated GM and player tests on 2026-08-27 covered API version 2 and Virtual Machine on non-RCC devices under SR5 0.37.1. The 1.3.0 checks covered RCC state and software selection under SR5 0.38.1, plus persistence across upgrades under SR5 0.36.3. Upgrading from 1.0.0 does not automatically share software.
