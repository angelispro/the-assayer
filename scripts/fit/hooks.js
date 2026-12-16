globalThis.AssayerFit ??= {};

// Monster check's feature side, folded in from Farrier 0.3.0: its settings,
// the move of a world's Farrier settings into Assayer's, and its hooks. The
// flags Farrier wrote on monsters (scope "farrier") are read as they are; see
// core.js. The toolbar button and the sheet entry are Assayer's (main.js).
(() => {
  const F = globalThis.AssayerFit;

  /** Monster check's own template, read once on a GM's screen. Its settings are registered in boot.js (0.12.5). */
  F.prepare = () => {
    F.templates = foundry.applications.handlebars.loadTemplates({ "assayerfit.lines": "modules/the-assayer/templates/fit/lines.hbs" });
  };

  /**
   * A world setting Farrier stored, read whether or not Farrier is still on:
   * through Farrier's own registration when it is, else straight from the
   * world's stored settings. Undefined when there is none.
   */
  F.oldWorldSetting = (key) => {
    const full = `farrier.${key}`;
    try { if (game.settings.settings.has(full)) return game.settings.get("farrier", key); } catch { /* not registered */ }
    const store = game.settings.storage?.get?.("world");
    const doc = store?.getSetting?.(full) ?? store?.find?.((s) => s.key === full);
    if (!doc) return undefined;
    let value = doc.value;
    if (typeof value === "string") { try { value = JSON.parse(value); } catch { /* a plain string */ } }
    return value;
  };

  /** A client setting Farrier stored on this screen, or undefined. */
  F.oldClientSetting = (key) => {
    try {
      const raw = globalThis.localStorage?.getItem(`farrier.${key}`);
      return raw === null || raw === undefined ? undefined : JSON.parse(raw);
    } catch { return undefined; }
  };

  /**
   * Pure: what to carry over from Farrier's settings, given what Farrier
   * stored and what Assayer holds now. Never overwrites a value Monster
   * check already has.
   * @returns {{fitLastRun?: object, fitOnCreate?: boolean}}
   */
  F.migrationPlan = ({ oldLastRun, oldFitOnCreate, lastRun, fitOnCreate }) => {
    const out = {};
    if (oldLastRun?.id && !lastRun?.id) out.fitLastRun = oldLastRun;
    if (oldFitOnCreate === true && fitOnCreate !== true) out.fitOnCreate = true;
    return out;
  };

  /** Once per world, by the GM: carry Farrier's last run and Fit new monsters over. */
  F.migrate = async () => {
    if (!game.user.isGM) return false;
    // 0.12.0: with two GMs online, the active GM alone carries it over.
    if (game.users?.activeGM && !game.users.activeGM.isSelf) return false;
    if (game.settings.get(F.SETTINGS, "fitMigrated")) return false;
    const plan = F.migrationPlan({
      oldLastRun: F.oldWorldSetting("lastRun"),
      oldFitOnCreate: F.oldWorldSetting("fitOnCreate"),
      lastRun: F.gmGet("fitLastRun"),
      fitOnCreate: game.settings.get(F.SETTINGS, "fitOnCreate")
    });
    for (const [key, value] of Object.entries(plan)) await (key === "fitLastRun" ? F.gmSet(key, value) : game.settings.set(F.SETTINGS, key, value));
    await game.settings.set(F.SETTINGS, "fitMigrated", true);
    if (Object.keys(plan).length) ui.notifications.info(F.t("Migrated"));
    return Object.keys(plan).length > 0;
  };

  /** This screen's ledger scope, from Farrier's if Monster check has none yet. */
  F.migrateClient = async () => {
    const old = F.oldClientSetting("ledgerScope");
    if (old !== "scene") return;
    let mine;
    try { mine = globalThis.localStorage?.getItem(`${F.SETTINGS}.fitLedgerScope`); } catch { return; }
    if (mine === null || mine === undefined) await game.settings.set(F.SETTINGS, "fitLedgerScope", "scene");
  };

  (globalThis.Assayer?.atReady ?? ((fn) => Hooks.once("ready", fn)))(async () => {
    try { await F.migrate(); } catch (err) { console.warn("Assayer | carrying Farrier's settings over failed", err); }
    try { await F.migrateClient(); } catch { /* a convenience only */ }
    if (game.user.isGM && game.modules.get("farrier")?.active) ui.notifications.warn(F.t("StillOn"), { permanent: true });
  });

  // A monster the GM just made or imported: fit what is ready, if asked to.
  // When the old Farrier is still on it does this itself, so this stands aside.
  Hooks.on("createActor", (actor, options, userId) => {
    if (globalThis.Assayer?.toolsBroken) return;
    if (userId !== game.user.id || !game.user.isGM || actor.type !== "npc" || actor.pack) return;
    if (game.modules.get("farrier")?.active) return;
    if (!game.settings.get(F.SETTINGS, "fitOnCreate") || !F.cpr.active()) return;
    F.fit(actor).then((out) => {
      if (out.count) ui.notifications.info(F.t("Card.done", { features: F.count(out.count, "feature"), name: actor.name }));
    }).catch((err) => { console.error(`Assayer | ${actor.name}`, err); ui.notifications.warn(F.t("Card.fitFailed", { name: actor.name })); });
  });

  // CPR's packs or settings changed: read its features afresh next time.
  Hooks.on("updateSetting", (setting) => {
    if (String(setting?.key ?? "").startsWith(`${F.CPR}.`)) F.cpr.reset();
  });
})();
