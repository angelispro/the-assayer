globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  // Destructured inside the IIFE, never at the top of the file: a top-level
  // `const { ApplicationV2 }` collides with another module's identical
  // declaration in the shared classic-script scope (Spellwright, 2026-09-08).
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  /**
   * The "Trusted spell sources" page, opened from Configure Settings: every
   * Item compendium in the world with a tick box. A spell from a ticked one
   * is compliant as it is (see spellSources().trusted). The SRD spell packs
   * and the packs of the automation modules are trusted by construction: they
   * are shown ticked and cannot be unticked, and are not stored. Saving
   * stores the ticked ids in the `trustedPacks` world setting.
   */
  class AssayerTrustedPacks extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-assayer-trusted-packs",
      tag: "form",
      classes: ["assayer"],
      window: { title: "ASSAYER.Trusted.Title", icon: "fa-solid fa-book-open", resizable: true },
      position: { width: 520, height: 600 },
      form: { handler: AssayerTrustedPacks.#onSubmit, closeOnSubmit: true }
    };

    static PARTS = { form: { template: "modules/the-assayer/templates/trusted.hbs" } };

    async _prepareContext() {
      const chosen = new Set(A.trustedPacks());
      const packs = [...game.packs]
        .filter((pack) => pack.documentName === "Item")
        .map((pack) => {
          const fixed = A.builtInPack(pack);
          return { id: pack.collection, label: pack.metadata.label, package: pack.metadata.packageName, fixed, ticked: fixed || chosen.has(pack.collection) };
        })
        .sort((a, b) => a.label.localeCompare(b.label));
      return { packs };
    }

    /** Store the ticked boxes the page lets the GM choose; the fixed ones are disabled, so they are not read. */
    static async #onSubmit(event, form) {
      const ticked = [...form.querySelectorAll('input[name="pack"]')]
        .filter((box) => box.checked && !box.disabled)
        .map((box) => box.value);
      await A.gmData.set("trustedPacks", ticked);
    }
  }
  A.TrustedPacks = AssayerTrustedPacks;
})();
