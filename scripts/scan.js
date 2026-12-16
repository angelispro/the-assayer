globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  // Only NPCs are ever subjects. A player character is excluded here, at
  // collection, so no later code can reach one.
  const isNpc = (actor) => actor?.type === "npc";
  const spellsOf = (actor) => actor.items.filter((i) => i.type === "spell");
  // A spell list is written in a feature. Only the type and the name are looked at, so no item data is read to decide.
  const castsFromText = (actor) => A.hasSpellcastingFeature(actor.items.filter((i) => i.type === "feat"));

  /** How many subjects runAudit audits between yields to the event loop. */
  const YIELD_EVERY = 10;

  /**
   * The ids of the items a token's delta itself overrides or adds. Not
   * `delta.items`: in Foundry v13 that is an EmbeddedCollectionDelta, which
   * also holds every base item the token inherits, so its `has` is true for
   * every item the synthetic actor has. Only the delta's own stored records
   * tell, and a tombstone there deletes a base item; it overrides nothing.
   */
  const overriddenIds = (token) => new Set((token.delta?._source?.items ?? [])
    .filter((i) => !i._tombstone)
    .map((i) => i._id));

  /**
   * Every actor in scope, with the spells to audit: world NPCs and NPCs in
   * unlocked Actor compendiums with at least one spell or a Spellcasting
   * feature (whose text may list spells the NPC does not have), and unlinked
   * tokens of an NPC whose delta overrides at least one spell (only those
   * spells). A token's subject is its synthetic actor. Locked compendiums are
   * skipped and named, and so are compendiums that cannot be read. Reads only.
   * @returns {Promise<{subjects: {uuid: string, name: string, kind: "world"|"pack"|"token",
   *   actor: object, spells: object[]}[], lockedPacks: string[], unreadablePacks: string[]}>}
   */
  A.collectSubjects = async ({ only = null } = {}) => {
    const subjects = [];
    const lockedPacks = [];
    const unreadablePacks = [];
    const add = (kind, actor, spells, name = actor.name) => {
      if (spells.length) subjects.push({ uuid: actor.uuid, name, kind, actor, spells });
    };
    // A world or compendium NPC is a subject for its spell items or for the list its text prints.
    const addNpc = (kind, actor) => {
      const spells = spellsOf(actor);
      if (spells.length || castsFromText(actor)) subjects.push({ uuid: actor.uuid, name: actor.name, kind, actor, spells });
    };

    // One NPC only (the Monster check card): that actor and nothing else is read.
    if (only) {
      const actor = typeof only === "string" ? await fromUuid(only) : only;
      if (actor && isNpc(actor) && !actor.isToken) addNpc(actor.pack ? "pack" : "world", actor);
      return { subjects, lockedPacks, unreadablePacks };
    }

    for (const actor of game.actors) {
      if (isNpc(actor)) addNpc("world", actor);
    }
    for (const pack of game.packs) {
      if (pack.documentName !== "Actor") continue;
      if (pack.locked) {
        lockedPacks.push(pack.metadata.label);
        continue;
      }
      let actors;
      try {
        actors = await pack.getDocuments();
      } catch (err) {
        console.warn(`Assayer | cannot read compendium ${pack.collection}; skipped:`, err);
        unreadablePacks.push(pack.metadata.label);
        continue;
      }
      for (const actor of actors) {
        if (isNpc(actor)) addNpc("pack", actor);
      }
    }
    for (const scene of game.scenes) {
      for (const token of scene.tokens) {
        if (token.actorLink !== false || !isNpc(token.actor)) continue;
        const own = overriddenIds(token);
        const spells = spellsOf(token.actor).filter((i) => own.has(i.id));
        add("token", token.actor, spells, token.name || token.actor.name);
      }
    }
    return { subjects, lockedPacks, unreadablePacks };
  };

  /**
   * One subject's audit row. Gathers what the pure `auditActor` needs from
   * the live documents (always through toObject(), never live data), asks
   * the CPR bridge only when it is usable, and adds the subject's identity.
   * A token is never DC-checked (its DC is its base actor's), so the PDF
   * table is not asked about one, and its spell list is never judged either
   * (the list belongs to the base actor), so its links are not resolved.
   * For the list: every document the printed list links to is resolved here
   * (`linked`, by uuid), and the NPC's prepared slot maxima are read, whole
   * numbers only; the stored `system.source.rules` is the NPC's edition.
   * For the spell attack and the caster level: the two attack bonus fields
   * are read stored and prepared apart, as the DC bonus is; the caster level
   * is the stored one (a whole number, else 0) and the slot override of each
   * level the stored one (a whole number, else null). `casterClass` is true
   * when any of the actor's class or subclass items stores a spellcasting
   * progression other than "none": dnd5e then prepares the slots from the
   * class levels (from the subclass's progression when the class's is
   * "none"), ahead of the stored level, so no caster level is planned.
   * @param {{uuid: string, name: string, kind: string, actor: object, spells: object[]}} subject
   * @param {{srd: {lookup: Function}, cpr: object, worldEdition: "2014"|"2024",
   *   pdfLookup: ((names: string[], cr: number|null|undefined) => object)|null,
   *   sources: {find: Function, nearest: Function, trusted: Function,
   *     resolve: (uuid: string) => Promise<object|null>}}} ctx
   *   `sources` is what `spellSources()` resolves to
   * @returns {Promise<object>}  a Row
   */
  A.auditSubject = async (subject, ctx) => {
    const { actor } = subject;
    const { srd, cpr, worldEdition, pdfLookup, sources } = ctx;
    const spells = [];
    const trustedPacks = A.trustedPacks();
    for (const item of subject.spells) {
      const data = item.toObject();
      const edition = A.editionOf(data);
      const upToDate = cpr.usable ? await cpr.isUpToDate(item) : null;
      const automation = cpr.usable ? await cpr.automation(item) : null;
      spells.push({
        uuid: item.uuid,
        data,
        lookups: {
          cprActive: cpr.active,
          upToDate,
          hasAutomation: automation?.found ?? null,
          automationLevel: automation?.level ?? null,
          // The release CPR would install, which a still-stale mark is compared with.
          offered: automation?.found ? { source: automation.source ?? null, version: automation.version ?? null } : null,
          srd: srd.lookup(item.name, edition),
          trusted: sources.trusted(data, edition, trustedPacks),
          // This module's own stamp, from the item's flags: a CPR update that left it stale says so there.
          stamp: data.flags?.[A.ID]?.fix ?? null
        }
      });
    }
    const system = actor.system ?? {};
    // A DC its GM keeps is never checked, so never written either.
    const keptDC = subject.kind !== "token" && A.keepsDc(actor);
    const checkDC = subject.kind !== "token" && !keptDC;
    const items = actor.items.filter((i) => i.type !== "spell").map((i) => i.toObject());
    const checkList = subject.kind !== "token";
    const linked = {};
    if (checkList) {
      // The reader names each document once, so each is resolved once.
      for (const { link } of A.readSpellList(items).entries) {
        if (link?.doc) linked[link.doc] = await sources.resolve(link.doc);
      }
    }
    const slotMax = {};
    for (let level = 1; level <= 9; level++) {
      const max = system.spells?.[`spell${level}`]?.max;
      if (Number.isInteger(max)) slotMax[level] = max;
    }
    // Stored, as a person typed it: a whole number is an override, anything else is none.
    const stored = actor._source?.system;
    const slotOverride = Object.fromEntries(Array.from({ length: 9 }, (_, i) => {
      const override = stored?.spells?.[`spell${i + 1}`]?.override;
      return [i + 1, Number.isInteger(override) ? override : null];
    }));
    // The level as the snapshot keeps it, so the plan's `was` is the snapshot's level.
    const storedLevel = A.storedCasterLevel(actor._source);
    // A class or subclass item with a spellcasting progression drives an NPC's slots ahead of its stored level
    // (dnd5e's own preparation takes the subclass's when the class's is "none"), so no level is planned for it. Read
    // from the items' stored data, like everything above.
    const casterClass = items.some((i) => (i.type === "class" || i.type === "subclass")
      && Boolean(i.system?.spellcasting?.progression) && i.system.spellcasting.progression !== "none");
    const result = A.auditActor({
      spells,
      items,
      biography: system.details?.biography?.value ?? "",
      mods: Object.fromEntries(Object.entries(system.abilities ?? {}).map(([key, ability]) => [key, ability?.mod])),
      prof: system.attributes?.prof,
      // Stored and prepared apart: an Active Effect on the ability or the bonus makes them differ.
      spellcasting: actor._source?.system?.attributes?.spellcasting ?? "",
      effectiveSpellcasting: system.attributes?.spellcasting ?? "",
      bonus: actor._source?.system?.bonuses?.spell?.dc ?? "",
      effectiveBonus: system.bonuses?.spell?.dc ?? "",
      // The spell attack bonuses, and the caster level, the same way.
      msak: stored?.bonuses?.msak?.attack ?? "",
      rsak: stored?.bonuses?.rsak?.attack ?? "",
      effectiveMsak: system.bonuses?.msak?.attack ?? "",
      effectiveRsak: system.bonuses?.rsak?.attack ?? "",
      storedLevel,
      slotOverride,
      casterClass,
      worldEdition,
      // Awaited, so a lookup that answers with a Promise never reaches resolveSource as one.
      pdf: checkDC && pdfLookup ? await pdfLookup([actor.name, actor.prototypeToken?.name], system.details?.cr) : null,
      checkDC,
      find: sources.find,
      nearest: sources.nearest,
      linked,
      slotMax,
      actorRules: actor._source?.system?.source?.rules,
      checkList
    });
    // Said once, as a note: a kept DC needs no one, so the status stands as the rest of the audit left it.
    if (keptDC) result.reasons.push({ code: "dc-kept" });
    return { uuid: subject.uuid, name: subject.name, kind: subject.kind, ...result };
  };

  /**
   * The row of a subject whose audit threw: flagged for a person, with
   * nothing planned. Its own code, because the detail is the error's text,
   * never a spell's name.
   */
  const failedRow = (subject, err) => ({
    uuid: subject.uuid,
    name: subject.name,
    kind: subject.kind,
    status: A.STATUS.FLAGGED,
    repairs: 0,
    reasons: [{ code: "audit-failed", detail: err?.message ?? String(err) }],
    spells: [],
    dc: { target: null, setAbility: null, setBonus: null, was: null },
    attack: { target: null, setBonus: null, was: null },
    level: null,
    list: { adds: [], uses: [], slots: [] }
  });

  /**
   * What Fix All will do to one row, slim enough to keep in the `audit`
   * setting: the repairs it makes to existing spells (by name and action),
   * the spells it adds and where each comes from, the daily limits, the slot
   * counts (`to` is the count, `clear` that the override goes, `unprinted` a
   * level emptied because the text prints none, `refill` a level the new
   * caster level raises with no override stored), and the casting numbers
   * (each with what the sheet computes now, `was`, when it can) and caster
   * level it sets, each null when it sets none.
   * Read from the row, so the preview lists exactly the plan the counts
   * describe; the console shows it without recomputing anything. Fix All
   * makes the plan again from the closing audit's row less what the run
   * attempted (see flagSkips), so it keeps to what the counts still count.
   */
  const planOf = (row) => ({
    spells: row.spells.filter((s) => s.action === A.ACTION.CPR || s.action === A.ACTION.SRD).map(({ name, action }) => ({ name, action })),
    adds: row.list.adds.map(({ name, origin }) => ({ name, origin })),
    uses: row.list.uses.map(({ name, max }) => ({ name, max })),
    slots: row.list.slots.map(({ level, was, slots, clear, unprinted, refill }) => ({ level, was, to: slots, clear,
      ...(unprinted ? { unprinted: true } : {}), ...(refill ? { refill: true } : {}) })),
    dc: row.dc.setAbility !== null || row.dc.setBonus !== null
      ? { target: row.dc.target, setAbility: row.dc.setAbility, setBonus: row.dc.setBonus, was: row.dc.was ?? null } : null,
    attack: row.attack.setBonus !== null ? { target: row.attack.target, setBonus: row.attack.setBonus, was: row.attack.was ?? null } : null,
    level: row.level ? { was: row.level.was, to: row.level.to } : null
  });
  A.planOf = planOf;

  const tally = (rows) => {
    const counts = Object.fromEntries(Object.values(A.STATUS).map((s) => [s, 0]));
    counts.verdicts = Object.fromEntries(Object.values(A.VERDICT).map((v) => [v, 0]));
    for (const row of rows) {
      counts[row.status] += 1;
      for (const s of row.spells) counts.verdicts[s.verdict] += 1;
    }
    return counts;
  };

  /**
   * Audit every subject, one at a time, and keep the result: the full Audit
   * on `Assayer.lastAudit`, and a slim copy (status, repair count, whether a
   * DC, an attack bonus or a caster level is written, how many spells and
   * limits the list plan adds and corrects, whether it corrects the slots,
   * the plan itself (see `planOf`), and reasons per actor uuid) in the
   * `audit` world setting. The spell sources are rebuilt at the start of
   * every run (a GM may have added a compendium or an item since the last),
   * the SRD index is not. One subject that throws is flagged, with a console
   * warning, and the run goes on; so does a compendium that cannot be read
   * (an Actor one or an Item one), which is named in `unreadablePacks`. Writes
   * no document; the only write is this module's own setting.
   * @param {{onProgress?: (p: {done: number, total: number, name: string}) => void}} [options]
   * @returns {Promise<{at: string, version: string, lockedPacks: string[],
   *   unreadablePacks: string[], rows: object[], counts: object}>}
   */
  A.runAudit = async ({ onProgress, only = null } = {}) => {
    A.resetSpellSources();
    const { subjects, lockedPacks, unreadablePacks: unreadableActorPacks } = await A.collectSubjects({ only });
    const ctx = {
      srd: await A.srdIndex(),
      cpr: A.cprBridge(),
      worldEdition: game.settings.get("dnd5e", "rulesVersion") === "modern" ? "2024" : "2014",
      pdfLookup: A.pdfLookup ? (names, cr) => A.pdfLookup(names, A.enabledBooks(), cr) : null,
      sources: await A.spellSources()
    };
    // The Item compendiums the spell sources could not read are named beside the Actor ones.
    const unreadablePacks = [...new Set([...unreadableActorPacks, ...ctx.sources.unreadable])];
    const rows = [];
    for (const subject of subjects) {
      try {
        rows.push(await A.auditSubject(subject, ctx));
      } catch (err) {
        console.warn(`Assayer | auditing ${subject.uuid} failed; flagged:`, err);
        rows.push(failedRow(subject, err));
      }
      onProgress?.({ done: rows.length, total: subjects.length, name: subject.name });
      // Awaiting a promise yields only to microtasks, between which the
      // browser never repaints. A real macrotask every 10 subjects lets the
      // progress bar move during a large audit.
      if (rows.length % YIELD_EVERY === 0 && rows.length < subjects.length) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    const audit = {
      at: new Date().toISOString(),
      version: game.modules.get(A.ID)?.version ?? "",
      lockedPacks,
      unreadablePacks,
      rows,
      counts: tally(rows)
    };
    // A one-NPC audit is the card's own: the world audit and its badges stay as they are.
    if (only) return audit;
    A.lastAudit = audit;
    await A.gmData.set("audit", {
      at: audit.at,
      version: audit.version,
      counts: audit.counts,
      lockedPacks,
      unreadablePacks,
      actors: Object.fromEntries(rows.map((r) => [r.uuid, {
        name: r.name,
        kind: r.kind,
        status: r.status,
        repairs: r.repairs,
        dc: r.dc.setAbility !== null || r.dc.setBonus !== null,
        attack: r.attack.setBonus !== null,
        level: r.level !== null,
        adds: r.list.adds.length,
        uses: r.list.uses.length,
        slots: r.list.slots.length > 0,
        plan: planOf(r),
        reasons: r.reasons
      }]))
    });
    return audit;
  };
})();
