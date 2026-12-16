globalThis.Assayer ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Assayer`.
(() => {
  const A = globalThis.Assayer;

  /**
   * CPR 1 stamps every spell it installed with `flags["chris-premades"].info`;
   * CPR 2 (through CAT) with `flags.cat.automation.source`.
   */
  const isStamped = (spell) => spell?.flags?.["chris-premades"]?.info != null || spell?.flags?.cat?.automation?.source != null;

  const result = (verdict, action) => ({ verdict, action });

  /** Whether two offers (a module and a version, either of them null) are the same one. */
  const sameOffer = (a, b) => (a?.source ?? null) === (b?.source ?? null) && (a?.version ?? null) === (b?.version ?? null);

  /**
   * Whether a spell's own stamp (`flags.the-assayer.fix`) says Fix All ran
   * CPR's update on it and CPR still called it stale after that update, and
   * CPR has nothing new to offer since. Read whatever the stamp's action: a
   * later run's mark (a limit correction's) carries the flag over. The mark
   * records the automation CPR offered then (`offered`); one that has none (a
   * 0.4.0 mark) holds whatever CPR offers now, and one that has is left alone
   * only while `offered`, what CPR offers now, is the same module and version.
   * CPR offering nothing now is no new release: there is nothing to install
   * (its update would decline on every audit, and a mark written after it
   * would lose the recorded offer), so the mark holds.
   */
  const stillStale = (stamp, offered) => stamp?.stillStale === true
    && (stamp.offered == null || offered == null || sameOffer(stamp.offered, offered));

  /** A spell level as an integer; anything else (missing, fractional, a string) is null, "not known". */
  const level = (value) => (Number.isInteger(value) ? value : null);

  /**
   * The level of the document a planned repair would copy from: the SRD
   * spell's for an SRD repair; for a CPR repair, the level of CPR's preferred
   * automation, or, when that carries none, the SRD spell's of the same name
   * and edition. Null when not known.
   */
  const sourceLevel = (action, lookups) => {
    const srd = level(lookups.srd?.system?.level);
    return action === A.ACTION.SRD ? srd : level(lookups.automationLevel) ?? srd;
  };

  /**
   * The verdict and the repair it calls for, before the level check. See
   * classifySpell.
   */
  const verdictOf = (spell, lookups) => {
    const { VERDICT, ACTION } = A;
    const { cprActive, upToDate, hasAutomation, srd } = lookups;
    const stamped = isStamped(spell);

    // A stamp means CPR installed this spell. With CPR gone nothing can say
    // whether the stamp is current, so it is not safe to call it anything.
    if (!cprActive && stamped) return result(VERDICT.UNCLASSIFIED, ACTION.FLAG);

    if (cprActive) {
      if (upToDate == null || hasAutomation == null) return result(VERDICT.UNCLASSIFIED, ACTION.FLAG);
      if (upToDate === 1 || upToDate === 2) return result(VERDICT.CPR_CURRENT, ACTION.NONE);
      if (upToDate === 0) return result(VERDICT.CPR_STALE, ACTION.CPR);
      if (hasAutomation) return result(VERDICT.AUTOMATION, ACTION.CPR);
      // Stamped, yet CPR neither knows the version nor has automation for it.
      if (stamped) return result(VERDICT.UNCLASSIFIED, ACTION.FLAG);
    }

    // CPR has had its say. A spell from a pack the GM trusts is right as it is, and is not weighed against the SRD.
    if (lookups.trusted === true) return result(VERDICT.TRUSTED, ACTION.NONE);

    if (srd === undefined) return result(VERDICT.UNCLASSIFIED, ACTION.FLAG);
    if (srd === null) return result(VERDICT.NO_SOURCE, ACTION.FLAG);
    if (A.sameMechanics(spell, srd)) return result(VERDICT.SRD_EQUIVALENT, ACTION.NONE);
    return result(VERDICT.SRD_DRIFTED, ACTION.SRD);
  };

  /**
   * Turn one spell and what was looked up about it into one verdict and the
   * repair that verdict calls for. Pure: reads its arguments, changes nothing.
   *
   * `upToDate` and `hasAutomation` are null (or unset) when the CPR call threw
   * or never answered, and only a definite `false` means "no automation". `srd`
   * is null when the SRD has no spell of that name and undefined when the SRD
   * pack could not be read. None of those is ever guessed at: each is
   * `unclassified`, flagged for a person.
   *
   * `trusted` is true when the spell is from a pack the GM trusts (see
   * `spellSources().trusted`). It is read after CPR's verdicts and before the
   * SRD's: a spell CPR does not claim is then `trusted`, with nothing planned.
   *
   * Two repairs the verdict calls for are never planned; each keeps its
   * verdict, and its action becomes `flag` with a `reason`:
   *   - `cpr-still-stale`: a `cpr-stale` spell whose own stamp (`stamp`, its
   *     `flags.the-assayer.fix`) has `stillStale` true, whatever its `action`,
   *     that is, Fix All already ran CPR's update and CPR still called it
   *     stale, so running it again would change nothing; unless the stamp
   *     recorded the automation CPR offered then (`offered`, a module and a
   *     version) and CPR now offers (`lookups.offered`) another, which is
   *     worth trying again; CPR offering none (null) holds the mark. CPR's updater
   *     replaces the flags wholesale, so the mark goes with any later update;
   *   - `level-differs`: a repair copies a whole spell over this one, its
   *     level included, so a spell stored at another level than the document
   *     a CPR or SRD repair would copy from (a statblock's higher-level
   *     version, most often). Both levels must be known integers
   *     (`automationLevel`, the level of CPR's preferred automation, null when
   *     unknown; see sourceLevel); a spell with nothing planned is never
   *     flagged for its level.
   * @param {object} spell  item data (an item or its toObject())
   * @param {{cprActive: boolean, upToDate?: -1|0|1|2|null, hasAutomation?: boolean|null,
   *   automationLevel?: number|null, srd?: object|null, stamp?: object|null, trusted?: boolean,
   *   offered?: {source: string|null, version: string|null}|null}} lookups
   * @returns {{verdict: string, action: string, reason?: string}}  `reason`, only on a spell the
   *   verdict alone would have repaired, is the reason code it is flagged with instead
   */
  A.classifySpell = (spell, lookups) => {
    const judged = verdictOf(spell, lookups);
    if (judged.action !== A.ACTION.CPR && judged.action !== A.ACTION.SRD) return judged;
    if (judged.verdict === A.VERDICT.CPR_STALE && stillStale(lookups.stamp, lookups.offered)) {
      return { ...judged, action: A.ACTION.FLAG, reason: "cpr-still-stale" };
    }
    const own = level(spell?.system?.level);
    const source = sourceLevel(judged.action, lookups);
    if (own !== null && source !== null && own !== source) return { ...judged, action: A.ACTION.FLAG, reason: "level-differs" };
    return judged;
  };

  /**
   * Where an actor stands: flagged if any reason needs a human (an unknown
   * code counts as needing one, so a typo can never read as safe), otherwise
   * fixable if a repair is planned, otherwise compliant. Pure.
   * @param {{code: string}[]} reasons
   * @param {number} repairs  how many repairs are planned for the actor
   * @returns {string}  one of `Assayer.STATUS`
   */
  A.actorStatus = (reasons, repairs) => {
    const needsHuman = (reason) => A.REASONS[reason.code]?.human !== false;
    if (reasons.some(needsHuman)) return A.STATUS.FLAGGED;
    return repairs > 0 ? A.STATUS.FIXABLE : A.STATUS.COMPLIANT;
  };
})();
