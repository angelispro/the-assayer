globalThis.AssayerFit ??= {};

// What the two windows show, worked out from plans with no Foundry in it:
// the sentence that says what a finding will do, one line per thing that can
// be ticked, and each monster's row in the ledger.
(() => {
  const F = globalThis.AssayerFit;
  const { SURE, LIKELY, MANUAL } = F.TIER;
  const S = F.STATUS;

  const list = (values) => values.filter(Boolean).join(", ");

  /**
   * The few words that say what a finding's options are, in the order a GM
   * would say them. `t(key, data)` localizes "MCHECK.<key>".
   */
  const DETAILS = {
    autoGrapple: (c, t) => [t("Opt.escape", { n: c.dc }), size(c.sizeLimit, t), c.restrained && t("Opt.restrained")],
    autoProne: (c, t) => [c.checkSaves ? t("Opt.onFail") : t("Opt.onHit"), size(c.sizeLimit, t)],
    autoPush: (c, t) => [t("Opt.feet", { n: c.distance }), c.failed ? t("Opt.onFail") : t("Opt.onHit"), size(F.SIZE_KEYS.indexOf(c.maxSize), t)],
    genericRegeneration: (c, t) => [c.damageTypes?.length ? t("Opt.stoppedBy", { list: list(c.damageTypes) }) : t("Opt.neverStopped"), c.zeroHP && t("Opt.notAtZero")],
    keenSenses: (c, t) => [list(["hearing", "sight", "smell"].filter((sense) => c[sense]).map((sense) => t(`Sense.${sense}`)))],
    undeadFortitude: (c, t) => [c.bypassDamageTypes?.length && t("Opt.notAgainst", { list: list(c.bypassDamageTypes) }), c.bypassCritical && t("Opt.notCrit")],
    parry: (c, t) => [t("Opt.ac", { n: c.formula })],
    martialAdvantage: (c, t) => [t("Opt.extra", { formula: c.formula })],
    surpriseAttack: (c, t) => [t("Opt.extra", { formula: c.formula })],
    spellTurning: (c, t) => [c.targetCaster && t("Opt.turnsBack", { n: c.spellLevel ?? 7 })],
    genericTeleport: (c, t) => [t("Opt.feet", { n: c.range })],
    reduceMaxHP: (c, t) => [c.damageTypeFilter?.length ? t("Opt.byDamage", { list: list(c.damageTypeFilter) }) : t("Opt.byAllDamage"), c.halfDamage && t("Opt.half"), c.longRestCures && t("Opt.untilLongRest")]
  };
  const size = (n, t) => (Number(n) >= 0 && Number(n) <= 5 && n !== "" && n !== null && n !== undefined ? t("Opt.orSmaller", { size: t(`Size.${Number(n)}`) }) : null);

  /**
   * What a finding will do, in words.
   * @param {object} finding   from F.recognise
   * @param {object} [def]     the CPR feature's definition (F.genericDef), for its name
   * @param {(key: string, data?: object) => string} t
   * @returns {{title: string, text: string}}
   */
  F.describe = (finding, def, t) => {
    const title = def?.name ?? t(`Feature.${finding.key}`);
    if (finding.tier === MANUAL) {
      const note = finding.notes.find((n) => typeof n === "string") ?? "by-hand";
      return { title, text: t(`Note.${note}`) };
    }
    const parts = (DETAILS[finding.key]?.(finding.config ?? {}, t) ?? []).filter(Boolean);
    if (finding.need?.activity?.type === "heal") parts.push(t("Opt.addsHeal", { n: finding.need.activity.healing.custom.formula }));
    else if (finding.need?.activity) parts.push(t("Opt.addsReaction"));
    if (finding.need?.heal) parts.push(t("Opt.setsHeal", { n: finding.need.heal.formula }));
    if (finding.from) parts.push(t("Opt.fromTrait", { name: finding.from }));
    for (const note of finding.notes ?? []) {
      if (typeof note === "string") parts.push(t(`Note.${note}`));
      else if (note.code === "qualified-types") parts.push(t("Note.qualified-types", { list: list(note.types) }));
    }
    return { title, text: list(parts) };
  };

  /**
   * One line per thing a plan could do or has done, in the monster's own
   * feature order: a premade to install, a finding to write (ticked when it
   * is sure), a feature that wants hand setup, or one Farrier fitted before.
   * @param {object} plan     from F.planActor
   * @param {(rules?: string) => object} generics  the CPR features by key
   * @param {(key: string, data?: object) => string} t
   * @param {Object<string, boolean>} [ticks]  the GM's own ticks, by `${itemId}|${key}`
   * @returns {object[]} lines: {id, itemId, key, name, title, text, kind, tickable, ticked}
   */
  F.lines = (plan, generics, t, ticks = {}) => {
    const out = [];
    for (const row of plan.items) {
      const base = { itemId: row.id, name: row.name, img: row.img };
      if (row.status === S.NAMED) {
        const id = `${row.id}|premade`;
        out.push({ ...base, id, key: "premade", kind: "premade", title: t("Line.premade"), text: t("Line.premadeFrom", { source: F.sourceName(row.named.pack, t) }), tickable: true, ticked: ticks[id] ?? true });
        continue;
      }
      if (row.mine && row.automation) {
        out.push({ ...base, id: `${row.id}|fitted`, key: "fitted", kind: "done", title: t("Line.fitted"), text: row.automation.kind === "generic" ? t("Line.fittedWith", { what: row.automation.detail.split(", ").map((key) => generics[key]?.name ?? key).join(", ") }) : t("Line.fittedPremade"), tickable: false, ticked: false });
      }
      if (row.status === S.AUTOMATED) continue;
      for (const finding of row.findings) {
        const id = `${row.id}|${finding.key}`;
        const kind = finding.tier === SURE ? "ready" : finding.tier === LIKELY ? "check" : "hand";
        const said = F.describe(finding, generics[finding.key], t);
        out.push({ ...base, id, key: finding.key, kind, title: t("Line.cpr", { name: said.title }), text: said.text, tickable: finding.tier !== MANUAL, ticked: finding.tier === MANUAL ? false : ticks[id] ?? finding.tier === SURE });
      }
    }
    return out;
  };

  /** Which module a premade comes from, by its pack id. */
  F.sourceName = (pack, t) => {
    const id = String(pack ?? "").split(".")[0];
    return ["chris-premades", "gambits-premades", "midi-item-showcase-community", "automated-crafted-creations"].includes(id) ? t(`Source.${id}`) : t("Source.other");
  };

  /**
   * What ticked lines ask `fit` to write.
   * @returns {Object<string, true|string[]>|null} picks by item id, or null when nothing is ticked
   */
  F.picksFor = (lines) => {
    const picks = {};
    for (const line of lines) {
      if (!line.tickable || !line.ticked) continue;
      if (line.kind === "premade") picks[line.itemId] = true;
      else if (picks[line.itemId] !== true) (picks[line.itemId] ??= []).push(line.key);
    }
    return Object.keys(picks).length ? picks : null;
  };

  /**
   * One monster's row in the ledger.
   * @returns {{ready: number, check: number, hand: number, fitted: number, other: number, shown: boolean, bar: object}}
   */
  F.tally = (plan) => {
    const out = { ready: 0, check: 0, hand: 0, fitted: 0, other: 0 };
    for (const row of plan.items) {
      if (row.status === S.NAMED) { out.ready += 1; continue; }
      if (row.mine) out.fitted += 1;
      else if (row.status === S.AUTOMATED || row.status === S.HANDLED) out.other += 1;
      if (row.status === S.AUTOMATED) continue;
      for (const finding of row.findings) out[finding.tier === SURE ? "ready" : finding.tier === LIKELY ? "check" : "hand"] += 1;
    }
    const total = out.ready + out.check + out.hand + out.fitted;
    const pct = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0);
    out.shown = total > 0;
    out.bar = { fitted: pct(out.fitted), ready: pct(out.ready), check: pct(out.check), hand: pct(out.hand) };
    return out;
  };

  /** The ledger's headline figures over many plans. */
  F.totals = (plans) => {
    const out = { monsters: plans.length, fittable: 0, ready: 0, check: 0, hand: 0, fitted: 0 };
    for (const plan of plans) {
      const tally = F.tally(plan);
      if (tally.ready) out.fittable += 1;
      for (const key of ["ready", "check", "hand", "fitted"]) out[key] += tally[key];
    }
    return out;
  };
})();
