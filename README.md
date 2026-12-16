# Assayer

A Foundry VTT module for D&D 5e that checks your NPCs against their printed statblocks and fixes what it safely can. It checks each spell (automated by Cauldron of Plentiful Resources (CPR), matching the dnd5e SRD, or from a compendium you trust), the spell save DC, the spell attack bonus and the caster level, and adds the spells a statblock lists with their daily limits and slots. Monster check also fits each monster's features with CPR's generic monster features and named premades.

Audit only reads. Fix All is the only thing that changes actors, it shows every change first, and Revert last run undoes it. What changed in each version is in `CHANGELOG.md`; every detail is in `docs/reference.md`.

## Requirements

- Foundry VTT v13 and the dnd5e system 5.1 or later.
- Recommended, not required: CPR (module id `chris-premades`). Without it the spell audit still checks against the SRD, checks DCs, attack bonuses and caster levels, adds listed spells and fixes limits and slots. Monster check's feature side needs CPR.

## Install

1. Unzip `the-assayer-v<version>.zip`. It holds one folder, `the-assayer`.
2. Put that folder in `Data/modules/` (on a hosted server, upload it through your host's file manager). Upgrading: delete the old `the-assayer` folder first. Fix All snapshots live in your world's folder, so an upgrade keeps them, and a run made by an earlier version can still be reverted.
3. In your world, open Manage Modules, enable Assayer, and save. A new install needs the world launched again; an upgrade's install note says whether a reload is enough.

## First use

1. As GM, press the hammer in the token controls. It opens **Monster check**, every NPC in the world (or only the scene in view).
2. Press **Spell audit** at the foot of Monster check to open the spell console, then **Audit**. It only reads. (Without CPR the hammer opens the spell console straight away.)
3. Read **What needs you**, then press **Fix All** if you want the repairs: it lists every change first, and **Revert last run** puts them back.

## What each button does

Everything here is for the GM only; players see none of it.

**Monster check** (the hammer in the token controls)
- The picker at the top: **Every NPC in the world** or **NPCs on this scene**. It remembers which.
- A row: the monster's spells from the last audit and a bar of its features. Open it to tick features; **Open sheet** and **Monster check** open its sheet or its card.
- **Fit** (on a row) and **Fit all ticked**: fit the ticked features. Fit all asks first.
- **Take back last run**: asks, then removes what the last fit wrote. Anything you changed yourself stays.
- **Rehearse**: about a minute of checks with invisible throwaway creatures, removed afterwards, to prove CPR carries out what Monster check fits on this server. Needs a scene open and no fight running.
- **Read again**: reads every monster afresh.
- **Spell audit**: opens the spell console.

**Monster check card** (an NPC sheet's header menu, **Monster check**)
- Spells and DC on top, features below. **Fix** writes the spell repairs and the ticked features for this one monster. **Take back** asks first, then puts this monster back as it was before its last Fix here.

**Spell console**
- **Audit**: reads every NPC and reports Flagged, Fixable and Compliant, with **What needs you** grouped by reason.
- **See what changes**: the full list of what Fix All will write, actor by actor.
- **Fix All**: asks with a count, saves a snapshot to the world's folder, then repairs. It refuses while another GM's run is going.
- **Revert last run**: asks, then puts back everything the last run wrote from its snapshot. Anything you changed by hand since is left alone and named.

**NPC sheet header menu**
- **Keep this save DC**: this NPC's DC is never checked, written or reverted.

**Actors sidebar**: a stripe on each NPC from the last audit: red for flagged, hatched amber for fixable.

## Settings

- **Trusted spell sources** (GM): the compendiums whose spells count as compliant as they are.
- **Fit new monsters as they arrive** (GM, off by default): fit a new or imported NPC's ready features straight away.
- **Motion** (each person): Full or Off for the console's small ink and stamp moments. Your device's reduce-motion setting turns it off too.
- **Download a copy on each Fix All** (each person, off by default): your browser also downloads the snapshot the server keeps.

## Short reference

- **Verdicts.** Each spell is one of: CPR current, SRD match and Trusted source (nothing to do); CPR stale and automation available (CPR updates or applies it); SRD drifted (its mechanics come back from the SRD); no trusted source and unclassified (flagged for you, never rewritten).
- **Safety.** Fix All saves a snapshot first and refuses if it cannot. An item you edit after the snapshot is skipped, not overwritten. Revert undoes only what the run wrote. Ten runs are kept revertible.
- **Data kept from players (0.13.0).** Foundry sends every world setting to every player's browser. So the last audit (every audited NPC's name and what Fix All would change), the run records, the trusted sources and Monster check's last run now live in a GM vault instead: files with random names in `worlds/<world>/kit-vault/`, which only a GM's screen reads or writes. The first time a GM loads the world after the update, Assayer moves them there and empties the old settings. Players' browsers still get one small setting with times and the live run's id, never a name.
- **Its limit.** The vault hides the files' names; it does not lock them. A Trusted player (who may browse files by default) could find them, and anyone who has a file's address could open it. Fix All's snapshot files sit in `worlds/<world>/the-assayer/` with the same limit. If a GM may not upload or browse files, Assayer keeps the old way and says so once.
- **Hosted game, first time.** Audit, read the notices, tick Download a copy, run Fix All, then check the audit after it shows no fixable actors. If anything looks wrong, Revert last run.
- **More.** What each reason means, how spell lists are read, the printed-DC table and every known limit are in `docs/reference.md`.

## Beta, help and license

Runs on Foundry 13 and 14, dnd5e 5 and 6.

Install: in Foundry's Add-on Modules tab press **Install Module** and paste the manifest link from the latest release.

This is a public beta: back up your world before you install it. Assayer was built with a lot of help from an AI assistant, code and words both. Report a problem on the repository's Issues page with your Foundry and dnd5e versions and any red lines from the console (F12).

Code under the MIT license (see LICENSE). Assayer is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
