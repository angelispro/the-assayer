globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
//
// Inked motion: paper and ink, the one feel every Foundry module shares
// (docs/inked-motion.md in the owner's Game folder, pick B, 2026-11-13). The
// values are copied here; nothing depends on another module for motion.
//
// What moves, in the console only:
//   an audit's results ink in, band by band, the first time this client draws
//   that audit (a re-render, a scroll, a page change or a collapsed group never
//   replays it);
//   the Last run panel of a Fix All that changed something gets a "Fixed" stamp,
//   pressed down like a seal the first time this client draws that run;
//   Revert drains the stamp as it starts.
//
// Every animation is a class added here. Nothing is added when calm() says so,
// and every class rests at the plain look, so Off and prefers-reduced-motion
// show the end state at once. Only opacity, transform and a short-lived blur
// move.
(() => {
  const A = globalThis.Assayer;

  /** The spec's values, in milliseconds. The CSS carries the same numbers. */
  const INK = Object.freeze({ ink: 550, stagger: 250, staggerCap: 1200, seal: 450, drain: 400, sealAfter: 250, sealCap: 1300 });
  A.INK = INK;

  /**
   * The rule itself, with no Foundry in it: motion is off when the GM chose
   * Off, or when the device asks for reduced motion. Anything else (a setting
   * not registered yet included) is Full, the default.
   * @param {string} setting   "full" | "off"
   * @param {boolean} reduced  prefers-reduced-motion: reduce
   * @returns {boolean} true when nothing should move
   */
  A.calmFor = (setting, reduced) => setting === "off" || reduced === true;

  /** Should this client keep still? One check for both switches. */
  A.calm = () => {
    let setting = "full";
    try { setting = game.settings.get(A.ID, "motion"); } catch { /* not registered yet */ }
    let reduced = false;
    try { reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true; } catch { /* no DOM */ }
    return A.calmFor(setting, reduced);
  };

  /**
   * A guard that says yes the first time it is asked about a key, and never
   * again. An empty key is never new. Keeps the last `limit` keys, which is
   * plenty: a key is an audit's time or a run's id.
   * @param {number} [limit]
   * @returns {(key: string) => boolean}
   */
  A.onceGuard = (limit = 50) => {
    const seen = new Set();
    return (key) => {
      if (key === null || key === undefined || key === "") return false;
      if (seen.has(key)) return false;
      seen.add(key);
      if (seen.size > limit) seen.delete(seen.values().next().value);
      return true;
    };
  };

  /**
   * When each of `n` rows starts inking in, in ms: 0.25 s apart, none later
   * than 1.2 s, so the whole moment ends inside 1.8 s.
   * @param {number} n
   * @returns {number[]}
   */
  A.inkDelays = (n) => Array.from({ length: Math.max(0, Number(n) || 0) }, (_, i) => Math.min(i * INK.stagger, INK.staggerCap));

  /** The bands of the summary that ink in, top to bottom. The footer's buttons and the notices never move. */
  A.INK_ROWS = [".sm-meta", ".sm-hero", ".sm-flow", ".sm-body > .sm-run", ".sm-body > .sm-h", ".sm-body > .sm-group",
    ".sm-body > .sm-zero", ".sm-body > .sm-more"].map((s) => `.assayer-console > ${s}`).join(", ");
  A.STAMP = ".sm-run .as-stamp";

  const inked = A.onceGuard();
  const sealed = A.onceGuard();

  /** Count a run's stamp as already pressed, as for the run a revert brings back. */
  A.markSealed = (runId) => { sealed(runId); };

  const later = (fn, ms) => {
    const timer = setTimeout(fn, ms);
    timer?.unref?.();
  };

  /** Play one class on an element, its delay read by the CSS as --as-delay; taken off once it is over when `clear` is set. */
  const play = (el, cls, delay = 0, clear = 0) => {
    if (!el?.classList) return false;
    el.style?.setProperty?.("--as-delay", `${Math.round(delay)}ms`);
    el.classList.add(cls);
    // Off again once over, so no band keeps a filter (a blur(0) still makes a stacking context).
    if (clear) later(() => el.classList.remove(cls), delay + clear + 100);
    return true;
  };

  /**
   * After a render of the console. `ink` is the drawn audit's key (its time),
   * or null when no summary is drawn; `seal` is the drawn run's id when its
   * panel carries the stamp; `draining` is true while Revert runs. A key
   * counts as seen whether or not motion is on, so turning Motion back on
   * never replays an old audit.
   * @param {Element} root  the console's element
   * @param {{ink?: string|null, seal?: string|null, draining?: boolean}} keys
   * @returns {{inked: number, sealed: boolean, drained: boolean}} what was played
   */
  A.inkConsole = (root, { ink = null, seal = null, draining = false } = {}) => {
    const out = { inked: 0, sealed: false, drained: false };
    if (!root?.querySelectorAll || !root.querySelector) return out;
    const calm = A.calm();
    const rows = ink ? [...root.querySelectorAll(A.INK_ROWS)] : [];
    const stamp = root.querySelector(A.STAMP);

    if (draining) {
      // Shown drained at once when calm; drained over 0.4 s otherwise. Either way it stays drained until the next render.
      if (stamp) out.drained = play(stamp, calm ? "as-drained" : "as-drain");
      return out;
    }

    // Only a drawn summary uses up its key: the list of changes drawn first leaves the summary its entrance.
    const fresh = rows.length > 0 && inked(ink);
    const press = Boolean(stamp) && sealed(seal);
    if (calm) return out;

    let runDelay = null;
    if (fresh) {
      A.inkDelays(rows.length).forEach((delay, i) => {
        if (rows[i].classList?.contains?.("sm-run")) runDelay = delay;
        if (play(rows[i], "as-ink", delay, INK.ink)) out.inked += 1;
      });
    }
    if (press) {
      // The stamp lands once its panel has inked in, and the moment still ends inside 1.8 s.
      const delay = runDelay === null ? 0 : Math.min(runDelay + INK.sealAfter, INK.sealCap);
      out.sealed = play(stamp, "as-seal", delay, INK.seal);
    }
    return out;
  };
})();
