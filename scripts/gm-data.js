globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
//
// 0.13.0: the GM vault. core.js keeps A.gmData's get and set; this file loads the vault at ready, moves what the world
// settings still hold into it (the active GM only, once), and re-reads a key when another GM's screen has stored it.
// The world setting `vaultMark` is what every screen sees instead: a stamp per key and the live run's id, time, state and
// user. Nothing in it names an actor, a spell or a file.
(() => {
  const A = globalThis.Assayer;
  const G = A.gmData;
  const vaultKey = (key) => `${A.ID}.${key}`;
  const vault = () => globalThis.KitVault;
  const stamp = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  /** Pure: the mark after `key` was stored with `stamp`; a stored run also leaves its stub. */
  A.nextVaultMark = (mark, key, value, at) => {
    const next = { ...(mark ?? {}), stamps: { ...(mark?.stamps ?? {}), [key]: at } };
    if (key === "lastRun") next.run = A.runMark(value);
    return next;
  };

  /** Pure: the keys whose stamp differs between two marks. */
  A.vaultMarkChanged = (before, after) => A.VAULTED.filter((key) => (before?.stamps?.[key] ?? null) !== (after?.stamps?.[key] ?? null));

  /** Pure: the keys the world settings still hold something for, in the order they move. */
  A.vaultMovePlan = (values) => A.VAULTED.filter((key) => !A.vaultEmpty(values[key]));

  // Loaded without core.js (a test of this file alone) there is no store to load into.
  if (!G) return;

  /** What each vaulted setting is reset to once its value is safe in the vault. */
  const EMPTY = { audit: {}, lastRun: {}, history: [], trustedPacks: [], fitLastRun: {} };

  let warned = false;
  /** Tell the GM once that the vault could not be used, so Assayer keeps its records the old way. */
  G.warn = (err) => {
    if (err) console.warn("Assayer | GM vault", err);
    if (warned || !game.user?.isGM) return;
    warned = true;
    const text = game.i18n?.has?.("ASSAYER.Vault.Failed") ? game.i18n.localize("ASSAYER.Vault.Failed")
      : "Assayer could not use its GM vault, so it keeps its audit and runs in world settings, where players' browsers get them. Check that Gamemasters may upload and browse files.";
    ui.notifications?.warn?.(text);
  };

  /** Write one key to the vault, keep it here, stamp the mark, and clear any copy the world setting still holds. */
  G.toVault = async (key, value) => {
    await vault().write(vaultKey(key), value);
    G.state.cache.set(key, structuredClone(value));
    const at = stamp();
    G.state.stamps[key] = at;
    await game.settings.set(A.ID, "vaultMark", A.nextVaultMark(G.mark(), key, value, at));
    // A copy left in the setting (written the old way after a failed upload) would read as newer than the vault next load.
    let left = null;
    try { left = game.settings.get(A.ID, key); } catch { /* not registered */ }
    if (!A.vaultEmpty(left)) await game.settings.set(A.ID, key, EMPTY[key]);
    return value;
  };

  /**
   * Move what the world settings hold into the vault: each key written, read back and compared, and only then cleared
   * from the setting. A key that fails stays in its setting, untouched, and Assayer reads it from there.
   * @returns {Promise<string[]>} the keys moved
   */
  G.migrate = async () => {
    const values = Object.fromEntries(A.VAULTED.map((key) => [key, game.settings.get(A.ID, key)]));
    const moved = [];
    for (const key of A.vaultMovePlan(values)) {
      // Read again just before it moves: a write since the plan was made is the one to keep.
      values[key] = game.settings.get(A.ID, key);
      if (A.vaultEmpty(values[key])) continue;
      try {
        await vault().write(vaultKey(key), values[key]);
        vault().forget();
        const back = await vault().read(vaultKey(key));
        if (JSON.stringify(back) !== JSON.stringify(values[key])) throw new Error(`kit vault: ${key} did not read back the same`);
        G.state.cache.set(key, structuredClone(values[key]));
        const at = stamp();
        G.state.stamps[key] = at;
        await game.settings.set(A.ID, "vaultMark", A.nextVaultMark(G.mark(), key, values[key], at));
        await game.settings.set(A.ID, key, EMPTY[key]);
        moved.push(key);
      } catch (err) {
        G.state.cache.delete(key);
        G.warn(err);
      }
    }
    if (moved.length) console.info(`Assayer | moved into the GM vault: ${moved.join(", ")}`);
    return moved;
  };

  /** Read every vaulted key, then (the active GM only) move what the settings still hold. Resolves when the GM's UI may read. */
  G.load = async () => {
    if (!game.user?.isGM) return false;
    if (!vault()?.usable?.()) { if (game.users?.activeGM?.isSelf) G.warn(); return false; }
    try {
      const mark = G.mark();
      for (const key of A.VAULTED) {
        const value = await vault().read(vaultKey(key));
        if (value !== null) G.state.cache.set(key, value);
        G.state.stamps[key] = mark.stamps?.[key] ?? null;
      }
    } catch (err) {
      G.state.cache.clear();
      G.warn(err);
      return false;
    }
    G.state.mode = "vault";
    if (game.users?.activeGM?.isSelf) await G.migrate();
    A.gmDataChanged?.(A.VAULTED);
    return true;
  };

  /** Read again the keys another GM's screen has stored since. */
  G.refresh = async (keys) => {
    if (G.state.mode !== "vault") return;
    const mark = G.mark();
    const stale = keys.filter((key) => (G.state.stamps[key] ?? null) !== (mark.stamps?.[key] ?? null));
    if (stale.length) vault().forget();
    for (const key of stale) {
      try {
        const value = await vault().read(vaultKey(key));
        if (value === null) G.state.cache.delete(key); else G.state.cache.set(key, value);
        G.state.stamps[key] = mark.stamps?.[key] ?? null;
      } catch (err) { console.warn(`Assayer | GM vault: could not read ${key} again`, err); }
    }
  };

  /** Settled once the vault is loaded (or found unusable). The GM's windows wait for it before they first draw. */
  G.ready = new Promise((resolve) => {
    A.atReady(() => G.load().then(resolve, (err) => { G.warn(err); resolve(false); }));
  });

  // Every screen sees the mark change; a GM's screen reads again what changed, then redraws what shows it.
  let lastMark = null;
  const onMark = async (setting) => {
    if (setting?.key !== `${A.ID}.vaultMark` || !game.user?.isGM) return;
    const now = G.mark();
    const changed = A.vaultMarkChanged(lastMark, now);
    lastMark = now;
    if (!changed.length) return;
    await G.ready;
    await G.refresh(changed);
    A.gmDataChanged?.(changed);
  };
  A.atReady(() => { lastMark = G.mark(); });
  globalThis.Hooks?.on?.("createSetting", onMark);
  globalThis.Hooks?.on?.("updateSetting", onMark);
})();
