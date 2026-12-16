globalThis.AssayerFit ??= {};

(() => {
  const F = globalThis.AssayerFit;
  const S = F.STATUS;

  /**
   * Read one NPC: where each feature stands and what Farrier could do.
   * Writes nothing.
   * @param {Actor} actor
   * @returns {Promise<object>} the plan (see F.planActor), with the actor's uuid
   */
  F.scan = async (actor) => {
    if (!F.cpr.active()) throw new Error(game.i18n.localize(F.cpr.two() ? "MCHECK.Error.CprTwo" : "MCHECK.Error.NoCpr"));
    if (actor?.type !== "npc") throw new Error(game.i18n.localize("MCHECK.Error.NotNpc"));
    const data = actor.toObject();
    const known = await F.cpr.known();
    const identity = F.identity(data, known);
    const lookAs = identity.known ? identity.current : identity.suggest ?? undefined;
    const named = {};
    for (const item of actor.items) {
      if (!F.FEATURE_TYPES.includes(item.type) || F.automationOf(item.toObject())) continue;
      try {
        const premade = await F.cpr.named(item, lookAs);
        if (premade) named[item.id] = premade;
      } catch (err) {
        console.warn(`Assayer | CPR could not look up ${actor.name} / ${item.name}`, err);
      }
    }
    const plan = F.planActor(data, { genericsFor: (rules) => F.cpr.generics(rules), named, known });
    plan.uuid = actor.uuid;
    plan.name = actor.name;
    return plan;
  };

  /**
   * Fit one NPC: have CPR install each named premade (telling CPR which
   * monster this is, where it could not tell), and write each chosen
   * generic feature. Every item written is stamped so `unfit` can take it
   * back.
   * @param {Actor} actor
   * @param {object} [options]
   * @param {string[]} [options.tiers]  which tiers of generic finding to write (default: sure only)
   * @param {boolean} [options.named]   install named premades (default true)
   * @param {Object<string, true|string[]>} [options.picks]  exactly what to write, by item id:
   *   `true` for the item's premade or its findings of the chosen tiers, or the
   *   keys of the findings to write. Items not named here are left alone.
   * @param {string} [options.run]      an id to stamp the work with, so one run can be taken back
   * @returns {Promise<{actor: string, uuid: string, identity: string|null, named: string[], generic: object[], failed: object[], count: number}>}
   */
  F.fit = async (actor, { tiers = [F.TIER.SURE], named = true, picks = null, run = null } = {}) => {
    const plan = await F.scan(actor);
    const out = { actor: actor.name, uuid: actor.uuid, identity: null, named: [], generic: [], failed: [], count: 0 };
    const ctx = { genericsFor: (rules) => F.cpr.generics(rules), newId: () => foundry.utils.randomID(16), run };
    const wanted = plan.items.filter((row) => (picks ? row.id in picks : true));
    const premades = wanted.filter((row) => row.status === S.NAMED && (picks ? true : named));
    if (premades.length && plan.identity.suggest) {
      const was = actor.flags?.[F.CPR]?.info?.identifier ?? null;
      await actor.update({ [`flags.${F.CPR}.info.identifier`]: plan.identity.suggest, [`flags.${F.ID}.identity`]: { was, run } });
      out.identity = plan.identity.suggest;
    }
    for (const row of wanted) {
      const item = actor.items.get(row.id);
      if (!item) continue;
      try {
        if (row.status === S.NAMED) {
          if (!premades.includes(row)) continue;
          const before = JSON.stringify(item.toObject());
          const done = await F.cpr.install(item);
          if (!done) { out.failed.push({ item: row.name, why: "cpr-declined" }); continue; }
          await item.update({ [`flags.${F.ID}.applied`]: { v: 2, named: row.named.uuid, keys: [], runs: {}, activities: [], heal: null, run } });
          await actor.update({ [`flags.${F.ID}.backup.${item.id}`]: before });
          out.named.push(row.name);
          out.count += 1;
        } else {
          const pick = picks?.[row.id];
          const chosen = row.findings.filter((x) => (Array.isArray(pick) ? pick.includes(x.key) : tiers.includes(x.tier)));
          const write = F.writeFor(item.toObject(), chosen, ctx);
          if (!write) continue;
          await item.update(write.update);
          out.generic.push({ item: row.name, keys: write.keys });
          out.count += write.keys.length;
        }
      } catch (err) {
        console.error(`Assayer | ${actor.name} / ${row.name}`, err);
        out.failed.push({ item: row.name, why: err.message });
      }
    }
    return out;
  };

  /**
   * Take back what Farrier did to one NPC, and nothing else.
   * @param {Actor} actor
   * @param {object} [options]
   * @param {string} [options.run]  take back only the work stamped with this run
   * @returns {Promise<{actor: string, items: string[], failed: object[]}>}
   */
  /**
   * Put an item's riders bookkeeping back as it was before the fit, best
   * effort, through Fix All's own settleRiders (CPR's riders hook rewrites it
   * on every item update). Never throws; does nothing when that part of
   * Assayer is not loaded.
   */
  const settle = async (item, wantedDnd5e) => {
    try { await globalThis.Assayer?.fixWriters?.settleRiders?.(item, wantedDnd5e); } catch { /* bookkeeping only */ }
  };

  /**
   * Put a named premade's item back exactly as its backup holds it. The item's
   * own fields go in one whole-item update WITHOUT the effects (whether an
   * item update also rewrites embedded effects is Foundry's business, so it is
   * never asked to); then the effects are made to match the backup one by one:
   * an effect the backup lacks is deleted, one it holds is updated in place if
   * it is still there and made again with its own id if not. So no create can
   * clash with an id that is already on the item.
   * @param {Item} item
   * @param {object} before  the item's data as it was before the fit
   */
  F.restoreNamed = async (item, before) => {
    const { effects: wanted = [], ...fields } = before;
    await item.update(fields, { diff: false, recursive: false });
    const keep = new Set(wanted.map((effect) => effect._id));
    const extra = item.effects.filter((effect) => !keep.has(effect.id)).map((effect) => effect.id);
    if (extra.length) await item.deleteEmbeddedDocuments("ActiveEffect", extra);
    const there = wanted.filter((effect) => item.effects.has(effect._id));
    const gone = wanted.filter((effect) => !item.effects.has(effect._id));
    if (there.length) await item.updateEmbeddedDocuments("ActiveEffect", there, { diff: false, recursive: false });
    if (gone.length) await item.createEmbeddedDocuments("ActiveEffect", gone, { keepId: true });
  };

  F.unfit = async (actor, { run = null } = {}) => {
    const out = { actor: actor.name, items: [], failed: [] };
    const mine = actor.flags?.[F.ID] ?? {};
    const ofRun = (stamp) => !run || stamp?.run === run;
    const update = {};
    for (const item of [...actor.items]) {
      const stamp = item.flags?.[F.ID]?.applied;
      if (!stamp) continue;
      try {
        if (stamp.named) {
          if (!ofRun(stamp)) continue;
          const before = mine.backup?.[item.id] ? JSON.parse(mine.backup[item.id]) : null;
          if (!before) { out.failed.push({ item: item.name, why: "no-backup" }); continue; }
          await F.restoreNamed(item, before);
          await settle(item, before.flags?.dnd5e);
          update[`flags.${F.ID}.backup.-=${item.id}`] = null;
        } else {
          const wanted = F.ridersWanted(F.stampOf(item));
          const revert = F.revertFor(item.toObject(), run);
          if (!revert) continue;
          await item.update(revert);
          if (wanted !== false && !item.flags?.[F.ID]?.applied) await settle(item, wanted);
        }
        out.items.push(item.name);
      } catch (err) {
        console.error(`Assayer | ${actor.name} / ${item.name}`, err);
        out.failed.push({ item: item.name, why: err.message });
      }
    }
    if (mine.identity && ofRun(mine.identity) && !out.failed.length) {
      if (mine.identity.was) update[`flags.${F.CPR}.info.identifier`] = mine.identity.was;
      else update[`flags.${F.CPR}.info.-=identifier`] = null;
      update[`flags.${F.ID}.-=identity`] = null;
    }
    if (Object.keys(update).length) await actor.update(update);
    // Nothing of Farrier's left on the actor: drop its scope whole.
    const left = actor.flags?.[F.ID] ?? {};
    if (!left.identity && !Object.keys(left.backup ?? {}).length && Object.keys(left).length) await actor.update({ [`flags.-=${F.ID}`]: null });
    return out;
  };

  /** The NPCs a scope names: every world NPC, or the NPCs with a token on the scene in view. */
  F.subjects = (scope) => {
    if (scope === "scene") {
      const seen = new Set();
      return (canvas.scene?.tokens.contents ?? []).map((token) => token.actor)
        .filter((actor) => actor?.type === "npc" && !seen.has(actor.uuid) && seen.add(actor.uuid));
    }
    return game.actors.filter((actor) => actor.type === "npc");
  };

  /**
   * Read many NPCs. One that cannot be read is reported and skipped.
   * @param {Actor[]} actors
   * @param {(done: number, total: number) => void} [tick]
   * @returns {Promise<object[]>} plans, in the order given
   */
  F.scanMany = async (actors, tick) => {
    const plans = [];
    for (const [index, actor] of actors.entries()) {
      try { plans.push(await F.scan(actor)); } catch (err) { console.warn(`Assayer | could not read ${actor.name}`, err); }
      if (index % 40 === 39) { tick?.(index + 1, actors.length); await new Promise((resolve) => setTimeout(resolve, 0)); }
    }
    tick?.(actors.length, actors.length);
    return plans;
  };

  /**
   * Fit many NPCs as one run, and remember the run so it can be taken back.
   * @param {{uuid: string, picks: object}[]} jobs
   * @param {(done: number, total: number) => void} [tick]
   * @returns {Promise<{id: string, at: number, actors: string[], monsters: number, features: number, failed: number}>}
   */
  F.fitMany = async (jobs, tick) => {
    const run = { id: foundry.utils.randomID(16), at: Date.now(), actors: [], monsters: 0, features: 0, failed: 0 };
    for (const [index, job] of jobs.entries()) {
      const actor = await fromUuid(job.uuid);
      if (actor) {
        try {
          const done = await F.fit(actor, { picks: job.picks, tiers: [F.TIER.SURE, F.TIER.LIKELY], run: run.id });
          if (done.count) { run.actors.push(job.uuid); run.monsters += 1; run.features += done.count; }
          run.failed += done.failed.length;
        } catch (err) {
          console.error(`Assayer | ${actor.name}`, err);
          run.failed += 1;
        }
      }
      tick?.(index + 1, jobs.length);
    }
    if (run.actors.length) await F.gmSet("fitLastRun", run);
    return run;
  };

  /**
   * Take the last run back off every NPC it touched.
   * @param {(done: number, total: number) => void} [tick]
   * @returns {Promise<{monsters: number, failed: number}|null>} null when there is no run to take back
   */
  F.takeBackLastRun = async (tick) => {
    const run = F.gmGet("fitLastRun");
    if (!run?.id) return null;
    const out = { monsters: 0, failed: 0 };
    for (const [index, uuid] of run.actors.entries()) {
      const actor = await fromUuid(uuid);
      if (actor) {
        const done = await F.unfit(actor, { run: run.id });
        if (done.items.length) out.monsters += 1;
        out.failed += done.failed.length;
      }
      tick?.(index + 1, run.actors.length);
    }
    await F.gmSet("fitLastRun", {});
    return out;
  };
})();
