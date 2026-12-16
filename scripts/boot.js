globalThis.Assayer ??= {};

// The one script module.json loads on every screen. Assayer is a GM's tool: a player's screen registers the settings (so a
// macro or another module can read them) and stops there, never fetching the other 34 scripts (about 430 KB).
//
// 0.12.5: every setting is registered here, at init, before anything waits, so nothing that reads one early finds it
// missing. On a GM's screen the tools follow: all 34 files are fetched at once, and only when every one has arrived are they
// run, in the order flags["the-assayer"].gmScripts lists them. If one cannot be fetched, none runs and the GM is told (a
// half-loaded Assayer could write half a fix); if one throws while running, the rest are not run and the GM is told too.
// A.started() then does what their own init and ready hooks would have done (those have passed by the time they arrive).
(() => {
  const A = globalThis.Assayer;
  const ID = "the-assayer";

  /** The books whose printed spell save DCs Assayer knows, slug to title; one on/off setting each. Mirrors pdf-data.js (a test keeps them equal). */
  A.BOOKS = {};

  /** Is this screen a GM's (or an Assistant GM's)? At init game.user is not built yet, so read the world's user list. */
  A.isGmScreen = () => {
    try {
      if (globalThis.game?.user) return Boolean(game.user.isGM);
      const me = (globalThis.game?.data?.users ?? []).find((u) => u._id === game.userId);
      return Number(me?.role ?? 0) >= Number(globalThis.CONST?.USER_ROLES?.ASSISTANT ?? 3);
    } catch { return false; }
  };

  /**
   * Trusted spell sources' menu. Its page (A.TrustedPacks) is in a GM's script, so the menu names this stand-in, which
   * opens the real page when the GM clicks. Foundry wants a menu's type to be an ApplicationV2 (checked live: anything else
   * is refused), so it is one in name; its constructor hands back the real page. The menu is restricted: a player never sees it.
   */
  const trustedPacksMenu = () => {
    const Base = globalThis.foundry?.applications?.api?.ApplicationV2 ?? class {};
    return class AssayerTrustedPacksMenu extends Base {
      constructor(...args) {
        if (typeof A.TrustedPacks !== "function") throw new Error("Assayer | its tools are not loaded on this screen");
        return new A.TrustedPacks(...args);
      }
    };
  };

  /**
   * Every Assayer setting, on every screen, at init. World settings in the list are a GM's to see; the two client
   * settings (motion, a download on each Fix All) only matter on a GM's screen, so a player's list leaves them out.
   * Hidden ones: `audit` (the last audit), `lastRun` (the run Revert undoes next), `history` (earlier runs, at most 10),
   * `trustedPacks` (the Item compendiums the GM trusts) and Monster check's `fitLastRun`, `fitLedgerScope`, `fitMigrated`.
   * Since 0.13.0 the values of audit, lastRun, history, trustedPacks and fitLastRun are kept in the GM vault (gm-data.js);
   * the settings stay registered, empty, for a screen where the vault cannot be used and for the move into it.
   */
  A.registerSettings = () => {
    const gm = A.isGmScreen();
    for (const key of ["audit", "lastRun"]) {
      game.settings.register(ID, key, { scope: "world", config: false, type: Object, default: {} });
    }
    game.settings.register(ID, "history", { scope: "world", config: false, type: Array, default: [] });
    game.settings.register(ID, "trustedPacks", { scope: "world", config: false, type: Array, default: [] });
    // 0.13.0: the five above (and fitLastRun below) live in the GM vault once a GM has loaded the world; this is what every
    // screen sees instead: a stamp per key and the live run's id, time, state and user. No names, no spells, no paths.
    game.settings.register(ID, "vaultMark", { scope: "world", config: false, type: Object, default: {} });
    // Per client, since motion is a matter of taste and of comfort. The device's own reduce-motion setting turns it off too.
    game.settings.register(ID, "motion", {
      name: "ASSAYER.Settings.motionName",
      hint: "ASSAYER.Settings.motionHint",
      scope: "client",
      config: gm,
      type: String,
      default: "full",
      choices: { full: "ASSAYER.Settings.motionFull", off: "ASSAYER.Settings.motionOff" }
    });
    // The server copy is the safety net; a browser download each Fix All is opt-in.
    game.settings.register(ID, "downloadSnapshot", {
      name: "ASSAYER.Settings.downloadName",
      hint: "ASSAYER.Settings.downloadHint",
      scope: "client",
      config: gm,
      type: Boolean,
      default: false
    });
    for (const [slug, title] of Object.entries(A.BOOKS)) {
      game.settings.register(ID, `book.${slug}`, {
        name: title,
        hint: "ASSAYER.Settings.bookHint",
        scope: "world",
        config: true,
        type: Boolean,
        default: true
      });
    }
    // Monster check's feature side (folded in from Farrier).
    game.settings.register(ID, "fitLastRun", { scope: "world", config: false, type: Object, default: {} });
    game.settings.register(ID, "fitOnCreate", {
      name: "MCHECK.Settings.fitOnCreateName", hint: "MCHECK.Settings.fitOnCreateHint",
      scope: "world", config: true, type: Boolean, default: false
    });
    game.settings.register(ID, "fitLedgerScope", { scope: "client", config: false, type: String, default: "world" });
    /** Set once a world's Farrier settings have been carried over (or there were none). */
    game.settings.register(ID, "fitMigrated", { scope: "world", config: false, type: Boolean, default: false });
    // The menu last, on its own: if Foundry ever refuses it, every setting above is registered all the same.
    try {
      game.settings.registerMenu(ID, "trustedPacks", {
        name: "ASSAYER.Settings.trustedName",
        label: "ASSAYER.Settings.trustedLabel",
        hint: "ASSAYER.Settings.trustedHint",
        icon: "fa-solid fa-book-open",
        type: trustedPacksMenu(),
        restricted: true
      });
    } catch (err) { console.error("Assayer | the Trusted spell sources menu", err); }
  };

  /** The GM's scripts, in load order, from the manifest's flags. Only plain paths under scripts/. */
  A.gmScriptList = () => {
    const list = globalThis.game?.modules?.get?.(ID)?.flags?.[ID]?.gmScripts;
    return Array.isArray(list) ? list.filter((f) => typeof f === "string" && /^scripts\/[\w-]+(?:\/[\w-]+)*\.js$/.test(f)) : [];
  };

  /** How long one file may take to arrive before Assayer gives up and says so (a slow host, a dropped connection). */
  A.FETCH_TIMEOUT_MS = 60000;

  /**
   * Fetch every GM script at once, then run them in order, all or nothing. Once. Resolves { loaded: true } when all ran,
   * { loaded: false } on a player's screen, and { loaded: false, failed: [files] } when a file could not be fetched (then
   * none ran) or threw while running (then the ones after it did not run).
   * @returns {Promise<{loaded: boolean, failed?: string[]}>}
   */
  A.loadGmTools = (doc = globalThis.document, fetcher = globalThis.fetch) => {
    if (A.gmToolsReady) return A.gmToolsReady;
    const list = A.isGmScreen() ? A.gmScriptList() : [];
    if (!list.length || !doc?.createElement || typeof fetcher !== "function") return (A.gmToolsReady = Promise.resolve({ loaded: false }));
    const route = (f) => globalThis.foundry?.utils?.getRoute?.(`modules/${ID}/${f}`) ?? `modules/${ID}/${f}`;
    const get = async (f) => {
      try {
        const signal = globalThis.AbortSignal?.timeout?.(A.FETCH_TIMEOUT_MS);
        const res = await fetcher(route(f), signal ? { signal } : undefined);
        if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
        return { f, code: await res.text() };
      } catch (err) {
        console.error(`Assayer | could not load ${f}`, err);
        return { f, code: null };
      }
    };
    A.gmToolsReady = Promise.all(list.map(get)).then((files) => {
      const missing = files.filter((x) => x.code === null).map((x) => x.f);
      if (missing.length) return { loaded: false, failed: missing };
      // An inline script runs the moment it is added, in this same task, so an error event seen meanwhile is its own.
      const win = doc.defaultView ?? globalThis;
      for (const { f, code } of files) {
        let threw = null;
        const onError = (event) => { threw = event?.error ?? event; };
        win.addEventListener?.("error", onError);
        try {
          const el = doc.createElement("script");
          el.textContent = `${code}\n//# sourceURL=${route(f)}`;
          doc.head.appendChild(el);
        } catch (err) { threw = err; }
        finally { win.removeEventListener?.("error", onError); }
        if (threw) { console.error(`Assayer | ${f} failed to run`, threw); return { loaded: false, failed: [f] }; }
      }
      return { loaded: true };
    });
    return A.gmToolsReady;
  };

  /** Tell the GM the tools did not load, once the page can show a notice. Assayer's button stays away until a reload. */
  A.reportBrokenLoad = (failed) => {
    const show = () => {
      const key = "ASSAYER.Boot.failed";
      const files = failed.join(", ");
      const text = game.i18n?.has?.(key) ? game.i18n.format(key, { files }) : `Assayer could not load all of its tools (${files}), so it is switched off on this screen. Reload the page. If it happens again, reinstall Assayer.`;
      ui.notifications?.error?.(text, { permanent: true });
    };
    if (globalThis.game?.ready) show();
    else globalThis.Hooks?.once?.("ready", show);
  };

  globalThis.Hooks?.once?.("init", () => {
    // Read by A.atInit and A.atReady (core.js): a hook that has already fired runs its work at once.
    A.pastInit = true;
    try { A.registerSettings(); } catch (err) { console.error("Assayer | settings", err); }
    A.loadGmTools().then(({ loaded, failed }) => {
      if (failed?.length) { A.toolsBroken = failed; A.reportBrokenLoad(failed); return; }
      if (!loaded) return;
      try { A.started?.(); } catch (err) { console.error("Assayer | start", err); }
    });
  });
})();
