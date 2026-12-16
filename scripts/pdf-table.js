globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  const NONE = () => ({ rows: [], ambiguous: false });

  /** One book's matched rows as a comparable value: their distinct (ability, dc) pairs, sorted. */
  const pairsOf = (rows) => [...new Set(rows.map((r) => `${r.ability}|${r.dc}`))].sort().join(",");

  /**
   * The spell save DCs the enabled books print for a creature, from
   * `Assayer.PDF_TABLE`, read at call time. A row matches when one of the
   * names equals its creature, or one of its aliases, after normalizeName;
   * empty and missing names are ignored, and so are slugs the table does not
   * have. A row that carries a `cr` (a generic statblock, whose name a GM
   * reuses for their own NPCs) matches only an NPC of exactly that rating;
   * when the name matched rows in the enabled books and every one was set
   * aside for its rating, the answer is nothing, with `crDiffers: true`.
   * One book matching gives that book's rows. Several books matching give
   * the first one's rows, in the table's book order, when every one prints
   * the same set of (ability, dc) pairs, and nothing, ambiguous, when they
   * differ. Pure.
   * @param {Array<string|null|undefined>} names  the actor's name and its prototype token's
   * @param {string[]} enabledBooks  the slugs whose book setting is on
   * @param {number|null} [cr]  the actor's challenge rating
   * @returns {{rows: {dc: number, ability: string|null, book: string}[], ambiguous: boolean, crDiffers?: true}}
   */
  A.pdfLookup = (names, enabledBooks, cr) => {
    const table = A.PDF_TABLE;
    const wanted = new Set((Array.isArray(names) ? names : []).map(A.normalizeName).filter(Boolean));
    if (!wanted.size || !table) return NONE();
    const enabled = new Set(Array.isArray(enabledBooks) ? enabledBooks : []);
    const matches = (row) => [row.creature, ...(row.aliases ?? [])].some((n) => wanted.has(A.normalizeName(n)));
    const named = Object.keys(table.books ?? {})
      .filter((slug) => enabled.has(slug))
      .map((slug) => (table.rows ?? []).filter((row) => row.book === slug && matches(row)));
    const found = named
      .map((rows) => rows.filter((row) => !("cr" in row) || row.cr === cr))
      .filter((rows) => rows.length);
    if (!found.length) return named.some((rows) => rows.length) ? { ...NONE(), crDiffers: true } : NONE();
    if (found.some((rows) => pairsOf(rows) !== pairsOf(found[0]))) return { rows: [], ambiguous: true };
    return { rows: found[0].map(({ dc, ability, book }) => ({ dc, ability, book })), ambiguous: false };
  };
})();
