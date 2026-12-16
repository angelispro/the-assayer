globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  /**
   * One comparable value: undefined, null and "" are the same (""), and a
   * number equals its numeric string (8 is "8", "08" and " 8 " too). Anything
   * else is its string form.
   */
  const scalar = (v) => {
    if (v === undefined || v === null || v === "") return "";
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return String(Number(v));
    return String(v);
  };

  /** A scalar, an array or a Set as a sorted list of scalars; blanks dropped. */
  const members = (v) => {
    const list = typeof v !== "string" && typeof v?.[Symbol.iterator] === "function" ? [...v] : [v];
    return list.map(scalar).filter((m) => m !== "").sort();
  };

  /**
   * A die count or die size. A zero is no die at all, and the dnd5e 2024 SRD
   * pack stores `denomination: 0` where other copies of the same part store
   * null, so 0 is blank here (and only here: not for a bonus).
   */
  const dice = (v) => {
    const d = scalar(v);
    return d === "0" ? "" : d;
  };

  /** A damage or healing part. The custom formula only counts when enabled. */
  const partOf = (p) => [
    dice(p?.number),
    dice(p?.denomination),
    scalar(p?.bonus),
    members(p?.types),
    p?.custom?.enabled ? scalar(p.custom.formula) : ""
  ];

  const activityOf = (act) => {
    const calc = A.dcCalculation(act?.save?.dc?.calculation);
    const parts = [...(act?.damage?.parts ?? [])];
    if (act?.healing) parts.push(act.healing);
    return JSON.stringify([
      scalar(act?.type),
      members(act?.save?.ability),
      calc,
      calc === "" ? scalar(String(act?.save?.dc?.formula ?? "").trim()) : "",
      scalar(act?.damage?.onSave),
      parts.map((p) => JSON.stringify(partOf(p))).sort(),
      [
        scalar(act?.attack?.type?.value),
        // dnd5e prepares a blank classification from the item, and a spell's
        // is "spell"; every item this signature compares is a spell.
        scalar(act?.attack?.type?.classification) || "spell",
        scalar(act?.attack?.ability),
        // A boolean: a missing key is the same mechanics as an explicit false.
        Boolean(act?.attack?.flat),
        scalar(act?.attack?.bonus)
      ]
    ]);
  };

  /**
   * The game mechanics of a spell as one comparable string: per activity its
   * type, save abilities, DC, damage and healing parts and attack, with the
   * activities sorted. Ids, order, scaling, description, image and flags are
   * not part of it. Takes item data: a plain object (an item's toObject()) or
   * a live item, whose `system.activities` is a Collection. A Collection is a
   * Map, and Object.values reads a Map as empty, which would make every two
   * live spells "the same", so a Map is read through its own values().
   * @param {object} itemData
   * @returns {string}
   */
  A.signature = (itemData) => {
    const acts = itemData?.system?.activities;
    const list = acts instanceof Map ? [...acts.values()] : Object.values(acts ?? {});
    return list.map(activityOf).sort().join("\n");
  };

  /**
   * Whether two spell items play the same.
   * @param {object} a  item data
   * @param {object} b  item data
   * @returns {boolean}
   */
  A.sameMechanics = (a, b) => A.signature(a) === A.signature(b);
})();
