globalThis.AssayerFit ??= {};

// The Monster check ledger (every monster, world or scene, one press). One
// monster's card is Assayer's Monster check card (scripts/check.js). Folded in
// from Farrier 0.3.0; it only shows what view.js works out and calls what
// apply.js does.
(() => {
  const F = globalThis.AssayerFit;
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  F.t = (key, data) => (data ? game.i18n.format(`MCHECK.${key}`, data) : game.i18n.localize(`MCHECK.${key}`));

  /** "1 monster", "5 monsters": a count with its noun. */
  F.count = (n, noun) => F.t(`Count.${noun}.${Number(n) === 1 ? "one" : "many"}`, { n });
  /**
   * 0.12.5: the headline's words, each with its unit, since its first figure counts monsters and the rest count features
   * ("489 monsters can be fitted" beside "618 features ready").
   */
  F.heroLabels = (totals) => Object.fromEntries(["fittable", "ready", "check", "hand", "fitted"]
    .map((key) => [key, F.t(`Ledger.hero.${key}.${Number(totals?.[key]) === 1 ? "one" : "many"}`)]));
  const runWords = (run) => ({ features: F.count(run.features, "feature"), monsters: F.count(run.monsters ?? run.actors?.length ?? 0, "monster"), failed: run.failed });

  /** Motion is off when the GM chose Off or the device asks for reduced motion. */
  F.calm = () => {
    let setting = "full";
    try { setting = game.settings.get(F.SETTINGS, "motion"); } catch { /* not registered yet */ }
    return setting === "off" || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  };

  /** The ledger's last scope on this screen: "world" or "scene". */
  F.savedScope = () => {
    try { return game.settings.get(F.SETTINGS, "fitLedgerScope") === "scene" ? "scene" : "world"; } catch { return "world"; }
  };
  F.saveScope = (scope) => {
    try { game.settings.set(F.SETTINGS, "fitLedgerScope", scope === "scene" ? "scene" : "world"); } catch { /* not registered */ }
  };

  /** The world audit Assayer last stored, or null. */
  F.storedAudit = () => {
    try { return F.gmGet("audit") ?? null; } catch { return null; }
  };

  /**
   * Pure: the ledger's Spells chip for one NPC from the stored world audit.
   * {label, tone, needs}: tone "fix" (Fix All would change it), "needs" (flagged), "ok", or "" (not audited).
   */
  F.spellsChip = (entry, t) => {
    if (!entry) return { label: "", tone: "", needs: false };
    if (entry.status === "flagged") return { label: t("Ledger.spellsNeeds"), tone: "needs", needs: true };
    if (entry.repairs > 0) return { label: t("Ledger.spellsFix", { n: entry.repairs }), tone: "fix", needs: true };
    return { label: t("Ledger.spellsOk"), tone: "ok", needs: false };
  };

  const generics = () => ({ ...F.cpr.generics("modern"), ...F.cpr.generics("legacy") });
  const dress = (lines, locked) => lines.map((line) => ({ ...line, pill: F.t(`Pill.${line.kind}`), locked }));
  const confirm = (title, content) => foundry.applications.api.DialogV2.confirm({ window: { title }, content: `<p>${content}</p>`, rejectClose: false });
  const openItem = async (uuid, itemId) => (await fromUuid(uuid))?.items.get(itemId)?.sheet.render(true);
  /** A failure in one plain line: Assayer's own words where it has them (Fix All, Revert), else Monster check's general line. */
  const plainError = (err) => {
    const key = `ASSAYER.Error.${err?.message}`;
    return game.i18n.has?.(key) ? game.i18n.localize(key) : game.i18n.format("ASSAYER.Error.unknown", { message: String(err?.message ?? err) });
  };

  class FarrierLedger extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "assayer-ledger",
      tag: "div",
      classes: ["farrier", "assayer-ledger"],
      window: { title: "MCHECK.Title", icon: "fa-solid fa-hammer", resizable: true },
      position: { width: 760, height: 720 },
      actions: {
        read: FarrierLedger.#onRead, toggle: FarrierLedger.#onToggle, tick: FarrierLedger.#onTick, item: FarrierLedger.#onItem,
        sheet: FarrierLedger.#onSheet, fitOne: FarrierLedger.#onFitOne, fitAll: FarrierLedger.#onFitAll, takeBack: FarrierLedger.#onTakeBack,
        rehearse: FarrierLedger.#onRehearse, card: FarrierLedger.#onCard, console: FarrierLedger.#onConsole
      }
    };

    static PARTS = { body: { template: "modules/the-assayer/templates/fit/ledger.hbs", scrollable: [".fr-list"] } };

    /** World or scene, remembered between openings (client setting). */
    #scope = F.savedScope();
    /** The plans last read, or null before the first read. */
    #plans = null;
    #open = new Set();
    /** The GM's own ticks: by actor uuid, then by line id. */
    #ticks = {};
    #search = "";
    /** What is running, as the words to show, or null when idle. */
    #busy = null;
    /** True for the one render after a read, so the figures ink in once. */
    #fresh = false;

    #linesOf(plan) { return F.lines(plan, generics(), F.t, this.#ticks[plan.uuid]); }

    async _prepareContext() {
      if (!this.#plans && !this.#busy) this.#read();
      const plans = this.#plans ?? [];
      const totals = F.totals(plans);
      const rows = [];
      let other = 0, fitFeatures = 0, fitMonsters = 0;
      const audit = F.storedAudit();
      for (const plan of plans) {
        const tally = F.tally(plan);
        other += tally.other;
        const spells = F.spellsChip(audit?.actors?.[plan.uuid], F.t);
        if (!tally.shown && !spells.needs) continue;
        const lines = this.#linesOf(plan);
        const ticked = lines.filter((line) => line.tickable && line.ticked).length;
        if (ticked) { fitFeatures += ticked; fitMonsters += 1; }
        const open = this.#open.has(plan.uuid);
        rows.push({
          uuid: plan.uuid, name: plan.name, key: plan.name.toLowerCase(), img: plan.img || "icons/svg/mystery-man.svg", ...tally, open, spells,
          lines: open ? dress(lines, Boolean(this.#busy)) : null,
          canFit: ticked > 0 && !this.#busy, fitLabel: `${F.t("Ledger.fitOne")} ${ticked}`
        });
      }
      rows.sort((a, b) => a.name.localeCompare(b.name));
      const run = F.gmGet("fitLastRun");
      const play = this.#fresh && !F.calm();
      this.#fresh = false;
      return {
        audited: Boolean(audit?.at), auditNote: audit?.at ? "" : F.t("Ledger.noAudit"),
        scopeWorld: this.#scope === "world", search: this.#search, busy: this.#busy, play, totals, rows,
        meta: this.#plans ? F.t("Ledger.meta", { npcs: F.count(plans.length, "npc"), features: F.count(other, "feature") }) : "",
        empty: !this.#plans ? "" : !plans.length ? F.t("Ledger.emptyScope") : !rows.length ? F.t("Ledger.emptyAll") : "",
        lastRun: run?.id ? F.t("Ledger.lastRun", runWords(run)) : "",
        canTakeBack: Boolean(run?.id) && !this.#busy,
        idle: !this.#busy,
        canFitAll: fitFeatures > 0 && !this.#busy,
        fitAllLabel: fitFeatures ? F.t("Ledger.fitAll", { features: F.count(fitFeatures, "feature") }) : F.t("Ledger.fitAllNone"),
        hero: F.heroLabels(totals),
        fitFeatures, fitMonsters
      };
    }

    async _onRender(context, options) {
      await super._onRender?.(context, options);
      const root = this.element;
      root.querySelector("[data-farrier=scope]")?.addEventListener("change", (event) => { this.#scope = event.target.value; F.saveScope(this.#scope); this.#open.clear(); this.#read(); });
      const search = root.querySelector("[data-farrier=search]");
      search?.addEventListener("input", () => { this.#search = search.value; this.#filter(); });
      root.querySelectorAll(".fr-head").forEach((head) => head.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); head.click(); }
      }));
      root.querySelectorAll(".fr-head img").forEach((img) => img.addEventListener("error", () => { img.src = "icons/svg/mystery-man.svg"; }, { once: true }));
      this.#filter();
    }

    /** Hide the rows the search does not match, without drawing the window again. */
    #filter() {
      const want = this.#search.trim().toLowerCase();
      let shown = 0;
      const rows = this.element.querySelectorAll(".fr-row");
      for (const row of rows) { row.hidden = Boolean(want) && !row.dataset.name.includes(want); if (!row.hidden) shown += 1; }
      const none = this.element.querySelector(".fr-nomatch");
      if (none) none.hidden = !(rows.length && !shown);
    }

    /** Run one long job with the window locked and its progress shown. */
    async #work(label, job) {
      if (this.#busy) return;
      this.#busy = F.t(label, { done: 0, total: 0 });
      await this.render();
      const tick = (done, total) => {
        this.#busy = F.t(label, { done, total });
        const bar = this.element?.querySelector(".fr-progress");
        if (!bar) return;
        bar.querySelector("span").textContent = this.#busy;
        bar.querySelector("i").style.transform = `scaleX(${total ? done / total : 0})`;
      };
      try { return await job(tick); }
      catch (err) { console.error("Assayer |", err); ui.notifications.error(plainError(err)); }
      finally { this.#busy = null; }
    }

    async #read() {
      if (this.#busy) return;
      const plans = await this.#work("Ledger.reading", (tick) => F.scanMany(F.subjects(this.#scope), tick));
      this.#plans = plans ?? [];
      this.#fresh = true;
      if (this.rendered) await this.render();
    }

    #jobs(plans) {
      return plans.map((plan) => ({ uuid: plan.uuid, picks: F.picksFor(this.#linesOf(plan)) })).filter((job) => job.picks);
    }

    async #fit(jobs) {
      const run = await this.#work("Ledger.fitting", (tick) => F.fitMany(jobs, tick));
      if (run) ui.notifications.info(F.t(run.failed ? "Ledger.doneFitFailed" : "Ledger.doneFit", runWords(run)));
      for (const job of jobs) delete this.#ticks[job.uuid];
      await this.#read();
    }

    static #row(target) { return target.closest("[data-uuid]")?.dataset.uuid; }

    static async #onRead() { await this.#read(); }

    static async #onToggle(event, target) {
      const uuid = FarrierLedger.#row(target);
      if (this.#open.has(uuid)) this.#open.delete(uuid); else this.#open.add(uuid);
      await this.render();
    }

    static async #onTick(event, target) {
      const uuid = FarrierLedger.#row(target);
      (this.#ticks[uuid] ??= {})[target.dataset.line] = target.checked;
      await this.render();
    }

    static async #onItem(event, target) { await openItem(FarrierLedger.#row(target), target.dataset.item); }

    static async #onSheet(event, target) { (await fromUuid(FarrierLedger.#row(target)))?.sheet.render(true); }

    static async #onFitOne(event, target) {
      const uuid = FarrierLedger.#row(target);
      await this.#fit(this.#jobs((this.#plans ?? []).filter((plan) => plan.uuid === uuid)));
    }

    /**
     * 0.12.1: one question at a time. Found live: three quick presses on Fit all ticked (or two on Take back last run)
     * opened three (two) questions. The guard is set before the question opens and cleared once it is answered.
     */
    #asking = false;
    async #ask(title, content) {
      if (this.#asking || this.#busy) return false;
      this.#asking = true;
      try { return await confirm(title, content); } finally { this.#asking = false; }
    }

    static async #onFitAll() {
      if (this.#asking || this.#busy) return;
      const jobs = this.#jobs(this.#plans ?? []);
      if (!jobs.length) return;
      const features = jobs.reduce((n, job) => n + Object.values(job.picks).reduce((m, pick) => m + (pick === true ? 1 : pick.length), 0), 0);
      if (!(await this.#ask(F.t("Ledger.confirmFitTitle"), F.t("Ledger.confirmFit", { features: F.count(features, "feature"), monsters: F.count(jobs.length, "monster") })))) return;
      await this.#fit(jobs);
    }

    static async #onRehearse() {
      if (this.#busy) return;
      this.#busy = F.t("Rehearse.running");
      await this.render();
      try { await F.rehearseAndReport(); }
      catch (err) { console.error("Assayer |", err); ui.notifications.error(plainError(err)); }
      finally { this.#busy = null; }
      await this.#read();
    }

    static async #onCard(event, target) {
      const actor = await fromUuid(FarrierLedger.#row(target));
      if (actor) await F.openCard(actor);
    }

    static async #onConsole() { globalThis.Assayer?.openConsole?.(); }

    static async #onTakeBack() {
      const run = F.gmGet("fitLastRun");
      if (!run?.id || this.#asking || this.#busy) return;
      if (!(await this.#ask(F.t("Ledger.confirmBackTitle"), F.t("Ledger.confirmBack", { monsters: F.count(run.actors.length, "monster") })))) return;
      const out = await this.#work("Ledger.taking", (tick) => F.takeBackLastRun(tick));
      if (out) ui.notifications.info(F.t("Ledger.doneBack", { monsters: F.count(out.monsters, "monster") }));
      await this.#read();
    }
  }

  F.Ledger = FarrierLedger;

  /** Open the ledger, or bring it forward. GM only. */
  F.openLedger = async () => {
    if (!game.user.isGM) return null;
    // Without CPR there are no features to fit: the spell audit is the whole of Monster check.
    if (!F.cpr.active()) {
      if (F.cpr.two()) ui.notifications.info(game.i18n.localize("MCHECK.Error.CprTwo"));
      return globalThis.Assayer?.openConsole?.() ?? null;
    }
    await F.templates;
    await globalThis.Assayer?.gmData?.ready; // 0.13.0: the last runs come from the GM vault, read at ready
    const app = foundry.applications.instances.get(FarrierLedger.DEFAULT_OPTIONS.id) ?? new FarrierLedger();
    await app.render({ force: true });
    return app;
  };

  /** One NPC's card is Assayer's Monster check card now. */
  F.openCard = (actor) => globalThis.Assayer?.openCheck?.(actor) ?? null;
})();
