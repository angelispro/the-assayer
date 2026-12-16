globalThis.Assayer ??= {};

// Revert last run, split out of apply.js (0.12.0). It reads the snapshot Fix All saved and puts back what that run wrote.
// It shares Fix All's lock (one run at a time, of either) and helpers through Assayer.applyKit, so apply.js loads first.
(() => {
  const A = globalThis.Assayer;
  const { lock, CASTING, NEVER_WRITTEN, addedBy, allLanded, bringBackEarlier, canonical, historyOf, isRecord,
    landed, liveElsewhere, pairsOf, progressOf, revertible, settleRiders, slotsKey, storedDC, storedLevel, unmake, warnUnsettled, writable } = A.applyKit ?? {};

  /* -------------------------------------------- */
  /*  Revert                                      */
  /* -------------------------------------------- */

  /**
   * Item data as the restore check compares it: through a JSON round trip,
   * which drops undefined-valued keys on both sides alike, without `_stats`
   * (the server rewrites it on every write) at the top level and on each
   * effect, and with every object's keys in sorted order, so data read back
   * from the snapshot file equals the same data however its keys are ordered.
   * `flags.dnd5e.riders` is left out entirely: it is bookkeeping dnd5e and
   * CPR rewrite on their own updates (see settleRiders), never a difference
   * this module reports; and a `flags.dnd5e` left empty without it is
   * absent too.
   */
  const comparable = (data) => {
    const copy = JSON.parse(JSON.stringify(data));
    delete copy._stats;
    for (const effect of copy.effects ?? []) delete effect._stats;
    const dnd5e = copy.flags?.dnd5e;
    if (isRecord(dnd5e)) {
      delete dnd5e.riders;
      if (Object.keys(dnd5e).length === 0) delete copy.flags.dnd5e;
    }
    return canonical(copy);
  };

  /** An item's effects (plain data) as Revert compares them with the snapshot's: in order, each without `_stats`. */
  const effectsOf = (effects) => canonical(JSON.parse(JSON.stringify(effects ?? [])).map(({ _stats, ...effect }) => effect));

  /**
   * Read an item back by its uuid after it was written: answered with
   * `tally`, plus a `mismatch` when what the world now holds does not equal
   * its snapshot.
   */
  const readBack = async (entry, tally) => {
    const now = await fromUuid(entry.uuid);
    if (now && comparable(now.toObject()) === comparable(entry.before)) return { tally };
    console.warn(`Assayer | ${entry.uuid} was ${tally}, but does not equal its snapshot`);
    return { tally, code: "mismatch" };
  };

  /**
   * A snapshot entry Revert must never write (defence in depth: no Fix All
   * puts one in a snapshot): warned about and answered as `not-restorable`.
   */
  const notRestorable = (uuid, why, name) => {
    console.warn(`Assayer | ${uuid} is not restored: ${why}`);
    return { code: "not-restorable", name };
  };

  /**
   * Put one snapshot item back, by its uuid. Only a spell whose parent is an
   * NPC (`writable`) is ever written; any other entry is
   * `not-restorable`. An item that already equals its `before` (never
   * reached by the run, put back by hand, or restored by an earlier attempt)
   * is counted as restored with nothing written, so no effect is deleted
   * along with whatever dnd5e hangs on it. Any other item is written only
   * when `ours(item)` says the run wrote it (see runRevert); otherwise it is
   * left as it is, gone or not, and answered as `leftAlone`. An item still
   * there is rewritten whole from its `before`; then, unless its effects
   * already equal the snapshot's (`_stats` aside), when no effect is touched,
   * its current effects all go and the snapshot's come back with their own
   * ids, because an item update does not carry effects; then its riders
   * are settled to the snapshot's, best effort (see settleRiders). An item
   * deleted since the run is recreated, with its id, on its own parent.
   * Either way it is then read
   * back by uuid, and one that differs is a `mismatch`, still counted.
   * Answers `{tally, code, unsettled, leftAlone, name}`: the count it adds
   * to, if any, its problem code, if any, whether its riders were left as
   * other modules keep them (never a problem), and whether it was left
   * alone, with its name. Never throws: a failure, or an entry with no data
   * to restore, is warned about and answered as `restore-failed`.
   * @param {object} entry  a snapshot item entry
   * @param {(item: object|null) => boolean} ours  whether the run wrote it, given the item as it is now (null: gone)
   */
  const restoreItem = async (entry, ours) => {
    try {
      if (!isRecord(entry.before)) throw new Error("its snapshot entry holds no data to restore");
      if (entry.before.type !== "spell") return notRestorable(entry.uuid, "its snapshot entry is not a spell");
      const item = await fromUuid(entry.uuid);
      if (!item) {
        if (!ours(null)) return { leftAlone: true, name: entry.before.name };
        const parent = await fromUuid(entry.parentUuid);
        if (!parent) return { code: "parent-gone" };
        if (!writable(parent)) return notRestorable(entry.uuid, "its parent is not an NPC");
        const made = await parent.createEmbeddedDocuments("Item", [structuredClone(entry.before)], { keepId: true });
        allLanded(made, 1, "the item's recreation");
        return await readBack(entry, "recreated");
      }
      if (!writable(item.parent)) return notRestorable(entry.uuid, "its parent is not an NPC");
      if (comparable(item.toObject()) === comparable(entry.before)) return { tally: "restored" };
      if (!ours(item)) return { leftAlone: true, name: item.name };
      // Effects that already equal the snapshot's are left as they are: deleted and made again, they would be new
      // effects to other modules' hooks, which write their own flags onto them.
      const sameEffects = effectsOf(item.toObject().effects) === effectsOf(entry.before.effects);
      const data = structuredClone(entry.before);
      delete data.effects;
      landed(await item.update(data, { diff: false, recursive: false }), "the restore");
      if (!sameEffects) {
        const ids = item.effects.map((e) => e.id);
        if (ids.length) allLanded(await item.deleteEmbeddedDocuments("ActiveEffect", ids), ids.length, "the effects' deletion");
        const effects = structuredClone(entry.before.effects ?? []);
        if (effects.length) {
          allLanded(await item.createEmbeddedDocuments("ActiveEffect", effects, { keepId: true }), effects.length, "the snapshot's effects");
        }
      }
      const settled = await settleRiders(item, entry.before.flags?.dnd5e);
      return { ...(await readBack(entry, "restored")), unsettled: !settled };
    } catch (err) {
      console.warn(`Assayer | restoring ${entry.uuid} failed:`, err);
      return { code: "restore-failed" };
    }
  };

  /**
   * Put one actor's STORED casting numbers back when the run planned a
   * casting-numbers write for it (`entry.dc`; an entry from 0.3.0 has no
   * `dc`, and every one of those was a DC's, so a missing `dc` reads as
   * planned), each pair whole when either of its two differs: the
   * spellcasting ability with the DC bonus, and the two spell attack bonuses
   * together, only when the run planned an attack write (`entry.attack`
   * true; see pairsOf). Casting numbers the run never planned are no part of
   * the entry, so they are neither written nor left alone. Its STORED caster
   * level, with the slots, when the run planned it (`entry.level` true; an
   * entry from 0.5.0 or earlier has no `level`, and puts back none) and the
   * stored level is no longer the snapshot's. And its STORED spell slots
   * when the entry holds them (`before.spells`; an entry without, as 0.3.0
   * wrote every one, restores no slots), level by level: only a level whose
   * override now differs from the snapshot's (no level, no override key and
   * a null override all reading as the same), which is the mark of a level
   * the run changed, is put back exactly as the snapshot stored it, key for
   * key: a level the snapshot does not hold is removed, a key its level does
   * not hold is removed (never written as null), and its remaining slots and
   * override are written back (a null override as null). A level whose
   * override is the snapshot's is never written, whatever its remaining
   * slots: slots spent or regained in play are never reset. The one
   * exception is an entry whose caster level the run wrote: it may have
   * refilled levels whose override it left unset, so there a level whose
   * remaining slots differ from the snapshot's is put back too, even when
   * the caster level is the snapshot's again already. One update of
   * whatever is put back, then the stored values of what was written read
   * back, key for key (a field holding undefined is absent: Foundry leaves a
   * field removed with `-=` in stored data that way), so an update Foundry
   * dropped is `restore-failed`.
   * Revert may restore any NPC (`writable`), a token's synthetic one too;
   * anything else, a player character above all, is `not-restorable`.
   * Values already equal to the snapshot are not written;
   * values that differ are written only when `ours` says the run wrote them
   * (`dc` for the casting numbers, and only while no GM keeps the DC;
   * `slots` for the slots and the caster level), and otherwise left as they
   * are and answered as `leftAlone`. Answers `{tally, code, leftAlone,
   * name}`: `tally` "restored" unless something was left alone and nothing
   * written, and `name` once the actor is found. Never throws.
   * @param {object} entry  a snapshot actor entry
   * @param {{dc: boolean, slots: boolean}} ours  whether the run wrote this actor's casting numbers, and its slots
   *   update (see runRevert)
   */
  const restoreActor = async (entry, ours) => {
    let name;
    try {
      const actor = await fromUuid(entry.uuid);
      if (!actor) return { code: "parent-gone" };
      name = actor.name;
      if (!writable(actor)) return notRestorable(entry.uuid, "it is not an NPC", name);
      const { spells } = entry.before;
      const dcPlanned = entry.dc !== false;
      const pairs = pairsOf(entry);
      const pairRestored = (pair) => {
        const now = storedDC(actor);
        return pair.every((key) => now[key] === entry.before[key]);
      };
      const dcRestored = () => pairs.every(pairRestored);
      const levelPlanned = entry.level === true;
      const casterLevelRestored = () => storedLevel(actor) === entry.before.level;
      const stored = (key) => actor._source.system.spells?.[key];
      // Every level the snapshot holds, and every one stored now: a level the run added is in the snapshot not at all.
      const levels = isRecord(spells) ? [...new Set([...Object.keys(spells), ...Object.keys(actor._source.system.spells ?? {})])] : [];
      const inSnapshot = (key) => Object.hasOwn(spells, key);
      // No level, no override key and a null override are the same override.
      const overrideOf = (slot) => slot?.override ?? null;
      // Whether a level's stored `field` is the snapshot's, key for key: a key the snapshot's level lacks must be absent.
      // A field holding undefined is absent: Foundry leaves a field removed with `-=` in stored data holding undefined.
      const has = (slot, field) => isRecord(slot) && slot[field] !== undefined;
      const sameField = (key, field) => (has(spells[key], field) ? has(stored(key), field) && stored(key)[field] === spells[key][field]
        : !has(stored(key), field));
      const levelRestored = (key) => (inSnapshot(key) ? sameField(key, "value") && sameField(key, "override") : stored(key) === undefined);
      const update = {};
      let leftAlone = false;
      // A DC its GM has kept since the run is theirs now, like one Fix All skipped, and its attack bonus with it.
      const dcBack = dcPlanned && !dcRestored();
      const dcOurs = ours.dc && !A.keepsDc(actor);
      if (dcBack) {
        if (dcOurs) for (const pair of pairs.filter((p) => !pairRestored(p))) for (const key of pair) update[CASTING[key]] = entry.before[key];
        else leftAlone = true;
      }
      // The caster level goes back with the slots: the run wrote it in their update.
      const casterLevelBack = levelPlanned && !casterLevelRestored();
      if (casterLevelBack) {
        if (ours.slots) update["system.attributes.spell.level"] = entry.before.level;
        else leftAlone = true;
      }
      // The levels the run changed: their override is no longer the snapshot's. A run that set the caster level may also
      // have refilled a level whose override it left unset, so a level whose remaining slots are no longer the snapshot's
      // goes back too, whether or not the level itself still needs putting back (set back by hand, or by an earlier try).
      const refilled = levelPlanned && ours.slots;
      const valueOf = (slot) => (has(slot, "value") ? slot.value : undefined);
      const changed = levels.filter((key) => overrideOf(stored(key)) !== overrideOf(spells[key])
        || (refilled && valueOf(stored(key)) !== valueOf(spells[key])));
      if (changed.length) {
        if (ours.slots) {
          for (const key of changed) {
            // A level the snapshot does not hold goes; a key its level does not hold goes too, never written as null.
            if (!inSnapshot(key)) {
              update[`system.spells.-=${key}`] = null;
              continue;
            }
            for (const field of ["value", "override"]) {
              if (has(spells[key], field)) update[`system.spells.${key}.${field}`] = spells[key][field];
              else update[`system.spells.${key}.-=${field}`] = null;
            }
          }
        } else leftAlone = true;
      }
      const writes = Object.keys(update).length > 0;
      if (writes) {
        await actor.update(update);
        // Only what was written is read back: a kept DC left alone beside restored slots is no failure.
        if (dcBack && dcOurs && !dcRestored()) throw new Error("Foundry dropped the DC restore");
        if (ours.slots && (!changed.every(levelRestored) || (casterLevelBack && !casterLevelRestored()))) {
          throw new Error("Foundry dropped the slot restore");
        }
      }
      return { ...(writes || !leftAlone ? { tally: "restored" } : {}), leftAlone, name };
    } catch (err) {
      console.warn(`Assayer | restoring the DC or spell slots of ${entry.uuid} failed:`, err);
      return { code: "restore-failed", name };
    }
  };

  /**
   * Delete the spells a run added to one NPC: every spell on it that carries
   * the run's own add mark, edited since or not, since it did not exist
   * before the run. A spell made from one of the NPC's planned adds'
   * sources that does not carry the mark is never deleted: it may be the
   * GM's, or one the run made and could not mark (cut short between CPR's
   * update and the put-back, or a failed clean-up; see unmake), and it is
   * named in `leftAlone` so a person can tell. An actor that is gone (its
   * spells went with it) or that Revert may not write has nothing removed.
   * Answers `{removed, leftAlone, code, name}`: how many were deleted, the
   * spells left as they are, `restore-failed` when the deletion threw or
   * Foundry dropped it, and the actor's name once found. Never throws.
   * @param {string} uuid  a snapshot add's `parentUuid`
   * @param {string} run  the run's id
   * @param {string[]} sources  the `source` of each of the snapshot's adds on this NPC
   */
  const removeAdded = async (uuid, run, sources) => {
    let name;
    const leftAlone = [];
    try {
      const actor = await fromUuid(uuid);
      if (!writable(actor)) return { removed: 0, leftAlone };
      name = actor.name;
      const ids = [];
      for (const item of actor.items.filter((i) => i.type === "spell")) {
        const data = item.toObject();
        if (addedBy(data, run)) ids.push(item.id);
        else if (sources.some((source) => A.madeFrom(data, source))) leftAlone.push({ uuid: item.uuid, name: item.name });
      }
      if (ids.length) allLanded(await actor.deleteEmbeddedDocuments("Item", ids), ids.length, "the added spells' deletion");
      return { removed: ids.length, leftAlone, name };
    } catch (err) {
      console.warn(`Assayer | removing the spells run ${run} added to ${uuid} failed:`, err);
      return { removed: 0, leftAlone, code: "restore-failed", name };
    }
  };

  /** Steps 1 to 7 of Revert; see revertLastRun. */
  const runRevert = async (onProgress) => {
    // 1. Only a run with a saved snapshot, done or cut short, and never one already reverted.
    const lastRun = A.gmData.get("lastRun");
    if (!revertible(lastRun)) throw new Error("no-run");

    // 2. The snapshot, read back from the server. A read that fails rejects here, with nothing changed, and
    // so does a snapshot another world saved.
    const snapshot = await A._readSnapshot(lastRun.snapshotPath);
    if (snapshot.world != null && snapshot.world !== game.world.id) throw new Error("wrong-world");
    const at = new Date().toISOString();
    const result = { restored: 0, recreated: 0, removed: 0, problems: [], ridersUnsettled: 0, leftAlone: [] };
    const settle = (uuid, { tally, code, unsettled, leftAlone, name }) => {
      if (tally) result[tally] += 1;
      if (code) result.problems.push({ uuid, code });
      if (unsettled) result.ridersUnsettled += 1;
      if (leftAlone) result.leftAlone.push({ uuid, name });
    };
    // Each NPC the run planned adds on, once, with the sources of those adds. A snapshot from 0.3.0 has no adds.
    const parents = new Map();
    for (const entry of snapshot.adds ?? []) parents.set(entry.parentUuid, [...(parents.get(entry.parentUuid) ?? []), entry.source]);
    const attempted = progressOf(onProgress, parents.size + snapshot.items.length + snapshot.actors.length);

    // What the run wrote, and so what may be written back. A finished run's skips name what it never wrote:
    // a document edited while it ran, and a spell CPR declined (a failed repair may have landed part of its
    // writes, so it is not among them). A run cut short has no skips stored: only a spell that carries its
    // own stamp is written back, and one that is gone is never recreated. A restore lands its data first,
    // which takes the stamp with it, so a spell an earlier, incomplete revert of this run failed to restore
    // (`reverted.failed`) counts as the run's too. The run leaves no mark on an actor, so its DC entries are
    // restored as ever. A skip names an actor's DC by its uuid and its slots by their key (see slotsKey), so
    // a DC the run never wrote never blocks the restore of its slots, nor the other way round; a limit skipped
    // under its spell's uuid names a spell nothing of the run wrote (see runFix).
    const cutShort = lastRun.state === "running";
    const unwritten = new Set((lastRun.skipped ?? []).filter((s) => NEVER_WRITTEN.includes(s.code)).map((s) => s.uuid));
    const failedBefore = lastRun.reverted?.complete === false && Array.isArray(lastRun.reverted.failed) ? lastRun.reverted.failed : [];
    const stampOf = (item) => item?.toObject().flags?.[A.ID]?.fix?.run;

    // 3. The spells the run added, first, each NPC in its own try. An added spell has no snapshot entry to
    // compare with: it is the run's when it carries the run's add mark, for a finished run and a cut-short
    // run alike, and a skipped add (named by its key, never a document's uuid) never blocks a restore. One
    // made from an add's source without the mark is left alone, and named.
    for (const [uuid, sources] of parents) {
      const { removed, leftAlone, code, name } = await removeAdded(uuid, lastRun.run, sources);
      result.removed += removed;
      result.leftAlone.push(...leftAlone);
      if (code) result.problems.push({ uuid, code });
      await attempted(uuid, name ?? uuid, "spells");
    }

    // 4. Each item entry, in snapshot order, in its own try.
    for (const entry of snapshot.items) {
      const ours = (item) => !unwritten.has(entry.uuid)
        && (!cutShort || stampOf(item) === lastRun.run || failedBefore.includes(entry.uuid));
      settle(entry.uuid, await restoreItem(entry, ours));
      await attempted(entry.uuid, entry.before?.name ?? entry.uuid, "spells");
    }

    // 5. Then each actor entry, in its own try.
    for (const entry of snapshot.actors) {
      const outcome = await restoreActor(entry, { dc: !unwritten.has(entry.uuid), slots: !unwritten.has(slotsKey(entry.uuid)) });
      settle(entry.uuid, outcome);
      await attempted(entry.uuid, outcome.name ?? entry.uuid, "dc");
    }

    // 6. Every entry was attempted. The run is reverted only when nothing failed that a retry could put
    // right (a parent gone, a mismatch or an entry that is not restorable it cannot, and a document left
    // alone is no failure); otherwise it keeps its state, so the revert can be run again. A throw before
    // this point leaves lastRun as it was, for the same reason. A complete revert brings the newest earlier
    // run back as lastRun, so Revert can undo that one next.
    const { restored, recreated, removed, problems, ridersUnsettled } = result;
    const leftAlone = result.leftAlone.length;
    result.complete = !problems.some((p) => p.code === "restore-failed");
    warnUnsettled(ridersUnsettled);
    // A settings write that failed half-way can have left this run on history too: it is never brought back
    // over itself, and the list without it is what is stored.
    const kept = historyOf();
    const history = kept.filter((earlier) => earlier?.run !== lastRun.run);
    if (result.complete && history.length) {
      await bringBackEarlier(history,
        { lastReverted: { run: lastRun.run, at, restored, recreated, removed, problems: problems.length, ridersUnsettled, leftAlone } });
      result.earlier = history.length - 1;
    } else {
      // An incomplete revert keeps every uuid that failed so far, so a retry of a run cut short still writes them.
      const failed = [...new Set([...failedBefore, ...problems.filter((p) => p.code === "restore-failed").map((p) => p.uuid)])];
      await A.gmData.set("lastRun", {
        ...lastRun,
        ...(result.complete ? { state: "reverted" } : {}),
        reverted: { at, restored, recreated, removed, problems: problems.length, complete: result.complete, ridersUnsettled, leftAlone,
          ...(result.complete ? {} : { failed }) }
      });
      if (history.length !== kept.length) await A.gmData.set("history", history);
      result.earlier = history.length;
    }

    // 7. A fresh audit of the world as it now is. One that fails is only a warning: the revert has ended.
    try {
      await A.runAudit();
    } catch (err) {
      const outcome = result.complete ? "reverted" : "only partly reverted";
      console.warn(`Assayer | run ${lastRun.run} was ${outcome}, but the audit after it failed:`, err);
    }
    return result;
  };

  /**
   * Revert last run: every document the last run wrote put back from its
   * snapshot, so the world returns to how it was before that Fix All, and
   * nothing the run did not write is touched. The order:
   *   0. a GM only, never while another GM's run is live, and one run at a
   *      time in this client, shared with Fix All;
   *   1. a run with a saved snapshot, done or cut short, or `no-run`;
   *   2. the snapshot read back from the server, or the revert rejects
   *      with nothing changed; a snapshot naming another world rejects as
   *      `wrong-world`, again with nothing changed;
   *   3. on each NPC the snapshot's adds name, every spell carrying the
   *      run's add mark deleted (see removeAdded);
   *   4. each item entry in snapshot order: rewritten whole, its effects
   *      too when they no longer equal the snapshot's, or recreated on its
   *      parent when it is gone;
   *   5. each actor entry: its stored casting numbers where the run
   *      planned a casting-numbers write, its stored caster level where it
   *      planned one, and, when the entry holds slots, the stored slots of
   *      each level the run changed (see restoreActor);
   *   6. `lastRun` records the counts, and the run as reverted when the
   *      revert is complete; or, when it is complete and `history` keeps an
   *      earlier run, the newest of those becomes `lastRun`, with this
   *      revert's counts as its `lastReverted`, so Revert can undo it next;
   *   7. a fresh audit, and the result returned.
   * A spell the run added is found by its mark alone, for a finished run
   * and a run cut short alike, and deleted even when edited since: it did
   * not exist before the run. A spell made from an add's source that lacks
   * the mark is never deleted, and is named in `leftAlone` (see
   * removeAdded). A snapshot with no `adds` (0.3.0) removes none.
   * What the run did not write is left as it is, and named in `leftAlone`
   * when it no longer equals its snapshot: for a finished run, each entry it
   * skipped as `changed-since-snapshot` or `cpr-declined`; for a run cut
   * short, which stored no skips, each item that does not carry the run's
   * own stamp, unless an earlier, incomplete revert of it failed to restore
   * that item (gone or not; the run leaves no mark on an actor, so its DC
   * and slot entries are restored). A finished run's skipped slot
   * correction is named by its key (see slotsKey), so it leaves the slots
   * alone and never the DC, nor a skipped DC the slots. An entry that
   * already equals its snapshot is counted as restored either way, with
   * nothing written. An incomplete
   * revert stores, in `lastRun.reverted.failed`, the uuid of every entry
   * that was `restore-failed` in it or in an earlier incomplete attempt.
   * An entry whose parent no longer exists is `parent-gone`, one whose
   * write threw or was dropped `restore-failed`, one that landed but does
   * not equal its snapshot `mismatch` (and still restored), and one that is
   * not a spell, or whose actor is not an NPC, `not-restorable`
   * (never written); the revert goes on. Any `restore-failed` leaves the
   * revert incomplete and the run in the state it had, so the revert can be
   * run again; a retry cannot fix the others, so they do not, and neither
   * does a document left alone. A throw outside any one entry leaves
   * `lastRun` as it was and rejects, for the same reason. A retry is safe:
   * writing a snapshot entry over data that already equals it changes
   * nothing.
   * @param {{onProgress?: (p: {done: number, total: number, name: string, phase: "spells"|"dc"}) => void}} [options]
   *   `onProgress` is called once per entry, and once per NPC added to (phase "spells")
   * @returns {Promise<{restored: number, recreated: number, removed: number, problems: {uuid: string, code: string}[],
   *   complete: boolean, earlier: number, ridersUnsettled: number, leftAlone: {uuid: string, name: string}[]}>}
   *   `restored` counts restored items and actor entries; `recreated` items
   *   made again; `removed` the added spells deleted (also kept in
   *   `lastRun.reverted` or `lastReverted`); `problems` in the order met,
   *   an NPC whose added spells could not be deleted first, then items; `complete`
   *   false when any is `restore-failed`; `earlier` the runs still in
   *   `history` after this revert; `ridersUnsettled` the restored items
   *   whose riders other modules kept as they keep them (never a problem;
   *   one warning for the revert, also kept in `lastRun.reverted`);
   *   `leftAlone` the documents left as they are because the run did not
   *   write them, or a spell made from an add's source it could not mark,
   *   in the order met (never a problem; their count is kept in
   *   `lastRun.reverted` or `lastReverted`)
   */
  A.revertLastRun = async ({ onProgress } = {}) => {
    // apply.js did not load (a cached old file list): refuse with nothing touched rather than half-run.
    if (!lock) throw new Error("apply-missing");
    // 0. A GM only, never under another GM's live run, and one run at a time here, of either Fix All or Revert.
    if (!game.user.isGM) throw new Error("gm-only");
    if (liveElsewhere(A.gmData.get("lastRun"))) throw new Error("already-running");
    if (lock.running) throw new Error("already-running");
    lock.running = true;
    try {
      return await runRevert(onProgress);
    } finally {
      lock.running = false;
    }
  };
})();
