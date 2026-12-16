globalThis.AssayerFit ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only thing that leaves is what is put on `Farrier`.
(() => {
  const F = globalThis.AssayerFit;

  /**
   * The flag scope on items and actors. Kept as "farrier" when Farrier folded
   * into Assayer (0.9.0), so every monster Farrier already fitted is still
   * read, fitted again and taken back. Flags are only ever read and written by
   * path, never through getFlag, so the scope needs no active module.
   */
  F.ID = "farrier";
  /** Where this engine's settings live now: Assayer's own. */
  F.SETTINGS = "the-assayer";
  /** 0.13.0: Monster check's GM-only records go through Assayer's GM vault (core.js), or the world setting when it is not there. */
  F.gmGet = (key) => (globalThis.Assayer?.gmData?.get ? globalThis.Assayer.gmData.get(key) : game.settings.get(F.SETTINGS, key));
  F.gmSet = (key, value) => (globalThis.Assayer?.gmData?.set ? globalThis.Assayer.gmData.set(key, value) : game.settings.set(F.SETTINGS, key, value));
  F.CPR = "chris-premades";

  /** How sure a recognition is, which decides whether one press may write it. */
  F.TIER = {
    SURE: "sure",       // the text says exactly what the CPR feature does
    LIKELY: "likely",   // recognised, but the wording leaves room; ticked by hand
    MANUAL: "manual"    // CPR has a feature for it, but it needs a person's setup
  };

  /** Where one of a monster's features stands. */
  F.STATUS = {
    AUTOMATED: "automated", // already carries automation; never touched
    NAMED: "named",         // CPR (or Gambit's, MISC, ACC) ships this exact feature
    READY: "ready",         // a generic CPR feature fits, sure tier
    REVIEW: "review",       // a generic CPR feature probably fits
    MANUAL: "manual",       // a generic CPR feature exists but wants hand setup
    HANDLED: "handled",     // the item's own effect already does the job
    NONE: "none"            // nothing recognised
  };

  /** dnd5e's size keys in order; the index is CPR's "numerical" size. */
  F.SIZE_KEYS = ["tiny", "sm", "med", "lg", "huge", "grg"];
  F.SIZE_WORDS = { tiny: 0, small: 1, medium: 2, large: 3, huge: 4, gargantuan: 5 };

  F.DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic",
    "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];

  /**
   * Where the medkit files a generic feature's macro name, by the key the
   * feature's definition carries. This is the medkit's own table (its Dev
   * Tools tab): a definition key the table lacks (effect, time) gets no flag.
   */
  F.MACRO_PATHS = {
    item: "macros.midi.item",
    actor: "macros.midi.actor",
    aura: "macros.aura",
    combat: "macros.combat",
    movement: "macros.movement",
    check: "macros.check",
    save: "macros.save",
    skill: "macros.skill",
    tool: "macros.toolCheck",
    death: "macros.death",
    rest: "macros.rest",
    d20: "macros.d20"
  };

  /** Flag scopes that mean another tool owns the item's automation. */
  F.HANDS_OFF = ["the-warband", "witchking"];

  /** Read a dotted path off a plain object. */
  F.get = (object, path) => {
    let at = object;
    for (const part of String(path).split(".")) {
      if (at === null || at === undefined) return undefined;
      at = at[part];
    }
    return at;
  };

  /** Write a dotted path onto a plain object, making the levels on the way. */
  F.set = (object, path, value) => {
    const parts = String(path).split(".");
    let at = object;
    for (const part of parts.slice(0, -1)) {
      if (typeof at[part] !== "object" || at[part] === null) at[part] = {};
      at = at[part];
    }
    at[parts.at(-1)] = value;
    return object;
  };

  /** A deep copy of plain data. */
  F.copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

  /** Drop empty objects and arrays all the way down; returns undefined when nothing is left. */
  F.prune = (value) => {
    if (Array.isArray(value)) return value.length ? value : undefined;
    if (value && typeof value === "object") {
      const out = {};
      for (const [key, inner] of Object.entries(value)) {
        const kept = F.prune(inner);
        if (kept !== undefined) out[key] = kept;
      }
      return Object.keys(out).length ? out : undefined;
    }
    return value === undefined || value === null ? undefined : value;
  };
})();
