globalThis.AssayerFit ??= {};

(() => {
  const F = globalThis.AssayerFit;

  const ABILITIES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", rsquo: "'", lsquo: "'",
    rdquo: "\"", ldquo: "\"", ndash: "-", mdash: "-", minus: "-", times: "x", hellip: "..." };

  /** `key=value` and bare words out of an enricher's inside, e.g. "ability=str dc=11". */
  const args = (inside) => {
    const named = {};
    const bare = [];
    for (const word of String(inside).trim().split(/\s+/)) {
      const at = word.indexOf("=");
      if (at > 0) named[word.slice(0, at).toLowerCase()] = word.slice(at + 1);
      else if (word) bare.push(word);
    }
    return { named, bare };
  };

  /**
   * A feature's description as the plain sentence a statblock prints: tags
   * and entities gone, and Foundry's enrichers turned back into the words
   * they stand for, so one set of patterns reads a hand-typed description, a
   * D&D Beyond import and a Plutonium import alike.
   * @param {string} html
   * @returns {string}
   */
  F.plain = (html) => {
    let t = String(html ?? "");
    // [[/save ability=str dc=11]] -> "DC 11 Strength"
    t = t.replace(/\[\[\/save\s+([^\]]*)\]\](?:\{([^}]*)\})?/gi, (all, inside) => {
      const { named, bare } = args(inside);
      const ability = (named.ability ?? bare.find((w) => ABILITIES[w.toLowerCase()]) ?? "").toLowerCase();
      const dc = named.dc ?? bare.find((w) => /^\d+$/.test(w)) ?? "";
      return `DC ${dc} ${ABILITIES[ability] ?? ability}`.trim();
    });
    // [[/damage 1d6 + 3 type=piercing]] -> "1d6 + 3 piercing"
    t = t.replace(/\[\[\/(?:damage|heal)\s+([^\]]*)\]\](?:\{([^}]*)\})?/gi, (all, inside) => {
      const type = /type=([a-z|,]+)/i.exec(inside)?.[1] ?? "";
      const formula = inside.replace(/\b(type|average|format|activity)=\S+/gi, "").replace(/\baverage\b/gi, "").trim();
      return `${formula} ${type.replace(/[|,]/g, " or ")}`.trim();
    });
    // [[/r 1d20+6]]{+6} -> "+6"; [[/r 2d10]] -> "2d10"
    t = t.replace(/\[\[\/(?:r|roll|gmroll|blindroll|publicroll)\s+([^\]]*)\]\](?:\{([^}]*)\})?/gi, (all, inside, label) => label ?? inside.trim());
    t = t.replace(/\[\[lookup\s+@name[^\]]*\]\]/gi, "creature");
    t = t.replace(/\[\[[^\]]*\]\](?:\{([^}]*)\})?/g, (all, label) => label ?? "");
    // &Reference[condition=prone] / &Reference[Prone apply=false]{prone} -> "prone"
    t = t.replace(/&(?:amp;)?Reference\[([^\]]*)\](?:\{([^}]*)\})?/gi, (all, inside, label) => {
      if (label) return label;
      const { named, bare } = args(inside);
      return named.condition ?? named.rule ?? bare[0] ?? "";
    });
    t = t.replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/@\w+\[[^\]]*\]/g, "");
    t = t.replace(/<[^>]+>/g, " ");
    t = t.replace(/&#(\d+);/g, (all, code) => String.fromCodePoint(Number(code)))
      .replace(/&#x([0-9a-f]+);/gi, (all, code) => String.fromCodePoint(parseInt(code, 16)))
      .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all);
    t = t.replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, "\"").replace(/[–—−]/g, "-").replace(/ /g, " ");
    return t.replace(/\s+/g, " ").replace(/\s+([,.;:)])/g, "$1").replace(/\(\s+/g, "(").trim();
  };

  /** The dnd5e damage types a phrase names, in the order it names them. */
  F.damageTypesIn = (phrase) => {
    const found = [];
    for (const match of String(phrase ?? "").toLowerCase().matchAll(/[a-z]+/g)) {
      if (F.DAMAGE_TYPES.includes(match[0]) && !found.includes(match[0])) found.push(match[0]);
    }
    return found;
  };

  /**
   * The damage types a clause names without a qualifier. "radiant damage or
   * damage from holy water" names radiant; in "necrotic damage or
   * bludgeoning, piercing, or slashing damage from a silvered weapon" the
   * three weapon types are qualified, and CPR's damage-type lists cannot
   * express a qualifier, so they are left out and reported.
   * @returns {{types: string[], qualified: string[]}}
   */
  F.plainDamageTypes = (clause) => {
    const pieces = String(clause ?? "").split(/\bdamage\b/i);
    const types = [];
    const qualified = [];
    pieces.forEach((piece, index) => {
      const names = F.damageTypesIn(piece);
      const next = pieces[index + 1];
      const isQualified = next !== undefined && /^\s*(from|dealt|caused|inflicted|that)\b/i.test(next);
      for (const name of names) (isQualified ? qualified : types).push(name);
    });
    return { types: [...new Set(types)], qualified: [...new Set(qualified)] };
  };

  /** The size in "a Large or smaller creature", as CPR's number (tiny 0 ... gargantuan 5), or null. */
  F.sizeLimitIn = (text) => {
    const match = /\b(tiny|small|medium|large|huge|gargantuan) or smaller\b/i.exec(String(text ?? ""));
    return match ? F.SIZE_WORDS[match[1].toLowerCase()] : null;
  };

  /** The first dice formula inside brackets after `from`, e.g. "7 (2d6)" -> "2d6". */
  F.bracketDice = (text) => {
    const match = /\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)/i.exec(String(text ?? ""));
    return match ? match[1].replace(/\s+/g, " ") : null;
  };
})();
