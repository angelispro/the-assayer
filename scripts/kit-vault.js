/**
 * The kit's GM vault (2026-12-12). Every world document, setting, flag and whisper reaches every player's browser in
 * Foundry, so GM-only data lives here instead: JSON files in worlds/<world>/kit-vault/. A Player cannot browse the server's
 * files (FILES_BROWSE is Trusted and up by default), so cannot find a name. Only a Gamemaster's screen reads or writes the
 * vault. This file is shared, byte for byte, by every kit module that keeps secrets; the newest copy loaded wins.
 *
 *   await KitVault.read(key)          -> the stored value, or null when there is none (GM only)
 *   await KitVault.write(key, value)  -> true once the file is on the server (GM only; the latest of several writes wins)
 *   KitVault.usable()                 -> this screen may use the vault (a GM with upload and browse rights)
 *
 * Version 2 (2026-12-12): media-optimizer renamed every upload with String#slugify (lowercase, "--" made "-"), so version 1
 * names (`<key>--<random hex>.json`) came back under other names and could not be found again. Now:
 *  - a file is `k<hex of the key's UTF-8>x<random hex>.json`, only lowercase letters, digits and one dot, which slugify
 *    leaves as it is. A key over 100 bytes is `h<hex of its first 40 bytes><hash of the whole key>x<random hex>.json`, so a
 *    name stays under 255 characters;
 *  - uploads ask media-optimizer to stand aside (CONFIG.SUPPRESS_MEDIA_OPTIMIZER), and the listing keeps the path the
 *    server answered with, which must read back as the same key;
 *  - version 1 files are still read; a version 2 file of the same key wins, and every write makes a version 2 file.
 *    Slugified leftovers of failed version 1 writes (no "--" left in them) are never read: they hold writes that failed.
 *
 * Version 3 (2026-12-15): in a new world two modules make their first files at the same moment. A listing one of them began
 * before the other's file was there could be taken as the answer to a later question, so the file just written seemed lost
 * (Bestiary then kept its whole book in the setting), or the same key got a second file. Now a listing begun before forget()
 * or before a file was saved is never used for a question asked after it.
 */
(() => {
  const VERSION = 3;
  if ((globalThis.KitVault?.version ?? 0) >= VERSION) return;

  const dir = () => `worlds/${game.world?.id}/kit-vault`;
  const picker = () => foundry.applications.apps.FilePicker.implementation;
  const safeKey = (key) => String(key ?? "").replace(/[^A-Za-z0-9._-]/g, "_");
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const randomName = () => {
    const bytes = new Uint8Array(18);
    globalThis.crypto.getRandomValues(bytes);
    return hex(bytes);
  };
  /** Two 32-bit FNV-style passes over the bytes, as 16 hex digits: only to tell long keys apart, never a secret. */
  const hash = (bytes) => {
    let a = 0x811c9dc5, b = 0x9747b28c;
    for (const x of bytes) { a = Math.imul(a ^ x, 0x01000193); b = Math.imul(b ^ x, 0x5bd1e995); b ^= b >>> 15; }
    return hex([a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255, b >>> 24, (b >>> 16) & 255, (b >>> 8) & 255, b & 255]);
  };
  /** A key's part of a version 2 name: "k" + its UTF-8 in hex, or for a long key "h" + its start and a hash of it all. */
  const idOf = (k) => {
    const bytes = new TextEncoder().encode(k);
    return bytes.length <= 100 ? `k${hex(bytes)}` : `h${hex(bytes.subarray(0, 40))}${hash(bytes)}`;
  };
  const V2 = /^([kh][0-9a-f]+)x[0-9a-f]{16,}\.json$/;
  const V1 = /^(.+)--[0-9a-f]{16,}\.json$/;
  const fileOf = (path) => { try { return decodeURIComponent(String(path).split("?")[0].split("/").pop() ?? ""); } catch { return ""; } };

  let names = null;     // { v2: Map id -> path, v1: Map key -> path }, read once by browsing
  let listing = null;   // the browse in flight
  const pending = new Map(); // key -> { value, waiters } for writes coalesced behind one in flight
  const inFlight = new Map(); // key -> promise of the upload running now

  const usable = () => {
    const u = game.user;
    if (!u?.isGM) return false;
    try { return u.can("FILES_UPLOAD") && u.can("FILES_BROWSE"); } catch { return true; }
  };

  const ensureDir = async () => {
    try { await picker().createDirectory("data", dir(), {}); }
    catch (err) { if (!/exist/i.test(String(err?.message ?? err))) throw err; }
  };

  const list = () => {
    if (names) return Promise.resolve(names);
    if (listing) return listing;
    const run = (async () => {
      const found = { v2: new Map(), v1: new Map() };
      try {
        const res = await picker().browse("data", dir());
        for (const path of res?.files ?? []) {
          const file = fileOf(path);
          let m = file.match(V2);
          if (m) { if (!found.v2.has(m[1])) found.v2.set(m[1], path); continue; }
          m = file.match(V1);
          if (m && !found.v1.has(m[1])) found.v1.set(m[1], path);
        }
      } catch (err) {
        // No folder yet means no vault yet; anything else is a real failure the caller should hear about.
        if (!/does not exist|not exist|ENOENT|no such/i.test(String(err?.message ?? err))) { if (listing === run) listing = null; throw err; }
      }
      // Begun before a forget() or a save: right for whoever asked then, never kept for later.
      if (listing === run) { names = found; listing = null; }
      return found;
    })();
    listing = run;
    return run;
  };

  /** A key's file: the version 2 one when there is one, else a version 1 one. */
  const pathOf = (all, k) => all.v2.get(idOf(k)) ?? all.v1.get(k) ?? null;

  const read = async (key) => {
    if (!usable()) return null;
    const k = safeKey(key);
    const path = pathOf(await list(), k);
    if (!path) return null;
    const url = `${path}${path.includes("?") ? "&" : "?"}v=${Date.now()}`;
    const res = await globalThis.fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`kit vault: ${k} answered ${res.status}`);
    return await res.json();
  };

  /**
   * FilePicker.upload with media-optimizer told to stand aside. Its libWrapper wrapper reads the flag on its first line,
   * before it awaits anything, so the flag is set only while the call starts, then put back as it was. A wrapper of another
   * module that awaited before calling on would reach media-optimizer after that; none in the kit or on the owner's world
   * wraps upload (checked 2026-12-12), and the name is slug-proof besides, so a renamed file would still be found.
   */
  const send = (...args) => {
    const C = globalThis.CONFIG ?? {};
    const had = Object.prototype.hasOwnProperty.call(C, "SUPPRESS_MEDIA_OPTIMIZER"), was = C.SUPPRESS_MEDIA_OPTIMIZER;
    C.SUPPRESS_MEDIA_OPTIMIZER = true;
    try { return picker().upload(...args); }
    finally { if (had) C.SUPPRESS_MEDIA_OPTIMIZER = was; else delete C.SUPPRESS_MEDIA_OPTIMIZER; }
  };

  const upload = async (k, value) => {
    await ensureDir();
    const id = idOf(k);
    let all = await list();
    // Before making a new file, look again: another Gamemaster's screen may have made this key's file since.
    if (!all.v2.has(id)) { forget(); all = await list(); }
    // A version 2 file is written over; a version 1 file is left, and the new version 2 file is read from now on.
    const path = all.v2.get(id);
    const name = path ? fileOf(path) : `${id}x${randomName()}.json`;
    const file = new File([JSON.stringify(value)], name, { type: "application/json" });
    const res = await send("data", dir(), file, {}, { notify: false });
    // FilePicker answers a refused upload with an object that has no path.
    if (!res?.path) throw new Error(`kit vault: ${k} was not saved (${res?.message ?? res?.error ?? "upload refused"})`);
    // The name the server kept, not the one asked for; one that would not be found again after a reload is a failure.
    if (fileOf(res.path).match(V2)?.[1] !== id) throw new Error(`kit vault: ${k} was saved as ${fileOf(res.path)}, which the vault cannot find again`);
    all.v2.set(id, res.path);
    names?.v2.set(id, res.path);
    listing = null;
    return true;
  };

  /** Writes one key. A write made while another of the same key is uploading waits, and only the newest value goes up. */
  const write = (key, value) => {
    if (!usable()) return Promise.reject(new Error("kit vault: only a Gamemaster may write"));
    const k = safeKey(key);
    if (inFlight.has(k)) {
      const slot = pending.get(k) ?? { value, waiters: [] };
      slot.value = value;
      pending.set(k, slot);
      return new Promise((resolve, reject) => slot.waiters.push({ resolve, reject }));
    }
    const run = upload(k, value).finally(() => {
      inFlight.delete(k);
      const next = pending.get(k);
      if (!next) return;
      pending.delete(k);
      write(key, next.value).then((v) => next.waiters.forEach((w) => w.resolve(v)), (e) => next.waiters.forEach((w) => w.reject(e)));
    });
    inFlight.set(k, run);
    return run;
  };

  /** Forget the folder listing (another GM may have made a file since). */
  const forget = () => { names = null; listing = null; };

  globalThis.KitVault = Object.freeze({ version: VERSION, read, write, usable, forget, dir });
})();
