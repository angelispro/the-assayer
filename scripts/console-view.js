globalThis.Assayer ??= {};

// The console's words, split out of console.js (0.12.0). Two pure layers: `consoleContext` shapes the stored audit and run
// into everything the layout shows (no `game`), and `consoleView` turns that into localized strings for the template. The
// application in console.js reads the settings, renders and runs the actions; it borrows a few helpers through
// Assayer.consoleKit, so this file loads first.
(() => {
  const A = globalThis.Assayer;

  /**
   * Reason codes only a Fix All run records. The quiet line leaves them out:
   * while there is no Fix All, their absence says nothing.
   */
  const RUN_CODES = new Set(["cpr-declined", "fix-failed", "changed-since-snapshot"]);

  /**
   * The codes grouped apart, ahead of the rest: where the machinery went
   * wrong (the run's skips, an actor the audit could not read) rather than
   * what the content holds.
   */
  const RUN_GROUPED = new Set([...RUN_CODES, "audit-failed"]);

  /** Reasons only the book table produces; the quiet line names them while a book is enabled. */
  const fromBooks = (code) => code.startsWith("dc-pdf-");

  /**
   * Flagged, then fixable, then compliant; anything else last. Reads
   * `A.STATUS` when called, never at load: every script must load on its own.
   */
  const rank = (status) => {
    const i = [A.STATUS.FLAGGED, A.STATUS.FIXABLE, A.STATUS.COMPLIANT].indexOf(status);
    return i === -1 ? 3 : i;
  };

  const known = (code) => Object.hasOwn(A.REASONS, code);
  // An unknown code needs a human, so a typo can never read as safe.
  const needsHuman = (code) => A.REASONS[code]?.human !== false;
  const reasonKey = (code) => `ASSAYER.Reason.${known(code) ? code : "unknown"}`;
  const groupKey = (code) => `ASSAYER.Group.${known(code) ? code : "unknown"}`;
  const text = (v) => String(v ?? "");
  const byActor = (a, b) => text(a.name).localeCompare(text(b.name))
    || text(a.kind).localeCompare(text(b.kind))
    || text(a.uuid).localeCompare(text(b.uuid));
  /** Each status's count as a number, a missing one 0. */
  const tally = (counts) => Object.fromEntries(Object.values(A.STATUS).map((s) => [s, Number(counts?.[s]) || 0]));

  /**
   * Actors grouped by reason code, then by detail (a reason with no detail
   * shares one item with `detail: null`). An actor appears once per item
   * however often it carries that code and detail. Groups run from most
   * actors to fewest, then by code; items likewise, then by detail; actors
   * by name.
   * @param {[string, object][]} entries  stored [uuid, actor] pairs
   * @param {(code: string) => boolean} keep  which reason codes to group
   */
  const groupReasons = (entries, keep) => {
    const codes = new Map();
    for (const [uuid, actor] of entries) {
      for (const reason of actor.reasons ?? []) {
        if (!keep(reason.code)) continue;
        const detail = reason.detail ? String(reason.detail) : null;
        const items = codes.get(reason.code) ?? codes.set(reason.code, new Map()).get(reason.code);
        const item = items.get(detail) ?? items.set(detail, new Map()).get(detail);
        item.set(uuid, { uuid, name: actor.name, kind: actor.kind });
      }
    }
    return [...codes].map(([code, items]) => {
      const list = [...items].map(([detail, actors]) => ({
        detail, labelKey: reasonKey(code), actors: [...actors.values()].sort(byActor)
      })).sort((a, b) => b.actors.length - a.actors.length || text(a.detail).localeCompare(text(b.detail)));
      const actorCount = new Set(list.flatMap((i) => i.actors.map((a) => a.uuid))).size;
      return { code, labelKey: groupKey(code), actorCount, items: list };
    }).sort((a, b) => b.actorCount - a.actorCount || a.code.localeCompare(b.code));
  };

  /**
   * The groups of one stored plan, in the order the list shows them, each with its items; a group with none is left
   * out. A plan from 0.5.0 (none), or one this version cannot read, has no groups.
   */
  const groupsOf = (plan) => {
    const p = plan !== null && typeof plan === "object" ? plan : {};
    const each = (items) => (Array.isArray(items) ? items.filter((i) => i !== null && typeof i === "object") : []);
    const one = (item) => each([item]);
    // The slot levels run in order, whatever order the plan made them in (the printed ones first, then the ones it empties).
    const byLevel = (a, b) => Number(a.level) - Number(b.level);
    return [["repair", each(p.spells)], ["add", each(p.adds)], ["limit", each(p.uses)], ["slots", each(p.slots).sort(byLevel)],
      ["dc", one(p.dc)], ["attack", one(p.attack)], ["level", one(p.level)]]
      .filter(([, items]) => items.length > 0).map(([key, items]) => ({ key, items }));
  };

  /**
   * The list of what Fix All will change: a row for every stored actor whose plan writes something, by name, and
   * the totals those rows make in `fixSummary`'s own terms (a casting number or an attack bonus is one DC, a slot
   * count or a caster level one slot correction, per actor). `old` is true when the stored plans hold fewer actors than
   * the counts say, as an audit stored by 0.5.0 does: the list is then missing, not empty.
   * @param {[string, object][]} entries  stored [uuid, actor] pairs
   * @param {object} fixSummary
   */
  const previewOf = (entries, fixSummary) => {
    const rows = entries.map(([uuid, a]) => ({ uuid, name: a.name, kind: a.kind, status: a.status, groups: groupsOf(a.plan) }))
      .filter((r) => r.groups.length > 0).sort(byActor);
    const sizeOf = (row, key) => row.groups.find((g) => g.key === key)?.items.length ?? 0;
    const sum = (key) => rows.reduce((n, r) => n + sizeOf(r, key), 0);
    const some = (...keys) => rows.filter((r) => keys.some((key) => sizeOf(r, key) > 0)).length;
    return {
      rows,
      totals: { spells: sum("repair"), actors: rows.length, dcs: some("dc", "attack"), adds: sum("add"), uses: sum("limit"), slots: some("slots", "level") },
      old: rows.length < fixSummary.actors
    };
  };

  /** Whether a stored run can be reverted: a saved snapshot, and done or cut short (a browser closed mid-run). */
  const revertibleRun = (run) => Boolean(run?.snapshotPath) && (run.state === "done" || run.state === "running");

  /**
   * The stored `lastRun` as the console reads it: null until a run has been
   * stored (the setting's default is `{}`), otherwise every piece with a
   * default, the skipped repairs as a count, and `noop`, the later run that
   * changed nothing and handed the revert point back to this one, as its
   * time and the count of repairs it could not make.
   */
  const runOf = (lastRun) => {
    if (!lastRun?.run) return null;
    const written = lastRun.written ?? {};
    return {
      at: lastRun.at ?? null,
      state: lastRun.state ?? null,
      // `added`, `uses` and `slots` are 0.4.0's: a run stored by 0.3.0 has none, and reads as 0.
      written: {
        cpr: Number(written.cpr) || 0, srd: Number(written.srd) || 0, dc: Number(written.dc) || 0,
        added: Number(written.added) || 0, uses: Number(written.uses) || 0, slots: Number(written.slots) || 0
      },
      skipped: Number(lastRun.skipped?.length) || 0,
      before: lastRun.before ?? null,
      after: lastRun.after ?? null,
      snapshotPath: lastRun.snapshotPath ?? null,
      reverted: lastRun.reverted ?? null,
      noop: lastRun.noop ? { at: lastRun.noop.at ?? null, skipped: Number(lastRun.noop.skipped) || 0 } : null
    };
  };

  /**
   * Everything the console shows, from the stored `audit` setting, the
   * `lastRun` and `history` settings and the CPR bridge. Pure: reads its
   * arguments and the module's own constants, never `game`. Copy comes back
   * as i18n keys plus data; `consoleView` localizes it.
   * @param {{audit: object, lastRun: object, history?: object[], bridge: {active: boolean, usable: boolean},
   *   hasBooks?: boolean, busy?: boolean, liveElsewhere?: boolean}} input
   *   `history`: the earlier runs Revert can undo after the last one;
   *   `hasBooks`: at least one book is enabled, so the quiet line may name its reasons;
   *   `busy`: this console is running an action, which shows as its progress;
   *   `liveElsewhere`: the stored run is being written by another GM's client
   *   (`Assayer.runLiveElsewhere`), so neither Fix All nor Revert may start
   * @returns {object}
   */
  A.consoleContext = ({ audit, lastRun, history = [], bridge, hasBooks = false, busy = false, liveElsewhere = false }) => {
    const stored = audit ?? {};
    const entries = Object.entries(stored.actors ?? {});
    const values = entries.map(([, actor]) => actor);
    const hasAudit = Boolean(stored.at);
    const counts = tally(stored.counts);

    // What each stored actor plans, as numbers. `adds`, `uses` and `slots` are 0.4.0's: an audit stored by
    // 0.3.0 has none, and reads as no adds, no limits and no slots. `attack` and `level` are 0.6.0's, and count
    // with the DC and the slots: an actor's casting numbers are one write, and so are its slots with its caster
    // level. `repairs` counts them all.
    const plans = values.map((a) => ({
      repairs: Number(a.repairs) || 0, dc: a.dc === true || a.attack === true ? 1 : 0, adds: Number(a.adds) || 0, uses: Number(a.uses) || 0,
      slots: a.slots === true || a.level === true ? 1 : 0
    }));
    const sum = (key) => plans.reduce((n, p) => n + p[key], 0);
    // The same counts, with the same meanings, as `planCounts` in apply.js: the console hands them to Fix All as `expect`.
    const fixSummary = {
      // Existing spells only: what is left of an actor's repairs once the rest are taken out (a record that
      // disagrees with itself plans none, never fewer than none).
      spells: plans.reduce((n, p) => n + Math.max(0, p.repairs - p.dc - p.adds - p.uses - p.slots), 0),
      actors: plans.filter((p) => p.repairs > 0).length,
      dcs: sum("dc"),
      adds: sum("adds"),
      uses: sum("uses"),
      slots: sum("slots")
    };

    // CPR switched off is a supported mode; CPR on with a changed API is not,
    // and nothing may be written until the bridge matches it again.
    const apiChanged = bridge?.active === true && !bridge.usable;
    const lockedPacks = stored.lockedPacks ?? [];
    const unreadablePacks = stored.unreadablePacks ?? [];
    const notices = [
      ...(bridge?.active ? [] : ["cpr-inactive"]),
      ...(apiChanged ? ["cpr-api-changed"] : []),
      // A running run is another GM's while their client is writing it, and otherwise was cut short;
      // while this console runs Fix All it reads "running" too, and its progress says so instead.
      ...(liveElsewhere ? ["run-in-progress"] : lastRun?.state === "running" && !busy ? ["run-interrupted"] : []),
      ...(lastRun?.reverted?.complete === false ? ["revert-incomplete"] : []),
      ...(lockedPacks.length ? ["locked-packs"] : []),
      ...(unreadablePacks.length ? ["unreadable-packs"] : [])
    ];

    const rows = entries.map(([uuid, a]) => ({
      uuid,
      name: a.name,
      kind: a.kind,
      status: a.status,
      repairs: Number(a.repairs) || 0,
      reasons: (a.reasons ?? []).map((r) => ({ code: r.code, detail: r.detail ?? null, labelKey: reasonKey(r.code) }))
    })).sort((a, b) => rank(a.status) - rank(b.status) || byActor(a, b));

    const withStatus = (status) => entries.filter(([, a]) => a.status === status);
    const flagged = withStatus(A.STATUS.FLAGGED);
    const runGroups = groupReasons(flagged, (code) => RUN_GROUPED.has(code));
    const groups = groupReasons(flagged, (code) => needsHuman(code) && !RUN_GROUPED.has(code));
    const grouped = new Set([...runGroups, ...groups].map((g) => g.code));

    const run = runOf(lastRun);
    // Fix All stores its closing audit's counts as the run's `after`; while the stored audit still has
    // them, it is that audit, and the console shows the run's outcome. Not once a later run that changed
    // nothing has handed the revert point back: the stored audit, and its skips, are that later run's.
    const afterRun = hasAudit && run?.state === "done" && run.before !== null && run.after !== null && run.noop === null
      && Object.values(A.STATUS).every((s) => tally(run.after)[s] === counts[s]);
    const earlier = Array.isArray(history) ? history.length : 0;

    return {
      hasAudit,
      at: stored.at ?? null,
      counts,
      rows,
      notices,
      busy,
      liveElsewhere,
      canFix: hasAudit && fixSummary.actors > 0 && !apiChanged && !liveElsewhere,
      // A run cut short (a browser closed mid-run) saved its snapshot first, so it can be reverted too.
      canRevert: !liveElsewhere && revertibleRun(lastRun),
      earlierRuns: earlier,
      // A run that takes the revert point now drops the oldest earlier run (see apply.js, trimHistory).
      historyFull: earlier >= A.HISTORY_CAP,
      fixSummary,
      preview: previewOf(entries, fixSummary),
      lastRun: run,
      afterRun,
      // Whose skips the run groups hold: the last run's, or the later one's that changed nothing.
      fromRunKey: run?.noop ? "ASSAYER.FromNoop" : "ASSAYER.FromRun",
      runGroups,
      groups,
      notes: groupReasons(entries, (code) => !needsHuman(code)),
      fixable: withStatus(A.STATUS.FIXABLE)
        .map(([uuid, a]) => ({ uuid, name: a.name, kind: a.kind, repairs: Number(a.repairs) || 0, dc: a.dc === true || a.attack === true }))
        .sort(byActor),
      compliant: withStatus(A.STATUS.COMPLIANT).map(([uuid, a]) => ({ uuid, name: a.name, kind: a.kind })).sort(byActor),
      strip: {
        now: { ...counts },
        // Every repair lands: the fixable become compliant. A flagged actor's
        // repairs still run, but it stays flagged.
        after: { compliant: counts.compliant + counts.fixable, fixable: 0, flagged: counts.flagged }
      },
      verdicts: Object.values(A.VERDICT).map((verdict) => ({
        verdict, labelKey: `ASSAYER.Verdict.${verdict}`, count: Number(stored.counts?.verdicts?.[verdict]) || 0
      })),
      quiet: Object.keys(A.REASONS).filter((code) => needsHuman(code) && !RUN_CODES.has(code) && !grouped.has(code)
        && (hasBooks || !fromBooks(code))),
      lockedPacks,
      unreadablePacks
    };
  };

  /* -------------------------------------------- */
  /*  View: localized strings for the template    */
  /* -------------------------------------------- */

  const KIND_ICON = { pack: "fa-solid fa-book", token: "fa-solid fa-circle-user" };
  const SHIELD = "fa-solid fa-shield-halved";
  const REASON_ICON = {
    "no-source": "fa-solid fa-book-skull",
    "unclassified": "fa-solid fa-circle-question",
    "level-differs": "fa-solid fa-layer-group",
    "cpr-still-stale": "fa-solid fa-arrows-rotate",
    "audit-failed": "fa-solid fa-circle-exclamation",
    "spell-not-found": "fa-solid fa-magnifying-glass",
    "spell-ambiguous": "fa-solid fa-code-branch",
    "spell-list-unread": "fa-solid fa-scroll",
    "list-level-differs": "fa-solid fa-layer-group",
    "slots-conflict": "fa-solid fa-scale-unbalanced",
    "dc-unverifiable": SHIELD,
    "dc-multiple-blocks": SHIELD,
    "dc-bonus-formula": SHIELD,
    "dc-effect-override": SHIELD,
    "attack-bonus-formula": SHIELD,
    "dc-flat-unknown": SHIELD,
    "dc-pdf-ambiguous": SHIELD,
    "dc-pdf-cr-differs": SHIELD,
    "cpr-declined": "fa-solid fa-plug-circle-xmark",
    "fix-failed": "fa-solid fa-triangle-exclamation",
    "changed-since-snapshot": "fa-solid fa-pencil"
  };
  /**
   * Codes whose detail is not a spell's name (an error's text, the attack bonus a sheet could not be matched to): the
   * group counts actors, and each item reads as the reason's sentence.
   */
  const SENTENCE = new Set(["audit-failed", "attack-bonus-formula"]);
  /** The icon of each group of the list of changes. */
  const PREVIEW_ICON = {
    repair: "fa-solid fa-wrench", add: "fa-solid fa-plus", limit: "fa-solid fa-clock", slots: "fa-solid fa-layer-group",
    dc: SHIELD, attack: "fa-solid fa-bullseye", level: "fa-solid fa-angles-up"
  };
  /** Where an added spell can come from, and how a spell can be repaired: each has its own word. */
  const ORIGINS = new Set(["srd", "world", "automation", "other", "link"]);
  const VIAS = new Set(["cpr", "srd"]);
  const NOTICE = {
    "cpr-api-changed": { level: "error", icon: "fa-solid fa-plug-circle-xmark" },
    "cpr-inactive": { level: "info", icon: "fa-solid fa-plug-circle-xmark" },
    "run-interrupted": { level: "warning", icon: "fa-solid fa-triangle-exclamation" },
    "run-in-progress": { level: "warning", icon: "fa-solid fa-hourglass-half" },
    "revert-incomplete": { level: "warning", icon: "fa-solid fa-rotate-left" },
    "locked-packs": { level: "info", icon: "fa-solid fa-lock" },
    "unreadable-packs": { level: "warning", icon: "fa-solid fa-triangle-exclamation" }
  };
  /** The bands between the two bars, so every actor keeps its horizontal place. */
  const BAND_FILL = {
    flagged: "rgba(227, 102, 78, 0.16)",
    newflag: "url(#assayer-flow-flag)",
    fixable: "rgba(238, 155, 58, 0.16)",
    gained: "url(#assayer-flow-gain)",
    compliant: "rgba(147, 189, 141, 0.16)"
  };

  const num = (n, lang) => (Number(n) || 0).toLocaleString(lang);
  /**
   * "1 spell", "3 spells": the copy for a counted noun, ASSAYER.Count.<noun>.one or .other.
   * `wrap` sets the number apart (in bold, for copy written as HTML).
   */
  const plural = (i18n, noun, v, wrap = (s) => s) => i18n.format(`ASSAYER.Count.${noun}.${v === 1 ? "one" : "other"}`,
    { n: wrap(num(v, i18n.lang)) });
  /** What Fix All plans, part by part: [copy noun, fixSummary key], in the order a sentence names them. */
  const PLAN = [["Repair", "spells"], ["Add", "adds"], ["Use", "uses"], ["Slot", "slots"], ["DC", "dcs"]];
  /** What a run did besides the spells and DCs its finished notice already counts: [copy noun, `written` key]. */
  const ALSO = [["Add", "added"], ["Use", "uses"], ["Slot", "slots"]];
  /** Everything a run did, as Revert's question lists it. */
  const DID = [["Cpr", "cpr"], ["Srd", "srd"], ["DC", "dc"], ...ALSO];
  /**
   * The non-zero parts of `counts` as one list, each in the copy of its noun, ASSAYER.<group>.<noun>.one or
   * .other: "rewrite 2 spells, add 3 listed spells, and correct 1 save DC or attack bonus" (group "Part", the plan) or
   * "added 2 listed spells and corrected 1 daily limit" (group "Did", a run). Empty when every part is 0. A count
   * the record leaves out reads as 0. `wrap` sets each number apart (in bold, for copy written as HTML).
   */
  const listParts = (i18n, group, table, counts, wrap = (s) => s) => new Intl.ListFormat(i18n.lang, { style: "long", type: "conjunction" })
    .format(table.map(([noun, key]) => [noun, Number(counts[key]) || 0]).filter(([, v]) => v > 0)
      .map(([noun, v]) => i18n.format(`ASSAYER.${group}.${noun}.${v === 1 ? "one" : "other"}`, { n: wrap(num(v, i18n.lang)) })));
  /** What Fix All will do, for its confirm and its footer: the parts of the plan and the actors, numbers set apart by `wrap`. */
  const willDo = (i18n, fs, wrap) => ({ parts: listParts(i18n, "Part", PLAN, fs, wrap), actors: plural(i18n, "Actor", fs.actors, wrap) });
  /** Parentheticals are never stripped, so a bracketed note is the usual cause of no-source. */
  const bracketBase = (detail) => /^(.*?)\s*\(/.exec(detail ?? "")?.[1] ?? "";
  const dateTime = (iso, lang) => (iso ? new Date(iso).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" }) : "");
  const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
  /** Text made safe to write into HTML. */
  const escapeHTML = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
  /** A piece of copy set in bold, for copy that is written as HTML. */
  const strong = (s) => `<b>${escapeHTML(s)}</b>`;

  /** One bar of the strip: a segment per [class, value, label, title?] as a share of `total`; empty ones dropped. */
  const barOf = (total, parts) => parts.filter(([, value]) => value > 0).map(([cls, value, label, title = label]) => ({
    cls, width: (value / total) * 100, label, title, show: value / total > 0.075, value
  }));
  /** The bands under a bar's segments, in the link's 1000-unit viewBox. */
  const bandsOf = (bar, total) => {
    let x = 0;
    return bar.map((s) => {
      const band = { x: (x / total) * 1000, w: (s.value / total) * 1000, fill: BAND_FILL[s.cls] };
      x += s.value;
      return band;
    });
  };

  /**
   * The template's context: `consoleContext` with every piece of copy
   * localized, counts pluralized, and the strip measured out. Copy that the
   * template writes as HTML (`foot.html`) has every piece of data escaped.
   * @param {object} ctx   a consoleContext result
   * @param {{lang?: string, localize: Function, format: Function}} i18n  game.i18n
   * @returns {object}
   */
  A.consoleView = (ctx, i18n) => {
    const n = (v) => num(v, i18n.lang);
    const t = (key, data) => (data ? i18n.format(key, data) : i18n.localize(key));
    const count = (noun, v) => plural(i18n, noun, v);
    const list = (items) => new Intl.ListFormat(i18n.lang, { style: "long", type: "conjunction" }).format(items);
    const marker = (kind) => (KIND_ICON[kind] ? { icon: KIND_ICON[kind], label: t(`ASSAYER.Kind.${kind}`) } : null);
    const sum = (items) => items.reduce((total, i) => total + i.actors.length, 0);
    /** A flagged group's details, counted as what they are: features that were not read, spell levels in conflict, or spells. */
    const details = (code, v) => (code === "spell-list-unread" ? count("Feature", v)
      : code === "slots-conflict" ? count("SpellLevel", v) : count("Spell", v));
    const when = ctx.at ? new Date(ctx.at) : null;

    const packs = { "locked-packs": ["LockedPack", ctx.lockedPacks], "unreadable-packs": ["Pack", ctx.unreadablePacks] };
    const notices = ctx.notices.map((code) => {
      const [noun, names] = packs[code] ?? [];
      const data = names ? { packs: count(noun, names.length), list: list(names) } : {};
      return { ...NOTICE[code], title: t(`ASSAYER.Notice.${code}`, data), text: t(`ASSAYER.NoticeText.${code}`, data) };
    });
    const common = { notices, busy: ctx.busy, ...footer(ctx, t, count, list, i18n) };
    if (!ctx.hasAudit) return { hasAudit: false, ...common, flow: null };

    const { counts, fixSummary } = ctx;
    // The run whose outcome the summary shows, while the stored audit is still its closing one.
    const run = ctx.afterRun ? ctx.lastRun : null;
    const before = run && tally(run.before);
    const after = run && tally(run.after);
    const will = listParts(i18n, "Part", PLAN, fixSummary);
    const why = {
      [A.STATUS.FLAGGED]: t("ASSAYER.Why.flagged"),
      [A.STATUS.FIXABLE]: run
        ? t("ASSAYER.Why.fixableRun", { actors: count("Actor", Math.max(0, after.compliant - before.compliant)), skipped: n(run.skipped) })
        : will ? t("ASSAYER.Why.fixable", { parts: will }) : t("ASSAYER.Foot.nothing"),
      [A.STATUS.COMPLIANT]: t("ASSAYER.Why.compliant")
    };
    const was = (status) => {
      if (!run) return "";
      return after[status] === before[status] ? t("ASSAYER.Unchanged") : t("ASSAYER.Was", { n: n(before[status]) });
    };

    // Collapse actors that share a name and kind into one chip with a count;
    // it opens the first of them and its tooltip lists every uuid.
    const chips = (actors) => {
      const runs = [];
      for (const a of actors) {
        const last = runs.at(-1);
        if (last && last.name === a.name && last.kind === a.kind) last.uuids.push(a.uuid);
        else runs.push({ uuid: a.uuid, name: a.name, kind: a.kind, uuids: [a.uuid] });
      }
      return runs.map(({ uuids, ...chip }) => ({
        ...chip,
        marker: marker(chip.kind),
        more: uuids.length > 1 ? n(uuids.length) : "",
        title: uuids.length > 1 ? [t("ASSAYER.SharedName", { n: n(uuids.length) }), ...uuids].join("\n") : chip.uuid
      }));
    };

    const group = (g) => {
      const sentence = SENTENCE.has(g.code);
      const spells = !sentence && g.items.some((i) => i.detail !== null);
      return {
        code: g.code,
        icon: REASON_ICON[g.code] ?? "fa-solid fa-circle-question",
        label: t(g.labelKey, { code: g.code }),
        hint: t(`ASSAYER.Hint.${known(g.code) ? g.code : "unknown"}`),
        fromRun: RUN_CODES.has(g.code),
        fromLabel: RUN_CODES.has(g.code) ? t(ctx.fromRunKey) : "",
        countLead: spells ? details(g.code, sum(g.items)) : count("Actor", g.actorCount),
        countTail: spells ? t("ASSAYER.GroupOn", { actors: count("Actor", g.actorCount) }) : "",
        items: g.items.map((i) => {
          const title = t(i.labelKey, { detail: i.detail ?? "", code: g.code });
          return {
            detail: i.detail,
            heading: sentence ? title : i.detail,
            title,
            actorCount: count("Actor", i.actors.length),
            note: g.code === "no-source" && bracketBase(i.detail) ? t("ASSAYER.BracketNote", { name: bracketBase(i.detail) }) : "",
            chips: chips(i.actors)
          };
        })
      };
    };

    const notes = ctx.notes.map((g) => {
      const spells = g.items.some((i) => i.detail !== null);
      const actors = count("Actor", g.actorCount);
      return {
        label: t(g.labelKey, { code: g.code }),
        summary: spells ? t("ASSAYER.More.note", { spells: count("Spell", sum(g.items)), actors }) : t("ASSAYER.More.noteActors", { actors }),
        rows: g.items.flatMap((i) => (i.detail !== null
          ? [{ name: i.detail, count: n(i.actors.length), marker: null }]
          : i.actors.map((a) => ({ name: a.name, count: "", marker: marker(a.kind) }))))
      };
    });

    const flaggedRepairs = ctx.rows.filter((r) => r.status === A.STATUS.FLAGGED && r.repairs > 0).length;

    return {
      hasAudit: true,
      ...common,
      meta: t("ASSAYER.Meta", {
        at: when.toLocaleString(i18n.lang, { dateStyle: "medium", timeStyle: "short" }),
        npcs: count("Npc", ctx.rows.length)
      }),
      hero: Object.values(A.STATUS).sort((a, b) => rank(a) - rank(b)).map((status) => ({
        status, count: n(counts[status]), zero: counts[status] === 0, label: t(`ASSAYER.Status.${status}`), why: why[status], was: was(status),
        // The way in to the list of what Fix All will change: under the count of the actors it changes.
        open: status === A.STATUS.FIXABLE && fixSummary.actors > 0 ? t("ASSAYER.Preview.Open") : ""
      })),
      spellTotal: count("Spell", ctx.verdicts.reduce((total, v) => total + v.count, 0)),
      verdicts: ctx.verdicts.map((v) => ({ verdict: v.verdict, label: t(v.labelKey), count: n(v.count), nil: v.count === 0 })),
      flow: run ? runFlow(run, t, n, i18n.lang) : flow(ctx.strip, t, n, when, i18n.lang),
      run: runCard(ctx, t, n, count, i18n),
      preview: previewView(ctx, { t, n, count, marker, when }, i18n),
      needsYouHint: t("ASSAYER.NeedsYouHint", { actors: count("FlaggedActor", counts[A.STATUS.FLAGGED]) }),
      // The run's groups first, as the layout heads them.
      groups: [...ctx.runGroups, ...ctx.groups].map(group),
      quiet: ctx.quiet.length ? t("ASSAYER.QuietList", { list: list(ctx.quiet.map((code) => t(`ASSAYER.Quiet.${code}`))) }) : "",
      // Every planned change of the actor, a DC included: the numbers add up to the plan the line above them says.
      fixable: ctx.fixable.map((a) => ({ ...a, marker: marker(a.kind), changes: n(a.repairs) })),
      fixableTitle: t("ASSAYER.More.fixable", { actors: count("FixableActor", ctx.fixable.length) }),
      fixableNote: flaggedRepairs ? t("ASSAYER.More.fixableFlagged", { actors: count("FlaggedActor", flaggedRepairs) }) : "",
      notes,
      compliant: ctx.compliant.map((a) => ({ ...a, marker: marker(a.kind) })),
      compliantTitle: count("CompliantActor", ctx.compliant.length)
    };
  };

  /**
   * The list of what Fix All will change, in words: its heading (the sentence the footer carries, so the two are
   * one count), where it was read from, and a row for each NPC with its chip and its groups. A bonus is written as
   * a signed number; a level as an ordinal.
   * @param {object} ctx  a consoleContext result with an audit
   * @param {{t: Function, n: Function, count: Function, marker: Function, when: Date}} say  the view's own helpers
   * @param {{lang?: string}} i18n
   */
  function previewView(ctx, { t, n, count, marker, when }, i18n) {
    const fs = ctx.fixSummary;
    const { rows, old } = ctx.preview;
    const tag = (text, plain = false) => ({ text, plain });
    const signed = (v) => (Number(v) < 0 ? n(v) : `+${n(v)}`);
    /** What the sheet shows now: a number, or nothing when the plan could not tell (null, or a plan saved before it was kept). */
    const now = (v, format) => (v === null || v === undefined ? "" : format(v));
    const ordinal = (level) => t(`ASSAYER.Preview.Ordinal.${new Intl.PluralRules(i18n.lang, { type: "ordinal" }).select(Number(level) || 0)}`,
      { n: n(level) });
    /** The bonus a plan sets, or clears (""); nothing when it leaves the bonus alone. */
    const bonus = (setBonus, setKey, clearKey) => {
      if (setBonus === null || setBonus === undefined) return [];
      return [tag(setBonus === "" ? t(clearKey) : t(setKey, { bonus: signed(setBonus) }))];
    };
    const blank = { name: "", lv: "", was: "", to: "", tags: [] };
    const item = {
      repair: (i) => ({ ...blank, name: text(i.name), tags: VIAS.has(i.action) ? [tag(t(`ASSAYER.Preview.Via.${i.action}`))] : [] }),
      add: (i) => ({ ...blank, name: text(i.name), tags: [tag(t(`ASSAYER.Preview.Origin.${ORIGINS.has(i.origin) ? i.origin : "other"}`))] }),
      limit: (i) => ({ ...blank, name: text(i.name), tags: [tag(t("ASSAYER.Preview.PerDay", { n: n(i.max) }), true)] }),
      // A level set to none because the text prints no line for it says so, so the GM can tell why it is listed. "override
      // cleared" only where an override is stored: a level the new caster level refills had none.
      slots: (i) => ({ ...blank, lv: t("ASSAYER.Preview.SlotLevel", { ordinal: ordinal(i.level) }), was: n(i.was), to: n(i.to),
        tags: [...(i.clear && !i.refill ? [tag(t("ASSAYER.Preview.Cleared"))] : []), ...(i.unprinted ? [tag(t("ASSAYER.Preview.NonePrinted"))] : [])] }),
      dc: (i) => ({ ...blank, was: now(i.was, n), to: n(i.target),
        tags: [...(i.setAbility ? [tag(t("ASSAYER.Preview.Ability", { ability: text(i.setAbility).toUpperCase() }))] : []),
          ...bonus(i.setBonus, "ASSAYER.Preview.DcBonus", "ASSAYER.Preview.DcBonusCleared")] }),
      attack: (i) => ({ ...blank, was: now(i.was, signed), to: signed(i.target), tags: bonus(i.setBonus, "ASSAYER.Preview.AttackBonus", "ASSAYER.Preview.AttackBonusCleared") }),
      level: (i) => ({ ...blank, was: n(i.was), to: n(i.to) })
    };
    return {
      title: t("ASSAYER.Preview.Title"),
      sentence: fs.actors > 0 ? t("ASSAYER.Preview.Will", willDo(i18n, fs, strong)) : "",
      meta: t("ASSAYER.Preview.Meta", { at: when.toLocaleString(i18n.lang, { dateStyle: "medium", timeStyle: "short" }) }),
      // An audit from before the list was kept is missing it, which is not the same as nothing to change.
      empty: rows.length ? "" : t(old ? "ASSAYER.Preview.Old" : "ASSAYER.Preview.None"),
      rows: rows.map((row) => ({
        uuid: row.uuid,
        name: row.name,
        status: row.status,
        marker: marker(row.kind),
        title: row.kind === "token" ? [row.uuid, t("ASSAYER.Preview.TokenNote")].join("\n") : row.uuid,
        changes: count("Change", row.groups.reduce((total, g) => total + g.items.length, 0)),
        stays: row.status === A.STATUS.FLAGGED ? t("ASSAYER.Preview.StaysFlagged") : "",
        groups: row.groups.map((g) => ({ key: g.key, label: t(`ASSAYER.Preview.Group.${g.key}`), icon: PREVIEW_ICON[g.key], items: g.items.map(item[g.key]) }))
      }))
    };
  }

  /**
   * The footer: the line between Audit and the two run buttons (as HTML,
   * its counts in bold and escaped), and whether each button is on.
   */
  function footer(ctx, t, count, list, i18n) {
    const fs = ctx.fixSummary;
    const apiChanged = ctx.notices.includes("cpr-api-changed");
    const live = ctx.liveElsewhere ? t("ASSAYER.Foot.liveElsewhere") : "";
    const fixOff = apiChanged ? t("ASSAYER.Foot.apiChanged")
      : live || (!ctx.hasAudit ? t("ASSAYER.Fix.NoAudit") : fs.actors === 0 ? t("ASSAYER.Foot.nothing") : "");
    const run = ctx.lastRun;
    // A run that changed nothing, with no earlier run to hand the revert point back to, is stored as
    // reverted, though no revert ever ran: it has no `reverted` record and wrote nothing.
    const changedNothing = run?.state === "reverted" && run.reverted === null
      && run.written.cpr + run.written.srd + run.written.dc + run.written.added + run.written.uses + run.written.slots === 0;
    const revertTitle = ctx.canRevert ? "ASSAYER.Revert.Ready"
      : changedNothing ? "ASSAYER.Revert.Nothing"
        : run?.state === "reverted" ? "ASSAYER.Revert.Reverted" : "ASSAYER.Revert.None";
    const bold = (noun, v) => strong(count(noun, v));
    let html = "";
    // With no audit the body already says to run one, so the line stays empty unless something is wrong.
    if (apiChanged || live || (ctx.hasAudit && fixOff)) html = escapeHTML(fixOff);
    else if (ctx.hasAudit && ctx.afterRun) {
      const repairs = [["Spell", fs.spells], ["SpellToAdd", fs.adds], ["LimitToCorrect", fs.uses], ["SlotCorrection", fs.slots],
        ["SaveDC", fs.dcs]].filter(([, v]) => v).map(([noun, v]) => bold(noun, v));
      html = t("ASSAYER.Foot.retry", { repairs: list(repairs), actors: bold("Actor", fs.actors) });
    } else if (ctx.hasAudit) {
      html = t("ASSAYER.Foot.ready", willDo(i18n, fs, strong));
    }
    return {
      foot: { off: apiChanged, html },
      buttons: {
        audit: { disabled: ctx.busy },
        fix: { disabled: ctx.busy || !ctx.canFix, title: fixOff || t("ASSAYER.Fix.Ready") },
        revert: { disabled: ctx.busy || !ctx.canRevert, title: live || t(revertTitle) }
      }
    };
  }

  /**
   * The last run's card: what it wrote, what it skipped, what else it added and
   * corrected (a sentence, as the four figures keep their places), its snapshot,
   * how many earlier runs Revert can undo after it, and a later Fix All that
   * changed nothing, if one handed the revert point back to it. Only for a
   * run that finished.
   */
  function runCard(ctx, t, n, count, i18n) {
    const run = ctx.lastRun;
    if (run?.state !== "done") return null;
    const { noop } = run;
    const lang = i18n.lang;
    const also = listParts(i18n, "Did", ALSO, run.written);
    return {
      at: dateTime(run.at, lang),
      figures: [
        { n: n(run.written.cpr), label: t("ASSAYER.Run.cpr"), skip: false },
        { n: n(run.written.srd), label: t("ASSAYER.Run.srd"), skip: false },
        { n: n(run.written.dc), label: t("ASSAYER.Run.dc"), skip: false },
        // Once a later audit has replaced the run's own, its skips are no longer flagged below.
        { n: n(run.skipped), label: t(ctx.afterRun ? "ASSAYER.Run.skipped" : "ASSAYER.Run.skippedEarlier"), skip: true }
      ],
      also: also ? t("ASSAYER.Run.also", { did: also }) : "",
      path: run.snapshotPath,
      earlier: ctx.earlierRuns > 0 ? t("ASSAYER.Run.earlier", { runs: count("EarlierRun", ctx.earlierRuns) }) : "",
      noop: noop ? t(noop.skipped ? "ASSAYER.Run.noopSkipped" : "ASSAYER.Run.noop",
        { at: dateTime(noop.at, lang), repairs: count("Repair", noop.skipped) }) : "",
      // The "Fixed" stamp: only on a run that changed something.
      fixed: Object.values(run.written).some((v) => v > 0)
    };
  }

  /**
   * The "now" and "after Fix All" bars, as percentage segments, and the
   * bands between them in the link's 1000-unit viewBox. Null with no actors.
   */
  function flow(strip, t, n, when, lang) {
    const { now, after } = strip;
    const total = now.flagged + now.fixable + now.compliant;
    if (!total) return null;
    const compliantTitle = t("ASSAYER.Strip.compliant", { n: n(now.compliant) });
    const gained = after.compliant - now.compliant;
    const afterBar = barOf(total, [
      ["flagged", after.flagged, t("ASSAYER.Strip.stillFlagged", { n: n(after.flagged) })],
      ["gained", gained, t("ASSAYER.Strip.gained", { n: n(gained) })],
      ["compliant", now.compliant, n(now.compliant), compliantTitle]
    ]);
    return {
      now: barOf(total, [
        ["flagged", now.flagged, t("ASSAYER.Strip.flagged", { n: n(now.flagged) })],
        ["fixable", now.fixable, t("ASSAYER.Strip.fixable", { n: n(now.fixable) })],
        ["compliant", now.compliant, n(now.compliant), compliantTitle]
      ]),
      after: afterBar,
      bands: bandsOf(afterBar, total),
      nowLabel: t("ASSAYER.Strip.now"),
      nowWhen: t("ASSAYER.Strip.nowWhen", { time: when.toLocaleTimeString(lang, { timeStyle: "short" }) }),
      afterLabel: t("ASSAYER.Strip.after"),
      afterWhen: t("ASSAYER.Strip.afterWhen"),
      aria: t("ASSAYER.Strip.aria", {
        flagged: n(now.flagged), fixable: n(now.fixable), compliant: n(now.compliant), after: n(after.compliant)
      })
    };
  }

  /**
   * The strip after a run: its opening audit's counts over its closing
   * audit's. Below, the actors that were flagged and still are, then those
   * the run's skips newly flagged, any still fixable, those the run made
   * compliant, and those that already were. Null when either side is empty.
   */
  function runFlow(run, t, n, lang) {
    const before = tally(run.before);
    const after = tally(run.after);
    const total = (c) => c.flagged + c.fixable + c.compliant;
    if (!total(before) || !total(after)) return null;
    const stillFlagged = Math.min(before.flagged, after.flagged);
    const gained = Math.max(0, after.compliant - before.compliant);
    const compliant = (v) => [n(v), t("ASSAYER.Strip.compliant", { n: n(v) })];
    const afterBar = barOf(total(after), [
      ["flagged", stillFlagged, t("ASSAYER.Strip.flagged", { n: n(stillFlagged) })],
      ["newflag", after.flagged - stillFlagged, t("ASSAYER.Strip.newlyFlagged", { n: n(after.flagged - stillFlagged) })],
      ["fixable", after.fixable, t("ASSAYER.Strip.fixable", { n: n(after.fixable) })],
      ["gained", gained, t("ASSAYER.Strip.nowCompliant", { n: n(gained) })],
      ["compliant", after.compliant - gained, ...compliant(after.compliant - gained)]
    ]);
    return {
      now: barOf(total(before), [
        ["flagged", before.flagged, t("ASSAYER.Strip.flagged", { n: n(before.flagged) })],
        ["fixable", before.fixable, t("ASSAYER.Strip.fixable", { n: n(before.fixable) })],
        ["compliant", before.compliant, ...compliant(before.compliant)]
      ]),
      after: afterBar,
      bands: bandsOf(afterBar, total(after)),
      nowLabel: t("ASSAYER.Strip.before"),
      nowWhen: "",
      afterLabel: t("ASSAYER.Strip.afterRun"),
      afterWhen: dateTime(run.at, lang),
      aria: t("ASSAYER.Strip.runAria", {
        flagged: n(before.flagged), fixable: n(before.fixable), compliant: n(before.compliant),
        afterFlagged: n(after.flagged), afterFixable: n(after.fixable), afterCompliant: n(after.compliant)
      })
    };
  }

  /** What console.js borrows from here: the run reading and the words its notices and confirms are built from. */
  A.consoleKit = Object.freeze({ ALSO, DID, dateTime, escapeHTML, listParts, num, plural, revertibleRun, strong, willDo });
})();
