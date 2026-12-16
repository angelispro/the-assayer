globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  // Global patterns are only ever read through matchAll, which works on a
  // copy, so the lastIndex of these never moves. One alternative per label
  // shape; which group matched says which kind of label it was.
  const LABEL = new RegExp([
    "\\bat\\s+will\\s*:",
    "\\b(?<perDay>\\d+)\\s*/\\s*day(?:\\s+each)?\\s*:",
    "\\b(?<cantrip>cantrips?)\\s*\\(\\s*at\\s+will\\s*\\)\\s*:",
    "\\b(?<slotLevel>\\d+)(?:st|nd|rd|th)[\\s-]+level\\s*\\(\\s*(?<slots>\\d+)\\s+slots?\\s*\\)\\s*:"
  ].join("|"), "gi");

  const SPELLCASTING = /spellcasting/i;
  // The verb: "cast", "casts", "casting a spell". Not the nouns "spellcasting"
  // and "spell casting ability", which `says` takes out before it looks.
  const CASTING = /\bcast(?:s|ing)?\b(?!\s+abilit)/i;
  // A link, with an optional note, or several joined by "or", "and" or "/".
  const LINK = "(?:@UUID\\[[^\\]]+\\](?:\\{[^}]*\\})?|@spell\\[[^\\]]*\\])(?:\\s*\\([^()]*\\))?";
  const LINKS = new RegExp(`^${LINK}(?:(?:\\s+(?:or|and)\\s+|\\s*/\\s*)${LINK})*$`, "i");
  const UUID = /@UUID\[([^\]]+)\](?:\{([^}]*)\})?/gi;

  // The second grammar, a sentence: "The mephit can innately cast heat metal
  // (spell save DC 10), requiring no material components." CAN_CAST opens the
  // list; LIMIT is how often ("at will", "once per day", "twice per day",
  // "three times per day", "4 times per day", "3/day"); LIST_END is the first
  // thing that closes the list, a limit or ", requiring" / " using". NAME_LIMIT
  // is the limit a feature's own name carries, "Innate Spellcasting (1/Day)".
  const CAN_CAST = /\bcan\s+(?:innately\s+)?cast\b/i;
  const LIMIT = /\s(?:(?<atwill>at\s+will)|(?<count>once|twice|three\s+times|\d+\s+times)\s+per\s+day|(?<slash>\d+)\s*\/\s*day)\b/i;
  const LIST_END = new RegExp(`${LIMIT.source}|\\s(?:requiring|using)\\b`, "i");
  const NAME_LIMIT = /\(\s*(\d+)\s*\/\s*day\s*\)/i;
  const WORD_COUNTS = { once: 1, twice: 2, three: 3 };
  const PLURAL_PRONOUN = /^(?:they|these|those|both|we)$/i;
  // A list that only points at a list ("can innately cast the following spells, requiring no material components:").
  const FOLLOWING = /^\s*the\s+following\b/i;
  // The phrases in the SRD's spell names whose "and" or "or" a sentence's list never splits on: Detect Evil and
  // Good, Dispel Evil and Good, Protection from Evil and Good, Create Food and Water, Locate Animals or Plants,
  // Detect Poison and Disease, Create or Destroy Water. A new SRD name with a joiner is one more phrase here.
  const COMPOUND_PHRASES = ["evil and good", "food and water", "animals or plants", "poison and disease", "create or destroy water"];
  const COMPOUND_NAME = new RegExp(`\\b(?:${COMPOUND_PHRASES.map((p) => p.replace(/ /g, "\\s+")).join("|")})\\b`, "gi");

  const NAMED_ENTITIES = { nbsp: " ", lsquo: "‘", rsquo: "’", apos: "'", quot: "\"" };

  /** A numeric entity's character; one that is no character is left as written. */
  const codePoint = (text, digits, radix) => {
    const n = parseInt(digits, radix);
    return n <= 0x10FFFF ? String.fromCodePoint(n) : text;
  };

  /** Entities as the characters they stand for. `&amp;` goes last, so `&amp;#39;` stays text. */
  const decoded = (line) => line
    .replace(/&(nbsp|lsquo|rsquo|apos|quot);/g, (_, name) => NAMED_ENTITIES[name])
    .replace(/&#(\d+);/g, (m, d) => codePoint(m, d, 10))
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => codePoint(m, h, 16))
    .replace(/&amp;/g, "&");

  // dnd5e's item enricher, as its statblocks print a spell: "[[/item .Bnn9Nzajixvow9xi]]{light}", "[[/item
  // Actor.x.Item.y]]", "[[/item Compendium.dnd5e.spells.Item.z]]{bless}", "[[/item amUUCouL69OK1GZU]]" (an id on
  // the NPC) or "[[/item Cure Wounds]]" (a name). A "key=value" word is an option, not the target.
  const ITEM_ENRICHER = /\[\[\s*\/item\s+([^\]]*?)\s*\]\](?:\{([^}]*)\})?/gi;
  const BARE_ID = /^[A-Za-z0-9]{16}$/;
  const DOC_PATH = /^(?:\.|(?:Compendium|Actor|Item|Scene|JournalEntry|Token)\.)\S+$/;

  /** An item enricher as the link it is (`@UUID[...]{label}`), or as the name it names. */
  const itemLinks = (text) => text.replace(ITEM_ENRICHER, (all, inside, label) => {
    const target = inside.split(/\s+/).filter((w) => w && !w.includes("=")).join(" ");
    const braced = label === undefined ? "" : `{${label}}`;
    if (BARE_ID.test(target)) return `@UUID[.${target}]${braced}`;
    if (DOC_PATH.test(target)) return `@UUID[${target}]${braced}`;
    return label ?? target;
  });

  /**
   * Every other enricher as the words a reader sees: a labelled one is its
   * label; an unlabelled roll is its formula; "&Reference[prone]" is the rule
   * it names; any other "[[...]]", "@Embed[...]" or unlabelled "@Word[...]"
   * goes. `@UUID[...]` and `@spell[...]` links stay, for the list to read.
   */
  const plainOthers = (text) => text
    .replace(/\[\[\s*\/(?:r|roll|gmroll|blindroll|publicroll|selfroll)\s+([^\]]*?)\s*\]\](?:\{([^}]*)\})?/gi, (all, formula, label) => label ?? formula)
    .replace(/\[\[[^\]]*\]\](?:\{([^}]*)\})?/g, (all, label) => label ?? "")
    .replace(/&(?:amp;)?Reference\[([^\]]*)\](?:\{([^}]*)\})?/gi, (all, inside, label) => label
      ?? (/\b(?:condition|rule)=(\S+)/i.exec(inside)?.[1] ?? inside.split(/\s+/).find((w) => w && !w.includes("=")) ?? ""))
    .replace(/@(?!UUID\b|spell\b)\w+\[[^\]]*\](?:\{([^}]*)\})?/gi, (all, label) => label ?? "");

  /** A line with its enrichers made plain, item enrichers kept as the links they are. */
  const readable = (line) => plainOthers(itemLinks(line));

  /**
   * Statblock markup as lines of plain text. A raw newline in the markup is
   * a space, as in a browser. A `<br>`, or the end of a paragraph, heading,
   * list, list item, table cell or row, definition term or description,
   * section, quote or block, starts a new line; every other tag goes.
   * Enrichers are made `readable`.
   */
  const linesOf = (html) => String(html ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/<(?:br|\/(?:p|li|div|h[1-6]|ul|ol|tr|td|th|dt|dd|section|blockquote))\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .split("\n")
    .map(decoded)
    .map(readable);

  /**
   * A list's pieces: split on commas outside parentheses, brackets and braces.
   * A sentence's list (`words`) is split on " and " and " or " there as well,
   * except inside a compound spell name ("detect evil and good").
   */
  const splitList = (list, words = false) => {
    const whole = words ? [...list.matchAll(COMPOUND_NAME)].map((m) => [m.index, m.index + m[0].length]) : [];
    const parts = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
      else if (c === "," && depth === 0) {
        parts.push(list.slice(from, i));
        from = i + 1;
      } else if (words && depth === 0 && /\s/.test(c) && !whole.some(([a, b]) => i >= a && i < b)) {
        const join = /^\s+(?:and|or)\s+/i.exec(list.slice(i));
        if (join) {
          parts.push(list.slice(from, i));
          from = i + join[0].length;
          i = from - 1;
        }
      }
    }
    parts.push(list.slice(from));
    return parts.map((p) => p.trim()).filter(Boolean);
  };

  /** A list's entries: its pieces, with a leading "and " dropped ("or " too, in a sentence's list). */
  const piecesOf = (list, words = false) => splitList(list, words)
    .map((p) => p.replace(words ? /^(?:and|or)\s+/i : /^and\s+/i, "").trim()).filter(Boolean);

  /** Bullets, asterisks, daggers, full stops and spaces off both ends. */
  const tidy = (text) => text.replace(/^[•*†.\s]+|[•*†.\s]+$/g, "");

  /**
   * A name cut at its footnote: a `*` or `†` outside any brackets that is
   * followed by whitespace and then more text ends the name, and the footnote
   * is dropped. A marker with nothing after it is only debris, left to `tidy`.
   */
  const beforeFootnote = (text) => {
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
      else if ((c === "*" || c === "†") && depth === 0 && /^\s+\S/.test(text.slice(i + 1))) {
        return text.slice(0, i);
      }
    }
    return text;
  };

  /** A trailing parenthetical is the note; what is left of the text is the name. */
  const splitNote = (text) => {
    const s = tidy(text);
    if (!s.endsWith(")")) return { name: s, note: null };
    let depth = 0;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === ")") depth++;
      else if (s[i] === "(" && --depth === 0) {
        return { name: tidy(s.slice(0, i)), note: s.slice(i + 1, -1).trim() || null };
      }
    }
    return { name: s, note: null };
  };

  // The most a line may hold and still be taken for list items, and the most
  // words a plain item may have.
  const MOST_CHARS = 120;
  const MOST_WORDS = 4;

  /**
   * Whether one piece of a line looks like a list item: a link, or a name of
   * at most four words with no sentence punctuation inside it. A leading
   * "and " counts as a word of a name, as it does in a sentence that runs on.
   */
  const looksLikeItem = (piece) => {
    if (LINKS.test(tidy(piece.replace(/^and\s+/i, "")))) return true;
    const { name } = splitNote(piece);
    return name.split(/\s+/).filter(Boolean).length <= MOST_WORDS && !/[.!?:;]/.test(name);
  };

  /** A line as a reader sees it: a link is its {label}, or nothing without one. */
  const visible = (line) => line
    .replace(UUID, (_, uuid, label) => label ?? "")
    .replace(/@spell\[([^\]|]*)[^\]]*\]/gi, "$1");

  /**
   * Text from a description as a reader sees it, on one line: tags gone,
   * entities decoded, every enricher made plain: "[[/item
   * .Bnn9Nzajixvow9xi]]{light}" is "light", a labelled link its label, an
   * unlabelled one nothing. Nothing is made a link that does anything. For
   * what the cards show, never for reading a list.
   * @param {string} text
   * @returns {string}
   */
  A.plainEnrichers = (text) => visible(linesOf(text).join(" ")).replace(/\s{2,}/g, " ").trim();

  /**
   * Whether a line, which holds no label, is nothing but list items. Its
   * length is that of what shows, so link markup does not count.
   */
  const looksLikeItems = (line) => visible(line).trim().length <= MOST_CHARS && splitList(line).every(looksLikeItem);

  /** The level a note states ("9th-level version", "level 5"), or null. */
  const levelOf = (note) => {
    const m = String(note ?? "").match(/(\d+)(?:st|nd|rd|th)[\s-]+level|\blevel\s+(\d+)/i);
    return m ? Number(m[1] ?? m[2]) : null;
  };

  /**
   * What one printed entry names: one entry for each link in it, to an item
   * on this NPC (`own`) or to any other document (`doc`), else a plain name.
   * A link's name is its {label} or "", and its note is the parenthetical
   * that ends the text up to the next link. A plain entry with nothing left
   * of its name gives none.
   */
  const parseEntry = (printed) => {
    const refs = [...printed.matchAll(UUID)];
    if (refs.length) {
      return refs.map((ref, i) => {
        const uuid = ref[1].trim();
        const own = uuid.match(/^\.([^.\s]+)$/) ?? uuid.match(/^Actor\.[^.\s]+\.Item\.([^.\s]+)$/);
        return {
          name: (ref[2] ?? "").trim(),
          note: splitNote(printed.slice(ref.index + ref[0].length, refs[i + 1]?.index)).note,
          link: own ? { own: own[1] } : { doc: uuid }
        };
      });
    }
    const { name, note } = splitNote(beforeFootnote(tidy(printed.replace(/@spell\[([^\]|]*)[^\]]*\]/gi, "$1"))));
    return name ? [{ name, note, link: null }] : [];
  };

  /** What names an entry, so that a second mention of it is not another entry. */
  const keysOf = ({ name, link }) => [
    name && `name:${A.normalizeName(name)}`,
    link?.own && `own:${link.own}`,
    link?.doc && `doc:${link.doc}`
  ].filter(Boolean);

  /** The text with whatever is inside brackets, parentheses and braces blanked, its length kept, so a pattern sees only what is outside. */
  const outside = (text) => {
    let depth = 0;
    let out = "";
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === "(" || c === "[" || c === "{") depth++;
      out += depth > 0 ? "_" : c;
      if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
    }
    return out;
  };

  /** A line's sentences: each ends at a full stop, outside any brackets, that is followed by a space or the end of the line. */
  const sentencesOf = (line) => {
    const sentences = [];
    let from = 0;
    for (const stop of outside(line).matchAll(/\.(?=\s|$)/g)) {
      sentences.push(line.slice(from, stop.index + 1));
      from = stop.index + 1;
    }
    sentences.push(line.slice(from));
    return sentences.map((s) => s.trim()).filter(Boolean);
  };

  /** Whether the words before "can cast" name more than one caster: "they", or a last word that is a plural noun. */
  const pluralSubject = (subject) => {
    const word = (visible(subject).trim().split(/\s+/).pop() ?? "").replace(/[^\w'’]/g, "");
    return PLURAL_PRONOUN.test(word) || (/s$/i.test(word) && !/(?:ss|us|is)$/i.test(word));
  };

  /** The uses a per-day limit gives: "once" 1, "twice" 2, "three times" 3, "4 times" or "4/day" 4. */
  const countOf = ({ slash, count }) => slash ? Number(slash)
    : WORD_COUNTS[count.split(/\s/)[0].toLowerCase()] ?? parseInt(count, 10);

  /**
   * The lists a feature's sentences give, each with the kind and the number
   * of uses it is cast at, and how many sentences that say "can cast" gave
   * none. A sentence is read when it holds "can cast" or "can innately cast",
   * unless its subject is plural or it holds "if". The list runs from the verb
   * to the first limit, ", requiring" or " using" outside any brackets (or the
   * end of the sentence). The limit is the first one after the verb, else the
   * feature's own name gives one; a sentence with neither gives no list, and
   * neither does a list that starts "the following".
   */
  const castSentences = (lines, feature) => {
    const lists = [];
    let skipped = 0;
    for (const sentence of lines.flatMap(sentencesOf)) {
      const flat = outside(sentence);
      const cast = CAN_CAST.exec(flat);
      if (!cast) continue;
      const from = cast.index + cast[0].length;
      const rest = flat.slice(from);
      const end = LIST_END.exec(rest)?.index ?? rest.length;
      const limit = LIMIT.exec(rest.slice(end))?.groups;
      const named = limit ? null : NAME_LIMIT.exec(feature);
      const list = sentence.slice(from, from + end);
      if (pluralSubject(sentence.slice(0, cast.index)) || /\bif\b/i.test(visible(sentence)) || (!limit && !named) || FOLLOWING.test(list)) {
        skipped++;
        continue;
      }
      if (limit?.atwill) lists.push({ list, kind: "atwill", perDay: null });
      else lists.push({ list, kind: "perday", perDay: named ? Number(named[1]) : countOf(limit) });
    }
    return { lists, skipped };
  };

  /**
   * Whether the lines say that something is cast. A link's own id can spell
   * "cast" and "spellcaster" is no verb, so both are taken out first.
   */
  const says = (lines) => CASTING.test(lines.join("\n")
    .replace(/@UUID\[[^\]]*\]/gi, "")
    .replace(/spell\s*cast\w*/gi, ""));

  /**
   * Read the spell list out of an NPC's features. Only items of type `feat`
   * are read. A label ("At will:", "3/day each:", "Cantrips (at will):",
   * "1st level (4 slots):") starts a list that runs to the next label or the
   * end of the line. A label that ends its line with nothing after it takes
   * the lines after it instead, blank lines skipped, for as long as each
   * looks like list items (no label, short, nothing but links and short names
   * without sentence punctuation); the first line that does not ends the
   * list, so a sentence after a label is never read as spells. A plain entry
   * ends at a footnote marker that has text after it. An entry's `printed`
   * is its piece as written, with the debris a name loses at its ends
   * (bullets, asterisks, daggers, full stops, spaces) taken off. A spell the
   * NPC's text names twice is one entry, the first, and its `also` holds the
   * kind of each later mention, once per kind (empty when it is named once).
   * A feature named for spellcasting that gave no entry from a label is read
   * a second way, as sentences: "can cast" or "can innately cast", then a list
   * of links or names split on commas, "and" and "or", up to a limit ("at
   * will", "once", "twice", "three times" or "N times per day", "N/day"),
   * ", requiring" or " using". The limit is the sentence's, else the
   * "(N/Day)" in the feature's name; with neither the sentence gives nothing.
   * A sentence whose subject is plural, or that holds "if", is not read, nor
   * is a list that starts "the following". A sentence that says "can cast" and
   * gave no entry leaves the feature `unread` even when another sentence of it
   * gave some.
   * A feature named for spellcasting whose text says something is cast but
   * that gave no entry is `unread`: nothing can be added from it.
   * @param {object[]} items  the actor's item data
   * @returns {{entries: {kind: "atwill"|"perday"|"cantrip"|"slot",
   *   perDay: number|null, slotLevel: number|null, name: string,
   *   printed: string, note: string|null, level: number|null,
   *   link: {own: string}|{doc: string}|null, ability: string|null,
   *   feature: string, also: string[]}[], slots: {level: number, slots: number,
   *   feature: string}[], unread: string[]}}
   */
  A.readSpellList = (items) => {
    const entries = [];
    const slots = [];
    const unread = [];
    const seen = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      if (item?.type !== "feat") continue;
      const feature = String(item.name ?? "");
      const html = item.system?.description?.value;
      const ability = A.abilityPhrases(html)[0] ?? null;
      const lines = linesOf(html);
      const labelled = lines.map((line) => [...line.matchAll(LABEL)]);
      let found = 0;
      // One printed piece as entries; a spell named again is no entry of its own.
      const take = (printed, kind, perDay, slotLevel) => {
        for (const parsed of parseEntry(printed)) {
          found++;
          const keys = keysOf(parsed);
          // A later mention is no entry of its own: the first says what kind of list named it again.
          const first = keys.map((k) => seen.get(k)).find(Boolean);
          if (first) {
            if (!first.also.includes(kind)) first.also.push(kind);
            continue;
          }
          const entry = {
            kind, perDay, slotLevel,
            name: parsed.name, printed: tidy(printed), note: parsed.note, level: levelOf(parsed.note),
            link: parsed.link, ability, feature, also: []
          };
          keys.forEach((k) => seen.set(k, entry));
          entries.push(entry);
        }
      };
      lines.forEach((line, n) => {
        labelled[n].forEach((label, i) => {
          const g = label.groups;
          const kind = g.perDay ? "perday" : g.slotLevel ? "slot" : g.cantrip ? "cantrip" : "atwill";
          const slotLevel = g.slotLevel ? Number(g.slotLevel) : null;
          if (kind === "slot") slots.push({ level: slotLevel, slots: Number(g.slots), feature });
          const start = label.index + label[0].length;
          const lists = [line.slice(start, labelled[n][i + 1]?.index ?? line.length)];
          if (!lists[0].trim() && !labelled[n][i + 1]) {
            lists.length = 0;
            for (let m = n + 1; m < lines.length; m++) {
              if (!lines[m].trim()) continue;
              if (labelled[m].length || !looksLikeItems(lines[m])) break;
              lists.push(lines[m]);
            }
          }
          for (const printed of lists.flatMap((list) => piecesOf(list))) take(printed, kind, g.perDay ? Number(g.perDay) : null, slotLevel);
        });
      });
      // A sentence that says "can cast" and gave nothing, even beside one that did, leaves the feature unread.
      let missed = 0;
      if (!found && SPELLCASTING.test(feature)) {
        const sentences = castSentences(lines, feature);
        missed = sentences.skipped;
        for (const { list, kind, perDay } of sentences.lists) {
          const before = found;
          for (const printed of piecesOf(list, true)) take(printed, kind, perDay, null);
          if (found === before) missed++;
        }
      }
      if (SPELLCASTING.test(feature) && (missed || (!found && says(lines)))) unread.push(feature);
    }
    return { entries, slots, unread };
  };

  /**
   * Whether the NPC has a feature named for spellcasting, which is where a
   * spell list is written.
   * @param {object[]} items  the actor's item data
   * @returns {boolean}
   */
  A.hasSpellcastingFeature = (items) => Array.isArray(items)
    && items.some((i) => i?.type === "feat" && SPELLCASTING.test(String(i.name ?? "")));
})();
