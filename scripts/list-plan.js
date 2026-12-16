globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  const trimmed = (v) => String(v ?? "").trim();

  /**
   * Whether a per-day spell's stored limit disagrees with the printed one:
   * blank, or a whole number other than the printed one. Anything else is a
   * formula (`@prof`), which someone wrote on purpose.
   */
  const limitDiffers = (max, perDay) => {
    const s = trimmed(max);
    return s === "" || (/^\d+$/.test(s) && Number(s) !== perDay);
  };

  /** Whether two spell names are one spell's names: they share a name from `spellNameKeys`. */
  const sharesName = (a, b) => Boolean(a && b) && A.spellNameKeys(a).some((k) => A.spellNameKeys(b).includes(k));

  /**
   * Whether item data (toObject()) was made from the document at `uuid`, as
   * Foundry records a copy's source, new or old. The one test for it in the
   * module: Fix All and Revert ask it too.
   */
  A.madeFrom = (data, uuid) => Boolean(uuid) && [data?._stats?.compendiumSource, data?.flags?.core?.sourceId].includes(uuid);

  /** A sheet spell's name less ONE trailing parenthetical: "Fire Bolt (2d10)" is "Fire Bolt". For presence only. */
  const baseName = (name) => String(name ?? "").replace(/\s*\([^()]*\)\s*$/, "");

  /** The last segment of a uuid: the document's own id. */
  const idOf = (uuid) => String(uuid ?? "").split(".").pop();

  /**
   * Whether a spell on the sheet (item data, toObject()) is already the
   * listed spell named `name`, from the document at `source`: a name it goes
   * by is one `name` goes by, or its name less one trailing parenthetical is
   * ("Sacred Flame (3d8)" is Sacred Flame), or it was made from `source`, or
   * its id is the id of `source` (an importer that kept the document's id).
   * For PRESENCE only: the classifier and every repair still compare whole
   * names. The one test for it in the module: the plan and Fix All's guard
   * before an add both ask it, so they cannot drift.
   * @param {object} data  item data (toObject())
   * @param {{name?: string, source?: string}} listed  the spell's name, and its source's uuid when known
   * @returns {boolean}
   */
  A.satisfies = (data, { name, source } = {}) => sharesName(data?.name, name) || sharesName(baseName(data?.name), name)
    || A.madeFrom(data, source) || (Boolean(source) && Boolean(data?._id) && data._id === idOf(source));

  /**
   * The NPC's spell an entry is already, or undefined. A link to one of the
   * NPC's own items is that item. Otherwise a spell is the entry when a name
   * it goes by is one the entry goes by, or its name is the entry's whole
   * printed text (so an item named "Levitate (self only)" is the entry
   * `levitate (self only)`); and only when none is, a spell that `satisfies`
   * the entry otherwise (a bracketed name, or made from the linked document).
   * A link to another document names the spell by that document's name.
   */
  const onSheet = (entry, spells, linked) => {
    const doc = entry.link?.doc;
    const name = doc ? linked?.[doc]?.name : entry.name;
    const printed = A.normalizeName(entry.printed);
    return (entry.link?.own && spells.find(({ data }) => data?._id === entry.link.own))
      || spells.find(({ data }) => sharesName(data?.name, name) || (data?.name && A.normalizeName(data.name) === printed))
      || spells.find(({ data }) => A.satisfies(data, { name, source: doc }))
      || undefined;
  };

  /**
   * The NPC's spell that a source document already is, or undefined: one made
   * from that document (a renamed copy), or one the source's own name goes by;
   * and only when none is, one that `satisfies` the source otherwise. The
   * source's name can differ from what the entry printed.
   */
  const fromSource = (source, spells) => spells.find(({ data }) => A.madeFrom(data, source.uuid) || sharesName(data?.name, source.name))
    || spells.find(({ data }) => A.satisfies(data, { name: source.name, source: source.uuid }));

  /**
   * The edition most of an NPC's spells carry; with no spells, or a tie, the
   * NPC's own `system.source.rules`, read by the usual `editionOf` rule.
   * @param {object[]} spellsData  the NPC's spell item data
   * @param {string|undefined} actorRules  the NPC's `system.source.rules`
   * @returns {"2014"|"2024"}
   */
  A.npcEdition = (spellsData, actorRules) => {
    const count = { 2014: 0, 2024: 0 };
    for (const data of Array.isArray(spellsData) ? spellsData : []) count[A.editionOf(data)]++;
    if (count[2014] !== count[2024]) return count[2024] > count[2014] ? "2024" : "2014";
    return A.editionOf({ system: { source: { rules: actorRules } } });
  };

  /**
   * What an NPC's printed spell list asks of its sheet: the spells to add and
   * where from, the per-day limits and spell slot counts to correct, and what
   * a person has to look at. Pure: reads its input, changes nothing.
   *
   * Each entry is judged in order: on the sheet (by link, then by name, then
   * as `satisfies` says), a per-day limit that disagrees and a printed level
   * that differs, or not on the sheet, in which case the source is the
   * linked document or `find(name, edition)`. A link that leads nowhere is
   * read by its label, when it has one, as a plain entry of that name. A
   * spell on the sheet that `satisfies` that source is the entry after all
   * and is judged the same way. Two
   * entries that reach one spell (one source uuid, or a shared name) add it
   * once, and one limit is corrected once. A spell dnd5e cached from a Cast
   * activity (`flags.dnd5e.cachedFor`) is present but never limit-corrected
   * or level-flagged, and an entry the text also lists under a slot level or
   * as a cantrip (`also`) gets no limit. A limit correction on a spell cast
   * with slots (`system.method` "spell", or none) carries `method: "innate"`;
   * on any other, null. A not-found or ambiguous entry is
   * named by its name, or by its printed text when it has none. Slots are
   * compared per level with the NPC's prepared maximum; a level two features
   * print differently is flagged and left alone. With a caster level being
   * set (`derivedMax`, the full-caster table at the new level), a level is
   * compared with the maximum the sheet will have then: its stored override
   * if it has one, else the table's. A count the table already gives clears
   * a stored override (`clear: true`) and needs nothing when none is stored;
   * a count it does not give keeps or sets an override, as without a level.
   * A level the table gives and the text prints no slot line for is set to 0
   * (unless an override already holds 0; `unprinted: true`), when the text
   * prints any slot line and every feature was read (`list.unread` is empty:
   * a slot line the reader missed would otherwise be zeroed). A level whose
   * count the new caster level gives (printed with that count, or not
   * printed where nothing is zeroed), with no override stored and a maximum
   * now below that count, is refilled: `{ slots: the table's count, clear:
   * true, refill: true }`, so its remaining slots rise with the maximum.
   * @param {{list: {entries: object[], slots: {level: number, slots: number}[], unread: string[]},
   *   spells: {uuid: string, data: object}[],
   *   find: (name: string, edition: string) => {uuid: string, name: string, level: number|null,
   *     origin: string}|{ambiguous: true}|null,
   *   nearest?: (name: string, edition: string) => string|null,
   *   linked: Object<string, {uuid: string, name: string, level: number|null, origin: "srd"|"link"}|null>,
   *   edition: "2014"|"2024", spellcasting: string, slotMax: Object<number, number>,
   *   derivedMax?: number[]|null, slotOverride?: Object<number, number|null>}} input
   *   `list` is `readSpellList`'s answer; `spells` are the NPC's spell items,
   *   `data` their `toObject()`; `nearest` names the one known spell a name
   *   not found may be a typo of, which a `spell-not-found` flag then says
   *   ("Rostbite (did you mean Frostbite?)"), and acts on nothing; `linked`
   *   holds every `link.doc` uuid of the list already resolved (a spell, or
   *   null); `spellcasting` is the NPC's stored ability; `slotMax` its
   *   prepared slot maximum per level; `derivedMax` the nine counts the table
   *   gives at the caster level being set, or null when no level is being set;
   *   `slotOverride` the stored override per level (a whole number, else null)
   * @returns {{adds: {name: string, source: string, origin: string, kind: string,
   *   perDay: number|null, ability: string|null, feature: string}[],
   *   uses: {uuid: string, name: string, max: number, method: "innate"|null}[],
   *   slots: {level: number, slots: number, was: number, clear: boolean, unprinted?: true, refill?: true}[],
   *   reasons: {code: string, detail: string}[]}}
   */
  A.planList = ({ list, spells, find, nearest, linked, edition, spellcasting, slotMax, derivedMax = null, slotOverride = {} }) => {
    const adds = [];
    const uses = [];
    const reasons = [];
    const flag = (code, detail) => reasons.push({ code, detail });
    const sheet = Array.isArray(spells) ? spells : [];

    for (const listed of list?.entries ?? []) {
      let entry = listed;
      let have = onSheet(entry, sheet, linked);
      // A link that leads nowhere (no spell at its document, no item of the NPC's at its id) is read by its label, when it
      // has one, as a plain entry of that name: the sheet by that name, then `find`.
      if (!have && entry.link && entry.name && (entry.link.own || !linked?.[entry.link.doc])) {
        entry = { ...entry, link: null };
        have = onSheet(entry, sheet, linked);
      }
      if (!have) {
        // A link to another document is that document; a dangling link to the NPC's own item is nothing.
        const doc = entry.link?.doc;
        const source = entry.link ? (doc ? linked?.[doc] ?? null : null) : (entry.name ? find(entry.name, edition) : null);
        // What the GM reads is the name, which a labelled link has too, rather than the printed markup: an unlabelled
        // link is shown as plain text, else by its target, never as the enricher it was printed as.
        const named = entry.name || (A.plainEnrichers ? A.plainEnrichers(entry.printed) : "") || entry.link?.own || entry.link?.doc || entry.printed;
        if (!source) {
          // A name that is only a typo of a spell the sources know says so; the flag is the same, and nothing is added.
          const meant = entry.name ? nearest?.(entry.name, edition) : null;
          flag("spell-not-found", meant ? `${named} (did you mean ${meant}?)` : named);
          continue;
        }
        if (source.ambiguous) {
          flag("spell-ambiguous", named);
          continue;
        }
        have = fromSource(source, sheet);
        if (!have) {
          // The same spell reached by another handle (its uuid, or a name it goes by) is already planned.
          if (!adds.some((a) => a.source === source.uuid || sharesName(a.name, source.name))) {
            adds.push({
              name: source.name, source: source.uuid, origin: source.origin, kind: entry.kind, perDay: entry.perDay,
              ability: entry.ability && entry.ability !== spellcasting ? entry.ability : null, feature: entry.feature
            });
            if (entry.level !== null && entry.level !== source.level) flag("list-level-differs", source.name);
          }
          continue;
        }
      }
      const { uuid, data } = have;
      // A spell dnd5e cached from a feature's Cast activity keeps its per-day limit and cast level on that activity.
      if (data.flags?.dnd5e?.cachedFor) continue;
      // A spell the text also lists under a slot level, or as a cantrip, is cast that way too: no daily limit is put on it.
      const slotted = (entry.also ?? []).some((kind) => kind === "slot" || kind === "cantrip");
      if (entry.kind === "perday" && !slotted && limitDiffers(data.system?.uses?.max, entry.perDay) && !uses.some((u) => u.uuid === uuid)) {
        // A daily limit on a spell cast with slots makes it innate (the one method change); any other method stays.
        const method = ["spell", ""].includes(trimmed(data.system?.method)) ? "innate" : null;
        uses.push({ uuid, name: data.name, max: entry.perDay, method });
      }
      if (entry.level !== null && data.system?.level !== entry.level) flag("list-level-differs", data.name);
    }

    for (const feature of list?.unread ?? []) flag("spell-list-unread", feature);

    const printed = new Map();
    for (const { level, slots } of list?.slots ?? []) printed.set(level, new Set([...(printed.get(level) ?? []), slots]));
    const slotFixes = [];
    for (const level of [...printed.keys()].sort((a, b) => a - b)) {
      const counts = [...printed.get(level)];
      const was = slotMax?.[level] ?? 0;
      const pinned = Number.isInteger(slotOverride?.[level]);
      const derived = derivedMax?.[level - 1];
      // What the level will hold once any caster level is set: an override holds its count, else the table gives it.
      const after = derivedMax && !pinned ? derived ?? 0 : was;
      if (counts.length > 1) flag("slots-conflict", `level ${level}`);
      else if (derived === counts[0]) {
        // The new level gives the printed count by itself, so a stored override only repeats it and goes; with none
        // stored, a maximum the new level raises is refilled, so the slots it gives can be cast before a rest.
        if (pinned) slotFixes.push({ level, slots: counts[0], was, clear: true });
        else if (was < derived) slotFixes.push({ level, slots: derived, was, clear: true, refill: true });
      } else if (counts[0] !== after) slotFixes.push({ level, slots: counts[0], was, clear: false });
    }

    // With a level being set, a level the table gives and the text prints no line for has none: the printed list wins.
    // A text that prints no slot line at all has nothing to compare, so the level's table stands, and so does a list that
    // was only partly read: a feature that could not be read may print the very level that is not seen here. A level
    // whose table count stands is refilled like a printed one when the new level raises its maximum and no override is
    // stored (one stored stays as it is).
    if (derivedMax) {
      const zeroes = printed.size > 0 && (list?.unread ?? []).length === 0;
      for (let level = 1; level <= 9; level++) {
        const derived = derivedMax[level - 1];
        if (printed.has(level) || !(derived > 0)) continue;
        const was = slotMax?.[level] ?? 0;
        const pinned = Number.isInteger(slotOverride?.[level]);
        if (!zeroes) {
          if (!pinned && was < derived) slotFixes.push({ level, slots: derived, was, clear: true, refill: true });
          continue;
        }
        // An override that already holds 0 keeps the level empty.
        if (pinned && was === 0) continue;
        slotFixes.push({ level, slots: 0, was, clear: false, unprinted: true });
      }
    }

    return { adds, uses, slots: slotFixes, reasons };
  };
})();
