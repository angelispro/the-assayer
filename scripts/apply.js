globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  /**
   * What an SRD repair keeps from the spell it replaces: identity, placement,
   * the GM's prose, how this creature casts it, the flags other modules and
   * this one key on, and the link of a spell dnd5e cached from a Cast
   * activity. Everything else comes from the SRD.
   */
  const KEEP = [
    "_id", "name", "img", "folder", "sort", "ownership",
    "system.description.value", "system.description.chat",
    "system.prepared", "system.method", "system.preparation", "system.uses", "system.materials",
    "system.source", "system.sourceClass", "system.ability",
    "flags.ddbimporter", "flags.tidy5e-sheet", "flags.core.sourceId", "flags.the-assayer", "flags.dnd5e.cachedFor"
  ];

  const isObject = (v) => v !== null && typeof v === "object";
  /** A plain record: an object that is not an array. */
  const isRecord = (v) => isObject(v) && !Array.isArray(v);

  /** JSON with every object's keys in sorted order, so equal data gives equal text however its keys are ordered. */
  const canonical = (data) => JSON.stringify(data, (key, value) => (isRecord(value)
    ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]]))
    : value));

  /**
   * An item's `flags.dnd5e.riders` as dnd5e means them: each list a set
   * (sorted, no repeats), a key whose list is empty or missing left out,
   * and null when no id is left at all. dnd5e itself stores only the
   * lists with something in them, so `{ activity: [x], effect: [] }` and
   * `{ activity: [x] }` are the same riders.
   */
  const ridersOf = (riders) => {
    if (!isRecord(riders)) return null;
    const lists = Object.entries(riders).filter(([, ids]) => Array.isArray(ids) && ids.length > 0)
      .map(([key, ids]) => [key, [...new Set(ids)].sort()]);
    return lists.length ? Object.fromEntries(lists) : null;
  };

  /** Whether two riders values are the same riders, read as `ridersOf` reads them. */
  const sameRiders = (a, b) => canonical(ridersOf(a)) === canonical(ridersOf(b));

  const getPath = (data, path) => path.split(".").reduce((at, key) => (isObject(at) ? at[key] : undefined), data);

  /** Set a dotted path, creating the objects on the way that are not there yet. */
  const setPath = (data, path, value) => {
    const keys = path.split(".");
    const last = keys.pop();
    let at = data;
    for (const key of keys) {
      if (!isObject(at[key])) at[key] = {};
      at = at[key];
    }
    at[last] = value;
  };

  /** An activity's own item-use consumption target, if it has one (plain data). */
  const itemUsesTarget = (activity) => {
    const targets = activity?.consumption?.targets;
    return Array.isArray(targets) ? targets.find((t) => t?.type === "itemUses") : undefined;
  };

  /**
   * The data that turns a drifted spell into its SRD version: a deep copy of
   * the SRD spell without its `_id` and `effects`, with every KEEP path that
   * `current` has (any value but undefined, so a null folder stays null)
   * copied over from `current`, and `_stats.compendiumSource` naming the SRD
   * spell.
   *
   * Two things the SRD spell lacks are carried over so the repair does not
   * quietly break the creature's casting. dnd5e spends an item's uses only
   * through an `itemUses` consumption target, which SRD activities never
   * have: when any activity of `current` has one, a copy of the first is
   * added to every casting SRD activity (`consumption.spellSlot` true, as
   * dnd5e itself decides) without one of its own, so a kept X/day counter is
   * still spent and a follow-up activity spends nothing. And a spell dnd5e
   * cached from a Cast activity is tied to it by `flags.dnd5e.cachedFor` (a
   * KEEP path) and an enchantment effect on the spell: `keepEffectIds` names
   * those effects, which the write must leave in place, and no SRD effect
   * with one of those ids is returned to be created.
   *
   * Effects come back apart because an item update does not carry them.
   * Pure: both inputs are left as they were, and nothing returned is shared
   * with them.
   * @param {object} current  the spell's own data (toObject())
   * @param {object} srd      the SRD spell's data (toObject())
   * @param {string} srdUuid  the SRD spell's uuid
   * @returns {{update: object, effects: object[], keepEffectIds: string[]}}
   *   `effects` are the SRD effects to create; `keepEffectIds` the ids of the
   *   current effects that must not be deleted
   */
  A.srdReplacement = (current, srd, srdUuid) => {
    const update = structuredClone(srd);
    delete update._id;
    delete update.effects;
    for (const path of KEEP) {
      const value = getPath(current, path);
      if (value !== undefined) setPath(update, path, structuredClone(value));
    }
    // Foundry discards this on a non-recursive update (the server keeps the document's own _stats); kept for a fresh create.
    setPath(update, "_stats.compendiumSource", srdUuid);

    const uses = Object.values(current?.system?.activities ?? {}).map(itemUsesTarget).find(Boolean);
    if (uses) {
      for (const activity of Object.values(update.system?.activities ?? {})) {
        // dnd5e's own rule: only a slot-consuming activity is a casting. A follow-up (spellSlot
        // false or absent) must not spend a use.
        if (!activity?.consumption?.spellSlot || itemUsesTarget(activity)) continue;
        if (!Array.isArray(activity.consumption.targets)) activity.consumption.targets = [];
        activity.consumption.targets.push(structuredClone(uses));
      }
    }

    const keepEffectIds = current?.flags?.dnd5e?.cachedFor
      ? (current.effects ?? []).filter((e) => e?.type === "enchantment").map((e) => e._id)
      : [];
    const effects = structuredClone((srd.effects ?? []).filter((e) => !keepEffectIds.includes(e?._id)));
    return { update, effects, keepEffectIds };
  };

  /** The item-use consumption target dnd5e itself gives a granted spell with limited uses of its own. */
  const USES_TARGET = { type: "itemUses", target: "", value: "1", scaling: { mode: "", formula: "" } };

  /**
   * Give each casting activity (`consumption.spellSlot` truthy, as dnd5e
   * itself decides) that has no item-use target of its own a copy of
   * USES_TARGET, so casting the spell spends one of its own uses and a
   * follow-up activity spends nothing. Changes `activities` (plain data) in
   * place, and answers the ids of the activities it gave one.
   */
  const wireUses = (activities) => {
    const wired = [];
    for (const [id, activity] of Object.entries(activities ?? {})) {
      if (!activity?.consumption?.spellSlot || itemUsesTarget(activity)) continue;
      if (!Array.isArray(activity.consumption.targets)) activity.consumption.targets = [];
      activity.consumption.targets.push(structuredClone(USES_TARGET));
      wired.push(id);
    }
    return wired;
  };

  /** How a listed spell is cast, by the kind of list entry that prints it. */
  const METHOD = { atwill: "atwill", perday: "innate", cantrip: "spell", slot: "spell" };

  /** The casting ability an added spell carries: the block's own (any non-empty string), or none, so it casts with the NPC's. */
  const abilityFor = (add) => (typeof add.ability === "string" && add.ability !== "" ? add.ability : "");

  /**
   * The data that adds a spell to an NPC as its statblock lists it: a deep
   * copy of the source spell without its `_id`, `folder`, `sort` and
   * `ownership` (as Foundry's own compendium import clears them) or this
   * module's flags, with `_stats.compendiumSource` naming the source,
   * prepared, and cast the way the entry's kind says (METHOD). A per-day
   * spell gets that many uses,
   * recovered each day, and spends them through an item-use target on each
   * casting activity, as dnd5e wires a granted spell with limited uses; any
   * other keeps the uses the source has. The spell's casting ability is the
   * block's own when it gives one, and otherwise none, so it casts with the
   * NPC's own whatever the source carried (abilityFor). The caller adds the
   * run's mark.
   * Pure: the source is left as it was, and nothing returned is shared with it.
   * @param {object} sourceData  the source spell's data (toObject())
   * @param {string} sourceUuid  the source spell's uuid
   * @param {{kind: "atwill"|"perday"|"cantrip"|"slot", perDay: number|null, ability: string|null}} add  a planned add
   * @returns {object}  item data ready to create
   */
  A.castingSetup = (sourceData, sourceUuid, add) => {
    const { kind, perDay } = add;
    const method = METHOD[kind];
    if (!method) throw new Error(`no casting method for a "${kind}" entry`);
    const data = structuredClone(sourceData);
    // What Foundry's own compendium import clears: the new spell is the NPC's, in no folder, owned as its NPC is.
    for (const key of ["_id", "folder", "sort", "ownership"]) delete data[key];
    if (isRecord(data.flags)) delete data.flags[A.ID];
    setPath(data, "_stats.compendiumSource", sourceUuid);
    setPath(data, "system.method", method);
    setPath(data, "system.prepared", 1);
    if (kind === "perday") {
      const uses = isRecord(data.system.uses) ? data.system.uses : {};
      data.system.uses = { ...uses, max: String(perDay), spent: 0, recovery: [{ period: "day", type: "recoverAll" }] };
      wireUses(data.system.activities);
    }
    data.system.ability = abilityFor(add);
    return data;
  };

  const plannedSpell = (spell) => spell.action === A.ACTION.CPR || spell.action === A.ACTION.SRD;
  /** Whether a row plans its spell attack bonus. Never a token's: its casting numbers are its base actor's. */
  const plannedAttack = (row) => row.kind !== "token" && (row.attack?.setBonus ?? null) !== null;
  /** Whether a row plans a write of its actor's casting numbers: the DC's ability or bonus, or the attack. Never a token's. */
  const plannedDC = (row) => row.kind !== "token" && (row.dc.setAbility !== null || row.dc.setBonus !== null || plannedAttack(row));
  /** The spells a row plans to add. Never a token's: it casts what its base actor casts. */
  const plannedAdds = (row) => (row.kind === "token" ? [] : row.list?.adds ?? []);
  /** The per-day limits a row plans to correct. Never a token's, for the same reason. */
  const plannedUses = (row) => (row.kind === "token" ? [] : row.list?.uses ?? []);
  /** The slot levels a row plans to correct. Never a token's: its slots are its base actor's. */
  const plannedSlots = (row) => (row.kind === "token" ? [] : row.list?.slots ?? []);
  /** Whether a row plans its caster level. Never a token's, for the same reason. */
  const plannedLevel = (row) => row.kind !== "token" && isRecord(row.level);
  /** Whether a row plans its actor's slots update: a slot level, its caster level, or both. */
  const plannedSlotsUpdate = (row) => plannedSlots(row).length > 0 || plannedLevel(row);

  /** The action an added spell's mark names. */
  const ADD = "add";
  /** The action a corrected limit's mark names, on a spell this run wrote nothing else to. */
  const USES = "uses";

  /**
   * A planned add's key: its actor's uuid and the spell's normalised name. An
   * add has no document until it is written, so a skip, the closing audit and
   * the snapshot all name it by this; it can never equal a document's uuid.
   */
  const addKey = (actorUuid, name) => `${actorUuid}.add.${A.normalizeName(name)}`;

  /**
   * A planned limit correction's key: the spell's uuid and `.uses`. The
   * closing audit names it by this, apart from a repair of the same spell,
   * and so does a skip once the run wrote the spell otherwise (see runFix).
   */
  const usesKey = (itemUuid) => `${itemUuid}.uses`;

  /**
   * A planned slot correction's key: its actor's uuid and `.slots`. A skip
   * names it by this, never the actor's uuid, which names the actor's DC.
   */
  const slotsKey = (actorUuid) => `${actorUuid}.slots`;

  /** Whether item data (toObject()) carries this run's own add mark. */
  const addedBy = (data, run) => {
    const fix = data?.flags?.[A.ID]?.fix;
    return fix?.run === run && fix.action === ADD;
  };

  /**
   * Where an actor's casting numbers are stored, by their names in a snapshot
   * entry: the spellcasting ability and DC bonus, and the melee and ranged
   * spell attack bonuses, which a correction always sets alike (dnd5e adds
   * the melee one to a spell attack only while the two agree).
   */
  const CASTING = {
    spellcasting: "system.attributes.spellcasting", bonus: "system.bonuses.spell.dc",
    msak: "system.bonuses.msak.attack", rsak: "system.bonuses.rsak.attack"
  };

  /**
   * The casting numbers a snapshot actor entry answers for, in the pairs
   * Revert puts back whole: the DC's ability and bonus always, and the two
   * attack bonuses only when the run planned an attack write (`attack`
   * true, from 0.6.0 on). Fix All's guard compares the same.
   */
  const pairsOf = (entry) => (entry.attack === true ? [["spellcasting", "bonus"], ["msak", "rsak"]] : [["spellcasting", "bonus"]]);

  /** An actor's STORED casting numbers (see CASTING), each "" when unset: what the snapshot keeps and the DC write checks. */
  const storedDC = (actor) => Object.fromEntries(Object.entries(CASTING).map(([key, path]) => [key, getPath(actor._source, path) ?? ""]));

  /** An actor's STORED caster level, as the audit reads it (see storedCasterLevel): what the snapshot keeps and the slots write checks. */
  const storedLevel = (actor) => A.storedCasterLevel(actor._source);

  /**
   * Whether Fix All or Revert may write to this actor, or to an item on it:
   * an NPC, never a player character or any other actor. A token's synthetic
   * NPC is one too (a token's own repaired spell must stay restorable); the
   * add, limit and slot writes refuse it besides (see fixAdd, fixUses,
   * fixSlots), since a token casts what its base actor casts.
   */
  const writable = (doc) => doc?.documentName === "Actor" && doc.type === "npc";

  /**
   * Everything a repair of this audit could change, as it is now, so a
   * Revert can put it back: the whole of each spell with a planned CPR or
   * SRD repair or a planned limit correction, once (toObject(), effects
   * included), and the STORED casting numbers (see CASTING) and caster level
   * of each actor with a planned casting-numbers write or slots update, with
   * whether its casting numbers are written (`dc`: a DC or an attack bonus),
   * whether its attack bonus is (`attack`), whether its caster level is
   * (`level`), and its STORED `system.spells` (`spells`, a deep copy) when
   * its slots update is planned (slots, the caster level, or both). Keyed by
   * uuid. A planned document that no longer resolves is not stored (never
   * as a null `before`); its uuid goes in `missing` instead. And each planned add
   * of a world or pack row, which has no document yet: its NPC's uuid
   * (`parentUuid`), the spell and its source, and how it is to be cast. Reads only.
   * @param {{rows: object[]}} audit  an Audit from runAudit
   * @param {string} run  the run id
   * @returns {Promise<{module: string, version: string, world: string, system: string, run: string, at: string,
   *   items: {uuid: string, parentUuid: string, id: string, before: object}[],
   *   actors: {uuid: string, dc: boolean, attack: boolean, level: boolean, before: {spellcasting: string,
   *     bonus: string, msak: string, rsak: string, level: number, spells?: object}}[],
   *   adds: {parentUuid: string, name: string, source: string, origin: string, kind: string, perDay: number|null,
   *     ability: string|null}[], missing: string[]}>}
   */
  A.buildSnapshot = async (audit, run) => {
    const items = [];
    const actors = [];
    const adds = [];
    const missing = [];
    for (const row of audit.rows) {
      for (const { name, source, origin, kind, perDay, ability } of plannedAdds(row)) {
        adds.push({ parentUuid: row.uuid, name, source, origin, kind, perDay, ability });
      }
      // A spell with both a repair and a limit correction planned is held once.
      const planned = new Set([...row.spells.filter(plannedSpell).map((spell) => spell.uuid), ...plannedUses(row).map((use) => use.uuid)]);
      for (const uuid of planned) {
        const item = await fromUuid(uuid);
        if (!item) {
          missing.push(uuid);
          continue;
        }
        items.push({ uuid, parentUuid: row.uuid, id: item.id, before: item.toObject() });
      }
      const slots = plannedSlotsUpdate(row);
      if (!plannedDC(row) && !slots) continue;
      const actor = await fromUuid(row.uuid);
      if (!actor) {
        missing.push(row.uuid);
        continue;
      }
      // Stored, not prepared: putting back what an Active Effect changed would bake the effect in.
      const before = { ...storedDC(actor), level: storedLevel(actor) };
      if (slots) before.spells = structuredClone(actor._source.system.spells ?? {});
      actors.push({ uuid: row.uuid, dc: plannedDC(row), attack: plannedAttack(row), level: plannedLevel(row), before });
    }
    return {
      module: A.ID,
      version: game.modules.get(A.ID)?.version ?? "",
      world: game.world.id,
      system: game.system.version,
      run,
      at: new Date().toISOString(),
      items,
      actors,
      adds,
      missing
    };
  };

  /**
   * Save a snapshot on the server, under the world's own folder (never the
   * module's: an upgrade replaces that folder whole), read it back, then
   * offer the same JSON as a download when the GM asked for one (client setting). Foundry's upload does not reject on
   * most failures; it answers false, nothing, or {}, so a missing `path` is
   * `snapshot-not-saved`. A file that cannot be read back, or that is not,
   * byte for byte, the JSON uploaded, is `snapshot-not-verified`. Only a
   * verified file resolves, with its path. A download that cannot be offered
   * is only a warning: the server copy exists.
   * @param {object} snapshot  from buildSnapshot
   * @returns {Promise<string>}  the path, relative to the user data folder
   */
  A.saveSnapshot = async (snapshot) => {
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    const dir = `worlds/${game.world.id}/${A.ID}`;
    const name = `snapshot-${snapshot.run}.json`;
    const json = JSON.stringify(snapshot);
    try {
      await FilePicker.createDirectory("data", dir);
    } catch (err) {
      if (!/EEXIST|already exists/i.test(err?.message ?? "")) throw err;
    }
    const file = new File([json], name, { type: "application/json" });
    // 0.13.1: media-optimizer, when a world runs it, renames uploads with slugify unless CONFIG.SUPPRESS_MEDIA_OPTIMIZER is
    // set as the call starts (its wrapper reads it first). The snapshot is read back, so it stands aside; the flag is put back.
    const C = globalThis.CONFIG ?? {};
    const had = Object.prototype.hasOwnProperty.call(C, "SUPPRESS_MEDIA_OPTIMIZER"), was = C.SUPPRESS_MEDIA_OPTIMIZER;
    let sent;
    C.SUPPRESS_MEDIA_OPTIMIZER = true;
    try { sent = FilePicker.upload("data", dir, file, {}, { notify: false }); }
    finally { if (had) C.SUPPRESS_MEDIA_OPTIMIZER = was; else delete C.SUPPRESS_MEDIA_OPTIMIZER; }
    const response = await sent;
    if (!response?.path) throw new Error("snapshot-not-saved");
    let saved;
    try {
      saved = await A._readSnapshot(response.path);
    } catch (err) {
      throw new Error("snapshot-not-verified", { cause: err });
    }
    if (JSON.stringify(saved) !== json) throw new Error("snapshot-not-verified");
    let download = false;
    try { download = game.settings.get(A.ID, "downloadSnapshot") === true; } catch { /* not registered */ }
    if (download) try {
      foundry.utils.saveDataToFile(json, "application/json", name);
    } catch (err) {
      console.warn(`Assayer | snapshot saved at ${response.path}, but its download could not be offered:`, err);
    }
    return response.path;
  };

  /**
   * Read a saved snapshot back from the server, never from a cache, so a
   * stale copy can never stand in for the file. A seam: tests replace it.
   * @param {string} path  as saveSnapshot returned it
   * @returns {Promise<object>}
   */
  A._readSnapshot = async (path) => {
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) throw new Error("snapshot-not-found");
    return res.json();
  };

  /* -------------------------------------------- */
  /*  Fix All                                     */
  /* -------------------------------------------- */

  /** The order Fix All works through the audit's rows. */
  const KINDS = ["world", "pack", "token"];

  /** How many writes Fix All attempts between yields to the event loop. */
  const YIELD_EVERY = 10;

  const RUN_ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

  /** Whether a Fix All or a Revert is under way in this client. They share it: one at a time, of either. */
  const lock = { running: false };

  /**
   * Whether a stored run is being written right now by another GM's client:
   * running, recorded by a user other than this one, and that user is logged
   * in. A run this user started, one recorded with no user (an older build),
   * or one whose user has left reads as cut short instead. The limit: this
   * tells users apart, not clients. A second tab or browser logged in as the
   * same user has the same user id, so that tab reads this user's live run
   * as cut short, and only the client running it (`lock.running`) knows better.
   * @param {object} lastRun  the stored `lastRun` setting
   * @returns {boolean}
   */
  const liveElsewhere = (lastRun) => lastRun?.state === "running" && Boolean(lastRun.by)
    && lastRun.by !== game.user.id && game.users.get(lastRun.by)?.active === true;
  A.runLiveElsewhere = liveElsewhere;

  /** The states of a run Revert may undo: finished, or cut short (a browser closed mid-run) with its snapshot saved. */
  const REVERTIBLE = ["done", "running"];

  /** The skip codes of a document Fix All never wrote, so Revert never writes it back either. */
  const NEVER_WRITTEN = ["changed-since-snapshot", "cpr-declined"];

  /** Whether a stored run can be reverted: a saved snapshot, and done or cut short. */
  const revertible = (run) => Boolean(run?.snapshotPath) && REVERTIBLE.includes(run.state);

  /** How many earlier runs `history` keeps once a run has taken the revert point. */
  const HISTORY_CAP = 10;
  A.HISTORY_CAP = HISTORY_CAP;

  /** The stored `history`: earlier runs that can still be reverted, oldest first. */
  const historyOf = () => {
    const history = A.gmData.get("history");
    return Array.isArray(history) ? history : [];
  };

  /**
   * Keep a run that is about to stop being `lastRun` while it can still be
   * reverted: newest last, never twice, and never trimmed here (see
   * trimHistory). What happened at the revert point while it held it
   * (`noop`, `lastReverted`) stays behind. A run cut short is nobody's
   * once another run starts, so it is kept without its user (`by`) and can
   * never read as live elsewhere when it comes back.
   */
  const keepEarlier = async ({ noop, lastReverted, ...run }) => {
    if (run.state === "running") delete run.by;
    const history = historyOf().filter((earlier) => earlier?.run !== run.run);
    await A.gmData.set("history", [...history, run]);
  };

  /**
   * Drop the oldest earlier runs beyond HISTORY_CAP. Only a run that takes
   * the revert point does this, at its end, so a run that changed nothing
   * leaves `history` exactly as it found it.
   */
  const trimHistory = async () => {
    const history = historyOf();
    if (history.length > HISTORY_CAP) await A.gmData.set("history", history.slice(-HISTORY_CAP));
  };

  /**
   * The newest earlier run, taken off `history` and stored as `lastRun` with
   * `extra` on it: `lastRun` is written first, so a failed second write
   * leaves the run in both places rather than in neither.
   */
  const bringBackEarlier = async (history, extra) => {
    await A.gmData.set("lastRun", { ...history.at(-1), ...extra });
    await A.gmData.set("history", history.slice(0, -1));
  };

  /**
   * A new run id: the time in base 36, a dash, and six random base-36
   * characters. It goes raw into a file name and a URL, so it is only ever
   * lowercase letters, digits and that one dash.
   * @returns {string}
   */
  A.newRunId = () => {
    const random = Array.from({ length: 6 }, () => RUN_ID_CHARS[Math.floor(Math.random() * RUN_ID_CHARS.length)]);
    return `${Date.now().toString(36)}-${random.join("")}`;
  };

  /*
   * Foundry never rejects a write that a hook vetoed or a validation refused:
   * it shows a notification and an update resolves undefined, an embedded
   * create or delete resolves short. So every write's answer is checked, and
   * one that did not land throws, which makes the spell `fix-failed`.
   */
  const landed = (result, what) => {
    if (!result) throw new Error(`Foundry dropped ${what}`);
  };
  const allLanded = (result, count, what) => {
    if (!Array.isArray(result) || result.length !== count) throw new Error(`Foundry dropped ${what}`);
  };

  /**
   * What the Fix All writers (scripts/fix-writers.js) and the run itself (scripts/fix-all.js) share with this file:
   * the plan readers, the stored-value readers, the lock and the run records (0.12.1). Frozen.
   */
  /** Until scripts/fix-all.js loads and puts the real run here: an old file list after a reload refuses plainly. */
  A.fixAll = async () => { throw new Error("fix-missing"); };
  A.applyCore = Object.freeze({
    isRecord, canonical, ridersOf, sameRiders, setPath, wireUses, abilityFor, plannedSpell, plannedAttack,
    plannedDC, plannedAdds, plannedUses, plannedSlots, plannedLevel, ADD, USES, addKey, usesKey, slotsKey,
    addedBy, CASTING, pairsOf, storedDC, storedLevel, writable, landed, allLanded, plannedSlotsUpdate, KINDS,
    YIELD_EVERY, lock, liveElsewhere, NEVER_WRITTEN, revertible, historyOf, keepEarlier, trimHistory,
    bringBackEarlier
  });
})();
