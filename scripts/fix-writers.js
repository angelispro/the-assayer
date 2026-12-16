globalThis.Assayer ??= {};

// Fix All's writers: each repairs one spell, use, DC, slot table or added spell, only while it still equals its snapshot.
// Split from apply.js in 0.12.1. Foundry loads every module script in one shared scope, so nothing is declared at
// the top level; what this file needs comes from the frozen kits the files before it publish.
(() => {
  const A = globalThis.Assayer;
  const {
    isRecord, canonical, ridersOf, sameRiders, setPath, wireUses, abilityFor, plannedSpell, plannedAttack,
    plannedDC, plannedAdds, plannedUses, plannedSlots, plannedLevel, ADD, USES, addKey, usesKey, slotsKey,
    addedBy, CASTING, pairsOf, storedDC, storedLevel, writable, landed, allLanded
  } = A.applyCore;

  /**
   * Settle an item's `flags.dnd5e` to match `wantedDnd5e` (the whole
   * `flags.dnd5e` of the data the item was just rewritten from; undefined
   * when that has none), after an update with `recursive: false`. dnd5e
   * works riders out in its own pre-update step from a RECURSIVE merge of
   * the item and the changes, so such an update leaves riders drawn from
   * the old activities and the new together; a stale `riders.effect` can
   * suppress a real effect, so clearing it is worth a write.
   *
   * Best effort, and it never throws. `flags.dnd5e.riders` is bookkeeping
   * that dnd5e and CPR own: CPR's preUpdateItem hook (flagAllRiders) sets
   * `riders.activity` on EVERY item update to the ids that update names,
   * so with CPR active a riders write can come out other than written, and
   * no repair or restore may fail over it.
   *
   * At most one ordinary update, so a revert of thousands of items costs
   * one extra write each at worst. When `wantedDnd5e` has no `flags.dnd5e`
   * at all and the item's holds nothing but riders (or nothing), the
   * update removes the whole `flags.dnd5e`, riders and all. Otherwise, when
   * the stored riders are not `wantedDnd5e.riders` as `sameRiders` reads
   * them, the update sets them to that value (deleting any other key the
   * item holds there), or deletes them when it holds no id; a `flags.dnd5e`
   * holding anything else is never removed. Either names no activity, so
   * dnd5e leaves it as written. Nothing is written when nothing differs.
   * @param {object} item
   * @param {object} [wantedDnd5e]  the `flags.dnd5e` the item should end with
   * @returns {Promise<boolean>}  whether the stored value matches it afterwards, read back (never the update's
   *   answer: Foundry answers undefined for an update it finds makes no difference); false too when the update
   *   rejects
   */
  const settleRiders = async (item, wantedDnd5e) => {
    const stored = () => item._source.flags?.dnd5e;
    try {
      const dnd5e = stored();
      // CPR's hook adds an empty `riders.activity` to every item update, a deletion included, so a plain
      // deletion comes back as `{activity: []}`. Foundry applies an update's keys in order: the deletion
      // key placed AFTER the riders the hook fills in is applied last, and holds (seen live, CPR 1.5.5).
      if (wantedDnd5e === undefined && isRecord(dnd5e) && Object.keys(dnd5e).every((key) => key === "riders")) {
        await item.update({ flags: { dnd5e: { riders: { activity: [] } }, "-=dnd5e": null } });
        return stored() === undefined;
      }
      const wanted = wantedDnd5e?.riders;
      // Stored exactly as the snapshot holds it, empty lists and all, so a deep compare after Revert finds
      // nothing; an empty `{activity: []}` and none are the same riders to dnd5e either way.
      if (canonical(dnd5e?.riders ?? null) === canonical(wanted ?? null)) return true;
      const held = dnd5e?.riders;
      const stale = isRecord(held) && isRecord(wanted) ? Object.keys(held).filter((key) => !Object.hasOwn(wanted, key)) : [];
      await item.update(isRecord(wanted)
        ? { "flags.dnd5e.riders": { ...Object.fromEntries(stale.map((key) => [`-=${key}`, null])), ...wanted } }
        : { flags: { dnd5e: { riders: { activity: [] }, "-=riders": null } } });
      return sameRiders(stored()?.riders, wanted);
    } catch {
      return false;
    }
  };

  /** One warning for a whole run or revert whose riders other modules kept as they keep them; never one per item. */
  const warnUnsettled = (count) => {
    if (count > 0) console.warn(`Assayer | ${count} items kept riders bookkeeping that another module rewrites; this is harmless`);
  };

  /**
   * Rewrite one drifted spell, in place, as its SRD version. The data is
   * replaced whole first, so a write Foundry drops leaves the item as it
   * was; then its current effects go, except the enchantment that ties a
   * cached spell to its Cast activity; then the SRD's effects are created
   * with their own ids, because an item update does not carry effects; then
   * the riders are settled to the SRD spell's own, best effort. Throws when
   * the SRD has no spell of this name and edition, or when any of the other
   * writes does not land. Answers whether the riders settled.
   */
  const repairFromSrd = async (item, srd) => {
    const data = item.toObject();
    const edition = A.editionOf(data);
    const srdData = srd.lookup(data.name, edition);
    const srdUuid = srd.uuid(data.name, edition);
    if (!srdData || !srdUuid) throw new Error(`the ${edition} SRD has no spell named "${data.name}"`);
    const { update, effects, keepEffectIds } = A.srdReplacement(data, srdData, srdUuid);
    landed(await item.update(update, { diff: false, recursive: false }), "the SRD update");
    const ids = (data.effects ?? []).map((e) => e._id).filter((id) => !keepEffectIds.includes(id));
    if (ids.length) allLanded(await item.deleteEmbeddedDocuments("ActiveEffect", ids), ids.length, "the old effects' deletion");
    if (effects.length) {
      allLanded(await item.createEmbeddedDocuments("ActiveEffect", effects, { keepId: true }), effects.length, "the SRD effects");
    }
    return settleRiders(item, update.flags?.dnd5e);
  };

  /**
   * Repair one planned spell and stamp it, only if it still equals its
   * snapshot entry. CPR's updater does not keep a per-spell casting ability
   * (`system.ability`), so one the spell had (any non-empty string) that the
   * update changed is put back in the same update as the stamp. Answers
   * `{code, unsettled}`: `code` null when written, otherwise the code it was
   * skipped with; `unsettled` true when an SRD repair left the riders as
   * other modules keep them (still written). Never throws: a failure is
   * warned about and answered as `fix-failed`.
   */
  const fixSpell = async (spell, entry, { bridge, srd, run, at }) => {
    // Gone when the snapshot was taken: Revert could not put it back, so it is never written.
    if (!entry) return { code: "changed-since-snapshot" };
    let settled = true;
    try {
      let item = await fromUuid(spell.uuid);
      if (!item || JSON.stringify(item.toObject()) !== JSON.stringify(entry.before)) return { code: "changed-since-snapshot" };
      const keep = {};
      if (spell.action === A.ACTION.CPR) {
        if (!(await bridge.update(item))) return { code: "cpr-declined" };
        // CPR's updater replaces the item's data: stamp the item as CPR left it.
        item = await fromUuid(spell.uuid);
        if (!item) throw new Error("no item at this uuid after CPR's update");
        const ability = entry.before.system?.ability;
        if (typeof ability === "string" && ability !== "" && item.toObject().system?.ability !== ability) keep["system.ability"] = ability;
      } else {
        settled = await repairFromSrd(item, srd);
      }
      // Last, because CPR's update replaces the flags wholesale.
      landed(await item.update({ [`flags.${A.ID}.fix`]: { run, action: spell.action, at }, ...keep }), "the stamp");
      return { code: null, unsettled: !settled };
    } catch (err) {
      console.warn(`Assayer | repairing ${spell.uuid} failed; flagged:`, err);
      return { code: "fix-failed", unsettled: !settled };
    }
  };

  /**
   * Correct one planned per-day limit to the statblock's, in one update of
   * the spell: its maximum, its casting method when the plan names one
   * (`use.method`, "innate" for a spell cast with slots), a daily recovery
   * unless it has one already, the item-use target on each casting activity
   * without one (wireUses), and the run's mark. A spell this run repaired
   * is written as the repair left it, with no comparison to its snapshot
   * (the run itself changed it); any other only if it still equals its
   * snapshot entry. (One whose repair was
   * skipped or failed never gets here: see runFix.) The spell's actor must
   * be an NPC, never a player character, and not a token's, or nothing is
   * written and it is `fix-failed`. The mark: `uses: true`
   * merged into the mark of this run the spell already carries, or else
   * `{run, action: "uses", at}`, with `stillStale: true` (and the `offered`
   * automation it recorded) when an earlier run's mark has it (see
   * classifySpell). Answers null when written,
   * otherwise the code it was skipped with. Never throws: a failure is
   * warned about and answered as `fix-failed`.
   * @param {{uuid: string, max: number, method?: string|null}} use  a planned limit correction
   * @param {object} [entry]  the spell's snapshot entry
   * @param {boolean} repairedIt  whether this run's repair of the spell was written
   */
  const fixUses = async (use, entry, repairedIt, { run, at }) => {
    // Gone when the snapshot was taken: Revert could not put it back, so it is never written.
    if (!entry) return "changed-since-snapshot";
    try {
      const item = await fromUuid(use.uuid);
      if (!item) return "changed-since-snapshot";
      if (!writable(item.parent)) throw new Error("its actor is not an NPC");
      if (item.parent.isToken) throw new Error("its actor is a token's: its limits are its base actor's");
      const data = item.toObject();
      if (!repairedIt && JSON.stringify(data) !== JSON.stringify(entry.before)) return "changed-since-snapshot";
      const update = { "system.uses.max": String(use.max) };
      // A spell cast with slots is made innate, so its new daily limit is what casting it spends (see planList).
      if (use.method) update["system.method"] = use.method;
      const recovery = Array.isArray(data.system?.uses?.recovery) ? data.system.uses.recovery : [];
      if (!recovery.some((r) => r?.period === "day")) update["system.uses.recovery"] = [...recovery, { period: "day", type: "recoverAll" }];
      const activities = data.system?.activities ?? {};
      for (const id of wireUses(activities)) update[`system.activities.${id}.consumption.targets`] = activities[id].consumption.targets;
      const fix = data.flags?.[A.ID]?.fix;
      if (fix?.run === run) update[`flags.${A.ID}.fix.uses`] = true;
      // An earlier run's still-stale flag is carried over, so a later audit still leaves CPR's update alone, and with
      // it the automation CPR offered then, so a later release is still told from this one.
      else {
        const carried = fix?.stillStale === true ? { stillStale: true, ...(fix.offered ? { offered: fix.offered } : {}) } : {};
        update[`flags.${A.ID}.fix`] = { run, action: USES, at, ...carried };
      }
      landed(await item.update(update), "the limit correction");
      return null;
    } catch (err) {
      console.warn(`Assayer | correcting the limit of ${use.uuid} failed; flagged:`, err);
      return "fix-failed";
    }
  };

  /**
   * Correct one actor's casting numbers: its spellcasting ability and DC
   * bonus, and its spell attack bonus, written to the melee and the ranged
   * field alike. Only if the stored values its snapshot entry answers for
   * (see pairsOf: what Revert would put back) still equal the entry's, and
   * no GM has ticked Keep this save DC on it since the plan was made (which
   * keeps the attack bonus too); in one update holding only the paths the
   * plan sets; then read the stored values back, so an update Foundry
   * dropped is `fix-failed`. The actor must be an NPC, never a player
   * character, and not a token's, or nothing is written and it is
   * `fix-failed`. Answers null when written, otherwise the skip code. Never
   * throws.
   */
  const fixDC = async (row, entry) => {
    if (!entry) return "changed-since-snapshot";
    try {
      const actor = await fromUuid(row.uuid);
      if (!actor) return "changed-since-snapshot";
      if (!writable(actor)) throw new Error("not an NPC");
      if (actor.isToken) throw new Error("a token's actor: its casting numbers are its base actor's");
      if (A.keepsDc(actor)) return "changed-since-snapshot";
      const now = storedDC(actor);
      if (pairsOf(entry).flat().some((key) => now[key] !== entry.before[key])) return "changed-since-snapshot";
      const { setAbility, setBonus } = row.dc;
      const attack = row.attack?.setBonus ?? null;
      const update = {};
      if (setAbility !== null) update[CASTING.spellcasting] = setAbility;
      if (setBonus !== null) update[CASTING.bonus] = setBonus;
      if (attack !== null) Object.assign(update, { [CASTING.msak]: attack, [CASTING.rsak]: attack });
      await actor.update(update);
      const after = storedDC(actor);
      if ((setAbility !== null && after.spellcasting !== setAbility) || (setBonus !== null && after.bonus !== setBonus)
        || (attack !== null && (after.msak !== attack || after.rsak !== attack))) {
        throw new Error("Foundry dropped the DC update");
      }
      return null;
    } catch (err) {
      console.warn(`Assayer | correcting the DC of ${row.uuid} failed; flagged:`, err);
      return "fix-failed";
    }
  };

  /**
   * Correct one actor's spell slots and caster level to the statblock's,
   * only if its stored `system.spells` still equals its snapshot entry's,
   * and, when its caster level is planned, its stored level does too, in one
   * update: the caster level first (with it, dnd5e prepares each level that
   * has no override at the table's count for that caster level), then each
   * planned level's override set to the printed count, or cleared (null)
   * where the new caster level already gives that count (`clear`: a stored
   * override that only repeats it, or none, for a level the new caster level
   * refills), and its remaining slots set to the planned count too when that
   * raises its maximum, or when it lowers it below the slots stored as
   * remaining.
   * dnd5e never caps a leveled slot's remaining slots (its preparation sets
   * only the maximum, and a cast only checks that some remain), so a lowered
   * level left as it was would still cast more than its new maximum; one
   * already within it keeps what it has.
   * The actor must be an NPC, never a player character, and not a token's,
   * or nothing is written and it is `fix-failed`. A planned level the sheet
   * does not store at all is written like any other: its maximum was 0, so
   * it gets the override and its remaining slots, and Revert removes the
   * level again. Then the stored caster level and each planned level's
   * prepared maximum are read back, so an update Foundry dropped is
   * `fix-failed`. Answers null when written, otherwise the skip code. Never
   * throws.
   */
  const fixSlots = async (row, entry) => {
    if (!isRecord(entry?.before?.spells)) return "changed-since-snapshot";
    try {
      const actor = await fromUuid(row.uuid);
      if (!actor) return "changed-since-snapshot";
      if (!writable(actor)) throw new Error("not an NPC");
      if (actor.isToken) throw new Error("a token's actor: its slots are its base actor's");
      if (canonical(actor._source.system.spells ?? {}) !== canonical(entry.before.spells)) return "changed-since-snapshot";
      const casterLevel = plannedLevel(row) ? row.level.to : null;
      if (casterLevel !== null && storedLevel(actor) !== entry.before.level) return "changed-since-snapshot";
      const update = {};
      if (casterLevel !== null) update["system.attributes.spell.level"] = casterLevel;
      for (const { level, slots, was, clear } of plannedSlots(row)) {
        const stored = entry.before.spells[`spell${level}`];
        // The count the new caster level gives by itself: the stored override only repeated it.
        update[`system.spells.spell${level}.override`] = clear ? null : slots;
        // A level the sheet does not store has no slots (dnd5e fills no missing level in stored data): always raised.
        if (!isRecord(stored) || slots > was || stored.value > slots) update[`system.spells.spell${level}.value`] = slots;
      }
      await actor.update(update);
      if ((casterLevel !== null && storedLevel(actor) !== casterLevel)
        || plannedSlots(row).some(({ level, slots }) => actor.system.spells?.[`spell${level}`]?.max !== slots)) {
        throw new Error("Foundry dropped the slot update");
      }
      return null;
    } catch (err) {
      console.warn(`Assayer | correcting the spell slots of ${row.uuid} failed; flagged:`, err);
      return "fix-failed";
    }
  };

  /**
   * What CPR's update of an added spell took that the add set, as one
   * update's data: the run's mark, the casting ability castingSetup gave it
   * (abilityFor), and for a per-day spell the item-use target on each
   * casting activity. Only what is missing, since Foundry answers an update
   * that changes nothing with nothing, which would read as a dropped write.
   * @param {object} data  the spell as CPR left it (toObject(); its activities are wired in place)
   */
  const putBack = (data, mark, add) => {
    const back = {};
    if (canonical(data.flags?.[A.ID]?.fix) !== canonical(mark)) back[`flags.${A.ID}.fix`] = mark;
    const ability = abilityFor(add);
    if ((data.system?.ability ?? "") !== ability) back["system.ability"] = ability;
    if (add.kind === "perday") {
      const activities = data.system?.activities ?? {};
      for (const id of wireUses(activities)) back[`system.activities.${id}.consumption.targets`] = activities[id].consumption.targets;
    }
    return back;
  };

  /**
   * Take off again a spell an add made before it failed, when the spell no
   * longer carries the run's add mark (CPR's updater replaced the flags, and
   * putting the mark back did not land): Revert finds an added spell by that
   * mark alone, so it could never remove this one. A spell that still carries
   * it is left for Revert. Best effort: a failure is a warning, never a throw.
   */
  const unmake = async (uuid, run) => {
    try {
      const item = await fromUuid(uuid);
      if (!item || addedBy(item.toObject(), run)) return;
      allLanded(await item.parent.deleteEmbeddedDocuments("Item", [item.id]), 1, "its deletion");
    } catch (err) {
      console.warn(`Assayer | ${uuid} was added without the run's mark and could not be taken off again; Revert will not remove it:`, err);
    }
  };

  /**
   * Add one planned spell to its NPC, only if the snapshot lists the add.
   * The actor must be there, an NPC and not a token's, and its source must
   * still be a spell, or the add is `fix-failed` with nothing made; a spell
   * on the actor that already is the add's spell as the plan reads it
   * (`satisfies`: a name it goes by, a bracketed name, made from the add's
   * source, or the source's own id) means someone added it since the
   * snapshot, so it is skipped as `changed-since-snapshot`. The spell is
   * created from its source as
   * castingSetup sets it up, with the run's mark in the same create (Revert
   * finds it by that mark). When CPR has an automation for it at its level,
   * or at no known level, CPR's update runs on it (a decline is no
   * failure), and what CPR's updater replaced of the mark, the casting
   * ability and the per-day wiring is put back in one update (see putBack);
   * an automation at another level would replace the spell's level with its
   * own, so CPR is not asked and the spell stays as made. Answers null when
   * written, otherwise the code it was skipped with. Never throws: a failure
   * is warned about and answered as `fix-failed`, and a spell it made that
   * lost the mark is taken off again (see unmake).
   */
  const fixAdd = async (row, add, entry, { bridge, run, at }) => {
    // Not in the snapshot: Revert would not look for it, so it is never written.
    if (!entry) return "changed-since-snapshot";
    let made = null;
    try {
      const actor = await fromUuid(row.uuid);
      if (!writable(actor)) throw new Error("no NPC at this uuid");
      if (actor.isToken) throw new Error("a token's actor: its spells are its base actor's");
      // The plan's own test (satisfies), so the guard and the plan can never disagree about what is already there.
      if (actor.items.some((i) => i.type === "spell" && A.satisfies(i.toObject(), { name: add.name, source: add.source }))) {
        return "changed-since-snapshot";
      }
      const source = await fromUuid(add.source);
      if (source?.documentName !== "Item" || source.type !== "spell") throw new Error(`no spell at ${add.source}`);
      const mark = { run, action: ADD, at };
      const data = A.castingSetup(source.toObject(), add.source, add);
      setPath(data, `flags.${A.ID}.fix`, mark);
      const created = await actor.createEmbeddedDocuments("Item", [data]);
      allLanded(created, 1, "the spell's creation");
      made = created[0].uuid;
      const automation = bridge.usable ? await bridge.automation(created[0]) : null;
      if (automation?.found && (automation.level === null || automation.level === created[0].toObject().system?.level)) {
        await bridge.update(created[0]);
        // CPR's updater replaces the item's flags and activities: put back, on the item as CPR left it, what it took.
        const item = await fromUuid(made);
        if (!item) throw new Error("no item at this uuid after CPR's update");
        const back = putBack(item.toObject(), mark, add);
        if (Object.keys(back).length) landed(await item.update(back), "the mark after CPR's update");
      }
      return null;
    } catch (err) {
      console.warn(`Assayer | adding ${add.name} to ${row.uuid} failed; flagged:`, err);
      if (made) await unmake(made, run);
      return "fix-failed";
    }
  };

  /**
   * Put each skip on its actor in the stored audit, as a reason a person
   * must look at, flag that actor, and recount the statuses from the actor
   * entries so they still sum to the number of actors. One write, and only
   * when there is a skip. An actor the closing audit no longer holds
   * (deleted, or no spell left) gets no entry made up for it; the run still
   * lists its skips. Answers the counts.
   *
   * A flagged actor's repairs then count only what this run never
   * attempted (normally nothing), and so do its adds, its limits, its
   * slots and its caster level (one slots update); its casting numbers (its
   * DC and attack bonus, one write) are off once attempted, so the console
   * does not offer a failure straight back as fixable; a fresh Audit plans
   * it again, for a GM who means to retry. Its stored plan (what the list of
   * changes shows) is made again the same way, from the closing audit's row
   * less what this run attempted, so the list never shows a write its counts
   * no longer count.
   * @param {{actor: string, code: string, detail?: string}[]} skipped
   * @param {{rows: object[]}} after  the closing audit
   * @param {Set<string>} attempted  the uuid of every spell and actor (its casting numbers) this run tried to write,
   *   and the key of every add, limit and slots update (see addKey, usesKey and slotsKey)
   */
  const flagSkips = async (skipped, after, attempted) => {
    // A copy: the stored value is never changed in place.
    const audit = structuredClone(A.gmData.get("audit"));
    if (!skipped.length) return audit.counts;
    // A one-NPC run (the Monster check card) in a world never audited whole: no stored audit to flag.
    if (!audit.actors) return audit.counts ?? null;
    const rows = new Map(after.rows.map((row) => [row.uuid, row]));
    const addsLeft = (row) => (row ? plannedAdds(row).filter((add) => !attempted.has(addKey(row.uuid, add.name))).length : 0);
    const usesLeft = (row) => (row ? plannedUses(row).filter((use) => !attempted.has(usesKey(use.uuid))).length : 0);
    const slotsLeft = (row) => Boolean(row) && plannedSlots(row).length > 0 && !attempted.has(slotsKey(row.uuid));
    const levelLeft = (row) => Boolean(row) && plannedLevel(row) && !attempted.has(slotsKey(row.uuid));
    const unattempted = (row) => (row ? row.spells.filter((s) => plannedSpell(s) && !attempted.has(s.uuid)).length
      + (plannedDC(row) && !attempted.has(row.uuid) ? 1 : 0) + addsLeft(row) + usesLeft(row)
      + (slotsLeft(row) || levelLeft(row) ? 1 : 0) : 0);
    // The row less what this run attempted, which is what its plan still holds (see planOf). No row: nothing is left.
    const left = (row) => row && {
      ...row,
      spells: row.spells.filter((s) => plannedSpell(s) && !attempted.has(s.uuid)),
      dc: plannedDC(row) && !attempted.has(row.uuid) ? row.dc : { ...row.dc, setAbility: null, setBonus: null },
      attack: plannedAttack(row) && !attempted.has(row.uuid) ? row.attack : { ...row.attack, setBonus: null },
      level: levelLeft(row) ? row.level : null,
      list: {
        adds: plannedAdds(row).filter((add) => !attempted.has(addKey(row.uuid, add.name))),
        uses: plannedUses(row).filter((use) => !attempted.has(usesKey(use.uuid))),
        slots: slotsLeft(row) ? plannedSlots(row) : []
      }
    };
    for (const { actor, code, detail } of skipped) {
      const entry = audit.actors[actor];
      if (!entry) continue;
      entry.reasons.push(detail === undefined ? { code } : { code, detail });
      entry.status = A.STATUS.FLAGGED;
      entry.repairs = unattempted(rows.get(actor));
      entry.adds = addsLeft(rows.get(actor));
      entry.uses = usesLeft(rows.get(actor));
      entry.slots = slotsLeft(rows.get(actor));
      entry.level = levelLeft(rows.get(actor));
      if (attempted.has(actor)) Object.assign(entry, { dc: false, attack: false });
      const row = left(rows.get(actor));
      entry.plan = row ? A.planOf(row) : { spells: [], adds: [], uses: [], slots: [], dc: null, attack: null, level: null };
    }
    for (const status of Object.values(A.STATUS)) audit.counts[status] = 0;
    for (const entry of Object.values(audit.actors)) audit.counts[entry.status] += 1;
    await A.gmData.set("audit", audit);
    return audit.counts;
  };

  /**
   * Mark this run's stamp on a CPR repair the closing audit still plans,
   * `stillStale: true`, so a later audit flags the spell (`cpr-still-stale`)
   * instead of offering an update that changes nothing. The mark also records
   * `offered`, the module and version of the automation CPR offers now (a
   * fresh answer of the bridge), so that a later audit plans the repair again
   * once CPR offers another; CPR offering nothing records none, and the mark
   * then holds as a 0.4.0 one does. One small update of an item the snapshot
   * holds, made only while it carries this run's own CPR stamp. Best effort:
   * a failure is a warning, never a throw.
   */
  const markStillStale = async (uuid, run) => {
    try {
      const item = await fromUuid(uuid);
      const fix = item?.toObject().flags?.[A.ID]?.fix;
      if (fix?.run !== run || fix.action !== A.ACTION.CPR) throw new Error("it does not carry this run's CPR stamp");
      const bridge = A.cprBridge();
      const automation = bridge.usable ? await bridge.automation(item) : null;
      const mark = { [`flags.${A.ID}.fix.stillStale`]: true };
      if (automation?.found) mark[`flags.${A.ID}.fix.offered`] = { source: automation.source ?? null, version: automation.version ?? null };
      landed(await item.update(mark), "the still-stale mark");
    } catch (err) {
      console.warn(`Assayer | marking ${uuid} as still stale failed:`, err);
    }
  };

  /** What the run (scripts/fix-all.js) calls. Frozen. */
  A.fixWriters = Object.freeze({
    settleRiders, warnUnsettled, fixSpell, fixUses, fixDC, fixSlots, unmake, fixAdd, flagSkips, markStillStale
  });
})();
