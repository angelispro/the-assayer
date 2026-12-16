globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only thing that leaves is what is put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  A.ID = "the-assayer";

  /**
   * 0.12.4: the GM's scripts arrive after init (boot.js adds them on a GM's screen only), so a hook that has already
   * fired runs its work at once. Loaded the old way (tests, or before init) they wait for the hook as before.
   */
  A.atInit = (fn) => (A.pastInit ? fn() : globalThis.Hooks?.once?.("init", fn));
  A.atReady = (fn) => (globalThis.game?.ready ? fn() : globalThis.Hooks?.once?.("ready", fn));

  /**
   * 0.13.0: the GM vault. A player's browser receives every world setting, so the GM-only ones (the last audit, the run
   * records, the trusted sources, Monster check's last run) live in the kit vault instead (scripts/kit-vault.js), as files
   * only a GM's screen can find. Every read and write of those goes through A.gmData. Until gm-data.js has loaded the vault
   * (or when it cannot be used) it reads and writes the world settings, as before.
   */
  A.VAULTED = ["audit", "lastRun", "history", "trustedPacks", "fitLastRun"];

  /** Pure: a value that holds nothing (a setting at its default of {} or []). */
  A.vaultEmpty = (value) => value === null || value === undefined
    || (Array.isArray(value) ? value.length === 0 : typeof value === "object" && Object.keys(value).length === 0);

  /** Pure: the part of a run record the world setting keeps, so other GMs' screens know a run is live: no names, no paths. */
  A.runMark = (run) => (run && run.run ? { run: run.run, at: run.at ?? null, state: run.state ?? null, by: run.by ?? null } : null);

  /**
   * Pure: the run record to act on. `cached` is this screen's copy from the vault, `mark` the stub every screen has. When
   * this screen's copy is current (same stamp) it is the record; when another GM has stored a newer run that has not been
   * read yet, the stub stands in, so a live run elsewhere is never missed.
   */
  A.currentRun = (cached, mark, fresh) => {
    if (!mark?.run || fresh) return cached;
    if (cached?.run === mark.run) return { ...cached, state: mark.state, by: mark.by };
    return { ...mark };
  };

  A.gmData ??= (() => {
    const state = { mode: "setting", cache: new Map(), stamps: {} };
    const clone = (v) => (v === undefined ? v : structuredClone(v));
    const setting = (key) => game.settings.get(A.ID, key);
    const mark = () => { try { return game.settings.get(A.ID, "vaultMark") ?? {}; } catch { return {}; } };
    const inVault = (key) => state.mode === "vault" && A.VAULTED.includes(key);
    return {
      state,
      mark,
      /** The stored value, from the vault once it is loaded, else from the world setting. */
      get(key) {
        if (!inVault(key)) return setting(key);
        // A setting that still holds something is newer than the vault (written the old way after a failed upload, or
        // not moved yet), so it wins; an emptied one defers to the vault.
        const held = setting(key);
        const value = A.vaultEmpty(held) && state.cache.has(key) ? clone(state.cache.get(key)) : held;
        if (key !== "lastRun") return value;
        const m = mark();
        return A.currentRun(value, m.run, (m.stamps?.lastRun ?? null) === (state.stamps.lastRun ?? null));
      },
      /** Store a value: the vault first; if that fails, the world setting, the old way (and the GM is told once). */
      async set(key, value) {
        if (inVault(key)) {
          try { return await A.gmData.toVault(key, value); }
          catch (err) { A.gmData.warn?.(err); state.cache.delete(key); }
        }
        return game.settings.set(A.ID, key, value);
      }
    };
  })();

  /** What an audited spell turned out to be. */
  A.VERDICT = {
    CPR_CURRENT: "cpr-current",
    CPR_STALE: "cpr-stale",
    AUTOMATION: "automation-available",
    SRD_EQUIVALENT: "srd-equivalent",
    TRUSTED: "trusted",
    SRD_DRIFTED: "srd-drifted",
    NO_SOURCE: "no-source",
    UNCLASSIFIED: "unclassified"
  };

  /** What a repair would do about it. */
  A.ACTION = { NONE: "none", CPR: "cpr", SRD: "srd", FLAG: "flag" };

  /** Where a subject ends up once its findings are in. */
  A.STATUS = { COMPLIANT: "compliant", FIXABLE: "fixable", FLAGGED: "flagged" };

  /**
   * Every reason code a finding can carry. `human: true` means the module
   * cannot settle it and a person has to look; `human: false` means the
   * module can act on it unaided.
   */
  A.REASONS = {
    "no-source": { human: true },
    "unclassified": { human: true },
    "level-differs": { human: true },
    "cpr-still-stale": { human: true },
    "audit-failed": { human: true },
    "spell-not-found": { human: true },
    "spell-ambiguous": { human: true },
    "spell-list-unread": { human: true },
    "list-level-differs": { human: true },
    "slots-conflict": { human: true },
    "dc-unverifiable": { human: true },
    "dc-multiple-blocks": { human: true },
    "dc-bonus-formula": { human: true },
    "dc-effect-override": { human: true },
    "attack-bonus-formula": { human: true },
    "dc-flat-unknown": { human: true },
    "dc-pdf-ambiguous": { human: true },
    "dc-pdf-cr-differs": { human: true },
    "cpr-declined": { human: true },
    "fix-failed": { human: true },
    "changed-since-snapshot": { human: true },
    "dc-pdf-overrides-text": { human: false },
    "dc-kept": { human: false },
    "edition-mismatch": { human: false }
  };

  /** dnd5e's full-caster spell slot table (CONFIG.DND5E.SPELL_SLOT_TABLE): slots per spell level, by caster level 1 to 20. */
  A.SLOT_TABLE = [
    [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
    [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 3, 2, 2, 1, 1]
  ];

  /**
   * The slots a full caster of this level has, one count per spell level 1 to
   * 9. A level the table does not have (0, past 20, not a whole number) has none.
   * @param {number} level  caster level
   * @returns {number[]}  nine counts
   */
  A.slotsAt = (level) => {
    const row = Number.isInteger(level) ? A.SLOT_TABLE[level - 1] ?? [] : [];
    return Array.from({ length: 9 }, (_, i) => row[i] ?? 0);
  };

  /**
   * An actor's STORED caster level: `system.attributes.spell.level`, else the
   * older `system.details.spellLevel` (dnd5e moved it; a raw document can
   * still hold null in the new place and the level in the old one), else 0,
   * as a fresh sheet holds. Only whole numbers count. The audit plans the
   * level from this and the snapshot keeps this, so the two always agree.
   * @param {object|null|undefined} source  the actor's stored data (`_source`)
   * @returns {number}
   */
  A.storedCasterLevel = (source) => [source?.system?.attributes?.spell?.level, source?.system?.details?.spellLevel]
    .find(Number.isInteger) ?? 0;

  /**
   * Whether a GM has told the module to leave this actor's spell save DC as
   * it is: this module's `keepDc` flag, and only when it is exactly true.
   * @param {object|null|undefined} actor  an actor, or its data
   * @returns {boolean}
   */
  A.keepsDc = (actor) => actor?.flags?.[A.ID]?.keepDc === true;

  /**
   * The one name comparison used everywhere: lowercase, curly apostrophes
   * straightened, runs of whitespace collapsed, ends trimmed. Nothing else.
   * Parentheticals are part of a name ("Plane Shift (self only)" is not
   * "Plane Shift") and are never stripped.
   * @param {string} name
   * @returns {string}
   */
  A.normalizeName = (name) => String(name ?? "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  /**
   * The one reading of a save activity's `save.dc.calculation`, shared by the
   * mechanics signature and the flat-DC check so they cannot disagree about
   * what a flat DC is. Missing (undefined or null), "initial" and "spell" all
   * mean "spellcasting": dnd5e's schema starts the field at "initial", which
   * a spell resolves to the caster's own DC. "flat" and an explicit "" both
   * mean the empty calculation, a real flat DC that reads `save.dc.formula`.
   * Anything else (an ability key, "custom") comes back as its trimmed string.
   * @param {*} value  the raw calculation
   * @returns {string}
   */
  A.dcCalculation = (value) => {
    if (value === undefined || value === null) return "spellcasting";
    const c = String(value).trim();
    return c === "initial" || c === "spell" ? "spellcasting" : c === "flat" ? "" : c;
  };

  /**
   * Which ruleset an item belongs to, by CPR's rule: an empty, missing or
   * "2014" `system.source.rules` is "2014"; anything else is "2024".
   * @param {object} itemData  item data (an item or its toObject())
   * @returns {"2014"|"2024"}
   */
  A.editionOf = (itemData) => {
    const rules = itemData?.system?.source?.rules ?? "";
    return rules === "" || rules === "2014" ? "2014" : "2024";
  };
})();
