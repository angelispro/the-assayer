globalThis.Assayer ??= {};

// Fix All itself: the run that takes the snapshot, writes every planned repair and records the run for Revert.
// Split from apply.js in 0.12.1. Foundry loads every module script in one shared scope, so nothing is declared at
// the top level; what this file needs comes from the frozen kits the files before it publish.
(() => {
  const A = globalThis.Assayer;
  const {
    isRecord, canonical, plannedSpell, plannedDC, plannedAdds, plannedUses, plannedSlotsUpdate, addKey,
    usesKey, slotsKey, addedBy, CASTING, pairsOf, storedDC, storedLevel, writable, KINDS, YIELD_EVERY, lock,
    liveElsewhere, NEVER_WRITTEN, revertible, historyOf, keepEarlier, trimHistory, bringBackEarlier, landed,
    allLanded
  } = A.applyCore;
  const {
    settleRiders, warnUnsettled, fixSpell, fixUses, fixDC, fixSlots, unmake, fixAdd, flagSkips, markStillStale
  } = A.fixWriters;

  /**
   * Counts attempted writes (written or skipped) for `onProgress`, and after
   * every 10th but the last yields a real macrotask, as runAudit does, so the
   * progress bar can repaint during a large run. A progress report that
   * throws is warned about; it never stops the run part-way.
   */
  const progressOf = (onProgress, total) => {
    let done = 0;
    return async (uuid, name, phase) => {
      done += 1;
      try {
        onProgress?.({ done, total, name, phase });
      } catch (err) {
        console.warn(`Assayer | reporting progress on ${uuid} failed; the run goes on:`, err);
      }
      if (done % YIELD_EVERY === 0 && done < total) await new Promise((resolve) => setTimeout(resolve, 0));
    };
  };

  /**
   * Whether a finished run changed nothing: no write counted (after the
   * closing audit's net), and no repair that failed, since a failed repair
   * may have landed part of its writes (an SRD replacement whose stamp was
   * dropped, say) and only this run's snapshot could put that back.
   */
  const changedNothing = (result) => result.written.cpr + result.written.srd + result.written.dc + result.written.added
    + result.written.uses + result.written.slots === 0
    && !result.skipped.some((s) => s.code === "fix-failed");

  /**
   * Store a run that changed nothing without letting it take the revert
   * point. The newest earlier run comes back as `lastRun`, carrying this
   * run's summary as `noop`; with no earlier run, this run is stored as
   * reverted, with its skips, as there is nothing to undo. Its snapshot
   * stays on the server either way.
   */
  const standAside = async (result) => {
    const history = historyOf();
    if (!history.length) return A.gmData.set("lastRun", { ...result, state: "reverted" });
    await bringBackEarlier(history, { noop: { run: result.run, at: result.at, skipped: result.skipped.length } });
  };

  /**
   * An audit's plan in the counts the console's Fix All confirm shows: the
   * spells with a planned repair, the actors with any planned write, the
   * planned casting-numbers writes (a DC, an attack bonus or both, one per
   * actor), the planned adds, the planned limit corrections, and the actors
   * with a planned slots update (slots, a caster level or both).
   */
  const planCounts = (audit) => ({
    spells: audit.rows.reduce((n, row) => n + row.spells.filter(plannedSpell).length, 0),
    actors: audit.rows.filter((row) => plannedDC(row) || row.spells.some(plannedSpell) || plannedAdds(row).length > 0
      || plannedUses(row).length > 0 || plannedSlotsUpdate(row)).length,
    dcs: audit.rows.filter(plannedDC).length,
    adds: audit.rows.reduce((n, row) => n + plannedAdds(row).length, 0),
    uses: audit.rows.reduce((n, row) => n + plannedUses(row).length, 0),
    slots: audit.rows.filter(plannedSlotsUpdate).length
  });

  /** Steps 1 to 8 of Fix All; see fixAll. */
  const runFix = async (onProgress, expect, only = null) => {
    // 1. A CPR whose API changed is never called, so the run is refused before anything happens.
    const bridge = A.cprBridge();
    if (bridge.active && !bridge.usable) throw new Error("cpr-api-changed");

    // 2. A fresh audit: the world may have moved on since any earlier one. When the GM confirmed counts,
    // a fresh plan with other counts refuses the run here, before the snapshot: the confirmed plan is the
    // written plan. A count the confirmed plan does not name (an older console's) is read as 0. The fresh
    // audit is stored by now, so the console shows its counts.
    const before = await A.runAudit({ only });
    if (expect) {
      const plan = planCounts(before);
      if (Object.keys(plan).some((key) => plan[key] !== (expect[key] ?? 0))) throw new Error("plan-changed");
    }
    const srd = await A.srdIndex();

    // 3. The snapshot, saved and read back before the first write. Either
    // step rejecting ends the run here, with no document touched.
    const run = A.newRunId();
    const at = new Date().toISOString();
    const snapshot = await A.buildSnapshot(before, run);
    const snapshotPath = await A.saveSnapshot(snapshot);

    // 4. From here on the run can be reverted, and the setting says so, and whose run it is. The run it
    // takes over from is kept first, while that one can still be reverted, so no run is ever orphaned.
    // Another GM's run may have gone live while this one audited and saved its snapshot: then this run
    // stops here, with nothing written (its snapshot file stays on the server).
    const by = game.user.id;
    const previous = A.gmData.get("lastRun");
    if (liveElsewhere(previous)) throw new Error("already-running");
    if (revertible(previous)) await keepEarlier(previous);
    await A.gmData.set("lastRun", { run, at, state: "running", snapshotPath, by });
    const result = {
      run, at, state: "done", snapshotPath, by, before: before.counts, after: null,
      ...(only ? { only: { uuid: before.rows[0]?.uuid ?? (only.uuid ?? only), name: before.rows[0]?.name ?? only.name ?? "" } } : {}),
      written: { cpr: 0, srd: 0, dc: 0, added: 0, uses: 0, slots: 0 }, skipped: [], ridersUnsettled: 0
    };
    // Each attempt is `{ uuid, name, actor, detail?, tally, key? }`; `tally` names its `written` count, and
    // `key`, when given, is what the closing audit plans it under (otherwise its uuid).
    const skipped = [];
    const wrote = [];
    const record = (attempt, code) => {
      if (code) skipped.push({ ...attempt, code });
      else {
        result.written[attempt.tally] += 1;
        wrote.push(attempt);
      }
    };
    try {
      // The same helpers chose what the snapshot holds, so the writes can never go beyond it.
      const rows = KINDS.flatMap((kind) => before.rows.filter((row) => row.kind === kind));
      const adds = rows.flatMap((row) => plannedAdds(row).map((add) => ({ row, add, key: addKey(row.uuid, add.name) })));
      const spells = rows.flatMap((row) => row.spells.filter(plannedSpell).map((spell) => ({ row, spell })));
      const uses = rows.flatMap((row) => plannedUses(row).map((use) => ({ row, use })));
      const dcs = rows.filter(plannedDC);
      const slotted = rows.filter(plannedSlotsUpdate);
      const listed = new Map(snapshot.adds.map((entry) => [addKey(entry.parentUuid, entry.name), entry]));
      const items = new Map(snapshot.items.map((entry) => [entry.uuid, entry]));
      const actors = new Map(snapshot.actors.map((entry) => [entry.uuid, entry]));
      const tried = new Set([...adds.map(({ key }) => key), ...spells.map(({ spell }) => spell.uuid),
        ...uses.map(({ use }) => usesKey(use.uuid)), ...dcs.map((row) => row.uuid), ...slotted.map((row) => slotsKey(row.uuid))]);
      const attempted = progressOf(onProgress, adds.length + spells.length + uses.length + dcs.length + slotted.length);
      // Each spell repair's code, by uuid: null when it was written.
      const repaired = new Map();

      // 5a. Each planned add, world rows first, then pack; a token row never has one. First, so the spell
      // repairs and the closing audit after them see the NPC with the spells its text lists.
      for (const { row, add, key } of adds) {
        const code = await fixAdd(row, add, listed.get(key), { bridge, run, at });
        record({ uuid: key, name: add.name, actor: row.uuid, detail: add.name, tally: "added" }, code);
        await attempted(key, add.name, "spells");
      }

      // 5. Each planned spell, world rows first, then pack, then token.
      for (const { row, spell } of spells) {
        const { code, unsettled } = await fixSpell(spell, items.get(spell.uuid), { bridge, srd, run, at });
        if (unsettled) result.ridersUnsettled += 1;
        repaired.set(spell.uuid, code);
        record({ uuid: spell.uuid, name: spell.name, actor: row.uuid, detail: spell.name, tally: spell.action }, code);
        await attempted(spell.uuid, spell.name, "spells");
      }

      // 5b. Each planned per-day limit, after the repairs, so a spell the run just repaired is corrected as
      // the repair left it; a token row never has one. A limit on a spell whose repair was skipped or failed
      // is skipped with it, under that one skip: the spell is named, and its actor flagged, once. A skip of
      // the limit's own names the spell's uuid only while nothing else of this run wrote the spell (Revert
      // never writes back a spell skipped under its uuid); once its repair was written, the skip is named by
      // its key, so Revert still restores it.
      for (const { row, use } of uses) {
        // Undefined: no repair was planned; null: it was written; otherwise the code it was skipped with.
        const repair = repaired.get(use.uuid);
        if (!repair) {
          const repairedIt = repair === null;
          const code = await fixUses(use, items.get(use.uuid), repairedIt, { run, at });
          record({ uuid: repairedIt ? usesKey(use.uuid) : use.uuid, key: usesKey(use.uuid), name: use.name, actor: row.uuid,
            detail: use.name, tally: "uses" }, code);
        }
        await attempted(use.uuid, use.name, "spells");
      }

      // 6. Each planned casting-numbers write (a DC, an attack bonus or both). A token row never has one: its DC and
      // attack are its base actor's.
      for (const row of dcs) {
        const code = await fixDC(row, actors.get(row.uuid));
        record({ uuid: row.uuid, name: row.name, actor: row.uuid, tally: "dc" }, code);
        await attempted(row.uuid, row.name, "dc");
      }

      // 6b. Each planned slots update (slots, a caster level or both), named by its key (see slotsKey). A token row never
      // has one either.
      for (const row of slotted) {
        const code = await fixSlots(row, actors.get(row.uuid));
        record({ uuid: slotsKey(row.uuid), name: row.name, actor: row.uuid, tally: "slots" }, code);
        await attempted(row.uuid, row.name, "slots");
      }

      // 7. The closing audit. A write it still plans did not take, though nothing said so (a veto
      // inside CPR's own update, say): it is a failed fix, not a written one. An add it still plans
      // is one for the same NPC and name; a limit or slots update, one for the same spell or actor.
      // Then every skip is flagged for a person.
      const after = await A.runAudit({ only });
      const stillPlanned = new Set(after.rows.flatMap((row) => [
        ...plannedAdds(row).map((add) => addKey(row.uuid, add.name)),
        ...row.spells.filter(plannedSpell).map((spell) => spell.uuid),
        ...plannedUses(row).map((use) => usesKey(use.uuid)),
        ...(plannedDC(row) ? [row.uuid] : []),
        ...(plannedSlotsUpdate(row) ? [slotsKey(row.uuid)] : [])
      ]));
      for (const attempt of wrote.filter((w) => stillPlanned.has(w.key ?? w.uuid))) {
        console.warn(`Assayer | ${attempt.uuid} was written, but the closing audit still plans its repair; flagged`);
        result.written[attempt.tally] -= 1;
        skipped.push({ ...attempt, code: "fix-failed" });
        // CPR ran its update and still calls the spell stale: say so on its stamp, so it is not offered again.
        if (attempt.tally === A.ACTION.CPR) await markStillStale(attempt.uuid, run);
      }
      result.after = await flagSkips(skipped, after, tried);
    } finally {
      // 8. Done, even when a step above threw: the snapshot is saved, so Revert must stay possible. A run
      // that changed nothing does not take the revert point from the run before it; one that does take
      // it keeps at most HISTORY_CAP runs behind it.
      result.skipped = skipped.map(({ uuid, name, code }) => ({ uuid, name, code }));
      warnUnsettled(result.ridersUnsettled);
      if (changedNothing(result)) await standAside(result);
      else {
        await A.gmData.set("lastRun", result);
        await trimHistory();
      }
    }
    return result;
  };

  /**
   * Fix All: every planned spell add, spell repair, limit correction,
   * casting-numbers write (DC and spell attack bonus) and slots update
   * (slots and caster level) of a fresh audit, after a verified snapshot,
   * each document written only while it still equals that snapshot. The
   * order is the safety property:
   *   0. a GM only, never while another GM's run is live, and one run at a
   *      time in this client;
   *   1. a CPR whose API changed refuses the run (`cpr-api-changed`);
   *   2. a fresh audit, never an earlier one; given `expect`, a fresh plan
   *      whose counts differ refuses the run (`plan-changed`), with nothing
   *      saved or written;
   *   3. the snapshot built, saved and verified, or the run ends with
   *      nothing touched;
   *   4. `lastRun` read again: another GM's run that went live meanwhile
   *      refuses this one (`already-running`) with nothing written;
   *      otherwise the run it holds goes onto `history` while it can still
   *      be reverted, then `lastRun` records this run as running, with its
   *      snapshot's path and this user's id (`by`, kept in the final record);
   *   5a. the adds: each spell created on its NPC with the run's mark, then
   *      CPR's update when CPR automates it, each in its own try (see fixAdd);
   *   5. the spells: CPR or SRD, then the stamp, each in its own try;
   *   5b. the per-day limits, each in its own try (see fixUses);
   *   6. the casting-numbers writes, each in its own try (see fixDC);
   *   6b. the slots updates, each in its own try (see fixSlots);
   *   7. a closing audit: a write it still plans is moved from `written`
   *      to `fix-failed` (a CPR repair also gets `stillStale` on its stamp;
   *      see markStillStale), and each skip is flagged on its actor;
   *   8. `lastRun` records the run as done, `history` is trimmed to
   *      HISTORY_CAP, and the run is returned.
   * A spell, DC or actor's slots that no longer equal the snapshot are skipped as
   * `changed-since-snapshot`, and so is an add whose spell the NPC already
   * has; one CPR would not update as `cpr-declined`, one that threw or
   * whose write Foundry dropped as `fix-failed`; the run goes on. A limit
   * on a spell whose repair was skipped or failed is skipped with it, under
   * the repair's one skip. A skipped add is named by its key (see addKey),
   * never a document's uuid, and so is a skipped slot correction (see slotsKey) and a skipped
   * limit on a spell the run wrote otherwise (see usesKey). Once the
   * snapshot is saved, `lastRun` ends as done whatever happens, so Revert stays
   * possible, and an error past that point is rethrown after it is stored
   * (with what was written, and `after` null if the closing audit did not
   * finish). The one exception is a run that changed nothing (see
   * changedNothing): it hands the revert point back (see standAside).
   * @param {{onProgress?: (p: {done: number, total: number, name: string, phase: "spells"|"dc"|"slots"}) => void,
   *   expect?: {spells: number, actors: number, dcs: number, adds?: number, uses?: number, slots?: number}}} [options]
   *   `onProgress` is called once per attempted write (an add's and a limit's phase is "spells", a slot
   *   correction's "slots"); `expect` is the plan
   *   the GM confirmed, in the counts the console's confirm shows (see
   *   planCounts), a count it leaves out read as 0. Left out (the tools leave it out), the fresh plan is run
   *   whatever its counts.
   * @returns {Promise<{run: string, at: string, state: "done", snapshotPath: string, by: string,
   *   before: object, after: object,
   *   written: {cpr: number, srd: number, dc: number, added: number, uses: number, slots: number},
   *   skipped: {uuid: string, name: string, code: string}[], ridersUnsettled: number}>}  the run as it ran;
   *   stored as `lastRun` unless it changed nothing. `written.slots` counts actors, as planCounts does.
   *   `ridersUnsettled` counts the SRD repairs whose riders
   *   other modules kept as they keep them (see settleRiders): still written, with one warning for the run
   */
  A.fixAll = async ({ onProgress, expect, only = null } = {}) => {
    // 0. A GM only, never under another GM's live run, and one run at a time here.
    if (!game.user.isGM) throw new Error("gm-only");
    if (liveElsewhere(A.gmData.get("lastRun"))) throw new Error("already-running");
    if (lock.running) throw new Error("already-running");
    lock.running = true;
    try {
      return await runFix(onProgress, expect, only);
    } finally {
      lock.running = false;
    }
  };

  /**
   * What Revert (scripts/revert.js) shares with Fix All: the one-at-a-time lock and the helpers both halves read the
   * snapshot and the run records with. Frozen, and on the namespace so tests can reach the risky parts directly.
   */
  A.applyKit = Object.freeze({ lock, CASTING, NEVER_WRITTEN, addedBy, allLanded, bringBackEarlier, canonical, historyOf, isRecord,
    landed, liveElsewhere, pairsOf, progressOf, revertible, settleRiders, slotsKey, storedDC, storedLevel, unmake, warnUnsettled, writable });
})();
