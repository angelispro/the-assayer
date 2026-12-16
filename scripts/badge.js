globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  /**
   * Mark each Actors-directory row whose world actor (`Actor.<id>`) the stored
   * audit found flagged or fixable with `data-assayer="<status>"`, and clear
   * the attribute from every other row. The stripe itself is CSS. Writes
   * nothing but that attribute.
   * @param {HTMLElement} html  the Actors directory, or any element holding its rows
   */
  A.paintBadges = (html) => {
    const actors = A.gmData.get("audit")?.actors ?? {};
    for (const el of html?.querySelectorAll?.("[data-entry-id]") ?? []) {
      const status = actors[`Actor.${el.dataset.entryId}`]?.status;
      if (status === A.STATUS.FLAGGED || status === A.STATUS.FIXABLE) el.dataset.assayer = status;
      else el.removeAttribute("data-assayer");
    }
  };

  const KEEP = { icon: "fa-solid fa-lock", label: "ASSAYER.KeepDc.Keep", note: "ASSAYER.KeepDc.Kept" };
  const CHECK = { icon: "fa-solid fa-lock-open", label: "ASSAYER.KeepDc.Check", note: "ASSAYER.KeepDc.Checked" };

  /**
   * The entry in an NPC sheet's menu that tells the module to leave the
   * NPC's spell save DC as it is (Keep this save DC), or to check it again.
   * A GM's only, on the sheet of a world NPC or of one in an unlocked
   * compendium, the two the audit DC-checks; never on a token's actor, whose
   * DC is its base actor's. The entry is labelled for what pressing it does.
   * Foundry's header menu, where dnd5e 5.2.5's NPC sheet shows it (checked
   * live), draws it once, so pressing relabels the button in place for the
   * next press, then writes; a menu that rebuilds its entries on every open
   * asks this again and is fresh anyway. A press after the flag changed elsewhere still does what its
   * label said, a second press before the first write lands is the next
   * press, and a write that fails puts the label back and says so.
   * @param {object} app  the window whose header is being drawn
   * @returns {{action: string, icon: string, label: string, onClick: Function}|null}
   */
  A.keepDcControl = (app) => {
    const Sheet = foundry.applications?.sheets?.ActorSheetV2;
    const actor = app?.document;
    if (!game.user.isGM || !Sheet || !(app instanceof Sheet)) return null;
    if (actor?.documentName !== "Actor" || actor.type !== "npc" || actor.isToken || actor.compendium?.locked) return null;
    let next = A.keepsDc(actor) ? CHECK : KEEP;
    return {
      action: "assayerKeepDc",
      icon: next.icon,
      label: next.label,
      onClick: async (event) => {
        const pressed = next;
        const button = event?.currentTarget;
        const label = button?.querySelector?.(".control-label");
        const icon = button?.querySelector?.(".control-icon");
        const show = (state) => {
          next = state;
          if (label) label.innerText = game.i18n.localize(state.label);
          if (icon) icon.className = `control-icon fa-fw ${state.icon}`;
        };
        show(pressed === KEEP ? CHECK : KEEP);
        try {
          if (pressed === KEEP) await actor.setFlag(A.ID, "keepDc", true);
          else await actor.unsetFlag(A.ID, "keepDc");
        } catch (err) {
          console.warn(`Assayer | changing Keep this save DC on ${actor.uuid} failed:`, err);
          show(pressed);
          ui.notifications.error(game.i18n.format("ASSAYER.KeepDc.Failed", { name: actor.name }));
          return;
        }
        ui.notifications.info(game.i18n.format(pressed.note, { name: actor.name }));
      }
    };
  };
})();
