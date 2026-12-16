globalThis.Assayer ??= {};

// The Monster check card: one NPC, from its sheet. Spells and DC on top
// (Assayer's own one-NPC audit), features below (scripts/fit, folded in from
// Farrier, when CPR is on), one Fix and one Take back. The world audit and its badges are never
// touched by it: its audit is its own, and its fix is a run of one NPC with
// the usual snapshot, so the console's Revert last run can take it back too.
(() => {
  const A = globalThis.Assayer;

  /**
   * Pure: the card's spells-and-DC lines for one audit row. Each line is
   * {kind, text, tag, tone}: kind "fix" is written by Fix, "needs" needs a
   * person (a flag reason), "ok" says there is nothing to do. An added spell
   * says where it comes from; names and details are plain text.
   * @param {object|null} row  a one-NPC audit row, or null for no spells at all
   * @param {(key: string, data?: object) => string} t
   */
  /** Where an added spell comes from, as the card names it. */
  const FROM = new Set(["srd", "world", "automation", "other", "link"]);

  A.checkLines = (row, t) => {
    if (!row) return [{ kind: "ok", text: t("ASSAYER.Check.NoSpells"), tag: "", tone: "" }];
    const lines = [];
    const fix = (text, tag, tone = "fix") => lines.push({ kind: "fix", text, tag, tone });
    // Names and details can come from a description: shown as a reader sees them, never as enricher markup.
    const plain = (s) => (A.plainEnrichers ? A.plainEnrichers(s) : String(s ?? ""));
    const from = (origin) => t(`ASSAYER.Check.From.${FROM.has(origin) ? origin : "other"}`);
    const plan = A.planOf(row);
    const n = (v) => (v === null || v === undefined ? "?" : String(v));
    const signed = (v) => (typeof v === "number" && v >= 0 ? `+${v}` : n(v));
    if (plan.dc) fix(t("ASSAYER.Check.Dc", { was: n(plan.dc.was), to: n(plan.dc.target) }), t("ASSAYER.DcTag"));
    if (plan.attack) fix(t("ASSAYER.Check.Attack", { was: signed(plan.attack.was), to: signed(plan.attack.target) }), t("ASSAYER.Check.TagAttack"));
    if (plan.level) fix(t("ASSAYER.Check.Level", { was: n(plan.level.was), to: n(plan.level.to) }), t("ASSAYER.Check.TagSlots"));
    for (const s of plan.spells) fix(`${plain(s.name)}: ${t(`ASSAYER.Preview.Via.${s.action}`)}`, t("ASSAYER.Check.TagSpell"));
    for (const a of plan.adds) fix(t("ASSAYER.Check.Add", { name: plain(a.name), from: from(a.origin) }), t("ASSAYER.Check.TagAdd"));
    for (const u of plan.uses) fix(`${plain(u.name)}: ${t("ASSAYER.Preview.PerDay", { n: n(u.max) })}`, t("ASSAYER.Check.TagSpell"));
    for (const s of plan.slots) fix(t("ASSAYER.Check.Slots", { level: n(s.level), was: n(s.was), to: n(s.to) }), t("ASSAYER.Check.TagSlots"));
    for (const r of row.reasons ?? []) {
      if (r.code === "dc-kept") continue;
      lines.push({ kind: "needs", text: t(`ASSAYER.Reason.${r.code}`, { detail: plain(r.detail) }), tag: t("ASSAYER.Check.TagNeeds"), tone: "needs" });
    }
    if (!lines.length) lines.push({ kind: "ok", text: t("ASSAYER.Check.SpellsFine"), tag: "", tone: "" });
    return lines;
  };

  /** Pure: may Take back undo the Assayer side? Only when the newest run was this NPC's own and is done. */
  A.canTakeBackCheck = (lastRun, uuid) => Boolean(lastRun?.run && lastRun.state === "done" && lastRun.only?.uuid === uuid);

  /** The feature side (folded in from Farrier), when Cauldron of Plentiful Resources is on. */
  const farrier = () => {
    const F = globalThis.AssayerFit;
    if (typeof F?.scan !== "function") return null;
    try { if (!F.cpr?.active?.()) return null; } catch { return null; }
    return F;
  };

  const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

  const { ApplicationV2 } = foundry.applications.api;

  class MonsterCheck extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      tag: "div",
      classes: ["assayer", "assayer-check"],
      window: { icon: "fa-solid fa-hammer", resizable: true },
      position: { width: 500, height: "auto" },
      actions: {
        fix: MonsterCheck.#onFix,
        takeBack: MonsterCheck.#onTakeBack,
        tick: MonsterCheck.#onTick,
        item: MonsterCheck.#onItem
      }
    };

    static idFor(actor) { return `assayer-check-${actor.uuid.replace(/[^A-Za-z0-9]/g, "-")}`; }

    constructor(actor, options = {}) {
      super({ ...options, id: MonsterCheck.idFor(actor) });
      this.actor = actor;
    }

    get title() { return t("ASSAYER.Check.Title", { name: this.actor.name }); }

    #row = undefined;
    #plan = null;
    #ticks = {};
    #lines = [];
    #busy = false;
    #asking = false;

    /** Read the NPC again: on opening, and after a Fix or Take back. A tick redraws from what was read. */
    async #read() {
      const audit = await A.runAudit({ only: this.actor.uuid });
      this.#row = audit.rows[0] ?? null;
      const F = farrier();
      this.#plan = F ? await F.scan(this.actor) : null;
    }

    async _prepareContext(options = {}) {
      if (this.#row === undefined || options.force) await this.#read();
      const F = farrier();
      const spells = A.checkLines(this.#row, t);
      const spellFixes = spells.filter((l) => l.kind === "fix").length;
      let features = null;
      let ticked = 0;
      let fitted = 0;
      if (F && this.#plan) {
        const generics = { ...F.cpr.generics("modern"), ...F.cpr.generics("legacy") };
        this.#lines = F.lines(this.#plan, generics, F.t, this.#ticks);
        ticked = this.#lines.filter((l) => l.tickable && l.ticked).length;
        fitted = F.tally(this.#plan).fitted;
        features = this.#lines;
      }
      const lastRun = A.gmData.get("lastRun");
      const backSpells = A.canTakeBackCheck(lastRun, this.actor.uuid);
      return { spells, features, farrierOn: Boolean(F), count: spellFixes + ticked, spellFixes, ticked, canTakeBack: (backSpells || fitted > 0) && !this.#busy, backSpells, fitted };
    }

    async _renderHTML(ctx) {
      const line = (l) => `<li class="ac-line ac-${l.tone || l.kind}">${l.tag ? `<span class="ac-tag">${esc(l.tag)}</span>` : ""}<span class="ac-text">${esc(l.text)}</span></li>`;
      const feature = (l) => {
        const box = l.tickable
          ? `<input type="checkbox" data-action="tick" data-line="${esc(l.id)}" ${l.ticked ? "checked" : ""} ${this.#busy ? "disabled" : ""} aria-label="${esc(l.title)}">`
          : `<span class="ac-box"></span>`;
        return `<li class="ac-line ac-${esc(l.kind)}">${box}<button type="button" class="ac-name" data-action="item" data-item="${esc(l.itemId)}">${esc(l.name)}</button><span class="ac-text">${esc(l.title)}${l.text ? `: ${esc(l.text)}` : ""}</span><span class="ac-tag">${esc(F_PILL(l.kind))}</span></li>`;
      };
      const featureBand = ctx.farrierOn
        ? (ctx.features?.length ? `<ul class="ac-lines">${ctx.features.map(feature).join("")}</ul>` : `<p class="ac-note">${esc(t("ASSAYER.Check.NoFeatures"))}</p>`)
        : `<p class="ac-note">${esc(t("ASSAYER.Check.NoFarrier"))}</p>`;
      return `<section class="assayer-check-body">
        <h3 class="ac-head">${esc(t("ASSAYER.Check.SpellsHead"))}</h3>
        <ul class="ac-lines">${ctx.spells.map(line).join("")}</ul>
        <h3 class="ac-head">${esc(t("ASSAYER.Check.FeaturesHead"))}</h3>
        ${featureBand}
      </section>
      <footer class="ac-foot">
        <button type="button" data-action="takeBack" ${ctx.canTakeBack ? "" : "disabled"}>${esc(t("ASSAYER.Check.TakeBack"))}</button>
        <span class="ac-spacer"></span>
        ${this.#busy ? `<span class="ac-note">${esc(t("ASSAYER.Check.Working"))}</span>` : ""}
        <button type="button" class="ac-fix" data-action="fix" ${ctx.count && !this.#busy ? "" : "disabled"}>${esc(ctx.count ? t("ASSAYER.Check.Fix", { n: ctx.count }) : t("ASSAYER.Check.FixNone"))}</button>
      </footer>`;
    }

    _replaceHTML(html, content) { content.innerHTML = html; }

    async #work(job) {
      if (this.#busy) return null;
      this.#busy = true;
      await this.render();
      try { return await job(); }
      catch (err) {
        console.error("Assayer |", err);
        const key = `ASSAYER.Error.${err?.message}`;
        ui.notifications.error(game.i18n.has?.(key) ? t(key) : String(err?.message ?? err));
        return null;
      } finally {
        this.#busy = false;
        this.#ticks = {};
        try { await this.#read(); } catch (err) { console.warn("Assayer | reading the NPC again failed", err); }
        await this.render();
      }
    }

    static async #onFix() {
      if (this.#busy || this.#asking) return;
      const ctx = await this._prepareContext();
      const F = farrier();
      const picks = F && ctx.ticked ? F.picksFor(this.#lines) : null;
      const done = await this.#work(async () => {
        let spells = 0;
        let features = 0;
        if (ctx.spellFixes) {
          const run = await A.fixAll({ only: this.actor.uuid });
          spells = Object.values(run?.written ?? {}).reduce((a, b) => a + b, 0);
        }
        if (picks) {
          const out = await F.fit(this.actor, { picks, tiers: [F.TIER.SURE, F.TIER.LIKELY] });
          features = out?.count ?? 0;
        }
        return { spells, features };
      });
      if (done) ui.notifications.info(t("ASSAYER.Check.Done", { name: this.actor.name, n: done.spells + done.features }));
    }

    static async #onTakeBack() {
      // 0.12.0: one question at a time. A double-click used to open two, and the second Yes then met a run already taken back.
      if (this.#asking || this.#busy) return;
      this.#asking = true;
      let ctx, ok;
      try {
        ctx = await this._prepareContext();
        if (!ctx.canTakeBack) return;
        ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: t("ASSAYER.Check.TakeBackTitle") },
          content: `<p>${esc(t("ASSAYER.Check.TakeBackAsk", { name: this.actor.name }))}</p>`,
          rejectClose: false
        });
      } finally { this.#asking = false; }
      if (!ok) return;
      const F = farrier();
      const done = await this.#work(async () => {
        // 0.12.0: read the last run again after the question. Another GM's Fix All may have run meanwhile, and Revert would
        // then take back that whole run, not this monster's own.
        if (ctx.backSpells && !A.canTakeBackCheck(A.gmData.get("lastRun"), this.actor.uuid)) throw new Error("run-moved");
        if (ctx.backSpells) await A.revertLastRun();
        if (F && ctx.fitted) await F.unfit(this.actor);
        return true;
      });
      if (done) ui.notifications.info(t("ASSAYER.Check.TookBack", { name: this.actor.name }));
    }

    static async #onTick(event, target) {
      this.#ticks[target.dataset.line] = target.checked;
      await this.render();
    }

    static async #onItem(event, target) { this.actor.items.get(target.dataset.item)?.sheet.render(true); }
  }

  const F_PILL = (kind) => {
    const F = globalThis.AssayerFit;
    try { return F?.t ? F.t(`Pill.${kind}`) : kind; } catch { return kind; }
  };

  A.MonsterCheck = MonsterCheck;

  /** Open one NPC's Monster check card, or bring it forward. GM only. */
  A.openCheck = async (actor) => {
    if (!game.user.isGM || actor?.type !== "npc" || actor.isToken) return null;
    await A.gmData.ready; // 0.13.0: the last run comes from the GM vault, read at ready
    const app = foundry.applications.instances.get(MonsterCheck.idFor(actor)) ?? new MonsterCheck(actor);
    await app.render({ force: true });
    return app;
  };

  /** The sheet header entry: "Monster check" on a GM's NPC sheet. */
  A.checkControl = (app) => {
    const Sheet = foundry.applications?.sheets?.ActorSheetV2;
    const actor = app?.document;
    if (!game.user.isGM || !Sheet || !(app instanceof Sheet)) return null;
    if (actor?.documentName !== "Actor" || actor.type !== "npc" || actor.isToken || actor.compendium?.locked) return null;
    return { action: "assayerCheck", icon: "fa-solid fa-hammer", label: "ASSAYER.Check.Open", onClick: () => A.openCheck(actor) };
  };
})();
