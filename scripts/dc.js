globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  const ABILITY_KEYS = {
    strength: "str", dexterity: "dex", constitution: "con",
    intelligence: "int", wisdom: "wis", charisma: "cha"
  };
  const NAMES = Object.keys(ABILITY_KEYS).join("|");

  // Global patterns are only ever read through matchAll, which works on a
  // copy, so the lastIndex of these never moves.
  const SAVE_DC = /spell\s+save\s+DC\s*:?\s*(\d+)/gi;
  const ABILITY_AS = new RegExp(`(${NAMES})\\s+as\\s+(?:the|her|his|its|their)\\s+spellcasting\\s+ability`, "gi");
  const ABILITY_IS = new RegExp(`spellcasting\\s+ability\\s+is\\s+(${NAMES})`, "gi");
  // "+5 to hit with spell attacks" and the inline-roll form "[[/r 1d20+5]]{+5} to hit with spell attacks" (only the
  // braced number sits next to the words). The sign is a hyphen or a true minus.
  const SPELL_ATTACK = /([+\-\u2212]\d+)\s*\}?\s*to\s+hit\s+with\s+spell\s+attacks?/gi;
  // "is a 9th-level spellcaster", with up to four describing words between ("is a 15th-level Azorius spellcaster").
  // An article, a relative pronoun or the word "spell" ends the reading: "a 3rd-level spell that a spellcaster casts"
  // is a spell's level. Only a comma may sit between the words, so a sentence or clause end ends it too.
  const CASTER_LEVEL = /\bis\s+an?\s+(\d+)(?:st|nd|rd|th)[-\s]level,?\s+(?:(?!(?:spell|that|which|who|an?|the)\b)[\w'\u2019-]+,?\s+){0,4}?spell\s?caster\b/gi;

  /** How far past a DC an ability phrase may start and still be that DC's. */
  const REACH = 80;

  const PLAIN_INTEGER = /^[+-]?\d+$/;

  const reason = (code) => ({ code });

  /** Statblock markup as the plain text a person reads. */
  const plainText = (html) => String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");

  /** Every ability phrase in plain text, with where it starts, in text order. */
  const phrasesIn = (text) => [ABILITY_AS, ABILITY_IS]
    .flatMap((re) => [...text.matchAll(re)].map((m) => ({
      start: m.index, ability: ABILITY_KEYS[m[1].toLowerCase()]
    })))
    .sort((a, b) => a.start - b.start);

  /**
   * The ability key of every "Wisdom as her spellcasting ability" and
   * "spellcasting ability is Wisdom" phrase in statblock text, in text order.
   * @param {string} html
   * @returns {string[]}  ability keys ("int", "wis", ...)
   */
  A.abilityPhrases = (html) => phrasesIn(plainText(html)).map((p) => p.ability);

  /**
   * Read every "spell save DC N" out of statblock text. A DC's ability is the
   * last ability phrase ("Wisdom as her spellcasting ability", "spellcasting
   * ability is Wisdom") that starts after the previous DC and before this
   * one. Only if there is none is it the first phrase that starts within 80
   * characters after this DC and before the next one, and not one that
   * another DC already took as its own. A DC with no phrase has no ability.
   * DCs that are not spell save DCs ("a DC 15 Dexterity saving throw") are
   * not read. A DC's attack is the signed number of the first "+5 to hit with
   * spell attacks" that starts after the DC and before the next one, else null.
   * @param {string} html
   * @returns {{dc: number, ability: string|null, attack: number|null}[]}
   */
  A.parseSpellcasting = (html) => {
    const text = plainText(html);
    const dcs = [...text.matchAll(SAVE_DC)].map((m) => ({
      dc: Number(m[1]), start: m.index, end: m.index + m[0].length
    }));
    const attacks = [...text.matchAll(SPELL_ATTACK)].map((m) => ({
      start: m.index, value: parseInt(m[1].replace("\u2212", "-"), 10) || 0
    }));
    const phrases = phrasesIn(text);
    const before = dcs.map((d, i) => {
      const from = i > 0 ? dcs[i - 1].end : 0;
      return phrases.filter((p) => p.start >= from && p.start < d.start).at(-1);
    });
    const claimed = new Set(before);
    return dcs.map((d, i) => {
      const until = Math.min(d.end + REACH, dcs[i + 1]?.start ?? Infinity);
      const after = phrases.find((p) => !claimed.has(p) && p.start >= d.end && p.start < until);
      const attack = attacks.find((a) => a.start >= d.end && a.start < (dcs[i + 1]?.start ?? Infinity));
      return { dc: d.dc, ability: (before[i] ?? after)?.ability ?? null, attack: attack?.value ?? null };
    });
  };

  /** Every "is a 9th-level ... spellcaster" number in statblock text, in text order. */
  const levelsIn = (html) => [...plainText(html).matchAll(CASTER_LEVEL)].map((m) => Number(m[1]));

  /** The one number in a list, or null when the list is empty or holds two different ones. */
  const only = (numbers) => {
    const distinct = [...new Set(numbers)];
    return distinct.length === 1 ? distinct[0] : null;
  };

  /**
   * The caster level a statblock prints: "is a 9th-level spellcaster", with
   * up to four words before "spellcaster" ("is a 15th-level Azorius
   * spellcaster"), none of them "spell", an article or a relative pronoun.
   * Null when it prints none, or prints two different numbers.
   * @param {string} html
   * @returns {number|null}
   */
  A.parseCasterLevel = (html) => only(levelsIn(html));

  /**
   * One block per {dc, ability}. Its attack is the one a copy prints; two
   * copies that print different attacks leave it unknown (null).
   */
  const dedupe = (blocks) => {
    const seen = new Map();
    for (const b of blocks) {
      const key = `${b.dc}|${b.ability}`;
      const kept = seen.get(key);
      if (!kept) seen.set(key, { ...b });
      else if (kept.attack === null) kept.attack = b.attack;
      else if (b.attack !== null && b.attack !== kept.attack) kept.conflict = true;
    }
    return [...seen.values()].map(({ conflict, ...b }) => (conflict ? { ...b, attack: null } : b));
  };

  const isSpellcastingItem = (item) => /spellcasting/i.test(String(item?.name ?? ""));

  /**
   * The spell save DCs printed in an actor's own text, from the first place
   * that has any: its items named for spellcasting, then its other items,
   * then its biography. Identical {dc, ability} pairs count once.
   * @param {object[]} items  the actor's feature item data (auditActor passes only items of type `feat`)
   * @param {string} biographyHtml
   * @returns {{dc: number, ability: string|null, attack: number|null}[]}
   */
  A.textBlocks = (items, biographyHtml) => {
    const list = Array.isArray(items) ? items : [];
    const fromItems = (some) => dedupe(some.flatMap((i) => A.parseSpellcasting(i?.system?.description?.value)));
    const tiers = [
      () => fromItems(list.filter(isSpellcastingItem)),
      () => fromItems(list.filter((i) => !isSpellcastingItem(i))),
      () => dedupe(A.parseSpellcasting(biographyHtml))
    ];
    for (const tier of tiers) {
      const blocks = tier();
      if (blocks.length) return blocks;
    }
    return [];
  };

  /**
   * The caster level an actor's features print, from the first place that
   * prints one: its items named for spellcasting, then its other items. Two
   * different levels in that place leave it unknown (null). The biography is
   * never read for it: it holds variant statblocks ("a drider caster could
   * have...") whose level is not the actor's own.
   * @param {object[]} items  the actor's feature item data (auditActor passes only items of type `feat`)
   * @returns {number|null}
   */
  A.textCasterLevel = (items) => {
    const list = Array.isArray(items) ? items : [];
    const fromItems = (some) => some.flatMap((i) => levelsIn(i?.system?.description?.value));
    for (const tier of [() => fromItems(list.filter(isSpellcastingItem)), () => fromItems(list.filter((i) => !isSpellcastingItem(i)))]) {
      const levels = tier();
      if (levels.length) return only(levels);
    }
    return null;
  };

  const asBlocks = (rows) => (Array.isArray(rows) ? rows : [])
    .filter((r) => r !== null && typeof r === "object")
    .map((r) => ({ dc: r.dc, ability: r.ability ?? null, attack: r.attack ?? null }));

  const dcSet = (blocks) => [...new Set(blocks.map((b) => b.dc))].sort((a, b) => a - b).join(",");

  /**
   * Choose which printed DCs to trust. A PDF that matched cleanly wins over
   * the actor's own text; one that matched several books is not trusted at
   * all, and the text stands in with the doubt recorded. So does one whose
   * only rows for the name were printed for another challenge rating. A book
   * row prints no attack bonus, so its attack is the one the actor's text
   * prints beside the same DC, when exactly one text block prints that DC.
   * @param {{pdf: {rows: {dc: number, ability: string|null, book: string}[],
   *   ambiguous: boolean, crDiffers?: boolean}|null,
   *   text: {dc: number, ability: string|null, attack?: number|null}[]}} sources
   * @returns {{blocks: {dc: number, ability: string|null, attack: number|null}[],
   *   origin: "pdf"|"text"|null, reasons: {code: string}[]}}
   */
  A.resolveSource = ({ pdf, text }) => {
    const fromText = asBlocks(text);
    const fromPdf = asBlocks(pdf?.rows);
    const reasons = [];
    const textOnly = () => ({ blocks: fromText, origin: fromText.length ? "text" : null, reasons });
    if (pdf?.ambiguous) {
      reasons.push(reason("dc-pdf-ambiguous"));
      return textOnly();
    }
    if (pdf?.crDiffers) {
      reasons.push(reason("dc-pdf-cr-differs"));
      return textOnly();
    }
    if (!fromPdf.length) return textOnly();
    if (fromText.length && dcSet(fromText) !== dcSet(fromPdf)) reasons.push(reason("dc-pdf-overrides-text"));
    const printed = (dc) => {
      const same = fromText.filter((b) => b.dc === dc);
      return same.length === 1 ? same[0].attack : null;
    };
    return { blocks: fromPdf.map((b) => ({ ...b, attack: printed(b.dc) })), origin: "pdf", reasons };
  };

  /**
   * The correction that makes the actor's spell save DC equal the printed
   * one. The DC the sheet computes is 8 + the ability's modifier + the
   * proficiency bonus + the stored bonus, so the ability is put right first
   * and the bonus is whatever is then still missing. Pure: reads its
   * arguments, changes nothing, and never returns NaN.
   *
   * Every DC, modifier and the proficiency bonus must be a whole number, or
   * the plan cannot be trusted. Anything that cannot be settled returns a
   * flag reason with `setAbility` and `setBonus` both null. `setBonus: null`
   * means "write nothing" and `""` means "clear the field".
   * @param {{blocks: {dc: number, ability: string|null}[], spellcasting: string,
   *   mods: Object<string, number>, prof: number, bonus: string}} input
   *   `mods` maps ability key to modifier; `bonus` is the raw system.bonuses.spell.dc
   * @returns {{target: number|null, setAbility: string|null,
   *   setBonus: string|null, reasons: {code: string}[]}}
   */
  A.planDC = ({ blocks, spellcasting, mods, prof, bonus }) => {
    const flag = (code, target) => ({ target, setAbility: null, setBonus: null, reasons: [reason(code)] });
    const list = Array.isArray(blocks) ? blocks : [];
    if (!list.length || !Number.isInteger(prof) || !list.every((b) => Number.isInteger(b?.dc))) {
      return flag("dc-unverifiable", null);
    }
    const target = list[0].dc;

    const stored = String(bonus ?? "").trim();
    if (stored !== "" && !PLAIN_INTEGER.test(stored)) return flag("dc-bonus-formula", target);

    const abilities = list.map((b) => b.ability || spellcasting || "");
    if (!abilities.every((a) => Number.isInteger(mods?.[a]))) return flag("dc-unverifiable", null);

    const needs = list.map((b, i) => b.dc - (8 + mods[abilities[i]] + prof));
    if (needs.some((n) => n !== needs[0])) return flag("dc-multiple-blocks", target);

    const current = stored === "" ? 0 : Number(stored);
    return {
      target,
      setAbility: abilities.includes(spellcasting) ? null : abilities[0],
      setBonus: needs[0] === current ? null : needs[0] === 0 ? "" : String(needs[0]),
      reasons: []
    };
  };

  /** A stored bonus field as a number: blank reads 0, a plain whole number is itself, anything else (a formula) is null. */
  const storedBonus = (v) => {
    const text = String(v ?? "").trim();
    return text === "" ? 0 : PLAIN_INTEGER.test(text) ? Number(text) : null;
  };

  /**
   * The spell save DC the sheet computes from what is STORED: 8 + the stored
   * casting ability's modifier + the proficiency bonus + the stored DC
   * bonus. Null when any of them cannot give a number: no ability stored (or
   * one with no modifier), a proficiency that is not a whole number, or a
   * bonus that is a formula. Pure. For showing what a correction changes from.
   * @param {{spellcasting: string, mods: Object<string, number>, prof: number, bonus: string}} input
   *   `spellcasting` and `bonus` are the stored `system.attributes.spellcasting` and `system.bonuses.spell.dc`
   * @returns {number|null}
   */
  A.currentDC = ({ spellcasting, mods, prof, bonus }) => {
    const extra = storedBonus(bonus);
    const mod = mods?.[spellcasting];
    return extra === null || !Number.isInteger(mod) || !Number.isInteger(prof) ? null : 8 + mod + prof + extra;
  };

  /**
   * The spell attack the sheet computes from what is STORED: the stored
   * casting ability's modifier + the proficiency bonus + the one bonus the
   * melee and ranged fields both hold (blank reads 0). Null when the two
   * fields differ or hold a formula, or the ability or proficiency gives no
   * number. Pure. For showing what a correction changes from.
   * @param {{spellcasting: string, mods: Object<string, number>, prof: number, msak: string, rsak: string}} input
   * @returns {number|null}
   */
  A.currentAttack = ({ spellcasting, mods, prof, msak, rsak }) => {
    const melee = storedBonus(msak);
    const mod = mods?.[spellcasting];
    return melee === null || melee !== storedBonus(rsak) || !Number.isInteger(mod) || !Number.isInteger(prof) ? null : mod + prof + melee;
  };

  /** An attack bonus as a signed number for a reason's detail: "+6", "-1". */
  const signed = (n) => (n < 0 ? String(n) : `+${n}`);

  /**
   * The correction that makes the actor's spell attack equal the printed one.
   * The attack the sheet rolls is the casting ability's modifier plus the
   * proficiency bonus plus the stored bonus, which dnd5e keeps in two fields
   * (melee and ranged spell attacks) that this plan always sets to one number.
   * So the bonus is whatever is still missing once the ability is settled.
   * Pure: reads its arguments, changes nothing, and never returns NaN.
   *
   * Nothing is planned when the block prints no attack, when the ability's
   * modifier or the proficiency bonus is not a whole number, when the two
   * stored fields disagree or hold a formula (`attack-bonus-formula`, named
   * by the printed attack), or when an Active Effect changes either field
   * (`dc-effect-override`). `setBonus: null` means "write nothing" and `""`
   * means "clear both fields".
   * @param {{block: {attack: number|null}|null, ability: string,
   *   mods: Object<string, number>, prof: number, msak: string, rsak: string,
   *   effectiveMsak?: string, effectiveRsak?: string}} input
   *   `ability` is the casting ability the DC plan settled on (the one it sets,
   *   else the stored one); `msak` and `rsak` are the raw stored
   *   `system.bonuses.*.attack`; the effective ones the prepared values (absent: the same as stored)
   * @returns {{target: number|null, setBonus: string|null, reasons: {code: string, detail?: string}[]}}
   */
  A.planAttack = ({ block, ability, mods, prof, msak, rsak, effectiveMsak, effectiveRsak }) => {
    const target = Number.isInteger(block?.attack) ? block.attack : null;
    if (target === null) return { target: null, setBonus: null, reasons: [] };
    const flag = (code, detail) => ({ target, setBonus: null, reasons: [detail === undefined ? reason(code) : { code, detail }] });
    const differs = (prepared, stored) => prepared !== undefined && String(prepared ?? "").trim() !== String(stored ?? "").trim();

    if (differs(effectiveMsak, msak) || differs(effectiveRsak, rsak)) return flag("dc-effect-override");
    const stored = [msak, rsak].map((v) => String(v ?? "").trim());
    if (!stored.every((v) => v === "" || PLAIN_INTEGER.test(v))) return flag("attack-bonus-formula", signed(target));
    const [melee, ranged] = stored.map((v) => (v === "" ? 0 : Number(v)));
    if (melee !== ranged) return flag("attack-bonus-formula", signed(target));

    if (!Number.isInteger(prof) || !Number.isInteger(mods?.[ability])) return { target, setBonus: null, reasons: [] };
    const need = target - (mods[ability] + prof);
    return { target, setBonus: need === melee ? null : need === 0 ? "" : String(need), reasons: [] };
  };

  /**
   * The caster level to set: the printed one, when it differs from the
   * stored one. Both must be whole numbers; with either unknown nothing is
   * planned.
   * @param {{printed: number|null, stored: number|null}} input
   * @returns {{was: number, to: number}|null}
   */
  A.planLevel = ({ printed, stored }) => (Number.isInteger(printed) && Number.isInteger(stored) && printed !== stored
    ? { was: stored, to: printed } : null);

  /**
   * Whether a spell carries a flat save DC that disagrees with the printed
   * one: a save activity whose DC is a plain number rather than the
   * caster's, and not the target. A formula that is not a plain number is
   * never a conflict. Takes item data, whose `system.activities` is a plain
   * object, or a live item's Collection, which is a Map and is read through
   * its own values().
   * @param {object} spell  item data (an item or its toObject())
   * @param {number} target  the printed DC
   * @returns {boolean}
   */
  A.hasFlatDCConflict = (spell, target) => {
    if (!Number.isFinite(target)) return false;
    const acts = spell?.system?.activities;
    const list = acts instanceof Map ? [...acts.values()] : Object.values(acts ?? {});
    return list.some((act) => {
      if (act?.type !== "save") return false;
      const dc = act.save?.dc;
      if (A.dcCalculation(dc?.calculation) !== "") return false;
      const formula = String(dc?.formula ?? "").trim();
      return PLAIN_INTEGER.test(formula) && Number(formula) !== target;
    });
  };
})();
