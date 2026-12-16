globalThis.AssayerFit ??= {};

// The rehearsal: Farrier fits a throwaway creature from real statblock text,
// then plays each fitted feature as a real midi-qol roll against a throwaway
// dummy and says which ones Cauldron of Plentiful Resources carried out. It
// is the one way to prove the rules on a given server's versions. Everything
// it makes is invisible to players and removed at the end.
(() => {
  const F = globalThis.AssayerFit;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /**
   * Wait for what a feature does to show, not for a set time: `test` is
   * asked now, again on every one of `hooks` (the moment the effect, the
   * token move or the hit point change lands), and once a second besides,
   * for at most `ms`. Answers whether it came true. A slow client only makes
   * this slower, never wrong.
   * @param {() => boolean} test
   * @param {string[]} [hooks]
   * @param {number} [ms]
   * @returns {Promise<boolean>}
   */
  F.rehearsalWhen = (test, hooks = [], ms = 20000) => new Promise((resolve) => {
    const ask = () => { try { return Boolean(test()); } catch { return false; } };
    if (ask()) return resolve(true);
    const ids = [];
    let tick = null;
    let timer = null;
    const finish = (value) => {
      for (const [hook, id] of ids) Hooks.off(hook, id);
      clearInterval(tick);
      clearTimeout(timer);
      resolve(value);
    };
    // A hook fires as the change is made; the actor's derived data (its statuses) settles a moment after.
    const look = () => { if (ask()) finish(true); else setTimeout(() => { if (ask()) finish(true); }, 0); };
    for (const hook of hooks) ids.push([hook, Hooks.on(hook, look)]);
    tick = setInterval(look, 1000);
    timer = setTimeout(() => finish(ask()), ms);
  });

  /**
   * The rehearsal's tokens, each found by the actor it stands for. Foundry
   * does not promise to answer a batch of new tokens in the order it was
   * asked for them: with a player connected the 0.12.1 rehearsal took the
   * ally for the dummy, aimed every blow at a creature 10 feet away, and
   * read the wrong creature for each result.
   * @param {{id: string, actorId: string}[]} docs  the new token documents
   * @param {...{id: string}} actors
   * @returns {Array<object|undefined>}  one token document per actor, in the actors' order
   */
  F.rehearsalTokens = (docs, ...actors) => actors.map((actor) => docs.find((doc) => doc.actorId === actor.id));

  /**
   * One roll with a time limit that says why it ran out. midi-qol's
   * completeActivityUse only answers when its workflow finishes: if the
   * activity's use throws (a module's hook, a token still drawing), the
   * promise never settles. So the roll races `ms`, and any error the page
   * raises meanwhile is kept: the stall's message names that error, or the
   * workflow step midi-qol stopped at (`stateNow`), or else the plain line.
   * The thrown error carries `stalled: true`.
   * @param {() => Promise<any>} use
   * @param {{ms?: number, stateNow?: () => string|null, t: Function}} options
   */
  F.rehearsalRoll = async (use, { ms = 25000, stateNow = () => null, t }) => {
    const errors = [];
    const caught = (event) => {
      const why = event?.reason ?? event?.error ?? event?.message;
      if (why) errors.push(String(why?.message ?? why).split("\n")[0].slice(0, 160));
    };
    globalThis.addEventListener?.("unhandledrejection", caught);
    globalThis.addEventListener?.("error", caught);
    let timer = null;
    try {
      return await Promise.race([use(), new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          let state = null;
          try { state = stateNow(); } catch { /* the step is a clue only */ }
          const note = errors.length ? t("stalledError", { why: errors[0] }) : state ? t("stalledAt", { state }) : t("stalled");
          reject(Object.assign(new Error(note), { stalled: true }));
        }, ms);
      })]);
    } finally {
      clearTimeout(timer);
      globalThis.removeEventListener?.("unhandledrejection", caught);
      globalThis.removeEventListener?.("error", caught);
    }
  };

  /**
   * 0.12.5: what the page looked like when a rehearsal roll stalled, kept on Assayer.lastStall and in the console, so the
   * next stall says more than "it stalled": the workflow's step, midi-qol's live workflows, the windows open, whether
   * the target's token was drawn, and the frame rate.
   */
  F.stallClue = ({ midi, activity, target, message }) => {
    const safe = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };
    const flows = safe(() => [...(midi?.Workflow?.workflows?.values?.() ?? [])].map((w) => (w instanceof WeakRef ? w.deref() : w)).filter(Boolean), []);
    return {
      at: new Date().toISOString(),
      message,
      item: activity?.item?.name ?? null,
      step: safe(() => workflowOf(midi, activity)?.currentAction?.name ?? null),
      workflows: flows.map((w) => `${w.item?.name ?? "?"}: ${w.currentAction?.name ?? "?"}${w.aborted ? " (aborted)" : ""}`),
      windows: safe(() => [...foundry.applications.instances.values(), ...Object.values(ui.windows ?? {})].map((app) => app.constructor?.name ?? "?"), []),
      tokenDrawn: safe(() => Boolean(canvas.tokens.get(target?.id)?.targetArrows), null),
      fps: safe(() => Math.round(canvas.app.ticker.FPS), null)
    };
  };

  /** midi-qol's live workflow for an activity, whatever key it is filed under now (it moves to the chat card's). */
  const workflowOf = (midi, activity) => {
    try {
      for (let entry of midi.Workflow?.workflows?.values?.() ?? []) {
        if (entry instanceof WeakRef) entry = entry.deref();
        if (entry?.activity?.uuid === activity.uuid && !entry.aborted) return entry;
      }
    } catch { /* midi-qol's insides are a clue only */ }
    return null;
  };

  /** A row's note when the roll did its part and Cauldron's feature never showed: plainly Cauldron's, not Monster check's. */
  const cauldron = (t, why) => t("cauldronDid", { why });

  const ID = { atk: "frAttack00000001", save: "frSave0000000001", dmg: "frDamage00000001" };
  const part = (formula, type) => ({ custom: { enabled: true, formula: String(formula) }, types: [type] });
  const attack = (parts, id = ID.atk) => ({ [id]: {
    _id: id, type: "attack", activation: { type: "action" },
    // A threshold of 21 means no critical hits: other modules stop to ask about those.
    attack: { flat: true, bonus: "30", ability: "none", type: { value: "melee", classification: "weapon" }, critical: { threshold: 21 } },
    damage: { includeBase: false, parts }, range: { value: 5, units: "ft" }, target: { affects: { type: "creature", count: "1" } }
  } });
  const save = (id = ID.save) => ({ [id]: {
    _id: id, type: "save", activation: { type: "action" }, save: { ability: ["str"], dc: { calculation: "", formula: "99" } },
    damage: { parts: [] }, range: { value: 5, units: "ft" }, target: { affects: { type: "creature", count: "1" } }
  } });
  const feat = (name, text, activities = {}) => ({ name, type: "feat", img: "icons/svg/item-bag.svg", system: { description: { value: `<p>${text}</p>` }, source: { rules: "2014" }, activities } });

  /** The beast's features, as a statblock prints them, and the CPR feature each must become. */
  const CAST = [
    ["Pack Tactics", "packTactics", "The beast has advantage on an attack roll against a creature if at least one of the beast's allies is within 5 feet of the creature and the ally isn't incapacitated."],
    ["Blood Frenzy", "bloodFrenzy", "The beast has advantage on melee attack rolls against any creature that doesn't have all its hit points."],
    ["Regeneration", "genericRegeneration", "The beast regains 5 hit points at the start of its turn."],
    ["Undead Fortitude", "undeadFortitude", "If damage reduces the beast to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the beast drops to 1 hit point instead."],
    ["Parry", "parry", "The beast adds 2 to its AC against one melee attack that would hit it. To do so, the beast must see the attacker."],
    ["Heated Body", "touchDamage", "A creature that touches the beast or hits it with a melee attack while within 5 feet of it takes 1 fire damage.",
      { [ID.dmg]: { _id: ID.dmg, type: "damage", activation: { type: "special" }, damage: { parts: [part(1, "fire")] }, target: { affects: { type: "creature", count: "1" } } } }],
    ["Grasp", "autoGrapple", "Melee Weapon Attack: +30 to hit, reach 5 ft., one target. Hit: 1 bludgeoning damage, and the target is grappled (escape DC 12).", attack([part(1, "bludgeoning")])],
    ["Slam", "autoProne", "Melee Weapon Attack: +30 to hit, reach 5 ft., one target. Hit: 1 bludgeoning damage. If the target is a creature, it must succeed on a DC 99 Strength saving throw or be knocked prone.", { ...attack([part(1, "bludgeoning")]), ...save() }],
    ["Shove", "autoPush", "Melee Weapon Attack: +30 to hit, reach 5 ft., one target. Hit: 1 bludgeoning damage. If the target is a creature, it must succeed on a DC 99 Strength saving throw or be pushed up to 10 feet away from the beast.", { ...attack([part(1, "bludgeoning")]), ...save() }],
    ["Drain", "reduceMaxHP", "Melee Weapon Attack: +30 to hit, reach 5 ft., one target. Hit: 1 piercing damage plus 3 necrotic damage. The target's hit point maximum is reduced by an amount equal to the necrotic damage taken.", attack([part(1, "piercing"), part(3, "necrotic")])],
    ["Bites", "swarmDamage", "Melee Weapon Attack: +30 to hit, reach 0 ft., one target. Hit: 10 (4d4) piercing damage, or 5 (2d4) piercing damage if the swarm has half of its hit points or fewer.", attack([{ number: 4, denomination: 4, types: ["piercing"] }])]
  ];

  /** The beast's features as item data, with the CPR feature each must become: what the tests read. */
  F.rehearsalCast = () => CAST.map(([name, key, text, activities]) => ({ key, item: feat(name, text, activities) }));

  /**
   * 0.12.4: which of the chat messages made during the rehearsal are its own, to delete at the end. Never a player's (a
   * roll or a line typed while it ran stays), and never one that is not about the rehearsal: a message is the rehearsal's
   * when a GM wrote it speaking as one of its creatures or tokens, or when this GM wrote it and it names one of the
   * rehearsal's documents (a creature, token or fight id) or creatures by name anywhere in it, as midi-qol's and
   * Cauldron's cards do, or was posted while the rehearsal's own short fight ran (another module's fight notes, seen live:
   * Marshal's "the fight is over" card names none of them). Pure.
   * @param {object[]} messages  the world's chat messages now
   * @param {{had: Set<string>, ids: string[], userId: string, isGM: (id: string) => boolean, names?: string[], fights?: number[][]}} made
   * @returns {string[]} message ids
   */
  F.rehearsalMessages = (messages, { had, ids, userId, isGM, names: words = [], fights = [] }) => {
    const mine = new Set(ids.filter(Boolean));
    const authorOf = (m) => m?.author?.id ?? m?._source?.author ?? m?.author ?? m?.user?.id ?? m?.user ?? null;
    const names = (m) => { try { const text = JSON.stringify(m?.toObject?.() ?? m?._source ?? m); return [...mine, ...words].some((id) => text.includes(id)); } catch { return false; } };
    const inFight = (m) => { const at = Number(m?.timestamp ?? m?._source?.timestamp) || 0; return fights.some(([from, to]) => at >= from && at <= to); };
    return messages.filter((m) => {
      if (!m?.id || had.has(m.id)) return false;
      const author = authorOf(m);
      if (typeof author !== "string" || !isGM(author)) return false;
      if (mine.has(m.speaker?.actor) || mine.has(m.speaker?.token)) return true;
      return author === userId && (names(m) || inFight(m));
    }).map((m) => m.id);
  };

  /** The name of the rehearsal's folder, and the flag it and its creatures carry from 0.12.4 on. */
  F.REHEARSAL_FOLDER = "Monster check rehearsal";
  const REHEARSAL_NAMES = ["Rehearsal Beast", "Rehearsal Dummy", "Rehearsal Ally"];
  /**
   * What an earlier rehearsal cut short (a closed tab, a reload) left behind: its folder (flagged, or by name when every
   * creature in it is a rehearsal creature, as 0.12.3 made them) and the creatures in it. Pure over plain lists.
   * @returns {{folders: object[], actors: object[]}}
   */
  F.rehearsalLeftovers = (folders, actors, flagScope) => {
    const inFolder = (folder) => actors.filter((a) => (a.folder?.id ?? a.folder) === folder.id);
    const found = folders.filter((folder) => folder.type === "Actor" && (folder.flags?.[flagScope]?.rehearsal === true
      || (folder.name === F.REHEARSAL_FOLDER && inFolder(folder).every((a) => REHEARSAL_NAMES.includes(a.name)))));
    return { folders: found, actors: found.flatMap(inFolder) };
  };
  /** Sweep those leftovers away: the creatures' tokens on every scene, any fight of theirs alone, the creatures, the folder. */
  F.sweepRehearsal = async () => {
    const { folders, actors } = F.rehearsalLeftovers(game.folders.contents, game.actors.contents, F.SETTINGS);
    if (!folders.length) return 0;
    const gone = new Set(actors.map((a) => a.id));
    for (const scene of game.scenes) {
      const ids = scene.tokens.filter((t) => gone.has(t.actorId)).map((t) => t.id);
      if (ids.length) { try { await scene.deleteEmbeddedDocuments("Token", ids); } catch (err) { console.warn("Assayer | rehearsal leftovers", err); } }
    }
    for (const combat of game.combats.contents) {
      const fighters = combat.combatants.contents ?? [...combat.combatants];
      if (fighters.length && fighters.every((c) => gone.has(c.actorId))) { try { await combat.delete(); } catch { /* already gone */ } }
    }
    for (const actor of actors) { try { await actor.delete(); } catch { /* already gone */ } }
    for (const folder of folders) { try { await folder.delete(); } catch { /* already gone */ } }
    console.info(`Assayer | swept ${actors.length} creatures left by an earlier rehearsal`);
    return actors.length;
  };

  /** The kinds Farrier can fit that the rehearsal cannot play unattended, and why. */
  const NOT_PLAYED = ["keenSenses", "sunlightSensitivity", "martialAdvantage", "surpriseAttack", "genericTeleport", "spellTurning", "deathBurst"];

  /**
   * Run the rehearsal.
   * @returns {Promise<{name: string, ok: boolean, skipped?: boolean, note: string}[]>}
   */
  F.rehearse = async () => {
    const results = [];
    const t = (key, data) => F.t(`Rehearse.${key}`, data);
    const pass = (name, ok, note = "") => results.push({ name, ok: Boolean(ok), note: ok ? "" : note });
    const skip = (name, note) => results.push({ name, ok: true, skipped: true, note });
    /** One check: `fn` answers true, a sentence saying what went wrong, or undefined for "nothing to report". */
    const step = async (name, fn) => {
      try { const out = await fn(); if (out !== undefined) pass(name, out === true, typeof out === "string" ? out : t("didNot")); }
      catch (err) { pass(name, false, String(err?.message ?? err).slice(0, 200)); }
    };
    const stop = (key) => [{ name: t(key), ok: false, note: "" }];

    if (F.rehearsing) return stop("already");
    if (!game.user.isGM || !game.users.activeGM?.isSelf) return stop("needGM");
    if (!F.cpr.active()) return stop(F.cpr.two() ? "cprTwo" : "needCpr");
    const midi = globalThis.MidiQOL;
    if (!game.modules.get("midi-qol")?.active || !midi) return stop("needMidi");
    const scene = canvas.scene;
    if (!scene) return stop("needScene");
    // 0.12.4: first, anything an earlier rehearsal that was cut short left behind (its fight would read as one running here).
    F.rehearsing = true;
    try { await F.sweepRehearsal(); } catch (err) { console.warn("Assayer | rehearsal leftovers", err); } finally { F.rehearsing = false; }
    if (scene.tokens.some((token) => token.inCombat) && game.combat?.started) return stop("fightOn");

    // Rolled with no prompt of any kind, whatever this world's midi-qol asks a GM to confirm by hand:
    // no roll windows, and no offer of a reaction (the beast's own Parry would stop every blow to ask).
    // `provoke` lets the target answer the blow, which the features that fire on being hit need.
    const once = (activity, target, provoke) => F.rehearsalRoll(() => midi.completeActivityUse(activity, { midiOptions: {
      targetUuids: [target.document.uuid], ignoreUserTargets: true, configureDialog: false,
      workflowOptions: { autoRollAttack: true, autoFastAttack: true, fastForwardAttack: true, autoRollDamage: "always", autoFastDamage: true, fastForwardDamage: true, targetConfirmation: "none", noProvokeReaction: !provoke }
    } }, { configure: false }, {}), { t, stateNow: () => workflowOf(midi, activity)?.currentAction?.name?.replace(/^WorkflowState_?/, "") || null });
    // A roll that stalls is put down (its stuck workflow aborted and dropped) and rolled once more, after the
    // tokens are drawn again; the report says so. Seen once in eight runs on the first roll after a reload.
    let retried = null;
    const roll = async (activity, target, { provoke = false } = {}) => {
      try { return await once(activity, target, provoke); } catch (err) {
        if (!err?.stalled) throw err;
        // 0.12.5: the stall's cause is still not known (no repeat in 30 runs), so what the page looked like is kept for next time.
        const clue = F.stallClue({ midi, activity, target, message: err.message });
        if (globalThis.Assayer) globalThis.Assayer.lastStall = clue;
        console.warn(`Assayer | rehearsal roll of ${activity?.item?.name} stalled, rolling again: ${err.message}`, clue);
        const stuck = workflowOf(midi, activity);
        if (stuck) { try { stuck.aborted = true; await midi.Workflow.removeWorkflow?.(stuck.id); } catch { /* best effort */ } }
        await F.rehearsalWhen(() => canvas.tokens.get(target.id)?.targetArrows, ["drawToken", "refreshToken"], 5000);
        const flow = await once(activity, target, provoke);
        retried ??= err.message;
        return flow;
      }
    };

    // Another module may open a window about one of the throwaway creatures (a lingering injury, a
    // reaction on offer) and wait for an answer. Nobody is there to give one, so such a window is shut.
    const NAMES = ["Rehearsal Beast", "Rehearsal Dummy", "Rehearsal Ally"];
    const usher = setInterval(() => {
      const windows = [...foundry.applications.instances.values(), ...Object.values(ui.windows ?? {})];
      for (const app of windows) {
        if (!/Dialog/.test(app.constructor.name)) continue;
        const el = app.element?.jquery ? app.element[0] : app.element;
        if (NAMES.some((name) => `${app.title ?? ""} ${el?.innerText ?? ""}`.includes(name))) Promise.resolve(app.close()).catch(() => {});
      }
    }, 300);
    const settings = midi.configSettings?.() ?? {};
    const savesOn = settings.autoCheckSaves && settings.autoCheckSaves !== "none";
    const damageOn = String(settings.autoApplyDamage ?? "").toLowerCase().startsWith("yes");

    const made = { folder: null, actors: [], tokens: [], allTokens: [], combat: null, combats: [], fights: [] };
    const hadMessages = new Set(game.messages.map((m) => m.id));
    const otherCombats = game.combats.map((c) => ({ id: c.id, active: c.active }));
    const targets = [...game.user.targets].map((token) => token.id);
    F.rehearsing = true;
    try {
      // ---- the cast ----
      made.folder = await Folder.create({ name: F.REHEARSAL_FOLDER, type: "Actor", flags: { [F.SETTINGS]: { rehearsal: true } } });
      const npc = (name, system, items = []) => Actor.create({
        name, type: "npc", folder: made.folder.id, items, flags: { [F.SETTINGS]: { rehearsal: true } },
        system: foundry.utils.mergeObject({ attributes: { hp: { value: 100, max: 100 }, ac: { calc: "flat", flat: 1 } }, traits: { size: "med" } }, system)
      });
      const beast = await npc("Rehearsal Beast", { abilities: { con: { value: 30, proficient: 1 } } }, CAST.map(([name, , text, activities]) => feat(name, text, activities)));
      const dummy = await npc("Rehearsal Dummy", { abilities: { str: { value: 1 } } }, [feat("Poke", "Melee Weapon Attack: +30 to hit, reach 5 ft., one target. Hit: 5 piercing damage.", attack([part(5, "piercing")]))]);
      const ally = await npc("Rehearsal Ally", {});
      made.actors.push(beast, dummy, ally);

      const at = { x: scene.dimensions?.sceneX ?? 0, y: scene.dimensions?.sceneY ?? 0 };
      const size = canvas.grid.size;
      // The tokens are fully see-through, with no name or bars, rather than hidden: CPR does not count
      // a hidden token as standing beside anyone, and will not aim a feature's damage at one.
      const tokenOf = async (actor, column, disposition) => ({ ...(await actor.getTokenDocument({ x: at.x + column * size, y: at.y })).toObject(), hidden: false, alpha: 0, actorLink: true, disposition, displayName: 0, displayBars: 0 });
      const docs = await scene.createEmbeddedDocuments("Token", [await tokenOf(beast, 0, -1), await tokenOf(dummy, 1, 1), await tokenOf(ally, 2, -1)]);
      made.tokens = docs.map((doc) => doc.id);
      made.allTokens = [...made.tokens];
      const [beastDoc, dummyDoc, allyDoc] = F.rehearsalTokens(docs, beast, dummy, ally);
      // Drawn, not just listed: a token targeted before its drawing is done has no target marker yet, and throws as one is drawn.
      const drawn = await F.rehearsalWhen(() => docs.every((doc) => canvas.tokens.get(doc.id)?.targetArrows), ["drawToken", "refreshToken"], 15000);
      const [beastTok, dummyTok] = [beastDoc, dummyDoc].map((doc) => doc && canvas.tokens.get(doc.id));
      if (!beastTok || !dummyTok || !allyDoc) throw new Error(t("noTokens"));
      if (!drawn) throw new Error(t("notDrawn"));

      const item = (name) => beast.items.getName(name);
      const act = (name, id) => item(name).system.activities.get(id);
      const hp = (actor) => actor.system.attributes.hp.value;
      const mend = async () => {
        // One at a time, looking again each time: removing a condition can take its companions with it.
        await wait(400);
        for (let guard = 0; guard < 20 && dummy.effects.size; guard++) {
          const effect = dummy.effects.contents[0];
          // A condition goes by its own switch, so whatever hangs on it is taken down in order.
          const status = [...(effect.statuses ?? [])][0];
          try { if (status) await dummy.toggleStatusEffect(status, { active: false }); else await effect.delete(); } catch { /* something else removed it first */ }
          await wait(600);
          if (dummy.effects.has(effect.id)) { try { await effect.delete(); } catch { /* gone meanwhile */ } await wait(300); }
        }
        await dummy.update({ "system.attributes.hp.value": 100, "system.attributes.hp.tempmax": 0 });
        await wait(200);
      };
      /** An attack that lands: a natural 1 misses whatever the bonus, so try again. */
      const strike = async (activity, target, options) => {
        let flow;
        for (let tries = 0; tries < 3; tries++) { flow = await roll(activity, target, options); if (flow?.hitTargets?.size) return flow; }
        return flow;
      };
      // midi-qol records what gave an attack advantage, by name: the one fair witness, whatever else
      // in this world hands out advantage.
      const advantageFrom = (flow, source) => [...(flow?.attackAdvAttribution ?? [])].includes(`ADV:${source}`);

      // ---- before fitting: what this world does with no help ----
      await step(t("plain"), async () => {
        const flow = await strike(act("Grasp", ID.atk), dummyTok);
        if (!flow?.hitTargets?.size) return t("noHit");
        await F.rehearsalWhen(() => hp(dummy) < 100, ["updateActor"], 8000);
        return dummy.statuses.has("grappled") ? t("plainGrappled") : true;
      });
      await mend();

      // ---- Farrier reads and fits the beast ----
      let fitted = new Set();
      await step(t("fit"), async () => {
        const out = await F.fit(beast, { tiers: [F.TIER.SURE, F.TIER.LIKELY] });
        fitted = new Set(out.generic.flatMap((row) => row.keys));
        const missing = CAST.filter(([, key]) => !fitted.has(key)).map(([name]) => name);
        return missing.length ? t("fitMissing", { list: missing.join(", ") }) : true;
      });
      await step(t("cprReads"), async () => {
        // Blood Frenzy is the one feature that is set on the attacks, not on its own trait.
        const own = CAST.filter(([, key]) => key !== "bloodFrenzy");
        const states = await Promise.all(own.map(([name]) => globalThis.chrisPremades.utils.itemUtils.isUpToDate(item(name))));
        const wrong = own.filter((row, index) => states[index] !== 2).map(([name]) => name);
        return wrong.length ? t("cprReadsNot", { list: wrong.join(", ") }) : true;
      });
      const name = (key) => F.cpr.generics("legacy")[key]?.name ?? key;
      /** Play one fitted feature, unless Farrier did not fit it or the world's midi-qol setup cannot show it. */
      const play = async (key, fn, { needs } = {}) => {
        if (!fitted.has(key)) return;
        if (needs === "saves" && !savesOn) return skip(name(key), t("noSaves"));
        if (needs === "damage" && !damageOn) return skip(name(key), t("noDamage"));
        await step(name(key), fn);
      };

      const EFFECT = ["createActiveEffect", "updateActiveEffect"];
      const has = (status) => () => dummy.statuses.has(status);

      // ---- on the attack roll ----
      let grasp = null;
      await play("packTactics", async () => {
        grasp = await strike(act("Grasp", ID.atk), dummyTok);
        return advantageFrom(grasp, "Pack Tactics") ? true : t("noAdvantage");
      });
      await play("autoGrapple", async () => {
        grasp ??= await strike(act("Grasp", ID.atk), dummyTok);
        if (!grasp?.hitTargets?.size) return t("noHit");
        return (await F.rehearsalWhen(has("grappled"), EFFECT)) ? true : cauldron(t, t("noStatus", { status: "grappled" }));
      });
      await mend();
      await scene.deleteEmbeddedDocuments("Token", [allyDoc.id]);
      made.tokens = made.tokens.filter((id) => id !== allyDoc.id);
      await wait(300);

      await play("bloodFrenzy", async () => {
        await dummy.update({ "system.attributes.hp.value": 90 });
        const flow = await strike(act("Slam", ID.atk), dummyTok);
        return advantageFrom(flow, "Slam") ? true : t("noAdvantage");
      });
      await mend();

      // ---- after a save ----
      await play("autoProne", async () => {
        const flow = await roll(act("Slam", ID.save), dummyTok);
        if (!flow?.failedSaves?.size) return t("saveNotFailed");
        return (await F.rehearsalWhen(has("prone"), EFFECT)) ? true : cauldron(t, t("noStatus", { status: "prone" }));
      }, { needs: "saves" });
      await mend();
      await play("autoPush", async () => {
        // Read where the token is stored, not where it is drawn: Foundry 13 shows a moved token at its old place until the
        // move is animated, and a browser tab in the background animates nothing (seen live: pushed, yet "not moved").
        const spot = () => dummyTok.document._source ?? dummyTok.document;
        const from = { x: spot().x, y: spot().y };
        const flow = await roll(act("Shove", ID.save), dummyTok);
        if (!flow?.failedSaves?.size) return t("saveNotFailed");
        const moved = await F.rehearsalWhen(() => spot().x !== from.x || spot().y !== from.y, ["updateToken"]);
        if (moved) await dummyTok.document.update(from, { animate: false });
        return moved ? true : cauldron(t, t("notPushed"));
      }, { needs: "saves" });
      await mend();

      // ---- on the damage ----
      await play("reduceMaxHP", async () => {
        const flow = await strike(act("Drain", ID.atk), dummyTok);
        if (!flow?.hitTargets?.size) return t("noHit");
        const lowered = await F.rehearsalWhen(() => dummy.effects.some((effect) => (effect.system?.changes ?? effect.changes ?? []).some((change) => change.key === "system.attributes.hp.tempmax" && Number(change.value) < 0)), EFFECT);
        return lowered ? true : cauldron(t, t("maxNotLowered"));
      }, { needs: "damage" });
      await mend();
      await play("swarmDamage", async () => {
        await beast.update({ "system.attributes.hp.value": 40 });
        const flow = await strike(act("Bites", ID.atk), dummyTok);
        await beast.update({ "system.attributes.hp.value": 100 });
        if (!flow?.hitTargets?.size) return t("noHit");
        const formula = String(flow.damageRolls?.[0]?.formula ?? "");
        return /^2d4\b/.test(formula.trim()) ? true : t("notHalved", { formula: formula || "?" });
      });
      await mend();

      // ---- the beast being hit ----
      const poke = dummy.items.getName("Poke").system.activities.get(ID.atk);
      // While the dummy hits the beast, the beast's Parry is not on offer: midi-qol would stop to ask.
      const parry = item("Parry")?.system.activities.contents[0];
      if (parry) await item("Parry").update({ [`system.activities.${parry.id}.activation.type`]: "special" });
      await play("touchDamage", async () => {
        const flow = await strike(poke, beastTok, { provoke: true });
        if (!flow?.hitTargets?.size) return t("noHit");
        return (await F.rehearsalWhen(() => hp(dummy) < 100, ["updateActor"])) ? true : cauldron(t, t("noTouchDamage"));
      }, { needs: "damage" });
      await mend();
      await play("undeadFortitude", async () => {
        await beast.update({ "system.attributes.hp.value": 3 });
        const flow = await strike(poke, beastTok, { provoke: true });
        if (!flow?.hitTargets?.size) return t("noHit");
        await F.rehearsalWhen(() => hp(beast) === 1, ["updateActor"]);
        const left = hp(beast);
        await beast.update({ "system.attributes.hp.value": 100 });
        return left === 1 ? true : cauldron(t, t("notOne", { hp: left }));
      }, { needs: "damage" });
      await mend();

      // ---- used as a reaction ----
      if (parry) await item("Parry").update({ [`system.activities.${parry.id}.activation.type`]: "reaction" });
      await play("parry", async () => {
        const reaction = item("Parry").system.activities.contents[0];
        if (!reaction) return t("noActivity");
        await roll(reaction, beastTok);
        return (await F.rehearsalWhen(() => beast.effects.some((effect) => (effect.system?.changes ?? effect.changes ?? []).some((change) => change.key === "system.attributes.ac.bonus")), EFFECT)) ? true : cauldron(t, t("noAc"));
      });

      // ---- at the start of its turn ----
      await play("genericRegeneration", async () => {
        await beast.update({ "system.attributes.hp.value": 50 });
        made.fights.push([Date.now() - 1000, Infinity]);
        made.combat = await Combat.create({ scene: scene.id, active: true });
        made.combats.push(made.combat.id);
        await made.combat.createEmbeddedDocuments("Combatant", [{ tokenId: beastTok.id, sceneId: scene.id, actorId: beast.id, hidden: true, initiative: 10 }]);
        await made.combat.startCombat();
        if (!made.combat.started || made.combat.combatant?.actorId !== beast.id) return t("noTurn");
        return (await F.rehearsalWhen(() => hp(beast) === 55, ["updateActor"])) ? true : cauldron(t, t("notHealed", { hp: hp(beast) }));
      });
      if (made.combat) { await made.combat.delete(); made.combat = null; await wait(2500); }
      // Other modules' notes on the fight's end come a moment after it (Marshal's fight card), so the window runs on 5 s.
      for (const fight of made.fights) if (fight[1] === Infinity) fight[1] = Date.now() + 5000;

      // ---- taking it back ----
      await step(t("takeBack"), async () => {
        await F.unfit(beast);
        // Only the beast's own features: other modules give every new actor items of their own.
        const left = CAST.map(([name]) => item(name)).filter((it) => it.flags?.[F.ID] || F.prune(it.flags?.[F.CPR])).map((it) => it.name);
        return left.length ? t("takeBackLeft", { list: left.join(", ") }) : true;
      });

      skip(NOT_PLAYED.map(name).join(", "), t("notPlayed"));
      if (retried) skip(t("retriedName"), t("retried", { why: retried }));
    } catch (err) {
      console.error("Assayer | rehearsal", err);
      pass(t("ran"), false, String(err?.message ?? err).slice(0, 200));
    } finally {
      clearInterval(usher);
      // ---- strike the set ----
      try { if (made.combat) { await made.combat.delete(); await wait(2500); } } catch { /* already gone */ }
      for (const fight of made.fights) if (fight[1] === Infinity) fight[1] = Date.now() + 5000;
      // Let go of the throwaway tokens before they go: a target marker left on a deleted token throws as it draws.
      try { for (const token of [...game.user.targets]) if (made.tokens.includes(token.id)) token.setTarget(false, { releaseOthers: false, groupSelection: true }); } catch { /* targets are a convenience */ }
      await wait(300);
      try { const ids = made.tokens.filter((id) => scene.tokens.has(id)); if (ids.length) await scene.deleteEmbeddedDocuments("Token", ids); } catch (err) { console.warn("Assayer | rehearsal tokens", err); }
      await wait(800); // let whatever is still tidying up after the last roll finish before its creature goes
      for (const actor of made.actors) { try { await actor.delete(); } catch { /* already gone */ } }
      try { await made.folder?.delete(); } catch { /* already gone */ }
      for (const other of otherCombats) { const combat = game.combats.get(other.id); if (combat && combat.active !== other.active) { try { await combat.update({ active: other.active }); } catch { /* not ours to force */ } } }
      // 0.12.4: only the rehearsal's own messages; a player's roll or line typed meanwhile stays (F.rehearsalMessages).
      try {
        const ids = F.rehearsalMessages(game.messages.contents, { had: hadMessages, userId: game.user.id, isGM: (id) => game.users.get(id)?.isGM === true, names: REHEARSAL_NAMES, fights: made.fights,
          ids: [...made.actors.map((a) => a.id), ...made.allTokens, ...made.combats, made.folder?.id] });
        if (ids.length) await ChatMessage.deleteDocuments(ids);
      } catch (err) { console.warn("Assayer | rehearsal messages", err); }
      try { game.user.updateTokenTargets?.(targets.filter((id) => canvas.tokens.get(id))); } catch { /* targets are a convenience */ }
      F.rehearsing = false;
    }
    return results;
  };

  /**
   * Run the rehearsal and post its report as a card only the GM sees.
   * @returns {Promise<object[]>} the results
   */
  F.rehearseAndReport = async () => {
    ui.notifications.info(F.t("Rehearse.started"));
    const results = await F.rehearse();
    const failed = results.filter((row) => !row.ok).length;
    const played = results.filter((row) => !row.skipped).length;
    const rows = results.map((row) => {
      const kind = row.skipped ? "skip" : row.ok ? "ok" : "bad";
      const mark = row.skipped ? "fa-minus" : row.ok ? "fa-check" : "fa-xmark";
      const note = row.note ? `<span>${foundry.utils.escapeHTML(row.note)}</span>` : "";
      return `<li class="${kind}"><i class="fa-solid ${mark}"></i><div><b>${foundry.utils.escapeHTML(row.name)}</b>${note}</div></li>`;
    }).join("");
    const head = failed ? F.t("Rehearse.headBad", { failed, played }) : F.t("Rehearse.headGood", { played });
    await ChatMessage.create({
      whisper: [game.user.id], speaker: { alias: F.t("Title") },
      content: `<div class="farrier-report"><h3>${F.t("Rehearse.title")}</h3><p>${head}</p><ul>${rows}</ul><p class="foot">${F.t("Rehearse.foot")}</p></div>`
    });
    return results;
  };
})();
