globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  /** The CPR functions the bridge needs, by their place on `chrisPremades.utils`. */
  const REQUIRED = [
    ["itemUtils", "isUpToDate"],
    ["itemUtils", "itemUpdate"],
    ["compendiumUtils", "getPreferredAutomation"]
  ];

  /** Gambit's Premades, whose documents keep their version in the source line rather than in CPR's flags. */
  const GAMBITS = "gambits-premades";

  /** A string worth keeping, else null. */
  const text = (value) => (typeof value === "string" && value !== "" ? value : null);

  /**
   * The module and version of the document CPR would install, as the
   * bridge's `automation` reads them.
   */
  const offerOf = (found) => {
    const info = found?.flags?.["chris-premades"]?.info;
    const source = text(info?.source) ?? text(found?.compendium?.metadata?.packageName);
    return { source, version: text(source === GAMBITS ? found?.system?.source?.custom : info?.version) };
  };

  /**
   * The one place that touches Cauldron of Plentiful Resources (CPR).
   * `active` is whether the module is switched on; `missing` names any
   * required function its API no longer has; only a bridge that is `usable`
   * may be called. A lookup that throws answers null, never a guess, and
   * warns in the console naming the item. `update` does not catch: its
   * caller records the failure.
   *
   * `automation` answers whether CPR has a preferred automation for the
   * item (`found`) and that automation's spell level (`level`). CPR's
   * getPreferredAutomation answers the compendium Item it would install, or
   * undefined, so the level is that document's `system.level` when it is an
   * integer, and null ("not known") otherwise. The same document says which
   * release is on offer: `source`, the module it comes from, and `version`.
   * CPR's and MISC's documents carry both in `flags["chris-premades"].info`;
   * Gambit's names no module there, so its module is its pack's package and
   * its version is `system.source.custom`. Either is null when the document
   * does not say.
   * @returns {{active: boolean, usable: boolean, missing: string[],
   *   isUpToDate: (item: object) => Promise<number|null>,
   *   automation: (item: object) => Promise<{found: boolean, level: number|null, source: string|null,
   *     version: string|null}|null>,
   *   update: (item: object) => Promise<boolean>}}
   */
  /**
   * The automation functions CPR 2 needs, by their place on `cat.utils`.
   * CPR 2 (Foundry 14) has no `chrisPremades` global: it is a set of
   * automations registered with Coven's Automation Toolkit (`cat`), and the
   * lookups and the updater live there.
   */
  const CAT_REQUIRED = [
    ["automationUtils", "getAutomationStatus"],
    ["automationUtils", "getCurrentAutomation"],
    ["automationUtils", "getMassApplyAutomations"],
    ["automationUtils", "sortByPriority"],
    ["automationUtils", "updateItem"]
  ];

  /** CAT's automation status, as CPR 1's isUpToDate numbers: -1 none, 0 stale, 1 current, 2 generic. */
  const statusAsUpToDate = (status) => {
    if (!Number.isFinite(status)) return null;
    if (status === 0) return 0;
    if (status === 1 || status === 2) return 1;
    if (status === 3) return 2;
    return -1;
  };
  A.catStatusAsUpToDate = statusAsUpToDate;

  /**
   * The bridge over CPR 2 and CAT, the same shape as CPR 1's. The automation
   * CAT would put on the item is the one already applied, else the best of
   * the ones a mass apply may use (automation modules, never the plain SRD
   * content), in the GM's source order, for the item's rules by CPR's rule.
   * `update` installs exactly that one and answers whether the item now
   * carries it, since CAT's updater answers nothing.
   */
  const catBridge = (active) => {
    const cat = globalThis.cat;
    const utils = cat?.utils;
    const missing = CAT_REQUIRED
      .filter(([group, fn]) => typeof utils?.[group]?.[fn] !== "function")
      .map((path) => path.join("."));
    // CAT reads every automation compendium a moment after ready; until it is done every lookup finds nothing.
    if (active && !missing.length && cat?.lib?.constants?.automations?.ready !== true) missing.push("automations.ready");
    const au = utils?.automationUtils;
    const choose = (item) => {
      const rules = A.editionOf(item.toObject());
      return au.getCurrentAutomation(item) ?? au.sortByPriority(au.getMassApplyAutomations(item, { rules }))[0] ?? null;
    };
    return {
      active,
      usable: active && missing.length === 0,
      missing,
      isUpToDate: async (item) => {
        try {
          return statusAsUpToDate(au.getAutomationStatus(item));
        } catch (err) {
          console.warn(`Assayer | CPR version check failed for ${item?.uuid}; unclassified:`, err);
          return null;
        }
      },
      automation: async (item) => {
        try {
          const chosen = choose(item);
          const found = chosen?.uuid ? await fromUuid(chosen.uuid) : null;
          const level = found?.system?.level;
          const source = text(chosen?.source);
          const version = text(source === GAMBITS ? found?.system?.source?.custom ?? chosen?.version : chosen?.version);
          return { found: Boolean(chosen), level: Number.isInteger(level) ? level : null, source, version };
        } catch (err) {
          console.warn(`Assayer | CPR automation lookup failed for ${item?.uuid}; unclassified:`, err);
          return null;
        }
      },
      update: async (item) => {
        const chosen = choose(item);
        if (!chosen) return false;
        await au.updateItem(item, { source: chosen.source, rules: chosen.rules });
        const after = await fromUuid(item.uuid);
        return after?.flags?.cat?.automation?.source === chosen.source;
      }
    };
  };

  A.cprBridge = () => {
    if (!globalThis.chrisPremades && globalThis.cat) {
      const active = game.modules.get("chris-premades")?.active === true && game.modules.get("cat")?.active === true;
      return catBridge(active);
    }
    const utils = globalThis.chrisPremades?.utils;
    const active = game.modules.get("chris-premades")?.active === true;
    const missing = REQUIRED
      .filter(([group, fn]) => typeof utils?.[group]?.[fn] !== "function")
      .map((path) => path.join("."));
    return {
      active,
      usable: active && missing.length === 0,
      missing,
      // -1 none, 0 stale, 1 current, 2 generic; CPR answers undefined for an
      // actor type it does not support.
      isUpToDate: async (item) => {
        try {
          const answer = await utils.itemUtils.isUpToDate(item);
          return Number.isFinite(answer) ? answer : null;
        } catch (err) {
          console.warn(`Assayer | CPR version check failed for ${item?.uuid}; unclassified:`, err);
          return null;
        }
      },
      automation: async (item) => {
        try {
          // CPR's own rule: a 2014 item looks for legacy automation.
          const rules = A.editionOf(item.toObject()) === "2014" ? "legacy" : "modern";
          const identifier = item.actor?.flags?.["chris-premades"]?.info?.identifier;
          const found = await utils.compendiumUtils.getPreferredAutomation(item, { identifier, rules });
          const level = found?.system?.level;
          return { found: Boolean(found), level: Number.isInteger(level) ? level : null, ...offerOf(found) };
        } catch (err) {
          console.warn(`Assayer | CPR automation lookup failed for ${item?.uuid}; unclassified:`, err);
          return null;
        }
      },
      update: async (item) => Boolean(await utils.itemUtils.itemUpdate(item))
    };
  };
})();
