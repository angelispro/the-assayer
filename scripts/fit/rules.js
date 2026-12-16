globalThis.AssayerFit ??= {};

(() => {
  const F = globalThis.AssayerFit;
  const { SURE, LIKELY, MANUAL } = F.TIER;

  /**
   * What the rules read: a monster feature boiled down to its name, its
   * description as a plain sentence, its activities and its effects.
   * @param {object} item  item data (a document's toObject(), or a store record
   *   with its effects attached)
   */
  F.feature = (item) => {
    const activities = Object.entries(item.system?.activities ?? {})
      .filter(([, a]) => a && typeof a === "object")
      .map(([id, a]) => ({ id: a._id ?? id, type: a.type ?? "", activation: a.activation?.type ?? "", heal: healAmount(a), melee: a.type === "attack" && a.attack?.type?.value !== "ranged" }));
    const effects = (item.effects ?? []).map((e) => ({
      name: e.name ?? "",
      statuses: [...(e.statuses ?? [])],
      keys: (e.system?.changes ?? e.changes ?? []).map((c) => String(c.key ?? "")),
      transfer: e.transfer === true
    }));
    return {
      id: item._id,
      name: String(item.name ?? ""),
      type: item.type,
      text: F.plain(item.system?.description?.value),
      activities,
      effects,
      ids: (...types) => activities.filter((a) => types.includes(a.type)).map((a) => a.id)
    };
  };

  /** What a heal activity heals, as the formula it would roll; "" when it has none. */
  const healAmount = (activity) => {
    if (activity?.type !== "heal") return "";
    const healing = activity.healing ?? {};
    if (healing.custom?.enabled && String(healing.custom.formula ?? "").trim()) return String(healing.custom.formula).trim();
    const dice = healing.number && healing.denomination ? `${healing.number}d${healing.denomination}` : "";
    const bonus = String(healing.bonus ?? "").trim();
    return [dice, bonus].filter(Boolean).join(" + ");
  };

  /** The sentence of `text` that holds position `index`. Abbreviations ("ft.") cut it short, which only narrows it. */
  const sentenceAt = (text, index) => {
    const start = Math.max(text.lastIndexOf(". ", index - 1) + 2, 0);
    const stop = text.indexOf(". ", index);
    return text.slice(start < 2 ? 0 : start, stop === -1 ? text.length : stop + 1);
  };

  const hasStatus = (f, status) => f.effects.some((e) => e.statuses.includes(status));
  const hasKey = (f, pattern) => f.effects.some((e) => e.keys.some((k) => pattern.test(k)));

  /** The `activities` option: empty (every activity) when the ids are all the item has, else those ids. */
  const scope = (f, ids) => (ids.length === f.activities.length ? [] : ids);

  /** CPR stores a size limit as the size's number in a string; "-1" is no limit. */
  const sizeLimit = (text) => { const n = F.sizeLimitIn(text); return n === null ? {} : { sizeLimit: String(n) }; };
  /** Auto Push and friends store the dnd5e size key instead. */
  const maxSize = (text) => { const n = F.sizeLimitIn(text); return n === null ? {} : { maxSize: F.SIZE_KEYS[n] }; };

  const found = (key, tier, config = {}, extra = {}) => ({ key, tier, config, notes: [], ...extra });
  const manual = (key, note) => ({ key, tier: MANUAL, config: {}, notes: [note] });
  const handled = (key, note) => ({ key, handled: note });

  /** The activity a rule asks the planner to add when the item has none to hang the feature on. */
  const healActivity = (formula) => ({
    type: "heal", activation: { type: "special", override: false },
    healing: { types: ["healing"], custom: { enabled: true, formula: String(formula) } },
    target: { affects: { type: "self" }, override: false, prompt: false }, range: { units: "self", override: false }
  });
  const reactionActivity = () => ({
    type: "utility", activation: { type: "reaction", override: false },
    target: { affects: { type: "self" }, override: false, prompt: false }, range: { units: "self", override: false }
  });

  /**
   * The rules. Each reads a feature and answers nothing, one finding, or a
   * list. A finding names the CPR generic feature (`key`), how sure it is,
   * and the options the text settles; every other option takes CPR's
   * default. `handled` instead means the item already does the job itself.
   */
  F.RULES = [
    function packTactics(f) {
      const byText = /advantage on (?:an )?attack rolls? against a creature if at least one of/i.test(f.text);
      if (!byText && !(f.text === "" && /^pack tactics\b/i.test(f.name))) return null;
      if (hasKey(f, /^flags\.midi-qol\.advantage/)) return handled("packTactics", "own-effect");
      return found("packTactics", SURE);
    },

    function sunlightSensitivity(f) {
      const byText = /while in sunlight\b.{0,140}?disadvantage on .{0,60}?attack rolls/i.test(f.text);
      if (!byText && !(f.text === "" && /^sunlight sensitivity\b/i.test(f.name))) return null;
      const burns = /takes \d+ [^.]{0,40}damage/i.test(f.text);
      const finding = found("sunlightSensitivity", burns ? LIKELY : SURE, { auto: false });
      if (burns) finding.notes.push("also-damage");
      return finding;
    },

    function keenSenses(f) {
      const match = /advantage on Wisdom \(Perception\) checks that rely on ([^.]+)/i.exec(f.text);
      if (!match) return null;
      const senses = { hearing: /hearing/i.test(match[1]), sight: /sight/i.test(match[1]), smell: /smell/i.test(match[1]) };
      if (!senses.hearing && !senses.sight && !senses.smell) return null;
      return found("keenSenses", SURE, senses);
    },

    function undeadFortitude(f) {
      const byText = /to 0 hit points.{0,140}?Constitution saving throw with a DC of 5 ?\+ ?the damage taken/i.test(f.text);
      if (!byText) {
        if (f.text === "" && /^undead fortitude\b/i.test(f.name)) return found("undeadFortitude", SURE);
        return null;
      }
      const clause = /(?:unless the damage is|the damage (?:is not|isn't)) ([^,.]+)/i.exec(f.text)?.[1] ?? "";
      return found("undeadFortitude", SURE, { bypassDamageTypes: F.damageTypesIn(clause), bypassCritical: /critical hit/i.test(clause) });
    },

    function bloodFrenzy(f) {
      const byText = /advantage on melee attack rolls against any creature that (?:doesn't|does not) have all (?:of )?its hit points/i.test(f.text);
      if (!byText && !(f.text === "" && /^blood frenzy\b/i.test(f.name))) return null;
      // CPR reads this feature's options off the item that attacks, not off the trait, so it is
      // set on each melee attack instead (the planner moves it there): on the trait it does nothing.
      return found("bloodFrenzy", SURE, { activities: [] }, { spread: "melee" });
    },

    function bloodiedFrenzy(f) {
      if (!/^bloodied frenzy\b/i.test(f.name) || !/advantage on attack rolls/i.test(f.text) || !/bloodied/i.test(f.text)) return null;
      return found("bloodiedFrenzy", SURE);
    },

    function spellTurning(f) {
      if (!/advantage on saving throws against any spell that targets only/i.test(f.text)) return null;
      const level = /\b(\d)(?:st|nd|rd|th)[- ]level or lower/i.exec(f.text)?.[1];
      const config = { advantage: true, targetCaster: /targets the caster|instead targets?/i.test(f.text) };
      if (level) config.spellLevel = Number(level);
      return found("spellTurning", SURE, config);
    },

    function martialAdvantage(f) {
      const match = /extra \d+ \(([^)]+)\) damage to a creature (?:it|he|she|they) hits? with a weapon attack if that creature is within 5 (?:feet|ft\.?) of an ally/i.exec(f.text);
      const formula = match && F.bracketDice(`(${match[1]})`);
      return formula ? found("martialAdvantage", SURE, { formula }) : null;
    },

    function surpriseAttack(f) {
      const match = /surprises a creature and hits it with an attack during the first round of combat, the target takes an extra \d+ \(([^)]+)\) damage/i.exec(f.text);
      const formula = match && F.bracketDice(`(${match[1]})`);
      return formula ? found("surpriseAttack", SURE, { formula }) : null;
    },

    function regeneration(f) {
      const match = /regains? (\d+) hit points? at the start of (?:each of )?(?:its|his|her|their|the [\w' -]{1,30}?) turns?/i.exec(f.text);
      if (!match) return null;
      if (match.index > 120 && !/regenerat/i.test(f.name)) return null;
      const clause = /if [^.]{0,60}?takes ([^.]*?),? this (?:trait|ability|feature) (?:doesn't|does not) function/i.exec(f.text)?.[1] ?? "";
      const { types, qualified } = F.plainDamageTypes(clause);
      // "While within 30 feet of living coral, it regains ...": CPR heals every turn regardless.
      const gated = /\bwhile\b/i.test(f.text.slice(0, match.index));
      const finding = found("genericRegeneration", qualified.length || gated ? LIKELY : SURE, {
        damageTypes: types,
        zeroHP: /\bat least 1 hit point\b/i.test(f.text)
      });
      if (qualified.length) finding.notes.push({ code: "qualified-types", types: qualified });
      if (gated || /\b(?:isn't|is not|aren't) in\b/i.test(f.text)) finding.notes.push("conditional");
      const heal = f.activities.find((a) => a.type === "heal");
      if (!heal) finding.need = { activity: healActivity(match[1]) };
      else if (!heal.heal) finding.need = { heal: { id: heal.id, formula: match[1] } };
      return finding;
    },

    function parry(f) {
      const match = /adds? (\d+) to (?:its|his|her|their) AC against one melee attack/i.exec(f.text);
      if (!match) return null;
      if (hasKey(f, /^system\.attributes\.ac\./)) return handled("parry", "own-effect");
      const finding = found("parry", SURE, { formula: match[1] });
      if (!f.activities.length) finding.need = { activity: reactionActivity() };
      return finding;
    },

    function autoGrapple(f) {
      const match = /grappled(?: condition)? \(escape DC (\d+)\s*\)/i.exec(f.text);
      if (!match) return null;
      if (hasStatus(f, "grappled")) return handled("autoGrapple", "own-effect");
      const attacks = f.ids("attack");
      if (!attacks.length) return manual("autoGrapple", "no-attack");
      if (/saving throw/i.test(sentenceAt(f.text, match.index))) return manual("autoGrapple", "save-gated");
      const hitGated = /\bhits?\b/i.test(f.text.slice(0, match.index));
      const config = { activities: scope(f, attacks), dc: Number(match[1]), ...sizeLimit(f.text) };
      if (/restrained/i.test(f.text.slice(match.index))) config.restrained = true;
      return found("autoGrapple", hitGated ? SURE : LIKELY, config);
    },

    function autoProne(f) {
      if (hasStatus(f, "prone")) return /knocked prone|prone condition/i.test(f.text) ? handled("autoProne", "own-effect") : null;
      for (const match of f.text.matchAll(/knocked prone|(?:has|have) the prone condition/gi)) {
        const sentence = sentenceAt(f.text, match.index);
        if (/resist|can't be|cannot be|immune|advantage on/i.test(sentence)) continue;
        if (/saving throw[^.]*\bor\b/i.test(sentence)) {
          const saves = f.ids("save");
          if (!saves.length) return manual("autoProne", "no-save");
          return found("autoProne", saves.length === 1 ? SURE : LIKELY, { activities: scope(f, saves), checkSaves: true, ...sizeLimit(sentence) });
        }
        const attacks = f.ids("attack");
        if (attacks.length && /\bhits?\b/i.test(f.text.slice(0, match.index)) && /(?:and|,) (?:the target|it) is knocked prone|target has the prone condition/i.test(sentence)) {
          return found("autoProne", LIKELY, { activities: scope(f, attacks), checkSaves: false, ...sizeLimit(sentence) });
        }
      }
      return null;
    },

    function autoPush(f) {
      const match = /\bpushed (?:up to )?(\d+) feet/i.exec(f.text);
      if (!match) return null;
      const sentence = sentenceAt(f.text, match.index);
      if (/pulled|thrown|choice|chooses/i.test(sentence)) return null;
      const distance = Number(match[1]);
      if (/saving throw[^.]*\bor\b/i.test(sentence)) {
        const saves = f.ids("save");
        if (!saves.length) return manual("autoPush", "no-save");
        return found("autoPush", LIKELY, { activities: scope(f, saves), distance, failed: true, hit: false, ...maxSize(sentence) });
      }
      const attacks = f.ids("attack");
      if (!attacks.length || !/\bhits?\b/i.test(f.text.slice(0, match.index))) return null;
      return found("autoPush", LIKELY, { activities: scope(f, attacks), distance, failed: false, hit: true, ...maxSize(sentence) });
    },

    function swarmDamage(f) {
      if (!/or \d+ \([^)]*\) [a-z]+ damage if the swarm has half of its hit points or fewer/i.test(f.text)) return null;
      const attacks = f.ids("attack");
      if (!attacks.length) return null;
      if (attacks.length > 1) return manual("swarmDamage", "two-attacks");
      return found("swarmDamage", SURE);
    },

    function touchDamage(f) {
      if (!/creature that touches .{0,60}? or hits (?:it|him|her|them) with a melee attack while within 5 feet of (?:it|him|her|them) takes/i.test(f.text)) return null;
      if (!f.ids("damage", "save").length) return manual("touchDamage", "no-damage");
      return found("touchDamage", f.activities.length === 1 ? SURE : LIKELY, { range: 5 });
    },

    function teleport(f) {
      const match = /teleports?,? (?:along with[^,]{0,60}, )?up to (\d+) feet to an unoccupied space/i.exec(f.text);
      if (!match || match.index > 80) return null;
      if (f.activities.some((a) => a.type === "cast")) return null;
      if (!f.activities.length) return manual("genericTeleport", "no-activity");
      return found("genericTeleport", f.text.length <= 260 ? SURE : LIKELY, { activities: [], range: Number(match[1]) });
    },

    function reduceMaxHP(f) {
      const match = /hit point maximum is reduced by an amount equal to (half )?(?:the )?(?:(\w+) )?damage (?:taken|dealt)/i.exec(f.text);
      if (!match) return null;
      if (/saving throw/i.test(sentenceAt(f.text, match.index))) return manual("reduceMaxHP", "save-gated");
      const attacks = f.ids("attack");
      if (!attacks.length) return manual("reduceMaxHP", "no-attack");
      const type = F.DAMAGE_TYPES.includes(String(match[2]).toLowerCase()) ? [match[2].toLowerCase()] : [];
      return found("reduceMaxHP", SURE, {
        activities: scope(f, attacks), damageTypeFilter: type, halfDamage: Boolean(match[1]),
        longRestCures: /finish(?:es)? a long rest/i.test(f.text), checkSaves: false
      });
    },

    function deathBurst(f) {
      if (!/^death (?:burst|throes)\b/i.test(f.name) || !/\bdies\b/i.test(f.text)) return null;
      if (!f.activities.length) return manual("deathBurst", "no-activity");
      return found("deathBurst", SURE);
    },

    // CPR has a generic feature for each of these, but it hangs on choices
    // the text does not settle, so they are named for the GM and left alone.
    function charge(f) {
      return /moves at least \d+ feet straight toward a (?:target|creature) and then hits/i.test(f.text) ? manual("movementBonusActivity", "by-hand") : null;
    },
    function lifesteal(f) {
      return /regains hit points equal to/i.test(f.text) ? manual("lifesteal", "by-hand") : null;
    },
    function berserk(f) {
      return /\bgoes berserk\b/i.test(f.text) ? manual("berserk", "by-hand") : null;
    },
    function gaze(f) {
      return /gaze/i.test(f.name) && /starts its turn within \d+ feet/i.test(f.text) ? manual("gaze", "by-hand") : null;
    },
    function engulf(f) {
      return /^(?:engulf|swallow)\b/i.test(f.name) ? manual("engulf", "by-hand") : null;
    }
  ];

  /** Items that list other features and must never be read as one. */
  F.SUMMARY_NAMES = /^(?:legendary actions?|lair actions?|regional effects?|mythic actions?|multiattack|description|actions?|reactions?|bonus actions?|traits?)\b/i;

  /**
   * Run every rule over one feature.
   * @returns {{findings: object[], handled: object[]}} findings that name a
   *   CPR generic feature to add, and the ones the item already covers itself
   */
  F.recognise = (f) => {
    const findings = [];
    const handledBy = [];
    if (F.SUMMARY_NAMES.test(f.name)) return { findings, handled: handledBy };
    for (const rule of F.RULES) {
      const out = rule(f);
      for (const one of out ? [out].flat() : []) {
        if (one.handled) handledBy.push(one);
        else if (!findings.some((x) => x.key === one.key)) findings.push(one);
      }
    }
    return { findings, handled: handledBy };
  };
})();
