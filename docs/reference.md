# Assayer: full reference

The long version of every part of Assayer. The README in the module folder covers install, first use, the buttons and the settings.

## Using it

The spell console opens from **Spell audit** (the toolbox) in Monster check, or straight from the hammer in the token controls when CPR is off. Only a Gamemaster sees the hammer.

Press **Audit**. A progress bar runs while it reads every NPC. Each audit replaces the one before it.

The report starts with three counts of actors:

- **Flagged**: at least one problem needs you. Fix All will not settle it, though it still applies any repairs that actor also has.
- **Fixable**: the audit found problems that Fix All can repair: a spell to rewrite, a listed spell to add, a daily limit, the spell slots or the caster level to correct, or a save DC or spell attack bonus.
- **Compliant**: every spell, save DC, attack bonus and caster level checks out.

Beside them is the total number of spells, split into the eight verdicts described below.

The strip under the counts compares **Now** with **After Fix All, if every repair lands**. In the second bar every fixable actor has become compliant and every flagged actor is still flagged. It is a projection. Right after Fix All has run, the strip compares **Before run** with **After run** instead. A finished run also gets a Last run panel: spells rewritten through CPR, spells repaired from the SRD, save DCs or attack bonuses corrected, repairs skipped, and the path of the snapshot. When the run also added listed spells or corrected daily limits, spell slots or caster levels, a line under those figures says how many.

**What needs you** lists the flagged actors grouped by reason, and within a reason by spell, so one decision covers every actor that shares a problem. Click a name to open its sheet. Actors with the same name collapse into one entry with a count, and an icon marks compendium actors and unlinked tokens. A line reading "Nothing this audit for" names the reasons that did not occur. Below the groups, collapsed lists give the fixable actors, any informational notes, and the compliant actors.

The Actors sidebar shows the last audit as a stripe on the left edge of each world actor's row: solid red for flagged, hatched amber for fixable, nothing for compliant. Only a Gamemaster sees it. It reflects the last audit, so audit again after you edit an actor.

## Monster check

Assayer's toolbar button (the hammer in the token controls, GM only) opens **Monster check**: every NPC in the world, or only those on the scene in view (it remembers which). Each row shows the monster's **Spells** from the last spell audit and a bar of its **features**: fitted, ready, wanting a check, or wanting hand setup. Open a row to tick features, **Fit** that monster, open its **Monster check** card or its sheet. The foot has **Spell audit** (the console: Audit, Fix All, Revert), **Rehearse** (proves each kind of fitted feature in a real roll on throwaway creatures, then removes them), **Take back last run** and **Fit all ticked**. Features are fitted with Cauldron of Plentiful Resources' generic monster features and named premades; without CPR the button opens the spell audit.

**One monster.** On a GM's NPC sheet, the header menu has **Monster check**. It opens a card for that monster: **Spells and DC** on top (what Fix All would change on it, and anything that needs you), **Features** below (tick or untick each line). **Fix** writes the spell side and the ticked features in one press. **Take back** asks first, then puts the spells back from the run's saved snapshot and removes the fitted features. The card audits only that NPC and never changes the world audit or the Actors badges. Its fix is a Fix All run of one NPC, with the same snapshot, so the console's Revert last run can also undo it; Take back on the card can undo the spell side only while that NPC's fix is the newest run.

**Fit new monsters as they arrive** (Configure Settings, off by default) fits a new or imported NPC's ready features straight away.

**From Farrier.** Monster check is Farrier folded into Assayer (0.9.0). Every monster Farrier fitted is read as before and can be taken back. The first time a GM loads the world, Farrier's last run and its Fit new monsters setting move over, once. Then turn Farrier off in Manage Modules; while it is still on, a notice says so.

## Motion

The console moves a little, and only when something new happens:

- A new audit's results ink in, band by band, top to bottom, the first time the console shows that audit. Drawing the console again, scrolling, opening a group or going to the list of changes and back never plays it again.
- A Fix All that changed something gets a small **Fixed** stamp on its Last run panel, pressed down once when the console first shows that run.
- Revert last run drains the stamp as it starts.

The whole moment is over in under two seconds. Set **Motion** (in Configure Settings, for each client) to Off, or turn on your device's reduce motion setting, and everything shows at once with no movement.

## Seeing what Fix All will change

Under the Fixable count, **See what changes** opens a page in the console that lists, for every NPC Fix All will write to, what it will do to it. The Fix All confirmation has the same list behind a third button, **See the list**, which opens the page and runs nothing. **Back to the summary** returns.

Each NPC (a world NPC, a compendium NPC or an unlinked token) is one row, with the chip that opens its sheet, and under it the parts of the plan:

- **Repair**: each spell to rewrite, through CPR or from the SRD.
- **Add**: each spell to add, with where it comes from: the SRD, a world item, an automation pack, another compendium, or a link in the text. A link into the SRD's own spells counts as the SRD.
- **Daily limit**: the spell and the number of uses a day it will get.
- **Slots**: each spell level with the count it has now and the printed one. A level whose stored override is cleared says "override cleared", and a level the text prints no line for, which is set to 0, says "none printed", even when it has slots now ("3 -> 0, none printed"). A level a new caster level raises by itself, with no override stored, shows the count it rises to: its remaining slots rise with it.
- **Save DC**: the DC now and the printed one, with the casting ability or DC bonus that gets it there.
- **Spell attack**: the attack bonus now and the printed one, with the bonus that gets it there.
- **Caster level**: the level now and the printed one.

An NPC that is flagged for something else appears only if it also has a write planned, and says that it stays flagged.

The page is read from the stored audit, so it opens at once and lists exactly the plan the Fix All confirmation counts: the counts and the list cannot differ, and a fresh audit before Fix All still refuses a changed plan. It is a view only. You cannot untick a row; Keep this save DC (below) is the one opt-out. An audit saved by an earlier version kept no list, and the page says so: Audit again fills it.

## What gets checked

- World NPCs that have at least one spell, or a feature named for spellcasting. Such a feature may list spells the NPC does not have, so an NPC whose spells exist only as text is audited too.
- Unlinked scene tokens that carry their own edited spells. Only those spells are checked. A token is never DC-checked and its spell list is never read: it inherits its save DC, its spells and its spell slots from its base actor, and the world pass checks and corrects that actor. A token never gets a spell added.
- NPCs in Actor compendiums that are unlocked, in the same way as world NPCs.
- Never player characters. They are excluded before anything is read.
- Among items, only spells are judged. Features are read for their Spellcasting text, their save DC, their spell attack bonus and their caster level, and are never changed.

Each spell gets exactly one verdict. The last column says what Fix All does about it.

| Verdict | What it means | What Fix All does |
|---|---|---|
| CPR current | CPR reports it as current or generic | Nothing |
| CPR stale | CPR installed it, and CPR reports a newer version | CPR updates the spell |
| automation available | CPR did not install it, but CPR has an automated version of it for the spell's own edition | CPR applies it |
| trusted | CPR knows nothing of it, and it comes from a compendium you ticked under Trusted spell sources | Nothing. It is never compared with the SRD |
| SRD match | No CPR automation; an SRD spell of the same name and edition exists and plays the same | Nothing |
| SRD drifted | The SRD spell exists but plays differently | Replaces the spell's mechanics from the SRD |
| no trusted source | In none of CPR, the SRD or a compendium you trust | Flagged only. Never rewritten |
| unclassified | CPR had no answer (its automation came from a module that is off, such as Gambit's Premades, or a lookup failed), so the module will not guess | Flagged only. Never rewritten |

"Plays the same" means the same activities: type, save abilities, DC calculation, damage and healing, and attack type and ability. Descriptions, images, and sheet flags are not compared. CPR is asked first. A spell that CPR can automate is never compared with the SRD, and a spell from a trusted compendium (below) is not compared with it either.

Two repairs the table calls for are flagged instead, and never written. The spell keeps its verdict:

- **Stored at a different level** (`level-differs`). A repair copies the whole source spell, its level included. A spell stored at another level than the CPR automation or SRD spell it would be repaired from is most often a statblock's higher-level version, and a repair would reset it to the base spell. Both levels must be known.
- **CPR still calls it out of date** (`cpr-still-stale`). When the audit at the end of a Fix All still finds a spell CPR just updated out of date, Assayer adds a note to that spell's flag, with the automation CPR offered at the time (its module and version). Later audits flag the spell instead of offering the same update again, which would change nothing, for as long as CPR offers that same automation. When CPR offers a different version, the repair is planned again, so a real update from CPR is taken and only the dead end is skipped. If CPR offers nothing at all any more, the note holds, since there is nothing to install. A note made before 0.6.0 recorded no offer and holds until CPR's own update clears it, which it does: the next time CPR updates the spell it is checked as usual. A few of Gambit's spells (Vicious Mockery is the known case) stay out of date in CPR even right after its update, so they end flagged this way.

### The save DC check

When a book in the module's table prints the creature's statblock, its DC and casting ability are used; see Printed DCs from the books below. Otherwise the module reads "spell save DC N" from the actor's own text. It looks in features whose name contains "spellcasting" first, then in any other feature, then in the biography. Other items, such as weapons or wands, are never read for it. The printed DC is taken as the truth. The ability comes from phrases such as "Wisdom as her spellcasting ability" or "spellcasting ability is Wisdom".

Foundry computes the DC as 8, plus the ability modifier, plus the proficiency bonus, plus the sheet's spell DC bonus. When the result differs from the printed DC, the audit plans a correction: the spellcasting ability if the text names a different one, then the spell DC bonus to close any gap. An actor with a planned correction is fixable, or flagged if something else needs you; it keeps the planned correction either way. Spells that carry their own fixed DC are never touched. If an Active Effect changes the actor's spellcasting ability or spell DC bonus, no correction is planned and the actor is flagged.

### The spell attack bonus

The same text usually prints the spell attack bonus ("+7 to hit with spell attacks", also in the inline-roll form). Foundry computes an NPC's spell attack as the casting ability's modifier plus the proficiency bonus, plus the sheet's melee spell attack bonus when it equals the ranged one. When the printed bonus differs, the audit plans a correction: `system.bonuses.msak.attack` and `system.bonuses.rsak.attack` are both set to the one whole number that closes the gap (blank when that number is 0). They are written in the same update as the save DC, and Revert puts them back with it.

- The attack is checked against the casting ability the DC plan settled on, and only once the DC plan has settled. An actor whose DC is flagged (no printed DC, two blocks that disagree, a formula, an active effect) has no attack checked, since its ability is not known to be right.
- A statblock with several spellcasting blocks is checked against the block of the settled ability. Blocks of that ability that print different attacks plan nothing.
- A DC taken from the table of printed DCs comes without an attack: the attack is the one the actor's own text prints beside the same DC.
- A stored bonus that is a formula, or a melee bonus that differs from the ranged one, is flagged `attack-bonus-formula` and nothing is written. An Active Effect on either field is flagged `dc-effect-override`, as for the DC. A printed attack with no readable DC block is not checked.
- Keep this save DC keeps the attack bonus too (below).

### The caster level

A feature that says "is a 9th-level spellcaster" (the number, "-level", up to four describing words, then "spellcaster") prints the NPC's caster level, and the sheet should hold it in `system.attributes.spell.level`. The level is read from the NPC's features, first those named for spellcasting and then the others, never from the biography, which can hold variant statblocks of its own; two different levels in that place leave it unplanned. When the stored level differs, Fix All sets it, in the same update as the spell slots.

- **The level replaces pinned slots.** With a caster level set, dnd5e prepares each slot level from the standard table for that level, so a slot override that only repeats the table's count is no longer needed. A slot level whose printed count is the table's gets its stored override cleared. A level whose printed count differs from the table's, because the book really pins a number, keeps an override set to the printed count, as before.
- **A raised level is refilled.** A slot level whose maximum the new caster level raises by itself (the text prints that level with the table's count, or prints no line for it where nothing is set to 0: no slot line at all, or a feature that could not be read) and that has no override stored gets its remaining slots set to the new count in the same update, so the NPC can cast them before its next long rest. On a sheet that never had its slots pinned, such as a Lich or a Mage stored at caster level 0, that is every level it casts at.
- **The printed list wins over the table.** A slot level the table gives at the new caster level but the text prints no line for is set to 0. This is done only when the text prints at least one slot line and every spellcasting feature could be read: a feature the module could not read (`spell-list-unread`) may print the very line it did not see, and then nothing is zeroed.
- **A spellcasting class decides.** An NPC with a class or subclass item that has a spellcasting progression gets no caster level planned: dnd5e prepares its slots from the class levels ahead of the stored level, so a level written would move no slot. Its printed slot counts are compared with the sheet's own maxima, as when no level is set.
- Keep this save DC does not cover the caster level, and there is no opt-out for the level or the slots.

### Keeping an NPC's DC

Some NPCs carry the DC you want even though it differs from the printed one: a reworked statblock, or a homebrew NPC that shares a book creature's name. Open the NPC's sheet and choose **Keep this save DC** from the sheet's menu (the button at the right of its title bar). From then on the module leaves that NPC's spell save DC and spell attack bonus alone: neither is checked, no book is looked up for it, and Fix All never writes either. The console lists it under Save DC kept as it is (`dc-kept`). Its spells, spell list, slots and caster level are still checked as usual, except that a spell's own fixed DC is not compared with the NPC's, since its DC is not checked. Choose **Check this save DC again** from the same menu to undo it. Either way, the console changes at the next audit. Fix All audits again before it writes, so it follows the tick too; if the tick changes the plan you confirmed, it says the plan changed and writes nothing, and pressing it again goes ahead. A tick made while Fix All is running is honoured as well, and so is one made before Revert last run: that NPC's DC and attack bonus are left as you have them, and named as left alone.

The entry is there for a GM, on the sheet of a world NPC or of an NPC in an unlocked compendium, the two kinds whose DC the audit checks. An unlinked token's sheet has none: its DC is its base actor's. A linked token opens its actor's own sheet, which has it.

## Trusted spell sources

A homebrew spell, or one you took from your own compendium, has no CPR or SRD version to be compared with, and used to be flagged `no-source` for ever. Under Configure Settings, **Trusted spell sources** (the button **Choose trusted spell sources**, for a GM) lists every Item compendium in the world with a tick box. A spell from a ticked compendium counts as compliant as it is. Its verdict is `trusted`, nothing is planned for it, and it is never compared with the SRD, so a deliberate difference from the SRD is left alone.

- **What counts as from a ticked compendium.** The compendium the spell was made from (its recorded source) is a ticked one. A spell that records no source at all counts too, when a ticked compendium holds a spell of exactly its name in the spell's edition. A spell that records a source of its own elsewhere, the SRD, say, is judged by that source: sharing a name with a spell in a ticked compendium does not make it trusted.
- **CPR still goes first.** A spell CPR knows keeps CPR's verdict (current, out of date, or with an automated version available), and Fix All still applies CPR's automation to it. `trusted` is for a spell CPR leaves to the audit.
- **Some packs are sources already.** The SRD spell packs and the packs of CPR, Gambit's Premades and the Midi Item Showcase community module are listed ticked and fixed. Spells made from them are still judged as before (an SRD spell is still compared with the SRD's version), so they are not stored in the setting.
- **Adding.** The order in which the module looks for a spell to add is unchanged. A spell it adds from a ticked compendium is `trusted` at the next audit, where it was `no-source` before.
- **It is a world setting.** Run Audit again after changing it. The console's strip counts `trusted` with the compliant spells.

## Printed DCs from the books

This copy ships no book's numbers: every DC is checked against the actor's own text.

## Spell lists

0.3.0 repaired the spells an NPC already had. From 0.4.0 the module also reads the spell list printed in the NPC's Spellcasting text, and Fix All makes the sheet match it. The aim is that every listed spell is on the NPC as a real spell item, with the daily limits and spell slots the text prints. Where the module cannot do that, it flags the reason (the reasons below) and does the rest. Only the text on the actor in Foundry is read. The books' PDFs are still used for save DCs alone.

### What is read, and from where

The description of every feature on the NPC (every item of type feature). Not weapons, not spells, not the biography. A label followed by a colon starts a list, which runs to the next label or the end of the line. Four label forms are read, in any capitalisation:

| Label as printed | Kind | What it means |
|---|---|---|
| `At will:` | at will | No limit |
| `3/day each:` or `1/day:` | per day | That many casts a day |
| `Cantrips (at will):` | cantrip | No limit |
| `1st level (4 slots):`, `2nd level (3 slots):` | slot level | Cast with the NPC's slots. The count is the number of slots the NPC has at that level |

A label that stands alone on its line takes the lines after it, for as long as each one looks like a list of spells: short, and with no sentence punctuation. The first line that does not fit ends the list, so a sentence after a label is never read as spell names.

**Spellcasting written as a sentence.** Some statblocks have no labelled list: "It can innately cast heat metal (spell save DC 10), requiring no material components." A feature named for spellcasting that gave nothing from a labelled list is read a second way, as sentences:

- A sentence is read when it says "can cast" or "can innately cast". The list is what follows, up to the limit, ", requiring" or "using", or the end of the sentence. Its entries are split on commas, "and" and "or" (the SRD's own spell names that hold a joiner, such as Detect Evil and Good or Create Food and Water, stay whole), and each is a link or a plain name, with an optional note in brackets such as "(at 5th level)" or "(spell save DC 10)".
- The limit comes from the sentence: "at will" is at will; "once", "twice" or "three times per day", "4 times per day" and "3/day" are that many uses a day. A sentence with no limit takes the one in the feature's name, as in "Innate Spellcasting (1/Day)". With neither, the sentence gives nothing.
- The casting ability is the feature's, as for a labelled list ("Its innate spellcasting ability is Charisma").
- A sentence whose subject is plural ("the pechs can cast ...", "they can cast ...") or that holds "if" is not read: a communal or conditional casting is not the NPC's own list. Neither is a list that only points at a list ("can cast the following spells:").
- An entry that is not a name, such as "a randomly determined 1st-level wizard spell", stays as printed and ends as `spell-not-found`, as it does in a labelled list.
- A feature in which any sentence said "can cast" and gave nothing is `spell-list-unread`, even when another sentence of it was read. What was read is still added.

An entry in a list is one of these:

- A link to an item on this NPC.
- A link to a compendium spell. The link names the exact document.
- A plain name, or `@spell[name]`.

A link is `@UUID[...]` or dnd5e's `[[/item ...]]`, as dnd5e 5.3's own statblocks print a spell: `[[/item .<id>]]{light}` links the NPC's own Light. An `[[/item ...]]` that holds a name rather than an id is that plain name. Any other enricher in the text is read as the words it shows (its label, a roll's formula, a rule's name) and the rest of it is dropped. A link to an item the NPC no longer has is read by its label, as a plain name. Wherever Monster check shows a spell's name or a reason, enrichers are plain text, never links or buttons.

A note in brackets after a plain name is a note, not part of the name: `levitate (self only)` names Levitate. A note that states a level, such as `(9th-level version)` or `(level 5)`, is kept as the spell's printed level. Bullets, asterisks, daggers and full stops at the ends are dropped, and a footnote marker with more text after it ends the name. Commas inside brackets do not split an entry. A spell the text names twice is one entry, the first.

The casting ability of a spell added from a feature is the first ability phrase in that feature's text, as in "using Charisma as the spellcasting ability". A feature that prints two abilities gives all its spells the first. The added spell carries that ability if it differs from the NPC's own. Otherwise it has no ability of its own and casts with the NPC's.

### What counts as already on the sheet

A listed spell is already there when any of these is true:

- The entry links to an item on this NPC.
- A spell item has the same name, by the rule under Good to know. A book's name and the SRD's name for the same spell count as one name: "Tasha's Hideous Laughter" and "Hideous Laughter", and the others in the module's short table of such pairs.
- A spell item's name is the entry's whole printed text, note included. An item named "Levitate (self only)" satisfies the entry `levitate (self only)`.
- A spell on the sheet named with a bracketed note after the listed name counts as that spell. "Sacred Flame (3d8)", "Eldritch Blast (2 Beams)" and "Fire Shield (Cold)" satisfy an entry that names or links Sacred Flame, Eldritch Blast or Fire Shield, and "Levitate (mass)" satisfies `levitate (self only)`. Only one note at the end of the item's name is set aside, and only to decide whether the spell is there: the audit of the spell itself still compares its whole name (see Good to know).
- A spell on the sheet was made from the same source spell, whatever it is called now.
- A spell on the sheet has the id of the compendium spell the entry links to, as some importers keep it, whatever it is called and even with no record of where it came from.

### Where an added spell comes from

For an entry that is not on the sheet, the module takes the first of these that has the spell:

1. The compendium spell the entry links to, when it links to one.
2. The SRD spell of that name in the NPC's edition.
3. A spell of exactly that name in the world's Items.
4. A spell of that name in the automation modules' spell packs for that edition: CPR's, then Gambit's, then MISC's, the first module that has it.
5. A spell of exactly that name in any other Item compendium.
6. When nothing of that name is in the NPC's edition, the other edition's spell of that name, ending with the other edition's SRD spell. An added spell from the other edition carries that edition's mechanics. The edition-mismatch note compares a spell with the world's rules setting, so it reports such a spell only when its edition differs from the world's.

In steps 3 and 5, when several spells share the name, the ones in the NPC's edition are the candidates, or all of them when none is. Exactly one candidate is used. Two or more different spells is `spell-ambiguous`, and nothing is added. Nothing found anywhere is `spell-not-found`.

A link that leads nowhere, to a document that is gone or is not a spell, or to an item no longer on the NPC, is read by its label when it has one, as a plain name: the sheet is checked for that name, then the sources above. Only when that finds nothing is it `spell-not-found`. A link with no label stays `spell-not-found`, named by its printed text.

The NPC's edition is the edition most of its spells carry. With no spells, or a tie, it is the NPC's own source rules, read by the same rule as a spell's (empty or "2014" is 2014).

When the spell has been created, CPR's own update runs on it if CPR has an automation for it at the spell's level. That is the repair a spell already on the sheet would get. So the finished spell is CPR's when CPR has one, the SRD's when it does not, and its own compendium's when it is in neither. A spell added from outside CPR and the SRD is reported as having no trusted source by the next audit, like any other such spell, unless it came from a compendium you trust (see Trusted spell sources), when it is `trusted`.

### How an added spell is cast

| Label | Casting method | Prepared | Limit |
|---|---|---|---|
| At will | at will | yes | None |
| Per day | innate | yes | That many uses, recovered each day. Each casting activity spends one use |
| Cantrips (at will) | spell | yes | None |
| Slot level | spell | yes | None |

An added spell carries a small flag naming the run, and Revert finds it by that flag. When the entry prints a level that differs from the source spell's, the base spell is added and `list-level-differs` is flagged. The module never rescales a spell.

### Daily limits and spell slots

The printed statblock wins over the sheet, as it does for save DCs. If the sheet is right and the text is wrong, correct the text before you press Fix All.

- **A per-day entry** whose spell is already on the sheet has its limit checked against the printed number. A blank, zero or missing limit counts as differing. A limit written as a formula, such as `@prof`, is left alone and not flagged. At will, cantrip and slot entries are not checked for limits. Fix All sets the limit to the printed number, adds a daily recovery unless the spell has one, and gives each casting activity that has no item-use target one that spends a use. Besides the run's flag on the spell and the casting method below, nothing else on it changes.
- **A corrected limit also makes a slot spell innate.** A spell cast with spell slots gets the casting method innate in the same write, so the new daily limit is what casting it spends. This is the one case where the module changes a spell's casting method. A spell cast at will, innately or any other way keeps its method, and a spell whose limit already matches is not touched at all.
- **Cached spells are never limit-corrected.** A spell dnd5e cached from a feature's Cast activity (the spells of a 2024 statblock are such copies) keeps its daily limit and its cast level on that activity, not on the spell. It counts as on the sheet, but its limit is never corrected and its level is never flagged `list-level-differs`.
- **A spell listed twice keeps no innate limit.** A spell the text lists per day and again under a slot level, or as a cantrip, is the NPC's slot spell as well, so no daily limit is put on it.
- **Slots.** Each slot label's count is compared with the NPC's prepared maximum for that level. Where they differ, Fix All sets that level's slot override to the printed count. A level whose maximum went up gets its remaining slots set to the printed count too. A level whose maximum went down has its remaining slots cut to the printed count when they are above it, because dnd5e does not cap them; remaining slots already within the new count are kept. A slot level the sheet does not store at all (an importer can leave levels out) is corrected like any other: its maximum was 0, so it gets the override and its remaining slots. Two features that print different counts for one level are flagged `slots-conflict`, and that level is left alone. When the text also prints the NPC's caster level, that level is set too, and a slot override the level makes unnecessary is cleared instead (see The caster level).

### The reasons the spell lists add

All five need you. They are in the Reasons table below, and this is what to do about each.

- **spell-not-found.** The text lists a spell that is not on the sheet and has no source anywhere. The detail is the name as printed. The usual causes are import debris, a book's name for an SRD spell that is not in the module's table of pairs, and a homebrew spell. Add the spell by hand, or correct the name in the text and audit again. When the name is within two letters of exactly one spell the SRD or an automation pack holds (the NPC's edition first, then the other), the flag adds a hint, "Rostbite (did you mean Frostbite?)". It is only a hint: nothing is added or changed from it.
- **spell-ambiguous.** Several different spells outside CPR and the SRD have that exact name, so none was added. Drag the right one onto the sheet.
- **spell-list-unread.** A feature named for spellcasting says that something is cast, but all or part of it is not a list the module reads: neither a labelled list nor a sentence with its spells and how often ("can innately cast fly at will"). Whatever was read from it is still added; check the rest by hand.
- **list-level-differs.** The text prints a spell at a specific level and the item on the sheet is stored at another, or the spell was just added at its base level. The add is written, but the spell's level is not changed. Set its level and damage by hand.
- **slots-conflict.** Two features print different slot counts for the same level, so that level's slots were left alone. Decide which count is right and correct the text or the sheet.

### What is not done

- A sentence that gives no limit anywhere, a communal or conditional one, and a list that only points at a list ("the following spells:") are not read. The feature is flagged `spell-list-unread` when its name says spellcasting and any sentence of it said something is cast and gave nothing.
- An entry that is not a spell name, such as "any spell of level 7 or below", stays as printed and is flagged `spell-not-found`.
- A spell is never rescaled to a printed higher level.
- A spell on the sheet that the text does not list is left alone and not reported. Nothing is removed.
- The casting method of a spell already on the sheet is not changed, except that a corrected limit makes a slot spell innate (see Daily limits and spell slots).
- The PDFs are not read for spell lists.
- A player character is never read or written, and a token never gets a spell added, a limit corrected, its slots or caster level changed, or its save DC or spell attack bonus corrected.

## Fix All

Fix All repairs what the audit marked fixable. It writes to world NPCs, to NPCs in unlocked compendiums, and to the edited spells of unlinked tokens. It never touches a player character.

1. Press **Audit** first. Fix All stays off until an audit exists, and when the audit found nothing to repair.
2. Press **Fix All**. The confirmation says exactly what it will do: how many spells it will rewrite, how many listed spells it will add, how many daily limits it will correct, how many NPCs' spell slots or caster levels, and how many save DCs or attack bonuses, on how many actors. A kind of repair it has none of is left out. It asks once, with a third button, **See the list**, that opens the list of what will change (see Seeing what Fix All will change) and runs nothing. Those counts come from the last audit. Fix All audits again before it starts and works from that fresh audit. If the fresh audit plans any other count, Fix All stops before anything is saved or written, the console shows the new counts, and you press Fix All again to go ahead.
3. Before anything is written, a snapshot is saved: the complete prior data of every spell about to change, effects included, the stored spellcasting ability, spell DC bonus and spell attack bonuses of every actor whose DC or attack is about to change, the stored caster level and spell slots of every actor whose slots or level are about to change, and a list of the spells it plans to add (the NPC, the spell and its source). It is saved to `worlds/<world id>/the-assayer/snapshot-<run>.json` on the server, read back and checked against what was uploaded. If you ticked **Download a copy on each Fix All** (Configure Settings, your own screen only, off by default), your browser also downloads it. If the snapshot cannot be saved or does not read back correctly, Fix All stops and nothing is changed.
4. Listed spells are added first, then spells are repaired, then daily limits are corrected, then save DCs and attack bonuses, then spell slots and caster levels, one at a time, with a progress bar. Each spell that is added, repaired or given a corrected limit gets a small flag naming the run.
5. Afterwards the audit runs again. A repair that appeared to land but that the new audit still plans did not take, and is flagged.

What each repair does:

- **A CPR repair** (CPR stale, automation available) is done by CPR's own updater for that one spell. The module never uses CPR's whole-actor updater, which rewrites every item on the actor. CPR's updater clears a spell's own casting ability, so a spell that had one gets it back in the same write as its flag.
- **An SRD repair** (SRD drifted) replaces the spell's mechanics from the dnd5e SRD spell of the same name and edition. The spell keeps its name, image, description, prepared state, casting method, uses, per-spell ability, and its link to a statblock's Spellcasting action. Everything else comes from the SRD.
- **A DC correction** sets the actor's spellcasting ability and/or its spell DC bonus so the save DC equals the printed one. Nothing else on the actor is written.
- **An attack bonus correction** sets both spell attack bonus fields, melee and ranged, to the one number that makes the spell attack equal the printed one. It is written in the same update as a DC correction, and only while the actor's casting numbers (ability, DC bonus and both attack bonuses) still equal the snapshot.
- **Adding a listed spell** creates the spell on the NPC from its source, cast as the label says (see Spell lists), with the run's flag in the same write. When CPR then updates it, what CPR's update takes is put back: the run's flag, the spell's own casting ability, and a per-day spell's use wiring. If the flag cannot be put back, the spell is deleted again at once, because Revert finds added spells by that flag.
- **A limit correction** sets one spell's limit to the printed number, with a daily recovery unless it has one and an item-use target on each casting activity that lacks one, makes a spell cast with slots innate, and puts the run's flag on the spell.
- **A slot correction** sets the NPC's slot override at each level whose maximum differs from the text, and the remaining slots where the level was raised (a level the sheet did not store always is) or the remaining slots are above the new maximum, in one update of the actor.
- **A caster level correction** sets the NPC's caster level in that same update, before the slot overrides, only while the stored level still equals the snapshot. An override the new level makes unnecessary is cleared (set to nothing), a level the new level raises by itself gets its remaining slots raised to the new count, and a slot level the text prints no line for is set to 0 (see The caster level).

What protects your data:

- A document is written only if it still equals its snapshot. One edited after the snapshot was taken is skipped and flagged. The run never overwrites it, and neither does Revert last run of a run that finished; for a run that was cut short, see the limit under Revert last run.
- An add, a limit correction and a slot correction write only to an NPC, and never to a token's own copy of one. One aimed at anything else, a player character included, is refused and flagged `fix-failed`.
- A spell is added only while the NPC still has no spell that matches the entry. One added by hand after the snapshot was taken is skipped and flagged `changed-since-snapshot`, and Revert last run leaves it alone.
- The counts you confirm are the counts Fix All works from. If its fresh audit plans other counts, Fix All refuses before it saves a snapshot or writes anything, and the console shows the new counts.
- One failed repair never stops the run. It is skipped, flagged, and the run carries on.
- A skipped repair is not offered again straight after the run. Audit again and it is planned again, so the next Fix All tries it again; the one exception is a CPR update CPR still calls out of date (`cpr-still-stale`).

## Revert last run

**Revert last run** puts back every document the last Fix All changed, from its snapshot file on the server, and deletes the spells it added. It asks once, naming the run: when it ran, and what it did. A spell the run changed that has been deleted since is recreated on its actor. An audit runs when it finishes.

- Revert deletes each spell the run added, found on each NPC the snapshot lists by the run's flag, and it deletes the spell even if you edited it since: it did not exist before the run. A spell on that NPC that was made from the same source but does not carry the run's flag is left in place and named in the message at the end. A corrected limit goes back from the spell's snapshot like any other repair, casting method included. Corrected spell slots go back from the actor's snapshot entry exactly as it stored them: a level the run added is removed again, and a key the stored level did not have is removed rather than left empty. A slot level is written back only when its override differs from the snapshot's, so remaining slots spent or regained in play on levels the run did not change are not reset. The caster level goes back with the slots. On an NPC whose caster level the run set, every slot level whose remaining slots differ from the snapshot's goes back too, since the run may have refilled them, even when the caster level was already set back by hand; slots spent in play on such an NPC since the run are reset to the snapshot then.
- A spell's effects are deleted and made again from the snapshot only when they differ from the snapshot's. A spell whose effects the run never changed, such as one that only had its limit corrected, keeps them as they are, so what other modules have written on them stays.
- Revert writes back only what the run wrote. A document the run skipped because someone edited it while the run was going, and a spell CPR declined to update, are left as they are. When such a document no longer matches the snapshot, the message at the end counts it and names it (the first five), and the browser console names every one. A repair that failed part-way is still put back, since part of it may have landed.
- A run that was interrupted, for example because a browser closed part-way, can still be reverted. Its snapshot was saved before the first write. It never recorded what it skipped, so Revert writes back only the spells that carry that run's own flag, and recreates no deleted spell. A spell the run rewrote but had not yet flagged when it stopped is left as the run left it, and named. A spell the run had already added carries its flag and is deleted. A save DC, a spell attack bonus, a caster level or an NPC's spell slots carry no flag, so every save DC and attack bonus the run set out to correct, every caster level it set out to set, and every slot level whose override it changed (or, where it set the caster level, whose remaining slots changed), is put back from the snapshot, even one edited while the run was going.
- A snapshot saved by another world is refused, and nothing is changed. Revert writes only spells on NPCs and an NPC's stored spellcasting ability, spell DC bonus, spell attack bonuses, caster level and spell slots, and deletes only spells on an NPC. It never writes to a player character, whatever the snapshot file holds. It puts back the casting numbers of an actor only where the run planned a change to them (the attack bonuses only where it planned an attack correction), and the caster level only where it planned one, so a number you set afterwards on an actor whose numbers the run left alone stays as you set it. A snapshot made by 0.4.0 or 0.5.0 holds no attack bonuses or caster levels and restores what it has.
- If a restore fails, the revert is incomplete. A notice says so and Revert last run stays available: press it again to retry, and anything already restored is left alone. A few problems a retry cannot cure, such as an actor that no longer exists or a document that did not read back equal to its snapshot, are listed in the browser console and do not keep Revert available.
- After a complete revert the run cannot be reverted twice.
- Up to 10 earlier runs stay revertible, newest first. A new Fix All keeps the run before it, so Revert last run undoes the newest run, then the one before it, and so on; the last run's card says how many earlier runs are waiting. Past 10, the oldest can no longer be reverted from the console, but its snapshot file stays on the server, and any downloaded copy is yours to keep.
- A Fix All that changes nothing, with no repair made and none failed, does not take the revert point: Revert still undoes the run before it, if there is one.

**The downloaded snapshot.** With Download a copy on each Fix All ticked, the copy your browser saves is a plain JSON file: the prior data of each document the run was about to change (each spell whole, and each actor's spellcasting ability, spell DC bonus, spell attack bonuses and caster level, and its spell slots when they were to be corrected), keyed by uuid, and the list of spells it planned to add. Revert last run reads the copy on the server, never the download, and there is no button that restores from a downloaded file. The download is for putting a document back by hand, or, if the server copy is lost, for putting the file back under `worlds/<world id>/the-assayer/` with its own name, where Revert last run reads it again.

## Reasons

Every finding on an actor carries a reason code. The wording is the console's. `{spell}` stands for the spell's name, `{feature}` for a feature's name and `{level}` for a spell level.

**Needs you** (the actor is flagged):

| Reason | What it means | What to do |
|---|---|---|
| no-source | No CPR or SRD version of {spell} | Homebrew or renamed spell. Replace it from a compendium by hand, or keep it |
| unclassified | Could not classify {spell}: CPR had no answer for it. Check that CPR, midi-qol and the module its automation came from (such as Gambit's Premades) are on and up to date, then run Audit again. | Turn those modules on and audit again; the browser console names any lookup that failed. Also used for a CPR-stamped spell while CPR is off |
| level-differs | {spell} is stored at a different level than its source | Probably the statblock's higher-level version. Fix All leaves it alone, because a repair would reset it to the base level. Check it by hand |
| cpr-still-stale | CPR still calls {spell} out of date after an update | Assayer already ran CPR's update on it, so running Fix All again would change nothing. Update it from the spell's CPR medkit, or leave it. It is planned again when CPR offers a different version |
| spell-not-found | The statblock lists {spell}, which has no source to add it from | Add it by hand, or correct the name in the text and audit again. A name within two letters of exactly one known spell carries a "did you mean" hint |
| spell-ambiguous | The statblock lists {spell}, and several different spells have that name | None was added. Drag the right one onto the sheet |
| spell-list-unread | {feature} could not be read as a spell list | All or part of the feature is neither a labelled list nor a sentence with its spells and how often. What was read is still added. Check the rest by hand |
| list-level-differs | The statblock prints {spell} at a specific level | The item on the sheet has another level. The module never rescales a spell: set its level and damage by hand |
| slots-conflict | Two features print different spell slots for {level} | That level's slots were left alone. Decide which count is right and correct the text or the sheet |
| audit-failed | This actor could not be audited: {the error} | Nothing was written. Audit again; if it repeats, the browser console says why |
| dc-unverifiable | No printed spell save DC to check against | Check the statblock in the book and correct the DC by hand if it is wrong. Also used when the sheet has no spellcasting ability to work the DC out from |
| dc-multiple-blocks | Two spellcasting blocks print different DCs; no single bonus fits both | Often innate and class spellcasting. Decide which DC the sheet should carry |
| dc-bonus-formula | The spell DC bonus is a formula, so it is not corrected automatically | Check what the formula is meant to do |
| dc-effect-override | An active effect changes this actor's spellcasting ability, spell DC bonus or spell attack bonus, so the save DC or attack cannot be corrected automatically | Check the effect, then correct the DC or attack by hand if it is wrong |
| attack-bonus-formula | The spell attack bonus on the sheet is a formula or differs between melee and ranged, so the printed bonus could not be matched | Set the bonus by hand. The detail is the printed bonus |
| dc-flat-unknown | {spell} has its own fixed DC that differs from the actor's | Some spells fix their DC by rule, others are import slips. Only you can tell which |
| dc-pdf-ambiguous | The table holds different DCs for this creature from two enabled books | Turn off the book that does not apply, or correct the DC by hand |
| dc-pdf-cr-differs | The table holds this creature's DC for another challenge rating, so its own text was used | The table's DC was not applied. If the NPC's DC is as you want it, choose Keep this save DC in its sheet's menu |
| cpr-declined | CPR declined to automate {spell} | CPR offered automation at audit time but refused it during the run. The spell was left as it was |
| fix-failed | Repairing {spell} failed; see the browser console | The run skipped it (a repair, an add, a limit, a set of spell slots and caster level, or a save DC and spell attack bonus) and carried on. Also used when a repair seemed to land but the closing audit still planned it |
| changed-since-snapshot | {spell} was edited after the snapshot, so it was left as you had it | Your edit was kept, by the run and by Revert last run. For a listed spell, someone had added it by hand since the snapshot. Audit again to see whether it still needs a repair |

**For your information** (nothing needs doing, and the actor's status does not depend on it):

| Reason | What it means |
|---|---|
| edition-mismatch | {spell} is from the other edition: a 2014 spell in a world on the 2024 rules, or the reverse. Nothing is changed |
| dc-pdf-overrides-text | The table's DC was used over the actor's own text |
| dc-kept | Its GM keeps this save DC, so it was not checked |

## Notices

Notices appear at the top of the console.

- **Locked Actor compendiums are skipped and listed.** Unlock one and audit again to include it. Locked Item compendiums are still read as spell sources.
- **Unreadable compendiums**, Actor or Item, are skipped and listed. The browser console says why.
- **CPR is not active.** Spells are checked against the SRD, and spell lists, daily limits, spell slots, caster levels, save DCs and attack bonuses are checked and corrected as usual: Fix All still adds listed spells (from the SRD and the other sources, without CPR's automation), repairs from the SRD, and makes every other correction. Only rewrites through CPR are not made. A spell that still carries a CPR stamp is reported as unclassified, because with CPR gone nothing can say whether it is current.
- **CPR is active but its API changed.** A CPR function the module relies on is missing, so the module cannot ask CPR about any spell and every spell comes back unclassified. Do not act on that audit. Fix All is off in this state. Update Assayer to match.
- **The last Fix All did not finish.** It stopped part-way, perhaps because a browser closed mid-run. Its snapshot was saved before the first write, so Revert last run can still undo whatever it changed.
- **The last Revert did not finish.** Some documents could not be restored from the snapshot. Press Revert last run again to retry. If one keeps failing, the browser console names it; put it back by hand, and Revert last run stays available until then.
- **Another GM is running Fix All right now.** Fix All and Revert are off until it finishes.

## Limits worth knowing

- CPR's own updater can do extra housekeeping beyond the spell it updates. Anything it writes outside that spell is not in the snapshot, so Revert cannot undo it.
- An SRD repair of a spell that uses a custom dice formula replaces it with the SRD's structured dice.
- An Active Effect that changes an actor's spellcasting ability, spell DC bonus or spell attack bonus is flagged, not corrected.
- The sentence reader errs toward reading nothing. It reads one limit per sentence, the first after the verb ("X at will and Y once per day" reads X); it does not read a limit placed before the verb ("At will, it can cast fly") or one inside a note; it splits a list on "and" and "or", so a homebrew spell name with either in it ends as two names that are not found (the SRD's own names with a joiner are kept whole); and a subject that ends in "s" (other than "ss", "us" and "is") is taken for a plural and skipped. In each case the feature is flagged `spell-list-unread` or the entry `spell-not-found`, and nothing wrong is written.
- On a hosted server a very large snapshot upload can be rejected by the host. Fix All then refuses and nothing is changed.
- Fix All and Revert refuse while another GM's run is in progress.

## Good to know

- **Spell names match exactly.** Case, curly apostrophes, and extra spaces do not matter; nothing else is ignored. A variant such as "Plane Shift (self only)" on an item is reported as having no source. It is not matched to Plane Shift. The console reminds you that the note in brackets stops the match. In the Spellcasting text it is the other way round: a note in brackets after a listed name is only a note, and the name before it is the spell. And to decide whether a listed spell is already on the sheet, one note in brackets at the end of an item's name is set aside, so "Plane Shift (self only)" on the sheet satisfies a list that names Plane Shift, and no second copy is added.
- **A spell's edition comes from the spell, not the world.** An empty or "2014" source rule means 2014; anything else means 2024. The SRD is read from `dnd5e.spells` for 2014 and `dnd5e.spells24` for 2024. The world's rules setting is used only to report an edition mismatch. If an edition's SRD pack is missing, the spells that reach the SRD test come back unclassified.
- **Four records hold the module's state, plus one on/off setting per book.** Since 0.13.0 the four live in the GM vault (`worlds/<world>/kit-vault/`, files with random names only a GM's screen reads), with Monster check's last run as a fifth; the world settings of the same names stay registered and empty, for a screen that cannot use the vault. One holds the last audit: each actor's status, repair count, reason codes and the plan Fix All would carry out for it (the spells to repair and add, the limits, slots, save DC, attack bonus and caster level to set, which is what the list of changes reads), keyed by actor uuid. One holds the last run: its id, time, snapshot path, counts, and whether it was reverted. One holds up to 10 earlier runs that Revert last run can still undo. One holds the compendiums you trust (Trusted spell sources). Motion, Full or Off, is a client setting, each browser's own.
- **The audit is safe to run on a live game.** It only reads. Only Fix All and Revert write to actors, items, or effects. The console, the sidebar stripe, Fix All, and Revert are for the Gamemaster only. Since 0.13.0 players' browsers no longer receive the stored audit or the run records: they are in the GM vault, and a player's browser gets only `vaultMark` (a stamp per record and the live run's id, time, state and user). The limit: a Trusted player may browse files by default and could find the vault or the snapshot files in `worlds/<world>/the-assayer/`, and anyone with a file's address could open it.

## First run on a hosted game

Fix All was proven on dnd5e 5.2.5 before 0.4.0. The writes added since (adding listed spells, correcting limits, spell slots, spell attack bonuses and caster levels, and deleting added spells on Revert) have planted-fault checks for a local test world; their scripts live in the module's source repository, not in this zip. On a hosted game running a newer dnd5e, go in this order:

1. Run Audit first and read the report. Look at the notices at the top before the counts: they tell you whether CPR was available, and which compendiums were skipped. Then read What needs you.
2. Tick Download a copy on each Fix All, run Fix All, and keep the downloaded snapshot.
3. Check that the audit afterwards shows no fixable actors. That is the check that the newer system kept the writes. Fix All ends with this audit, and you can run Audit again to be sure.
4. If anything looks wrong, use Revert last run.
