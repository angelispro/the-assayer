globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  const trimmed = (v) => String(v ?? "").trim();

  /**
   * One actor's whole audit row, from data already gathered: each spell's
   * verdict, the DC plan, the reasons, the repair count and the status. The
   * one place a row is assembled, so the scan and the real-world fixture
   * tests judge an actor the same way. Pure: reads its input, changes
   * nothing, and calls the other units through `Assayer` when it runs.
   *
   * `bonus` and `spellcasting` are the STORED `system.bonuses.spell.dc` and
   * `system.attributes.spellcasting`; `effectiveBonus` and
   * `effectiveSpellcasting` the PREPARED ones (absent: the same as stored).
   * When either pair differs an Active Effect is changing a DC input, so no
   * stored write could make the prepared DC right: no DC write is planned at
   * all, and the actor carries `dc-effect-override` for a person.
   *
   * `checkDC: false` (a token, or an NPC whose GM keeps its DC) skips the DC
   * check entirely: no source is read, nothing is planned, and no DC reason
   * is given. A token inherits its ability scores and DC bonus from its base
   * actor, so its DC is the base actor's to check and correct.
   *
   * The spell attack is checked with the DC, against the ability the DC plan
   * settled on (the one it sets, else the stored one) and the attack printed
   * in a block of that ability (blocks of it that print different attacks plan
   * nothing), and only when the DC plan itself settled: any DC reason means
   * the ability is not known to be right, so no attack is planned. `msak` and
   * `rsak` are the STORED `system.bonuses.msak.attack` and `rsak.attack`;
   * `effectiveMsak` and `effectiveRsak` the PREPARED ones (absent: the same as
   * stored). Without `msak` and `rsak` the attack is not checked.
   *
   * The caster level is read from the features' text (never the biography)
   * and planned with the list: `storedLevel` is the stored
   * `system.attributes.spell.level` (without a whole number the level is not
   * checked), `slotOverride` the stored slot override per spell level (a
   * whole number, else null). Only `checkList: false` (a token) skips it, so
   * an NPC whose DC is kept still gets its level. `casterClass: true` (an NPC
   * with a spellcasting class or subclass item) plans no level either: dnd5e
   * prepares its slots from the class's levels ahead of the stored level, so
   * a level written would move no maximum. Its slot counts are then compared
   * with the sheet's own maxima, as with no level to set: nothing is cleared
   * and no level is emptied.
   *
   * `dc.was` and `attack.was` are the numbers the sheet computes now, from the
   * STORED ability and bonuses (null when they give none, or when the DC is not
   * checked; the attack's only when one is printed to judge), so a correction
   * can be shown as from, to. They plan and write nothing.
   *
   * The printed DC is read from the text of the actor's features (items of
   * type `feat`) and its biography; the text of any other item (a weapon, a
   * wand, a container) is never read for it.
   *
   * The spell list the features print is judged too, when `find` is a
   * function and `checkList` is not false: `list` is what `planList` says to
   * add, correct and flag, each add and limit one repair and the slot counts
   * (with the caster level) together one, and its reasons come after every
   * other reason. The NPC's edition for it is `npcEdition` of the NPC's own
   * spells and `actorRules`. Without `find` (or with `checkList: false`, a
   * token) `list` is three empty arrays.
   * @param {{spells: {uuid: string, data: object, lookups: object}[],
   *   items: object[], biography: string, spellcasting: string,
   *   mods: Object<string, number>, prof: number, bonus: string,
   *   effectiveBonus?: string, effectiveSpellcasting?: string, worldEdition: "2014"|"2024",
   *   pdf: null|{rows: object[], ambiguous: boolean}, checkDC?: boolean,
   *   find?: Function, nearest?: Function, linked?: object, slotMax?: Object<number, number>,
   *   actorRules?: string, checkList?: boolean, msak?: string, rsak?: string,
   *   effectiveMsak?: string, effectiveRsak?: string, storedLevel?: number|null,
   *   slotOverride?: Object<number, number|null>, casterClass?: boolean}} input
   *   `lookups` is exactly what `classifySpell` takes; `items` are the
   *   actor's non-spell item data; `checkDC` and `checkList` default to true;
   *   `find`, `nearest`, `linked` and `slotMax` are what `planList` takes
   * @returns {{status: string, repairs: number, reasons: {code: string, detail?: string}[],
   *   spells: {uuid: string, name: string, verdict: string, action: string}[],
   *   dc: {target: number|null, setAbility: string|null, setBonus: string|null, was: number|null},
   *   attack: {target: number|null, setBonus: string|null, was: number|null},
   *   level: {was: number, to: number}|null,
   *   list: {adds: object[], uses: object[], slots: object[]}}}
   */
  A.auditActor = (input) => {
    const { spells, items, biography, spellcasting, mods, prof, bonus, effectiveBonus, effectiveSpellcasting,
      worldEdition, pdf, checkDC = true, find, nearest, linked, slotMax, actorRules, checkList = true,
      msak, rsak, effectiveMsak, effectiveRsak, storedLevel, slotOverride, casterClass = false } = input;
    const { VERDICT, ACTION } = A;
    const differs = (prepared, stored) => prepared !== undefined && trimmed(prepared) !== trimmed(stored);

    const judged = (Array.isArray(spells) ? spells : []).map(({ uuid, data, lookups }) => {
      const { verdict, action, reason } = A.classifySpell(data, lookups);
      return { uuid, data, name: data?.name, verdict, action, reason };
    });

    const features = (Array.isArray(items) ? items : []).filter((i) => i?.type === "feat");

    let source = { blocks: [], reasons: [] };
    let plan = { target: null, setAbility: null, setBonus: null, reasons: [] };
    if (checkDC) {
      source = A.resolveSource({ pdf, text: A.textBlocks(features, biography) });
      plan = differs(effectiveBonus, bonus) || differs(effectiveSpellcasting, spellcasting)
        ? { target: source.blocks[0]?.dc ?? null, setAbility: null, setBonus: null, reasons: [{ code: "dc-effect-override" }] }
        : A.planDC({ blocks: source.blocks, spellcasting, mods, prof, bonus });
    }

    // The attack is judged against the ability the DC plan settled on, and only once the DC plan has settled.
    // Its block is one of that ability's: a later block's attack is not measured against an earlier block's ability.
    let attack = { target: null, setBonus: null, reasons: [] };
    if (checkDC && plan.reasons.length === 0 && msak !== undefined && rsak !== undefined) {
      const ability = plan.setAbility ?? spellcasting;
      const printed = source.blocks.filter((b) => (b.ability || spellcasting) === ability && Number.isInteger(b.attack));
      // Blocks of one ability that print different attacks cannot both be right: nothing is planned.
      const block = new Set(printed.map((b) => b.attack)).size === 1 ? printed[0] : null;
      attack = A.planAttack({ block, ability, mods, prof, msak, rsak, effectiveMsak, effectiveRsak });
    }

    // A spellcasting class drives the slots ahead of the stored level, so no level is planned for it.
    const level = checkList && !casterClass && Number.isInteger(storedLevel)
      ? A.planLevel({ printed: A.textCasterLevel(features), stored: storedLevel })
      : null;

    let list = { adds: [], uses: [], slots: [], reasons: [] };
    if (checkList && typeof find === "function") {
      list = A.planList({
        list: A.readSpellList(features),
        spells: judged.map(({ uuid, data }) => ({ uuid, data })),
        find,
        nearest,
        linked: linked ?? {},
        edition: A.npcEdition(judged.map((s) => s.data), actorRules),
        spellcasting,
        slotMax: slotMax ?? {},
        derivedMax: level ? A.slotsAt(level.to) : null,
        slotOverride: slotOverride ?? {}
      });
    }

    const reasons = [
      // A flagged spell's reason is its verdict, unless the classifier flagged a repair it named a reason for.
      ...judged.filter((s) => s.action === ACTION.FLAG).map((s) => ({ code: s.reason ?? s.verdict, detail: s.name })),
      ...judged.filter((s) => A.editionOf(s.data) !== worldEdition).map((s) => ({ code: "edition-mismatch", detail: s.name })),
      ...source.reasons,
      ...plan.reasons,
      ...attack.reasons,
      ...judged
        .filter((s) => s.verdict === VERDICT.NO_SOURCE && plan.target !== null && A.hasFlatDCConflict(s.data, plan.target))
        .map((s) => ({ code: "dc-flat-unknown", detail: s.name })),
      ...list.reasons
    ];

    // One repair for the casting numbers (DC and attack share an update), one for the slots (the level shares theirs).
    const castingWrite = plan.setAbility !== null || plan.setBonus !== null || attack.setBonus !== null;
    const slotsWrite = list.slots.length > 0 || level !== null;
    const repairs = judged.filter((s) => s.action === ACTION.CPR || s.action === ACTION.SRD).length + (castingWrite ? 1 : 0)
      + list.adds.length + list.uses.length + (slotsWrite ? 1 : 0);

    return {
      status: A.actorStatus(reasons, repairs),
      repairs,
      reasons,
      spells: judged.map(({ uuid, name, verdict, action }) => ({ uuid, name, verdict, action })),
      dc: { target: plan.target, setAbility: plan.setAbility, setBonus: plan.setBonus,
        was: checkDC ? A.currentDC({ spellcasting, mods, prof, bonus }) : null },
      attack: { target: attack.target, setBonus: attack.setBonus,
        was: attack.target !== null ? A.currentAttack({ spellcasting, mods, prof, msak, rsak }) : null },
      level,
      list: { adds: list.adds, uses: list.uses, slots: list.slots }
    };
  };
})();
