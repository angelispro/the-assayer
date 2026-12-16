globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
//
// Loads last: every hook here calls into the other scripts, and looks each
// function up on `Assayer` only when the hook fires.
(() => {
  const A = globalThis.Assayer;

  // The settings are registered in boot.js at init on every screen (0.12.5); here only Monster check's template.
  (A.atInit ?? ((fn) => Hooks.once("init", fn)))(() => {
    try { globalThis.AssayerFit?.prepare?.(); } catch (err) { console.warn("Assayer | Monster check's template", err); }
  });

  /**
   * 0.12.4: run by boot.js once the GM's scripts have all loaded. If the toolbar or the actors list was drawn before they
   * arrived, draw it again so the Monster check button and the badges show.
   */
  A.started = () => {
    if (ui.controls?.rendered) ui.controls.render();
    if (ui.actors?.rendered) ui.actors.render();
  };

  // v13: `controls` is a record and the token layer's group is `tokens`.
  Hooks.on("getSceneControlButtons", (controls) => {
    const group = controls.tokens;
    if (!group || A.toolsBroken) return;
    group.tools[A.ID] = {
      name: A.ID, // must equal the record key
      title: "MCHECK.Title",
      icon: "fa-solid fa-hammer",
      order: Object.keys(group.tools).length + 1,
      button: true,
      visible: game.user.isGM,
      // One button: the Monster check ledger (it opens the spell audit itself without CPR).
      onChange: () => (globalThis.AssayerFit?.openLedger ? globalThis.AssayerFit.openLedger() : A.openConsole()) // onChange, not onClick
    };
  });

  // v13 draws every window's header through this one hook; keepDcControl picks the NPC sheets out.
  Hooks.on("getHeaderControlsApplicationV2", (app, controls) => {
    const check = A.checkControl?.(app);
    if (check) controls.push(check);
    const control = A.keepDcControl(app);
    if (control) controls.push(control);
  });

  // Configure Settings: one short line a setting, the whole explanation behind a ? (players' own rows too).
  Hooks.on("renderSettingsConfig", (app, html) => {
    try { A.dressSettings(app, html); } catch (err) { console.error("Assayer | settings hints", err); }
  });

  // Badges are GM only: a stripe on an NPC a player can see would leak audit
  // state. v13 passes the directory as an HTMLElement.
  Hooks.on("renderActorDirectory", (app, html) => {
    if (game.user.isGM) A.paintBadges(html);
  });
  // A world's first audit creates the setting's document rather than
  // updating it, so both hooks repaint: the sidebar's directory, and a
  // popped-out one if it is open. Any change to what the console shows
  // (another GM's audit or run, say) also draws the console again, if it is
  // open; Foundry's registry holds an ApplicationV2 only while it is rendered.
  // 0.13.0: these are kept in the GM vault (gm-data.js), which calls A.gmDataChanged with the keys that changed; a world
  // still on the old way (no vault on this screen) changes the settings themselves, so both lead here.
  A.gmDataChanged = (keys) => {
    if (!game.user.isGM) return;
    if (keys.includes("audit")) {
      for (const el of [ui.actors?.element, globalThis.document?.getElementById("actors-popout")]) {
        if (el) A.paintBadges(el);
      }
    }
    if (["audit", "lastRun", "history"].some((key) => keys.includes(key))) {
      foundry.applications.instances.get(A.Console.DEFAULT_OPTIONS.id)?.refreshIfIdle();
    }
  };
  const changed = (setting) => {
    const key = String(setting?.key ?? "");
    if (key.startsWith(`${A.ID}.`)) A.gmDataChanged([key.slice(A.ID.length + 1)]);
  };
  Hooks.on("createSetting", changed);
  Hooks.on("updateSetting", changed);
})();
