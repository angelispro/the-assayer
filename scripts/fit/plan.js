globalThis.AssayerFit ??= {};

(() => {
  const F = globalThis.AssayerFit;
  const { SURE, LIKELY, MANUAL } = F.TIER;
  const S = F.STATUS;

  /**
   * What the medkit needs to know about one generic feature, read off CPR's
   * own definition the way the medkit's Generic Features tab reads it: which
   * macro lists the feature's name goes in, and every option's default.
   * @param {object} def  an entry of chrisPremades.legacyMacros with isGenericFeature
   */
  F.genericDef = (def) => {
    const keys = Object.values(def)
      .filter((value) => value && typeof value === "object" && !Array.isArray(value))
      .flatMap((value) => Object.keys(value))
      .concat(Object.keys(def));
    return {
      name: def.name,
      version: def.version,
      paths: Object.entries(F.MACRO_PATHS).filter(([id]) => keys.includes(id)).map(([, path]) => path),
      defaults: Object.fromEntries((def.genericConfig ?? []).map((option) => [option.value, F.copy(option.default)]))
    };
  };

  /**
   * Whether an item already carries automation, and whose. Anything found
   * here is left exactly as it is.
   * @returns {{kind: string, detail?: string}|null}
   */
  F.automationOf = (item) => {
    const flags = item.flags ?? {};
    const cpr = flags[F.CPR] ?? {};
    if (cpr.info?.source) return { kind: "premade", detail: cpr.info.source };
    const generic = Object.keys(cpr.config?.generic ?? {});
    if (generic.length) return { kind: "generic", detail: generic.join(", ") };
    if (F.prune(cpr.macros) || F.prune(cpr.embeddedMacros)) return { kind: "cpr-macro" };
    if (String(flags["midi-qol"]?.onUseMacroName ?? "").trim()) return { kind: "midi-macro" };
    if (String(flags.itemacro?.macro?.command ?? flags.dae?.macro?.command ?? "").trim()) return { kind: "item-macro" };
    const owner = F.HANDS_OFF.find((scope) => flags[scope] && Object.keys(flags[scope]).length);
    if (owner) return { kind: "module", detail: owner };
    const keys = (item.effects ?? []).flatMap((e) => (e.system?.changes ?? e.changes ?? []).map((c) => String(c.key ?? "")));
    if (keys.some((key) => /^(?:flags\.midi-qol\.|macro\.)/.test(key))) return { kind: "effect" };
    return null;
  };

  /**
   * Which monster CPR should look this NPC up as. CPR files its named
   * monster features under the monster's name and looks an NPC up by its
   * prototype token's name alone, so a renamed token ("Grik") or a copy
   * ("Vampire Spawn (2)") finds nothing. CPR's own cure is an identifier
   * flag on the actor; this suggests the value for it.
   * @param {object} actor  actor data
   * @param {Iterable<string>} known  every monster name the premade packs file features under
   * @returns {{current: string, known: boolean, suggest: string|null}}
   */
  F.identity = (actor, known) => {
    const byLower = new Map([...known].map((name) => [name.toLowerCase(), name]));
    const lookup = (name) => byLower.get(String(name ?? "").trim().toLowerCase()) ?? null;
    const current = actor.flags?.[F.CPR]?.info?.identifier ?? actor.prototypeToken?.name ?? actor.name ?? "";
    if (lookup(current) === current) return { current, known: true, suggest: null };
    const variants = (name) => {
      const base = String(name ?? "").trim();
      const bare = base.replace(/\s*\([^)]*\)/g, "").trim();
      return [base, bare, bare.replace(/\s+(?:\d+|[A-Z])$/, "").trim(), bare.replace(/^.*?\s[-:,]\s/, "").trim(), bare.replace(/\s[-:,]\s.*$/, "").trim()];
    };
    for (const candidate of [current, actor.prototypeToken?.name, actor.name].flatMap(variants)) {
      const hit = lookup(candidate);
      if (hit) return { current, known: false, suggest: hit };
    }
    return { current, known: false, suggest: null };
  };

  const FEATURE_TYPES = ["feat", "weapon"];
  F.FEATURE_TYPES = FEATURE_TYPES;

  /** CPR's own reading of an item's rules: 2024 is "modern", everything else "legacy". */
  F.rulesOf = (item) => (["", "2014", undefined, null].includes(item.system?.source?.rules) ? "legacy" : "modern");

  /**
   * The generic features usable on this item. CPR resolves a feature's
   * macro by the item's rules, so the set can differ between a 2014 and a
   * 2024 item; `ctx.genericsFor` answers per rules, `ctx.generics` for all.
   */
  F.genericsFor = (item, ctx) => (ctx.genericsFor ? ctx.genericsFor(F.rulesOf(item)) : ctx.generics) ?? {};

  /**
   * Where one item stands and what could be done for it.
   * @param {object} item  item data with its effects
   * @param {object} ctx
   * @param {Object<string, object>} ctx.generics  F.genericDef results by key, for the
   *   generic features the installed CPR offers
   * @param {Object<string, object>} [ctx.named]  by item id: the named premade CPR would install
   */
  F.planItem = (item, ctx) => {
    const row = { id: item._id, name: item.name, type: item.type, img: item.img, status: S.NONE, findings: [], handled: [] };
    if (!FEATURE_TYPES.includes(item.type)) return row;
    const mine = Boolean(item.flags?.[F.ID]?.applied);
    const automation = F.automationOf(item);
    // An item whose only automation is generic features Farrier wrote stays open: more may fit it yet.
    const open = automation?.kind === "generic" && mine;
    if (automation && !open) return { ...row, status: S.AUTOMATED, automation, mine };
    if (automation) Object.assign(row, { automation, mine });
    const named = !automation && ctx.named?.[item._id];
    if (named) return { ...row, status: S.NAMED, named };
    const { findings, handled } = F.recognise(F.feature(item));
    const generics = F.genericsFor(item, ctx);
    const have = Object.keys(item.flags?.[F.CPR]?.config?.generic ?? {});
    row.handled = handled;
    for (const finding of findings) {
      if (have.includes(finding.key)) continue;
      if (generics[finding.key]) row.findings.push(finding);
      else row.findings.push({ ...finding, tier: MANUAL, notes: [...finding.notes, "not-in-cpr"], missing: true });
    }
    F.settle(row);
    return row;
  };

  /** A row's status from what it holds now. */
  F.settle = (row) => {
    const tiers = row.findings.map((x) => x.tier);
    if (tiers.includes(SURE)) row.status = S.READY;
    else if (tiers.includes(LIKELY)) row.status = S.REVIEW;
    else if (tiers.includes(MANUAL)) row.status = S.MANUAL;
    else if (row.automation) row.status = S.AUTOMATED;
    else if (row.handled.length) row.status = S.HANDLED;
    else row.status = S.NONE;
    return row;
  };

  /**
   * Move each finding that belongs on the monster's attacks (Blood Frenzy)
   * off its trait and onto every melee attack that can take it. With no
   * such attack, the trait keeps it as a feature to set up by hand.
   */
  const spread = (actor, rows, ctx) => {
    for (const row of rows) {
      for (const finding of row.findings.filter((x) => x.spread && x.tier !== MANUAL)) {
        row.findings = row.findings.filter((x) => x !== finding);
        let placed = rows.some((other) => Object.keys(actor.items.find((it) => it._id === other.id)?.flags?.[F.CPR]?.config?.generic ?? {}).includes(finding.key));
        for (const other of rows) {
          if (other === row || other.status === S.NAMED || (other.status === S.AUTOMATED && !other.mine)) continue;
          const item = actor.items.find((it) => it._id === other.id);
          if (!item || !FEATURE_TYPES.includes(item.type)) continue;
          if (Object.keys(item.flags?.[F.CPR]?.config?.generic ?? {}).includes(finding.key)) continue;
          if (!F.genericsFor(item, ctx)[finding.key]) continue;
          const feature = F.feature(item);
          const melee = feature.activities.filter((a) => a.melee).map((a) => a.id);
          if (!melee.length) continue;
          const { spread: where, ...rest } = finding;
          other.findings.push({ ...rest, config: { ...finding.config, activities: melee.length === feature.activities.length ? [] : melee }, from: row.name });
          F.settle(other);
          placed = true;
        }
        if (!placed) row.findings.push({ key: finding.key, tier: MANUAL, config: {}, notes: ["no-attack"] });
        F.settle(row);
      }
    }
  };

  /**
   * One NPC, feature by feature.
   * @param {object} actor  actor data whose `items` each carry their effects
   * @param {object} ctx    as planItem, plus `known`: the premade packs' monster names
   */
  F.planActor = (actor, ctx) => {
    const items = (actor.items ?? []).map((item) => F.planItem(item, ctx));
    spread(actor, items, ctx);
    const counts = Object.fromEntries(Object.values(S).map((status) => [status, 0]));
    for (const row of items) counts[row.status] += 1;
    return {
      id: actor._id, name: actor.name, img: actor.img,
      identity: F.identity(actor, ctx.known ?? []),
      items: items.filter((row) => row.status !== S.NONE),
      counts
    };
  };

  /**
   * The write that puts findings on an item: the same flags the medkit's
   * Generic Features tab writes (the option block under config.generic, and
   * the feature's name in each macro list its definition asks for), an
   * activity where the feature needs one to run, and Farrier's own stamp so
   * the write can be taken back.
   * @param {object} item      item data as it stands
   * @param {object[]} findings  the findings to write (already chosen by tier)
   * @param {object} ctx       `generics`, and `newId()` for an added activity
   * @returns {{update: object, keys: string[]}|null}
   */
  F.writeFor = (item, findings, ctx) => {
    const generics = F.genericsFor(item, ctx);
    const usable = findings.filter((x) => x.tier !== MANUAL && generics[x.key]);
    if (!usable.length) return null;
    const cpr = F.copy(item.flags?.[F.CPR] ?? {});
    const update = {};
    // An item fitted before keeps its stamp: this write adds to it.
    // A new stamp also keeps the item's riders bookkeeping as it stood, so Take back can put it back exactly
    // (CPR's riders hook adds an empty `riders.activity` to every item update, this one too).
    const stamp = F.stampOf(item) ?? { v: 2, keys: [], runs: {}, activities: [], heal: null,
      riders: F.copy(item.flags?.dnd5e?.riders ?? null), dnd5e: Boolean(item.flags?.dnd5e) };
    const added = [];
    for (const finding of usable) {
      const def = generics[finding.key];
      F.set(cpr, `config.generic.${finding.key}`, { applied: true, ...F.copy(def.defaults), ...F.copy(finding.config) });
      for (const path of def.paths) {
        const list = [...(F.get(cpr, path) ?? [])];
        if (!list.includes(finding.key)) list.push(finding.key);
        F.set(cpr, path, list);
      }
      if (!stamp.keys.includes(finding.key)) stamp.keys.push(finding.key);
      stamp.runs[finding.key] = ctx.run ?? null;
      added.push(finding.key);
      if (finding.need?.activity) {
        const id = ctx.newId();
        update[`system.activities.${id}`] = { ...F.copy(finding.need.activity), _id: id };
        stamp.activities.push({ id, key: finding.key });
      }
      if (finding.need?.heal) {
        const { id, formula } = finding.need.heal;
        stamp.heal = { id, key: finding.key, was: F.copy(item.system?.activities?.[id]?.healing?.custom ?? null) };
        update[`system.activities.${id}.healing.custom`] = { enabled: true, formula: String(formula) };
      }
    }
    update[`flags.==${F.CPR}`] = cpr;
    update[`flags.${F.ID}.==applied`] = stamp;
    return { update, keys: added };
  };

  /**
   * Farrier's stamp on an item, in today's shape whatever version wrote it:
   * which generic features it added, the run each was added in, and the
   * activities it made for them.
   * @returns {{v: number, keys: string[], runs: object, activities: {id: string, key: string|null}[], heal: object|null, named?: string}|null}
   */
  F.stampOf = (item) => {
    const raw = item.flags?.[F.ID]?.applied;
    if (!raw) return null;
    const stamp = F.copy(raw);
    stamp.keys ??= [];
    stamp.runs ??= Object.fromEntries(stamp.keys.map((key) => [key, raw.run ?? null]));
    stamp.activities = (stamp.activities ?? []).map((entry) => (typeof entry === "string" ? { id: entry, key: null } : entry));
    stamp.heal ??= null;
    stamp.v = 2;
    delete stamp.run;
    return stamp;
  };

  /**
   * The `flags.dnd5e` riders a stamped item should end with once Take back
   * removes the stamp, as settleRiders wants it: the riders the item had
   * before it was first fitted, `{}` when it had dnd5e flags but no riders,
   * undefined when it had no dnd5e flags at all; false for a stamp from
   * before 0.12.2, which did not keep them (then nothing is settled).
   */
  F.ridersWanted = (stamp) => {
    if (!stamp || !Object.hasOwn(stamp, "riders")) return false;
    if (stamp.riders) return { riders: F.copy(stamp.riders) };
    return stamp.dnd5e ? {} : undefined;
  };

  /** Remove `path` from `object`, then every parent the removal leaves empty. */
  const dropUp = (object, path) => {
    const parts = path.split(".");
    for (let depth = parts.length; depth > 0; depth--) {
      const parent = depth === 1 ? object : F.get(object, parts.slice(0, depth - 1).join("."));
      if (!parent || typeof parent !== "object") return;
      const key = parts[depth - 1];
      const value = parent[key];
      const empty = value === undefined || (Array.isArray(value) ? !value.length : typeof value === "object" && value !== null && !Object.keys(value).length);
      if (depth === parts.length || empty) delete parent[key];
      else return;
    }
  };

  /**
   * The write that takes Farrier's work back off an item: only the generic
   * features it added (whatever the GM has done to their options since), the
   * activity it added, and its stamp. Anything else on the item stays.
   * @returns {object|null} the update, or null when Farrier never wrote this item
   */
  F.revertFor = (item, run = null) => {
    const stamp = F.stampOf(item);
    if (!stamp) return null;
    const gone = stamp.keys.filter((key) => !run || stamp.runs[key] === run);
    if (!gone.length && stamp.keys.length) return null;
    const kept = stamp.keys.filter((key) => !gone.includes(key));
    const cpr = F.copy(item.flags?.[F.CPR] ?? {});
    for (const key of gone) {
      if (F.get(cpr, `config.generic.${key}`) !== undefined) dropUp(cpr, `config.generic.${key}`);
      for (const path of Object.values(F.MACRO_PATHS)) {
        const list = F.get(cpr, path);
        if (!Array.isArray(list) || !list.includes(key)) continue;
        F.set(cpr, path, list.filter((name) => name !== key));
        if (!F.get(cpr, path).length) dropUp(cpr, path);
      }
    }
    const update = {};
    if (Object.keys(cpr).length) update[`flags.==${F.CPR}`] = cpr;
    else update[`flags.-=${F.CPR}`] = null;
    // An activity made for a feature goes with it; one from an older stamp, with no feature named, goes with the last.
    const goes = (key) => (key === null || key === undefined ? !kept.length : gone.includes(key));
    for (const { id, key } of stamp.activities) {
      if (goes(key) && item.system?.activities?.[id]) update[`system.activities.-=${id}`] = null;
    }
    if (stamp.heal && goes(stamp.heal.key) && item.system?.activities?.[stamp.heal.id]) {
      update[`system.activities.${stamp.heal.id}.healing.custom`] = stamp.heal.was ?? { enabled: false, formula: "" };
    }
    if (!kept.length) update[`flags.-=${F.ID}`] = null;
    else {
      update[`flags.${F.ID}.==applied`] = {
        ...stamp, keys: kept, runs: Object.fromEntries(kept.map((key) => [key, stamp.runs[key] ?? null])),
        activities: stamp.activities.filter(({ key }) => !goes(key)), heal: stamp.heal && goes(stamp.heal.key) ? null : stamp.heal
      };
    }
    return update;
  };
})();
