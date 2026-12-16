globalThis.AssayerFit ??= {};

// Everything Farrier asks of the running Cauldron of Plentiful Resources
// goes through here, so the rest of the module never names CPR's internals.
(() => {
  const F = globalThis.AssayerFit;
  const api = () => globalThis.chrisPremades;
  const cache = { generics: {}, known: null };

  /** Monster-feature packs whose folders are named for the monster they belong to. */
  const MONSTER_PACKS = [
    "chris-premades.CPRMonsterFeatures", "chris-premades.CPRMonsterFeatures2024",
    "gambits-premades.gps-monster-features", "gambits-premades.gps-monster-features-2024",
    "midi-item-showcase-community.misc-monster-features", "midi-item-showcase-community.misc-monster-features-2024",
    "automated-crafted-creations.ACCMonsterFeatures"
  ];

  F.cpr = {
    /** CPR is on and has finished putting its API up. */
    active: () => Boolean(game.modules.get(F.CPR)?.active && api()?.legacyMacros && api()?.utils),

    version: () => game.modules.get(F.CPR)?.version ?? "",

    /**
     * CPR 2 (Foundry 14) is on: no `chrisPremades` global, its features are
     * CAT automations with other generic features and flags (flags.cat), so
     * the feature fitting, written for CPR 1's generic features, stands down.
     */
    two: () => Boolean(game.modules.get(F.CPR)?.active && !api() && globalThis.cat),

    /**
     * The generic monster features usable on an item of these rules, by
     * key. The medkit lists them from the legacy set; CPR then looks a
     * feature's macro up in the set that matches the item's rules, so a
     * feature counts for 2024 items only when the modern set has it too.
     * @param {"legacy"|"modern"} rules
     */
    generics(rules) {
      if (cache.generics[rules]) return cache.generics[rules];
      const legacy = api().legacyMacros ?? {};
      const lookup = rules === "modern" ? api().macros ?? {} : legacy;
      const out = {};
      for (const [key, def] of Object.entries(legacy)) {
        if (def?.isGenericFeature === true && lookup[key]) out[key] = F.genericDef(def);
      }
      return (cache.generics[rules] = out);
    },

    /** Every monster name a premade pack files features under. */
    async known() {
      if (cache.known) return cache.known;
      const names = new Set();
      for (const id of MONSTER_PACKS) {
        const pack = game.packs.get(id);
        if (!pack) continue;
        await pack.getIndex();
        for (const folder of pack.folders) names.add(folder.name);
      }
      return (cache.known = names);
    },

    /**
     * The named premade CPR would install on this item, if any: its own
     * monster features, Gambit's, MISC's, ACC's, or a compendium the GM
     * added in CPR's settings, in CPR's own order of preference.
     * @param {Item} item
     * @param {string} [identifier]  the monster to look the NPC up as
     * @returns {Promise<{name: string, uuid: string, pack: string}|null>}
     */
    async named(item, identifier) {
      const { compendiumUtils, genericUtils } = api().utils;
      const found = await compendiumUtils.getPreferredAutomation(item, { identifier, rules: genericUtils.getRules(item), type: "npc" });
      return found ? { name: found.name, uuid: found.uuid, pack: found.pack ?? "" } : null;
    },

    /** Have CPR install its preferred premade on the item: the medkit's own Update. */
    install: (item) => api().utils.itemUtils.itemUpdate(item),

    /** Forget what was read from CPR (after CPR or a pack changes). */
    reset() { cache.generics = {}; cache.known = null; }
  };
})();
