globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  const bookKey = (slug) => `book.${slug}`;
  const books = () => Object.keys(A.PDF_TABLE?.books ?? {});

  // 0.12.5: the settings themselves are registered in boot.js, at init on every screen (A.registerSettings), so that
  // nothing reading one early finds it missing while the GM's scripts are still arriving.

  /**
   * The ids of the Item compendiums the GM trusts, as last saved. A setting
   * that cannot be read, or that holds anything but a list, reads as none.
   * @returns {string[]}
   */
  A.trustedPacks = () => {
    try {
      const ids = A.gmData.get("trustedPacks");
      return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
    } catch {
      return [];
    }
  };

  /**
   * The slugs of the books whose setting is on, in the table's book order.
   * A book whose setting cannot be read counts as on, as it is by default.
   * @returns {string[]}
   */
  A.enabledBooks = () => books().filter((slug) => {
    try {
      return game.settings.get(A.ID, bookKey(slug)) !== false;
    } catch {
      return true;
    }
  });

  /**
   * 0.11.0 (the kit's settings trim, after Bestiary 0.54.0): each Assayer setting in Foundry's list shows one short line
   * (ASSAYER.Short.<name>) and keeps its whole explanation behind a ? that opens under it. A setting with no short line is left.
   * The name is the one in the hint's key, so every book's switch shares ASSAYER.Short.book; Monster check's setting is here too.
   */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  A.helpHtml = (short, full) => `${esc(short)} <details class="as-help"><summary title="${esc(game.i18n.localize("ASSAYER.Short.Help"))}" aria-label="${esc(game.i18n.localize("ASSAYER.Short.Help"))}">?</summary><span class="as-help-full">${esc(full)}</span></details>`;
  A.shortenHints = (tab) => {
    // 0.11.1: the menu button (Trusted spell sources) too. Foundry 13 draws a menu's row round a
    // button[data-key="<module>.<key>"], and game.settings.menus is keyed the same way.
    const rows = [
      ...[...game.settings.settings].filter(([, cfg]) => cfg.config).map(([id, cfg]) => [`[name="${id}"]`, cfg, cfg.key]),
      ...[...(game.settings.menus ?? [])].map(([id, cfg]) => [`button[data-key="${id}"]`, cfg, id.slice(A.ID.length + 1)])
    ];
    for (const [selector, cfg, key] of rows) {
      if (cfg.namespace !== A.ID || typeof cfg.hint !== "string") continue;
      const name = cfg.hint.match(/^(?:ASSAYER|MCHECK)\.Settings\.(\w+)Hint$/)?.[1] ?? key;
      const shortKey = `ASSAYER.Short.${name}`;
      if (!game.i18n.has(shortKey)) continue;
      const hint = tab.querySelector(selector)?.closest(".form-group")?.querySelector(".hint");
      if (!hint || hint.dataset.asShort) continue;
      hint.dataset.asShort = "1";
      hint.innerHTML = A.helpHtml(game.i18n.localize(shortKey), game.i18n.localize(cfg.hint));
    }
  };
  /** Configure Settings: Assayer's own tab, for the GM and for players' own rows alike. */
  A.dressSettings = (app, html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0]; if (!root) return;
    A.shortenHints(root.querySelector(`section.tab[data-tab="${A.ID}"]`) ?? root.querySelector(`[data-tab="${A.ID}"]`) ?? root);
  };
})();
