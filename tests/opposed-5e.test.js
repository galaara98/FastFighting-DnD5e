/**
 * The SRD 5.1's (2014) contests (core API 43): Grapple and Shove are the shover's Athletics against the target's own
 * roll, its better of Athletics and Acrobatics, and escaping a grapple is the escaper's check against the grappler's
 * own Athletics roll. "If the contest results in a tie, the situation remains the same": the one acting has to win it.
 * Under the 2024 rules they stay saves and a DC.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { Dnd5eAdapter } from "../scripts/adapter.js";
import { dnd5eRules } from "../scripts/rules.js";
import { breakFree } from "../scripts/holds.js";

const listOf = list => Object.assign(list, { get: id => list.find(i => i.id === id), getName: name => list.find(i => i.name === name) });
const replaceFormulaData = (formula, data) => String(formula).replace(/@([a-z.0-9_-]+)/gi, (m, term) => String(term.split(".").reduce((o, k) => o?.[k], data) ?? 0));

/** An actor as dnd5e prepares one, with only what these tests look at: Athletics +5. */
function actorOf() {
  return {
    id: "actor", uuid: "Actor.actor", type: "npc", name: "actor", img: "", flags: {}, statuses: new Set(), appliedEffects: [], classes: {},
    items: listOf([]), getRollData: () => ({}), toObject() { return { name: this.name }; },
    system: {
      abilities: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map(k => [k, { value: 10, mod: k === "str" ? 3 : 0, save: 0 }])),
      attributes: { hp: { value: 20, max: 20, temp: 0 }, ac: { value: 12 }, movement: { walk: 30, units: "ft" }, senses: {}, death: {}, spell: { dc: 14 } },
      details: { cr: 1, level: 1, type: { value: "humanoid" } },
      skills: { ath: { total: 5, passive: 15 }, acr: { total: 0, passive: 10 }, ste: { total: 1 }, prc: { total: 1, passive: 11 }, ins: { total: 1, passive: 11 } },
      traits: { size: "med", languages: { value: new Set() }, di: {}, dr: {}, dv: {}, ci: {} },
      resources: {}, currency: {}, spells: {}
    }
  };
}
const world = version => { globalThis.game.settings = { get: (ns, key) => (ns === "dnd5e" && key === "rulesVersion" ? version : undefined) }; };
const optionsOf = async () => {
  const actions = (await new Dnd5eAdapter().toCombatantSpec({ id: "token", name: "actor", actor: actorOf() })).actions;
  return Object.fromEntries(["shove", "shove-prone", "grapple"].map(k => [k, actions.find(a => a.id === `actor.${k}`)]));
};

let settings;
beforeEach(() => { globalThis.Roll = { replaceFormulaData }; settings = globalThis.game.settings; });
afterEach(() => { delete globalThis.Roll; globalThis.game.settings = settings; });

describe("Grapple and Shove", () => {
  test("2014: a contest, its Athletics against the target's own roll; won, what it does", async () => {
    world("legacy");
    const o = await optionsOf();
    for ( const a of Object.values(o) ) {
      expect(a.check).toMatchObject({ mod: 5, against: "contest" });
      expect(a.save).toBeUndefined();
    }
    expect(o.shove.onHit[2]).toMatchObject({ move: { kind: "push", feet: 5 } });
    expect(o.grapple.onHit[2]).toMatchObject({ grab: true });
    expect(o.grapple.onHit[1]).toBeNull();
  });

  test("2024: the target's Strength or Dexterity save, as before", async () => {
    world("modern");
    const o = await optionsOf();
    expect(o.grapple.save).toMatchObject({ type: ["str", "dex"] });
    expect(o.grapple.check).toBeUndefined();
  });
});

describe("the target's side of a contest", () => {
  const unit = (spec = {}) => ({ spec: { escapeWork: { mod: 6, ath: 2, acr: 6, str: 1, dex: 4 }, ...spec } });

  test("2014: its better of Athletics and Acrobatics, a tie to it; 2024, none", () => {
    expect(dnd5eRules.opposed(unit({ rulesVersion: "legacy" }), "contest")).toEqual({ mod: 6, ties: "defender" });
    expect(dnd5eRules.opposed(unit({ rulesVersion: "modern" }), "contest")).toBeNull();
    expect(dnd5eRules.opposed(unit({ rulesVersion: "legacy" }), "will")).toBeNull();
  });

  test("before core API 43: its better as a DC to beat", () => {
    expect(dnd5eRules.defenseDc(unit(), "contest")).toBe(17);
    expect(dnd5eRules.defenseDc(unit(), "will")).toBeNull();
  });
});

describe("escaping a 2014 grapple", () => {
  /** Dice that come up as told, in turn (the last over and over). */
  const dice = (...rolls) => ({ die: () => (rolls.length > 1 ? rolls.shift() : rolls[0]) });
  const unit = (id, side, spec = {}) => ({ id, side, status: "standing", conds: {}, effects: [], adjacent: new Set(), spec: { level: 1, rulesVersion: "legacy", ...spec } });
  const runOf = (units, rng) => ({ prep: { rules: dnd5eRules, sides: {} }, rng, units, byId: new Map(units.map(u => [u.id, u])) });
  const pair = () => [unit("hero", "friendly", { escapeWork: { mod: 6, ath: 2, acr: 6, str: 1, dex: 4 } }), unit("ogre", "hostile", { escapeWork: { mod: 5, ath: 5, acr: 0, str: 4, dex: 0 } })];

  test("against the grappler's own Athletics roll, made now: the escaper has to beat it", () => {
    // (The ogre rolls 10 + 5 = 15; the hero needs 16.)
    let [hero, ogre] = pair();
    expect(breakFree(runOf([hero, ogre], dice(10, 12)), hero, { key: "grabbed", byId: "ogre", dc: 15 })).toMatchObject({ success: true, total: 18, dc: 16 });
    [hero, ogre] = pair();
    expect(breakFree(runOf([hero, ogre], dice(10, 9)), hero, { key: "grabbed", byId: "ogre", dc: 15 })).toMatchObject({ success: false, total: 15, dc: 16 });
  });

  test("2024: the grab's escape DC, as before", () => {
    const [hero, ogre] = pair();
    hero.spec.rulesVersion = ogre.spec.rulesVersion = "modern";
    expect(breakFree(runOf([hero, ogre], dice(9)), hero, { key: "grabbed", byId: "ogre", dc: 15 })).toMatchObject({ success: true, total: 15, dc: 15 });
  });
});
