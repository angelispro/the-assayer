globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  /** The dnd5e SRD spell pack of each edition. */
  const PACKS = { 2014: "dnd5e.spells", 2024: "dnd5e.spells24" };

  /** The modules whose spell packs are automation, in the order they are tried: CPR's, Gambit's, MISC's. */
  const AUTOMATION = ["chris-premades", "gambits-premades", "midi-item-showcase-community"];

  /** What an index entry is asked for, besides its uuid, name and type. */
  const INDEX_FIELDS = ["system.level", "system.source.rules"];

  /** Book spell names, each with the name the 2014 SRD gives the same spell. */
  const ALIASES = [
    ["Tasha's Hideous Laughter", "Hideous Laughter"], ["Evard's Black Tentacles", "Black Tentacles"],
    ["Otiluke's Resilient Sphere", "Resilient Sphere"], ["Melf's Acid Arrow", "Acid Arrow"],
    ["Bigby's Hand", "Arcane Hand"], ["Mordenkainen's Sword", "Arcane Sword"],
    ["Drawmij's Instant Summons", "Instant Summons"], ["Leomund's Secret Chest", "Secret Chest"],
    ["Leomund's Tiny Hut", "Tiny Hut"], ["Mordenkainen's Faithful Hound", "Faithful Hound"],
    ["Mordenkainen's Magnificent Mansion", "Magnificent Mansion"], ["Mordenkainen's Private Sanctum", "Private Sanctum"],
    ["Nystul's Magic Aura", "Arcanist's Magic Aura"], ["Otiluke's Freezing Sphere", "Freezing Sphere"],
    ["Otto's Irresistible Dance", "Irresistible Dance"], ["Rary's Telepathic Bond", "Telepathic Bond"],
    ["Tenser's Floating Disk", "Floating Disk"]
  ];

  /** Each normalised alias name to the normalised name of its partner, both ways. Built on first use. */
  let partners = null;
  const partnerOf = (key) => {
    if (!partners) {
      partners = new Map();
      for (const [book, srd] of ALIASES) {
        partners.set(A.normalizeName(book), A.normalizeName(srd));
        partners.set(A.normalizeName(srd), A.normalizeName(book));
      }
    }
    return partners.get(key);
  };

  /**
   * Keep what `load` makes on the namespace under `slot`. A load that fails
   * is not kept, so the next call tries again.
   */
  const keep = (slot, load) => {
    if (!A[slot]) {
      const loading = load();
      A[slot] = loading;
      loading.catch(() => {
        if (A[slot] === loading) A[slot] = null;
      });
    }
    return A[slot];
  };

  const load = async () => {
    const byEdition = {};
    for (const [edition, id] of Object.entries(PACKS)) {
      const pack = game.packs.get(id);
      if (!pack) continue;
      const index = new Map();
      for (const doc of await pack.getDocuments()) {
        // Plain data: a live item's system.activities is a Collection.
        const data = doc.toObject();
        index.set(A.normalizeName(data.name), { data, uuid: doc.uuid });
      }
      byEdition[edition] = index;
    }
    const entry = (name, edition) => byEdition[edition]?.get(A.normalizeName(name));
    return {
      lookup: (name, edition) => (byEdition[edition] ? entry(name, edition)?.data ?? null : undefined),
      uuid: (name, edition) => entry(name, edition)?.uuid ?? null,
      names: (edition) => [...(byEdition[edition]?.values() ?? [])].filter(({ data }) => data.type === "spell").map(({ data }) => data.name)
    };
  };

  /**
   * The SRD spells of both editions, read once and kept on the namespace
   * until `resetSources()`. `lookup` gives the spell's plain data, null when
   * the SRD has no spell of that name, and undefined when that edition's pack
   * is absent (which `classifySpell` treats as unclassified). `names` lists
   * the spells' own names of an edition (none when its pack is absent). A
   * read that fails is not kept, so the next call tries again.
   * @returns {Promise<{lookup: (name: string, edition: string) => object|null|undefined,
   *   uuid: (name: string, edition: string) => string|null, names: (edition: string) => string[]}>}
   */
  A.srdIndex = () => keep("_srdIndex", load);

  /**
   * The names a spell goes by, normalised: its own, then the other half of
   * its alias pair when it has one. "Tasha's Hideous Laughter" and "Hideous
   * Laughter" each give both. A parenthetical is part of the name, so a
   * variant is never the alias of its base.
   * @param {string} name
   * @returns {string[]}
   */
  A.spellNameKeys = (name) => {
    const key = A.normalizeName(name);
    const partner = partnerOf(key);
    return partner ? [key, partner] : [key];
  };

  /**
   * Whether an Item compendium is a source by construction, so the GM has
   * nothing to choose about it: one of the two SRD spell packs, or any pack of
   * an automation module.
   * @param {{collection: string, metadata?: {packageName?: string}}} pack
   * @returns {boolean}
   */
  A.builtInPack = (pack) => Object.values(PACKS).includes(pack?.collection) || AUTOMATION.includes(pack?.metadata?.packageName);

  /** How many single-character edits turn `a` into `b`. */
  const distance = (a, b) => {
    let row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      row = next;
    }
    return row[b.length];
  };

  /**
   * The one spell name a name not found is probably a typo of: of the names
   * `namesOf(edition)` gives, the NPC's edition's first and then the other's,
   * the single one within two edits of it once both are normalised. Null when
   * the edition has none, or two different names, that near (the other
   * edition is then not asked), and when the name is a spell's exact name,
   * which is not a suggestion. Answers the name as the spell spells it.
   * `namesOf` answers each name beside its normalised form, `[key, name]`, so
   * a caller can keep the list instead of normalising it on every call.
   * @param {string} name
   * @param {string} edition
   * @param {(edition: string) => [string, string][]} namesOf
   * @returns {string|null}
   */
  A.nearestSpellName = (name, edition, namesOf) => {
    const key = A.normalizeName(name);
    for (const each of [edition, edition === "2014" ? "2024" : "2014"]) {
      const near = new Map();
      for (const [other, candidate] of namesOf(each)) {
        if (other === key) return null;
        if (Math.abs(other.length - key.length) <= 2 && distance(key, other) <= 2) near.set(other, candidate);
      }
      if (near.size) return near.size === 1 ? [...near.values()][0] : null;
    }
    return null;
  };

  const levelOf = (doc) => (Number.isFinite(doc.system?.level) ? doc.system.level : null);

  /** A world item or an index entry, as the lookups keep it. */
  const summary = (doc) => ({ uuid: doc.uuid, name: doc.name, level: levelOf(doc), edition: A.editionOf(doc) });

  /** What a lookup answers. */
  const found = ({ uuid, name, level }, origin) => ({ uuid, name, level, origin });

  /** The spells among `docs` by normalised name. */
  const spellsByName = (docs) => {
    const byName = new Map();
    for (const doc of docs) {
      if (doc.type !== "spell") continue;
      const key = A.normalizeName(doc.name);
      byName.set(key, [...(byName.get(key) ?? []), summary(doc)]);
    }
    return byName;
  };

  const loadSources = async () => {
    const srd = await A.srdIndex();
    const world = spellsByName(game.items);
    const srdPacks = new Set(Object.values(PACKS));
    // A compendium whose index cannot be read is skipped and named: the others are still searched.
    const reads = await Promise.all([...game.packs]
      .filter((pack) => pack.documentName === "Item" && !srdPacks.has(pack.collection))
      .map(async (pack) => {
        try {
          return { collection: pack.collection, module: pack.metadata.packageName, spells: spellsByName(await pack.getIndex({ fields: INDEX_FIELDS })) };
        } catch (err) {
          console.warn(`Assayer | cannot read compendium ${pack.collection}; skipped:`, err);
          return { unreadable: pack.metadata.label };
        }
      }));
    const packs = reads.filter((read) => read.spells);
    const unreadable = reads.filter((read) => !read.spells).map((read) => read.unreadable);

    /** Every spell the indexes hold under any of these names, names first, then indexes in order. */
    const matches = (keys, indexes) => keys.flatMap((key) => indexes.flatMap((index) => index.get(key) ?? []));
    /**
     * The one document `candidates` come down to: the NPC's edition's when it
     * has any, else all of them. Every document is indexed under one name in
     * one index, so each candidate is a different uuid.
     */
    const only = (candidates, edition, origin) => {
      const ofEdition = candidates.filter((c) => c.edition === edition);
      const pool = ofEdition.length ? ofEdition : candidates;
      if (pool.length > 1) return { ambiguous: true };
      return pool.length ? found(pool[0], origin) : null;
    };

    /** The SRD spell of that edition under the first of these names that has one. The pack holds more than spells (Magical Berries is a consumable): only a spell is a source. */
    const inSrd = (keys, edition) => {
      for (const key of keys) {
        const data = srd.lookup(key, edition);
        if (data?.type === "spell") return found({ uuid: srd.uuid(key, edition), name: data.name, level: levelOf(data) }, "srd");
      }
      return null;
    };

    /** Whether a compendium source (a uuid) is inside the pack with this id: `Compendium.<pack>.` leads it. */
    const inPack = (source, id) => typeof source === "string" && source.startsWith(`Compendium.${id}.`);

    /**
     * The names of the SRD's spells of an edition, then of the automation packs' ones, each with its normalised
     * form. Made on first use and kept: these sources are rebuilt for every audit, and a name asked after is
     * asked once per unfound spell.
     */
    const named = new Map();
    const namesOf = (edition) => {
      if (!named.has(edition)) {
        named.set(edition, [
          ...srd.names(edition),
          ...packs.filter((pack) => AUTOMATION.includes(pack.module))
            .flatMap((pack) => [...pack.spells.values()].flat().filter((c) => c.edition === edition).map((c) => c.name))
        ].map((name) => [A.normalizeName(name), name]));
      }
      return named.get(edition);
    };

    return {
      unreadable,
      trusted: (data, edition, ticked) => {
        const wanted = Array.isArray(ticked) ? ticked : [];
        const sources = [data?._stats?.compendiumSource, data?.flags?.core?.sourceId].filter(Boolean);
        if (sources.some((source) => wanted.some((id) => inPack(source, id)))) return true;
        // A source of its own, from anywhere else, is judged by that source. Only a spell with none is trusted by its name.
        if (sources.length) return false;
        const key = A.normalizeName(data?.name);
        return packs.some((pack) => wanted.includes(pack.collection) && (pack.spells.get(key) ?? []).some((c) => c.edition === edition));
      },
      nearest: (name, edition) => A.nearestSpellName(name, edition, namesOf),
      find: (name, edition) => {
        const keys = A.spellNameKeys(name);
        const own = inSrd(keys, edition);
        if (own) return own;
        const inWorld = only(matches(keys, [world]), edition, "world");
        if (inWorld) return inWorld;
        for (const moduleId of AUTOMATION) {
          const hit = matches(keys, packs.filter((pack) => pack.module === moduleId).map((pack) => pack.spells))
            .find((c) => c.edition === edition);
          if (hit) return found(hit, "automation");
        }
        const elsewhere = only(matches(keys, packs.map((pack) => pack.spells)), edition, "other");
        if (elsewhere) return elsewhere;
        // Last, with nothing else of that name anywhere: the other edition's SRD spell (an ambiguous answer above wins).
        return inSrd(keys, edition === "2014" ? "2024" : "2014");
      },
      resolve: async (uuid) => {
        try {
          const doc = await fromUuid(uuid);
          if (doc?.documentName !== "Item" || doc.type !== "spell") return null;
          // A link into the SRD's own spells is the SRD, and says so; any other linked spell is the link's.
          return found(summary(doc), [...srdPacks].some((id) => inPack(doc.uuid, id)) ? "srd" : "link");
        } catch {
          return null;
        }
      }
    };
  };

  /**
   * Where a spell the NPC lacks can be copied from, read once (the SRD, the
   * world's Items, the index of every other Item compendium) and kept on the
   * namespace until `resetSpellSources()` or `resetSources()`. A compendium
   * whose index cannot be read is skipped with a console warning and its label
   * is in `unreadable`; the next build tries it again. A failed SRD read
   * fails the call, and a failed call is not kept, so the next one tries again.
   *
   * `find(name, edition)` is synchronous. Each step tries every name from
   * `spellNameKeys`: the SRD of that edition, then the world's Items, then
   * the automation modules' packs in the NPC's edition (the first module that
   * has it), then every other Item compendium. In the world's Items and the
   * other compendiums the candidates are the matches in the NPC's edition
   * when there are any, otherwise every match; one document is the answer,
   * two or more are `{ ambiguous: true }`. Only when none of those has the
   * name, the other edition's SRD spell of it is the answer (origin "srd").
   * Nothing found is null.
   *
   * `resolve(uuid)` answers the spell at that uuid, null for anything else
   * and for a uuid that cannot be read. Its origin is "srd" when the spell is
   * in an SRD spell pack, else "link".
   *
   * `trusted(data, edition, packs)` is whether the spell (item data) is from
   * one of the Item compendiums in `packs`, the ids the GM ticked: its
   * `_stats.compendiumSource` or `flags.core.sourceId` is inside one, or,
   * only when it has neither, a ticked pack holds a spell of its normalised
   * name in `edition`. A spell with a source of its own elsewhere (the SRD's
   * Fireball, say) is not trusted by a name another pack shares.
   * `nearest(name, edition)` is the SRD or automation spell a name is within
   * two edits of, when exactly one is (see `nearestSpellName`).
   * @returns {Promise<{
   *   unreadable: string[],
   *   trusted: (data: object, edition: string, packs: string[]) => boolean,
   *   nearest: (name: string, edition: string) => string|null,
   *   find: (name: string, edition: string) => {uuid: string, name: string, level: number|null,
   *     origin: "srd"|"world"|"automation"|"other"}|{ambiguous: true}|null,
   *   resolve: (uuid: string) => Promise<{uuid: string, name: string, level: number|null, origin: "srd"|"link"}|null>
   * }>}
   */
  A.spellSources = () => keep("_spellSources", loadSources);

  /** Forget the cached spell sources only: the SRD index is kept, so the next call rebuilds the world and compendium lookups. */
  A.resetSpellSources = () => {
    A._spellSources = null;
  };

  /** Forget the cached SRD index and spell sources. */
  A.resetSources = () => {
    A._srdIndex = null;
    A.resetSpellSources();
  };
})();
