globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
//
// The GM console, built to layout C ("Summary first", docs/mockups/
// c-summary.html, chosen 2026-10-01). The context and its words live in
// console-view.js (0.12.0); this file reads the settings, renders, and runs
// the actions, with progress, confirms and notifications.
(() => {
  const A = globalThis.Assayer;
  const { ALSO, DID, dateTime, escapeHTML, listParts, num, plural, revertibleRun, strong, willDo } = A.consoleKit ?? {};

  /* -------------------------------------------- */
  /*  Progress, dialogs and notifications         */
  /* -------------------------------------------- */

  /** What the bar says before the first report: Fix All audits and saves its snapshot, Revert reads it. */
  const START = { audit: "ASSAYER.Progress.start", fix: "ASSAYER.Progress.snapshot", revert: "ASSAYER.Progress.reading" };
  const phaseOf = ({ kind, phase }) => {
    if (kind === "revert") return "restore";
    if (kind === "fix") return phase === "dc" || phase === "slots" ? phase : "spells";
    return "audit";
  };

  /** The progress line of a running action: `{kind, done, total, name, phase}` as reported. */
  const progressView = (progress, i18n) => {
    const { kind, done, total, name } = progress;
    if (!total) return { pct: 0, label: i18n.localize(START[kind] ?? START.audit) };
    // Fix All and Revert audit the world once every entry is attempted, and that reports no progress.
    if (kind !== "audit" && done >= total) return { pct: 100, label: i18n.localize("ASSAYER.Progress.again") };
    return {
      pct: Math.round((done / total) * 1000) / 10,
      label: i18n.format(name ? "ASSAYER.Progress.named" : "ASSAYER.Progress.count", {
        phase: i18n.localize(`ASSAYER.Phase.${phaseOf(progress)}`),
        done: num(done, i18n.lang), total: num(total, i18n.lang), name
      })
    };
  };

  /** Errors Fix All and Revert throw on purpose, each with its own copy, ASSAYER.Error.<code>. */
  const EXPECTED = new Set(["cpr-api-changed", "no-run", "gm-only", "already-running", "apply-missing", "fix-missing",
    "snapshot-not-saved", "snapshot-not-verified", "snapshot-not-found", "wrong-world", "plan-changed"]);
  const ACTION_NAME = { audit: "the audit", fix: "Fix All", revert: "Revert" };

  /** The stored run. */
  const storedRun = () => A.gmData.get("lastRun");

  /** The id of the stored run, if any: Fix All records a new one once its snapshot is saved, before its first write. */
  const storedRunId = () => storedRun()?.run;

  /**
   * Say what stopped an action: an expected error by its own copy; anything
   * else by its message, and logged. For Fix All, `runBefore` is the stored
   * run's id when it started. Only a new stored run that Revert can undo
   * means the run got as far as writing; a run that changed nothing either
   * handed the revert point back (the id is unchanged) or is stored as
   * reverted, and then nothing was changed.
   */
  const reportFailure = (kind, err, runBefore) => {
    const code = err?.message;
    if (kind !== "audit" && EXPECTED.has(code)) return ui.notifications.error(game.i18n.localize(`ASSAYER.Error.${code}`));
    console.error(`Assayer | ${ACTION_NAME[kind]} failed:`, err);
    if (kind === "audit") return ui.notifications.error(game.i18n.localize("ASSAYER.AuditFailed"));
    const stored = A.gmData.get("lastRun");
    const key = kind !== "fix" ? "ASSAYER.Error.unknown"
      : revertibleRun(stored) && stored.run !== runBefore ? "ASSAYER.Error.fixPartWay" : "ASSAYER.Error.fixStopped";
    return ui.notifications.error(game.i18n.format(key, { message: code || String(err) }));
  };

  /**
   * Fix All's summary: spells through CPR, from the SRD, DCs, and what was skipped; then, when there were
   * any, the spells it added and the limits and slots it corrected.
   */
  const fixDone = (run, i18n) => {
    const done = i18n.format("ASSAYER.Fix.Done", {
      cpr: plural(i18n, "Spell", run.written.cpr),
      srd: plural(i18n, "Spell", run.written.srd),
      dcs: plural(i18n, "SaveDC", run.written.dc),
      skipped: num(run.skipped.length, i18n.lang)
    });
    const also = listParts(i18n, "Did", ALSO, run.written);
    return also ? `${done} ${i18n.format("ASSAYER.Run.also", { did: also })}` : done;
  };

  /** Revert's summary copy by how it ended, as [the sentence, the sentence that also names the added spells removed]. */
  const REVERT_SAYS = {
    done: ["ASSAYER.Revert.Done", "ASSAYER.Revert.DoneRemoved"],
    problems: ["ASSAYER.Revert.DoneProblems", "ASSAYER.Revert.DoneProblemsRemoved"],
    incomplete: ["ASSAYER.Revert.Incomplete", "ASSAYER.Revert.IncompleteRemoved"]
  };

  /** How many names of the documents a revert left alone its summary lists; the browser console lists every one. */
  const LEFT_ALONE_SHOWN = 5;

  /**
   * Revert's summary as [level, message]: a warning, saying it can be pressed
   * again, when it is incomplete; how many documents it left as they are,
   * because the run did not change them or they do not carry its mark
   * (`cutShort`: because they do not carry the mark of a run that did not
   * finish), with the first five names,
   * escaped, as the message is HTML; and, when it brought an earlier run
   * back (`uncovered`), that Revert can undo that one too.
   */
  const revertDone = (result, i18n, uncovered, cutShort) => {
    // A result from before Revert removed added spells has no count: none were.
    const removed = Number(result.removed) || 0;
    const data = {
      restored: plural(i18n, "Document", result.restored),
      recreated: num(result.recreated, i18n.lang),
      removed: plural(i18n, "AddedSpell", removed),
      problems: plural(i18n, "Document", result.problems.length)
    };
    // The copy for each way a revert ends: as it always was, and the twin that also says how many added spells it removed.
    const key = REVERT_SAYS[!result.complete ? "incomplete" : result.problems.length ? "problems" : "done"][removed > 0 ? 1 : 0];
    const left = result.leftAlone ?? [];
    const more = left.length - LEFT_ALONE_SHOWN;
    const names = new Intl.ListFormat(i18n.lang, { style: "long", type: "conjunction" }).format([
      ...left.slice(0, LEFT_ALONE_SHOWN).map((doc) => escapeHTML(doc.name ?? doc.uuid)),
      ...(more > 0 ? [i18n.format("ASSAYER.Revert.LeftAloneMore", { n: num(more, i18n.lang) })] : [])
    ]);
    const which = cutShort ? "Unmarked" : "LeftAlone";
    const leftAlone = left.length
      ? i18n.format(`ASSAYER.Revert.${which}.${left.length === 1 ? "one" : "other"}`, { n: num(left.length, i18n.lang), names })
      : "";
    const say = (...parts) => parts.filter(Boolean).join(" ");
    if (!result.complete) return ["warn", say(i18n.format(key, data), leftAlone)];
    return ["info", say(i18n.format(key, data), leftAlone, uncovered && i18n.localize("ASSAYER.Revert.Uncovered"))];
  };

  /**
   * Revert's question as HTML, naming the run it undoes: when it ran and,
   * for a run that finished, what it did (the parts that are not 0, their
   * counts in bold) and, when it added spells, that Revert deletes them.
   * `run` is the console's reading of `lastRun` (see runOf).
   */
  const revertConfirm = (run, i18n) => {
    const at = escapeHTML(dateTime(run.at, i18n.lang));
    if (run.state === "running") return i18n.format("ASSAYER.Revert.ConfirmInterrupted", { at });
    // A run whose every repair failed wrote nothing that counts, yet Revert still puts back what it half wrote.
    const did = listParts(i18n, "Did", DID, run.written, strong) || i18n.localize("ASSAYER.Revert.DidNothing");
    const { added } = run.written;
    if (!added) return i18n.format("ASSAYER.Revert.Confirm", { at, did });
    return i18n.format(`ASSAYER.Revert.ConfirmAdded.${added === 1 ? "one" : "other"}`,
      { at, did, added: plural(i18n, "ListedSpell", added, strong) });
  };

  /**
   * Ask in Foundry's own dialog, reached only when asked (it is not there
   * when the script loads in a test): true on yes, never on no or a
   * dismissal. With `buttons` (after Yes and No), the id of one pressed
   * comes back as it is: "list" from the button that opens the list.
   */
  const ask = async (titleKey, html, buttons) => {
    const answer = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize(titleKey) }, content: `<p>${html}</p>`, modal: true, ...(buttons ? { buttons } : {})
    });
    return answer === "list" ? answer : answer === true;
  };

  /* -------------------------------------------- */
  /*  The application                             */
  /* -------------------------------------------- */

  // Destructured inside the IIFE, never at the top of the file: a top-level
  // `const { ApplicationV2 }` collides with another module's identical
  // declaration in the shared classic-script scope (Spellwright, 2026-09-08).
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  class AssayerConsole extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-assayer-console",
      tag: "div",
      classes: ["assayer"],
      window: { title: "ASSAYER.Title", icon: "fa-solid fa-toolbox", resizable: true },
      position: { width: 880, height: 720 },
      actions: {
        audit: AssayerConsole.#onAudit,
        fix: AssayerConsole.#onFix,
        revert: AssayerConsole.#onRevert,
        open: AssayerConsole.#onOpen,
        preview: AssayerConsole.#onPreview,
        back: AssayerConsole.#onBack
      }
    };

    // Layout C scrolls the report body between a fixed summary and footer,
    // so that is the scroll position a re-render keeps.
    static PARTS = { body: { template: "modules/the-assayer/templates/console.hbs", scrollable: [".sm-body"] } };

    /** The running action ("audit", "fix" or "revert") and its progress as last reported, or null when idle. */
    #progress = null;

    /** Whether a confirm dialog is opening or open: the console is as busy as when an action runs. */
    #asking = false;

    /** The page shown: "summary", or "preview", the list of what Fix All will change (it replaces the summary). */
    #page = "summary";

    /** What to focus on the next render, after a page change: the control that leads back from the page, or the link that led in. */
    #focus = null;

    /** Busy with an action or a question: every button off, and a press does nothing. */
    get #engaged() {
      return this.#progress !== null || this.#asking;
    }

    /** The console's context from the stored settings as they are now. */
    #context() {
      const lastRun = A.gmData.get("lastRun");
      return A.consoleContext({
        audit: A.gmData.get("audit"),
        lastRun,
        history: A.gmData.get("history"),
        bridge: A.cprBridge(),
        // No enabled book (or no lookup at all) means no book check ran: undefined > 0 is false.
        hasBooks: A.enabledBooks?.().length > 0,
        busy: this.#engaged,
        liveElsewhere: A.runLiveElsewhere(lastRun)
      });
    }

    /**
     * Ask yes or no, marked as asking from before the dialog opens until it
     * is answered, so a double click opens one dialog, never two.
     */
    async #ask(titleKey, html, buttons) {
      this.#asking = true;
      try {
        return await ask(titleKey, html, buttons);
      } finally {
        this.#asking = false;
      }
    }

    async _prepareContext() {
      const ctx = this.#context();
      const view = A.consoleView(ctx, game.i18n);
      // The list needs an audit to be read from; without one the summary's own text says to run one.
      const previewOpen = this.#page === "preview" && ctx.hasAudit;
      return {
        ...view,
        previewOpen,
        progress: this.#progress && progressView(this.#progress, game.i18n),
        // What the inked motion keys on (motion.js): the drawn audit's time, and the drawn run's id when its panel is stamped.
        motion: {
          ink: ctx.hasAudit && !previewOpen ? ctx.at : null,
          seal: !previewOpen && view.run?.fixed ? storedRunId() ?? null : null
        }
      };
    }

    /** After a page change, focus the control the mockup names and start the page at its top. */
    async _onRender(context, options) {
      await super._onRender?.(context, options);
      // Ink in a new audit and stamp a new run, once each; drain the stamp while Revert runs. Never in the way of a render.
      if (context?.motion) {
        try {
          A.inkConsole?.(this.element, { ...context.motion, draining: this.#progress?.kind === "revert" });
        } catch (err) {
          console.warn("Assayer | motion skipped", err);
        }
      }
      const focus = this.#focus;
      this.#focus = null;
      if (!focus) return;
      this.element?.querySelector(focus)?.focus();
      const body = this.element?.querySelector(".sm-body");
      if (body) body.scrollTop = 0;
    }

    /** A console opened again shows the summary. */
    _onClose(options) {
      super._onClose?.(options);
      this.#page = "summary";
      this.#focus = null;
    }

    /** Show a page. A navigation only: it changes nothing a run depends on, so it is allowed while one runs. */
    #show(page) {
      this.#page = page;
      this.#focus = page === "preview" ? "[data-action=back]" : ".pv-open";
      return this.render();
    }

    /**
     * Draw the console again from the settings as they now are, as when
     * another GM's run or audit changes them; but not while it is busy with
     * an action or a question of its own (an action draws it again when it
     * ends). Foundry draws only a console that is open: render() without
     * `force` leaves a closed one closed.
     */
    refreshIfIdle() {
      if (!this.#engaged) return this.render();
    }

    /** Move the bar in place rather than re-render the whole report per entry. */
    #showProgress(progress) {
      this.#progress = progress;
      const el = this.element?.querySelector("[data-progress]");
      if (!el) return;
      const { pct, label } = progressView(progress, game.i18n);
      el.querySelector(".bar i").style.width = `${pct}%`;
      el.querySelector(".label").textContent = label;
    }

    /**
     * Run one action with the console busy: every button off and the
     * progress in the footer. `task(onProgress)` does the work and says how
     * it went; a throw is reported, and the console always comes back.
     */
    async #busy(kind, task) {
      if (this.#engaged) return;
      const runBefore = storedRunId();
      try {
        // Busy inside the try, so a render that throws still reaches the finally and clears it.
        this.#progress = { kind, done: 0, total: 0, name: "" };
        await this.render();
        await task((p) => this.#showProgress({ kind, ...p }));
      } catch (err) {
        reportFailure(kind, err, runBefore);
      } finally {
        this.#progress = null;
        await this.render();
      }
    }

    static async #onAudit() {
      await this.#busy("audit", async (onProgress) => {
        const audit = await A.runAudit({ onProgress });
        ui.notifications.info(game.i18n.format("ASSAYER.AuditDone", {
          npcs: plural(game.i18n, "Npc", audit.rows.length),
          flagged: num(audit.counts[A.STATUS.FLAGGED], game.i18n.lang),
          fixable: num(audit.counts[A.STATUS.FIXABLE], game.i18n.lang)
        }));
      });
    }

    static async #onFix() {
      if (this.#engaged) return;
      const { canFix, canRevert, historyFull, fixSummary } = this.#context();
      // Drawn from an older context: draw the buttons again.
      if (!canFix) return this.render();
      // A run Revert can still undo is kept, behind this one; with the history full, the oldest then goes.
      const notes = [canRevert && "ASSAYER.Fix.ConfirmKeeps", historyFull && "ASSAYER.Fix.ConfirmFull"].filter(Boolean);
      const html = [game.i18n.format("ASSAYER.Fix.Confirm", willDo(game.i18n, fixSummary, strong)),
        ...notes.map((key) => game.i18n.localize(key))].join(" ");
      const answer = await this.#ask("ASSAYER.Fix.Name", html,
        [{ action: "list", label: game.i18n.localize("ASSAYER.Preview.SeeList"), icon: "fa-solid fa-list" }]);
      if (answer === "list") return this.#show("preview");
      if (!answer) return;
      // The run's outcome is on the summary: the page is left before it starts.
      this.#page = "summary";
      // The counts just confirmed go with the run: a fresh plan that differs is refused before anything is written.
      await this.#busy("fix", async (onProgress) => {
        ui.notifications.info(fixDone(await A.fixAll({ onProgress, expect: fixSummary }), game.i18n));
      });
    }

    static async #onRevert() {
      if (this.#engaged) return;
      const { canRevert, lastRun } = this.#context();
      if (!canRevert) return this.render();
      if (!(await this.#ask("ASSAYER.Revert.Name", revertConfirm(lastRun, game.i18n)))) return;
      await this.#busy("revert", async (onProgress) => {
        const reverting = storedRun();
        const result = await A.revertLastRun({ onProgress });
        // The summary points here; revertLastRun warns about some problems (a parent gone) nowhere else, and
        // names nowhere else what it left alone.
        if (result.problems.length) console.warn("Assayer | Revert problems:", result.problems);
        if (result.leftAlone?.length) {
          console.warn("Assayer | Revert left these as they are, because that run did not write them:", result.leftAlone);
        }
        // A complete revert that brought an earlier run back leaves that run's id stored in place of this one's.
        const [level, message] = revertDone(result, game.i18n, storedRunId() !== reverting?.run, reverting?.state === "running");
        // That earlier run is still fixed, but its stamp was pressed long ago: it shows at rest.
        A.markSealed?.(storedRunId());
        ui.notifications[level](message);
      });
    }

    static async #onPreview() {
      await this.#show("preview");
    }

    static async #onBack() {
      await this.#show("summary");
    }

    static async #onOpen(event, target) {
      const doc = await fromUuid(target.dataset.uuid);
      if (!doc) return ui.notifications.warn(game.i18n.localize("ASSAYER.Error.gone"));
      doc.sheet?.render(true);
    }
  }
  A.Console = AssayerConsole;

  // One console: a second instance would claim the same element id.
  let instance = null;

  /** Open the console. GM only. */
  A.openConsole = () => {
    if (!game.user.isGM) return ui.notifications.warn(game.i18n.localize("ASSAYER.GmOnly"));
    instance ??= new AssayerConsole();
    // 0.13.0: the audit and the runs come from the GM vault, read at ready; the console waits for it the first time.
    const ready = A.gmData?.ready;
    return ready ? Promise.resolve(ready).then(() => instance.render({ force: true })) : instance.render({ force: true });
  };
})();
