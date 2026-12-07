const API_ROOT = "https://tibiatools.io/api/v1";
const STORAGE_KEY = "tibiapalDamageBuildV2";
const LEGACY_STORAGE_KEY = "tibiapalDamageBuildV1";
const BUILD_META_KEY = "tibiapalDamageBuildMetaV1";
const METADATA_CACHE_KEY = "tibiapalDamageMetadataCacheV1";
// Vocations/weapons/spells/etc. barely change - refetching all 9 endpoints on every single
// page view was hammering the TibiaTools API for no reason. Cache them for a while instead.
const METADATA_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
// Critical hit chance / extra critical damage a build is assumed to already have before any
// wheel/proficiency/stance bonus is added on top by the perks the calculator sends. Which of
// these three a build gets is decided by its weapon - see critProfileForWeapon().
//  - powerful:  a Powerful Strike (critical hit) imbuement, which is what ~every build runs.
//  - intricate: the strongest Strike a low-level wand/rod can take.
//  - none:      the game's inherent critical hit, for weapons that take no Strike at all.
const CRIT_PROFILES = {
  powerful: { chance: 10, damage: 50, label: "Powerful Strike" },
  intricate: { chance: 10, damage: 25, label: "Intricate Strike (highest this wand/rod takes)" },
  none: { chance: 5, damage: 10, label: "no Strike imbuement possible" },
};
const BASE_CRIT_CHANCE = CRIT_PROFILES.powerful.chance;
const BASE_CRIT_DAMAGE = CRIT_PROFILES.powerful.damage;
const DEFAULT_PALADIN_MAGIC_LEVEL = 35;
const DEFAULT_CASTER_MAGIC_LEVEL = 120;
// Default skill for a fresh build, pre-filled to a value that already includes
// that vocation's pure +skill stance bonus (Blood Rage / Sharpshooter / Virtue of Justice).
const DEFAULT_SKILL_BY_VOCATION = { knight: 160, paladin: 180, monk: 140 };
// A weapon proficiency's "combat skill scaling" perks (Type 25/26) name the skill they scale off
// in `skillId`, by CIP's own skill ids. It is usually the weapon's own fighting skill - which the
// Character section already asks for - but around seventy weapons scale off a different one:
// every eldritch/gilded eldritch/naga/amber/crypt hybrid and a dozen classics (thaian sword,
// solar axe, magic longsword, ...) off Magic Level, the enlightenment staves and a few other
// clubs off Fist Fighting, the falcon set and summerblade/winterblade off Shielding, the
// shimmer/inferniarch set off Fishing, and a handful of one-offs (the ironworker, ravenwing,
// broken Iks spear, incredible mumpiz slayer) off another weapon skill entirely.
//
// Reading the weapon's own skill for all of them credited e.g. the eldritch bow's "+15% of your
// Magic Level as extra damage for your spells" as 15% of distance fighting - 25.5 extra damage
// per hit at skill 170 instead of 4.35 at magic level 29 - which was enough to flip an A/B
// comparison against the bow of destruction.
// A row with no `skillId` at all (a reshaped "% of your highest combat skill" perk) keeps falling
// back to the weapon's own skill.
const PROFICIENCY_SKILLS = { 1: "magic", 6: "shield", 7: "distance", 8: "sword", 9: "club", 10: "axe", 11: "fist", 13: "fishing" };
// The skill the Character section's one skill field stands for. A knight's axe, club and sword
// are the same field - they only ever train the one their weapon uses - so a row naming any of
// them is credited against whatever the equipped weapon swings with, which is exactly what the
// API reads `stats.skill` as. Same for a paladin's distance and a monk's fist.
const MAIN_SKILLS_BY_VOCATION = {
  knight: ["axe", "club", "sword"], paladin: ["distance"], monk: ["fist"], druid: ["magic"], sorcerer: ["magic"],
};
// What a skill nobody in that vocation trains is worth: a knight's fist fighting on an amber
// staff, anyone's fishing on a shimmer weapon, a paladin's sword fighting on the ironworker. All
// of them sit at or near the untrained floor, and none is worth six more fields in the Character
// section that nobody would fill in - so they all count as a base 10.
// Shielding is the exception: every vocation has a real one, so it keeps its own input
// (see renderShieldingField).
const DEFAULT_OFF_SKILL = 10;
// Magic level is the other exception, for the vocations whose Character section never shows the
// field. A knight or monk still has one, and 21 knight weapons and 9 monk ones scale real damage
// off it - the whole eldritch/gilded eldritch/naga/crypt line plus a dozen classics, at up to
// +200% of it on a magic longsword - so the generic floor above is too blunt for it. A monk's
// runs far higher than a knight's, hence the two values rather than one shared floor.
// Paladins and casters never reach this: they type their own magic level, and damageRequest
// sends it for them.
const OFF_MAGIC_LEVEL_BY_VOCATION = { knight: 12, monk: 50 };
// Runic Mastery's base magic level (without buffs) is pre-filled as this share of the magic level
// typed in the Character section, until the user enters their own (see renderRunicMasteryField).
const BASE_MAGIC_LEVEL_SHARE = 0.8;
// The API stat each skill is scored against, by the same names weaponSkillKind() returns.
const SKILL_STATS = { axe: "axe", club: "club", sword: "sword", fist: "fist", distance: "distance", magic: "magicLevel", shield: "shielding", fishing: "fishing" };
const SKILL_SCALING_SUFFIX = "-percent-extra";
// Pre-filled so the field is useful the moment it appears: a typical end-game shielding skill
// for the vocation, which most builds only have to nudge. Same idea as DEFAULT_SKILL_BY_VOCATION.
const DEFAULT_SHIELDING_BY_VOCATION = { knight: 110, paladin: 110, druid: 30, sorcerer: 30, monk: 70 };
const defaultShielding = (vocation) => DEFAULT_SHIELDING_BY_VOCATION[vocation] ?? DEFAULT_SHIELDING_BY_VOCATION.knight;
const META_RESOURCES = ["vocations", "stances", "weapons", "ammo", "shields", "perks", "spells", "creatures", "charms"];
const FANDOM_ICON_ALIASES = { "exec-throw": "executioner-s-throw", "hells-core": "hell-s-core" };

// Elemental attack imbuements (Scorch/Frost/Electrify/Venom/Reap) convert a share of a weapon's
// physical damage into an element, which is what makes them matter against creature resistances.
// Both values are enums the damage API validates, so anything outside these lists is dropped
// rather than sent - an unknown/invalid stats field 400s the whole calculation.
// The API only applies them to physical single-target weapons; a natively elemental weapon
// (e.g. Amber Axe, which is pure ice) ignores the conversion server-side.
const IMBUEMENT_ELEMENTS = ["fire", "ice", "energy", "earth", "death"];
const IMBUEMENT_VALUES = [0.1, 0.25, 0.5]; // Basic / Intricate / Powerful
const DEFAULT_IMBUEMENT_VALUE = 0.5;

// Onslaught, the forge tier bonus of a weapon: a "Fatal Hit" chance for 60% bonus damage, which
// the damage API takes as `stats.fatalChance` (a percentage, e.g. 9.05). The chance is fixed per
// weapon tier - indexed by tier, so tier 0 (an unforged weapon) is 0.
// Source: https://tibia.fandom.com/wiki/Onslaught
const ONSLAUGHT_CHANCE_BY_TIER = [0, 0.5, 1.05, 1.7, 2.45, 3.3, 4.25, 5.3, 6.45, 7.7, 9.05];
const MAX_WEAPON_TIER = ONSLAUGHT_CHANCE_BY_TIER.length - 1;

// Stances the damage API marks non-selectable ("only selectable stances affect damage"),
// but whose skill/magic-level boost we can apply client-side to the stat we already send.
// These ids are applied locally and are NOT forwarded to the API as stanceIds.
// `multiplier` scales the stance's own stat; `addFromStat`/`addFactor` add a share of a
// different stat on top (e.g. Divine Defiance turning distance fighting into magic level).
// `asPerks` sends the stance's gain as those flat perks instead of raising the stat itself,
// for a boost that only covers some elements: `stats.magicLevel` applies to every spell, while
// the API's "+ ice/earth magic level" perks are scoped to their element.
const LOCAL_STANCE_MODS = {
  4: { stat: "magicLevel", addFromStat: "skill", addFactor: 0.06, note: "+6% distance as holy magic level" }, // Divine Defiance (paladin)
  10: { stat: "magicLevel", multiplier: 1.10, asPerks: [41, 29], note: "+10% magic level for ice/earth damage" }, // Elemental Synthesis (druid): + ice / + earth magic level
};

// Pure +skill stances (a flat % boost to the same skill the calculator already asks for)
// aren't shown as a toggle at all - the user is expected to type their skill value with
// the bonus already baked in, same as any other passive skill increase.
const PURE_SKILL_STANCE_IDS = new Set([
  1,  // Blood Rage (knight, +30% skill)
  3,  // Sharpshooter (paladin, +32% distance)
  12, // Virtue of Justice (monk, +8% fist fighting)
]);

// Stances the API marks selectable but which are purely defensive and never affect damage output.
const NON_DAMAGE_STANCE_IDS = new Set([
  14, // Virtue of Sustain (monk, healing/defense stance)
]);

// Planner effects that only ever affect healing. They have to be recognised explicitly because
// their wording is one word away from the damage version ("+200% of your Magic Level as extra
// healing for your spells" vs "% magic level as extra damage for spells"), which is close
// enough for mapPlannerEffect's fuzzy name match to treat a Sanguine bow's healing scaling as
// a triple-damage spell perk. The same guard drops the wheel's "Healing Magic Level" row,
// which was otherwise counted as plain "+ magic level".
const HEALING_ONLY_PROFICIENCY_TYPES = new Set([27]); // Combat skill scaling for healing
const HEALING_SPELL_AUGMENT_TYPE = 3; // Type 5 (Spell augmentation) variant "+X% healing for <spell>"

function isHealingOnlyEffect(effect) {
  const type = Number(effect.type);
  if (HEALING_ONLY_PROFICIENCY_TYPES.has(type)) return true;
  if (type === 5 && Number(effect.augmentType) === HEALING_SPELL_AUGMENT_TYPE) return true;
  const text = normalized(effectText(effect));
  return /healing/.test(text) && !/damage/.test(text);
}

// A gem's "Revelation Mastery <perk>" row is promotion points towards that revelation perk's
// domain, not a bonus of its own - the wheel bridge already counts them into the perk's
// "Stage N" summary row. Its name alone fully covers the API's staged perk of the same name
// (Ascetic, Combat Mastery, Lord of Destruction), so mapPlannerEffect's fuzzy match used to take
// "+225 Ascetic" as Ascetic stage 225 and multiply every harmony spender by an order of magnitude.
function isRevelationMasteryEffect(effect) {
  return /^revelation mastery\b/.test(plainName(effect?.name));
}

// The API is renaming `perk.scope` (a string) to `perk.scopes` (an array). Every existing perk
// becomes a one-element array; only the hidden Master of Flames/Thunder/Decay perks carry two.
// Multi-scope is an AND - ["spell", "fire"] is fire damage dealt by spells - so a perk answers
// to a lookup for either of its scopes, never the reverse: nothing here asks for a scope pair.
// Both shapes stay readable because /meta is cached for METADATA_CACHE_TTL_MS, so a browser can
// hold pre-rename metadata for hours after the API switches (and a stale CDN the other way).
function perkScopes(perk) {
  if (Array.isArray(perk?.scopes)) return perk.scopes;
  return perk?.scope == null ? [] : [perk.scope];
}

function perkHasScope(perk, scope) {
  return scope != null && perkScopes(perk).includes(scope);
}

// Flat +skill / +magic level bonuses a planner grants unconditionally - the wheel's dedication
// perks and gem basic mods, the weapon proficiency's skill boosts - are deliberately treated as
// dead perks: the calculator asks for the skill straight off the character sheet, which already
// shows those bonuses, so mapping them would count them twice. Same reasoning as
// PURE_SKILL_STANCE_IDS above.
// Two things deliberately stay live: element-scoped magic level (e.g. "+3 holy magic level"),
// which is a hidden per-element stat the character sheet never shows, and the situational
// skill perks (Battle Instinct, Positional Tactics), which only apply while their condition
// holds and so can't be baked into a typed-in skill value - those never reach mapPlannerEffect.
const CHARACTER_SHEET_SKILL_BONUS_TYPES = new Set([
  "axe-fighting", "club-fighting", "sword-fighting", "fist-fighting", "distance-fighting", "magic-level",
]);
// The API used to scope these perks "all" and now scopes them "character". Matching only "all"
// let every planner's flat skill through again, on top of the skill already typed in. "all" stays
// accepted for metadata cached before the rename (METADATA_CACHE_TTL_MS).
const CHARACTER_SHEET_SKILL_SCOPES = new Set(["character", "all"]);

function isCharacterSheetSkillPerk(perk) {
  return perk?.valueType === "flat" && perkScopes(perk).some((scope) => CHARACTER_SHEET_SKILL_SCOPES.has(scope)) && CHARACTER_SHEET_SKILL_BONUS_TYPES.has(perk.bonusType);
}

// The stat a "% of your <skill> as extra damage" perk (API perks 8-23) is scored against, or null
// for any other perk.
function skillStatForPerk(perk) {
  const bonusType = perk?.bonusType ?? "";
  if (!bonusType.endsWith(SKILL_SCALING_SUFFIX)) return null;
  const skill = bonusType.slice(0, -SKILL_SCALING_SUFFIX.length);
  return SKILL_STATS[skill === "magic-level" ? "magic" : skill] ?? null;
}

// Wheel conviction perks whose live bonus depends on a situational condition. The planner
// reports every one of them as a summary row with an empty value (FormatType
// "NoEffectDisplay"), so they used to sync as an inert "unmapped" chip. Each option names the
// API perks it becomes: `weaponSkill: true` resolves to the equipped weapon's fighting skill,
// otherwise `bonusType` (+ `scope` when the bonus type is shared by several perks) is looked
// up directly. Keyed by the effect name exactly as the planner reports it, lower-cased.
const PLANNER_EFFECT_CHOICES = {
  "positional tactics": {
    options: [
      // Listed first = the default, and for hunting builds a monster is nearly always adjacent.
      // The perk's third part (+3 healing magic level) has no damage effect, so it is ignored.
      { id: "holy", label: "+3 holy magic level (monster within 1 square)", perks: [{ bonusType: "magic-level", scope: "holy", value: 3 }] },
      { id: "distance", label: "+3 distance fighting (no monster adjacent)", perks: [{ bonusType: "distance-fighting", value: 3 }] },
    ],
  },
  // +6 shielding and +1 weapon skill per adjacent creature from the 5th, capped at 8. Only the
  // skill half is modelled - the calculator has no shielding stat to raise. Defaults to "off"
  // so a build that syncs the perk isn't silently credited with a crowd it may not have.
  "battle instinct": {
    options: [
      { id: "off", label: "Under 5 adjacent creatures (no bonus)", perks: [] },
      { id: "5", label: "5 adjacent creatures (+1 weapon skill)", perks: [{ weaponSkill: true, value: 1 }] },
      { id: "6", label: "6 adjacent creatures (+2 weapon skill)", perks: [{ weaponSkill: true, value: 2 }] },
      { id: "7", label: "7 adjacent creatures (+3 weapon skill)", perks: [{ weaponSkill: true, value: 3 }] },
      { id: "8", label: "8 adjacent creatures (+4 weapon skill)", perks: [{ weaponSkill: true, value: 4 }] },
    ],
  },
  // "+35% damage to your next damage spell after a focus spell" - the API models this as the
  // single spellId-valued perk "Focus mastery", so the options are the rotation's own spells.
  "focus mastery": { spellChoice: true },
  // No API perks here: the option says how much of the fight is spent inside the field, and
  // divineEmpowerment() turns that into a multiplier on the result (see DIVINE_EMPOWERMENT).
  // Listed first = the default: regular use through a hunt, at DIVINE_EMPOWERMENT.usageEfficiency.
  // "field" is for comparing a burst window (a boss phase) fought entirely inside the field.
  // The ids are stored in saved builds and share links, so "cooldown" keeps its name.
  "divine empowerment": {
    options: [
      { id: "cooldown", label: "Regular use (average over time)" },
      { id: "field", label: "Always inside the field (burst window)" },
      { id: "off", label: "Not used (no bonus)" },
    ],
  },
};

// Divine Empowerment, the paladin revelation perk: a 5-second field under the paladin that raises
// all damage they deal by 8/10/12% (stage 1-3) while they stand in it, on a 32/28/24s cooldown
// that the Augmented Divine Empowerment gem mod shortens. Values are the client's own, from
// data/wheel-planner/SkillwheelStringsJsonLibrary.json. It's a support spell with its own group
// cooldown, so casting it costs the rotation no attack turn.
// Combat runs in 2-second turns, so the 5-second field covers 3 of them (the 0s, 2s and 4s
// marks) - worth 6 seconds of damage, not 5. Nobody recasts it the instant it's ready, so a
// regular hunt is assumed to use it at 80% of the rate its cooldown allows: an 18s cooldown is
// cast every 22.5s, which puts 6s of every 22.5s (26.7%) inside the field.
// The damage API has no perk for it, so nothing is sent: the API's result is scaled instead - see
// divineEmpowerment() and scaleDamageResult().
const COMBAT_TURN_SECONDS = 2;
const DIVINE_EMPOWERMENT = {
  perkName: "divine empowerment",
  augmentName: "augmented divine empowerment",
  durationSeconds: 5,
  usageEfficiency: 0.8,
  bonusByStage: [0, 8, 10, 12],
  cooldownByStage: [0, 32, 28, 24],
};

// The focus spell is what triggers the buff, so it is never the spell that receives it -
// it stays out of the Focus Mastery dropdown. Compared punctuation-insensitively (plainName).
const FOCUS_MASTERY_TRIGGER_SPELLS = new Set(["hell s core"]);

// Element bit flag carried by the elemental proficiency rows (ElementId in
// data/proficiency/weapon-proficiencies.json), mapped to the damage API's scope names.
// 8 is fire and 32 is energy: that JSON's own `element` label has those two swapped, but every
// row's text agrees with the mapping here - ElementId 8 rows on the Wand of Inferno all read
// "for Fire spells and runes", and ElementId 32 rows on the Wand of Cosmic Energy read
// "for Energy spells and runes". Verified across every ElementId row in the file.
const PROFICIENCY_ELEMENTS = { 1: "physical", 8: "fire", 16: "earth", 32: "energy", 64: "ice", 128: "holy", 256: "death" };

// Every critical hit row a weapon proficiency tree can hand over, keyed by its Type, so the
// scope comes from the row's type instead of its wording. The wordings overlap badly and the
// text matcher scores on token coverage, so several of them used to land on the wrong perk:
// "Auto-attack critical hit chance" covers the plain "Critical hit chance" perk completely and
// beat the auto-attack one, "+1% critical hit chance for Ice spells and runes" tied with
// "Critical hit chance for runes" and lost the tie on API list order, and rows that arrive with
// no description at all fall back to a generic label with no scope words in it whatsoever.
// `element: true` means the scope is the row's own ElementId, via PROFICIENCY_ELEMENTS.
const PROFICIENCY_CRIT_PERKS = {
  8: { scope: "character", bonusType: "crit-chance" },
  9: { element: true, bonusType: "crit-chance" },
  10: { scope: "rune", bonusType: "crit-chance" },
  11: { scope: "auto-attack", bonusType: "crit-chance" },
  12: { scope: "character", bonusType: "crit-damage" },
  13: { element: true, bonusType: "crit-damage" },
  14: { scope: "rune", bonusType: "crit-damage" },
  15: { scope: "auto-attack", bonusType: "crit-damage" },
};

// Spell augmentation rows (Type 5) by AugmentType, looked up on the augmented spell's own scope.
// Only these three change damage - the healing, cooldown and leech augments have no damage perk.
// Typed for the same reason as the crit rows above: "+20% critical extra damage for Fierce
// Berserk" only beat the base damage perk on token coverage by .8 to .75.
const SPELL_AUGMENT_BONUS_TYPES = { 2: "base-damage", 16: "crit-damage", 17: "crit-chance" };

// Situational perks whose branch is decided by the build rather than by the user: Ballistic
// Mastery does one thing with a crossbow and another with a bow, and the weapon is already
// synced from the proficiency planner. Resolved on every render, so swapping weapons updates it.
const PLANNER_EFFECT_AUTO = {
  "ballistic mastery": (weapon) => {
    if (weapon?.ammoType === "bolts") {
      return { note: "Crossbow: +10% critical extra damage for auto-attacks", perks: [{ bonusType: "crit-damage", scope: "auto-attack", value: 10 }] };
    }
    if (weapon?.ammoType === "arrows") {
      // "your attacks and spells have +4% physical and holy pierce". The API's "(regular)" and
      // "(weapon)" pierce perks are NOT different scopes - both apply to auto-attacks and to
      // spells of that element, and the API just sums them. Sending both variants therefore
      // credited the build with 8% instead of 4%, so only one variant is sent per element.
      return {
        note: "Bow: +4% physical and holy pierce",
        perks: [
          { bonusType: "physical-pierce-regular", value: 4 },
          { bonusType: "holy-pierce-regular", value: 4 },
        ],
      };
    }
    return { note: "No bow or crossbow equipped", perks: [] };
  },
};

function plannerEffectChoices(effect) {
  return PLANNER_EFFECT_CHOICES[normalized(effect?.name)] ?? null;
}

function plannerEffectAuto(effect) {
  return PLANNER_EFFECT_AUTO[normalized(effect?.name)] ?? null;
}

// Burst/beam spells are returned by the API as one card per tier (No Bonus, Stage 1-3).
// Which tier is live depends on the governing wheel revelation perk, so only that tier is shown.
// Values are the revelation perk's name exactly as the wheel planner reports it - see
// activeSpellStages(), which matches its summary row to read the unlocked stage.
const STAGED_SCOPE_PERK = {
  "exec-throw": "executioner's throw",
  "divine-grenade": "divine grenade",
  "great-energy-beam": "beam mastery",
  "great-death-beam": "beam mastery",
  "energy-beam": "beam mastery",
  "ice-burst": "twin bursts",
  "terra-burst": "twin bursts",
  "spiritual-outburst": "spiritual outburst",
};

const appRoot = document.querySelector("#damageCalculator");
const metadataStatus = document.querySelector("#metadataStatus");
const damageForm = document.querySelector("#damageForm");
const plannerModal = document.querySelector("#plannerModal");
const compareStatus = document.querySelector("#compareStatus");
const resultsLoading = document.querySelector("#resultsLoading");
const resultsContent = document.querySelector("#resultsContent");
const metadata = {};

// Per-vocation common rotations, edited in _data/rotation-presets/<vocation>.json and
// embedded into the page at build time so this can stay a static, no-fetch lookup.
const ROTATION_PRESETS = (() => {
  try { return JSON.parse(document.querySelector("#rotationPresetsData")?.textContent || "{}"); }
  catch { return {}; }
})();

// Shared with the standalone wheel planner and /wheels; maintained in _data/wheels/.
const WHEEL_TEMPLATES = (() => {
  try { return JSON.parse(document.querySelector("#wheelTemplatesData")?.textContent || "{}"); }
  catch { return {}; }
})();

// Average number of targets each spell/rune hits, edited in _data/spell-average-hits.json and
// embedded into the page at build time. Used to pre-populate the "Average targets" field
// whenever a spell is added to the rotation, whether via a preset or manually.
const SPELL_AVERAGE_HITS = (() => {
  try { return JSON.parse(document.querySelector("#spellAverageHitsData")?.textContent || "{}"); }
  catch { return {}; }
})();

const SPELL_AVERAGE_HITS_BY_KEY = Object.fromEntries(
  Object.values(SPELL_AVERAGE_HITS).flatMap((category) => Object.entries(category))
    .map(([name, value]) => [normalized(name), value])
);

// Staged cards (Ice Burst, the beam spells, ...) carry a "(No Bonus)"/"(Stage 2)" suffix in
// their API name — split it off so both the average-hits lookup and the rotation row display
// can work off the plain spell name, with the tier available separately when it's useful.
function spellNameParts(name) {
  const match = String(name ?? "").match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  return match ? { base: match[1], suffix: match[2] } : { base: String(name ?? ""), suffix: null };
}

function averageHitsFor(spellName) {
  return numberOrZero(SPELL_AVERAGE_HITS_BY_KEY[normalized(spellNameParts(spellName).base)]) || 1;
}

// Beam Mastery adds outer beams beside the central one, and a creature is hit by one or the
// other, never both. So a beam's plain entry in spell-average-hits.json is the central line
// alone, and the outer beams have their own "<Spell> (Outer)" entry.
function averageOuterBeamHitsFor(spellName) {
  return numberOrZero(SPELL_AVERAGE_HITS_BY_KEY[normalized(`${spellNameParts(spellName).base} (Outer)`)]);
}

// Once the wheel unlocks a staged spell, its rotation row sits on the extra card (a beam's
// "Sides", Spiritual Outburst's "Repeat", ...) but scores the whole bundle, so the row names every
// hit instead of just that card's - a beam row labelled "Sides" read as if the central beam was
// missing. "No bonus" is the label of a base hit that has nothing extra to say about it.
function rotationHitsLabel(spell) {
  const labels = (spell.bundledSpellIds?.length ? spell.bundledSpellIds : [spell.id])
    .map((id) => item("spells", id)?.targetsLabel)
    .filter((label) => label && normalized(label) !== "no bonus");
  return [...new Set(labels)].join(" + ");
}

function isBeamSpell(spell) {
  return STAGED_SCOPE_PERK[spell?.scope] === "beam mastery";
}

function newRotationRow(spell, ratio = 1) {
  const row = { id: spell.id, targets: averageHitsFor(spell.name), ratio };
  if (isBeamSpell(spell)) row.sideTargets = averageOuterBeamHitsFor(spell.name);
  return row;
}

// Central/outer target counts for a beam row with Beam Mastery unlocked - the row then sits on
// the staged "Sides" card, whose bundle is Central + Sides - or null for every other row.
// `targets` is the central line and `sideTargets` the outer beams, each sent to its own card.
// Rows saved before that split have no sideTargets, and their `targets` meant every creature
// hit; that total is divided in the same proportion as the default averages.
function beamTargetSplit(row) {
  const spell = item("spells", row.id);
  if (!isBeamSpell(spell) || !spell.isExtra) return null;
  if (row.sideTargets != null) return { central: numberOrZero(row.targets), outer: numberOrZero(row.sideTargets) };
  const total = numberOrZero(row.targets);
  const defaultCentral = averageHitsFor(spell.name);
  const defaultOuter = averageOuterBeamHitsFor(spell.name);
  const outer = Math.round((total * defaultOuter) / (defaultCentral + defaultOuter) * 10) / 10;
  return { central: Math.round((total - outer) * 10) / 10, outer };
}

let plannerCloseTimer = null;
const plannerLoadingTimers = { wheel: null, proficiency: null };
const plannerLoadingShownAt = { wheel: 0, proficiency: 0 };
// Even when a frame doesn't need to navigate, reopening the modal can still show a brief
// flash of whatever's behind/underneath it before the frame's own content settles back in.
// Keep the spinner up for at least this long so that flash never has a gap to show through.
const PLANNER_LOADING_MIN_MS = 220;
let activeBuildKey = null;
let activeTabKey = "a";
let compareInFlight = null;
let compareSignature = null;
// Right after boot the planner iframes (Build A's live modal frames and Build B's hydrate
// frames) are still loading and reporting their wheel/proficiency perks back in a few steps, so
// a comparison run straight away - a refresh on "#results", or clicking Results immediately -
// scores builds with half their bonuses missing. triggerCompare() waits out this grace period
// (started in loadMetadata, alongside the frames) before calculating anything.
const BOOT_SETTLE_MS = 3000;
let bootSettled = null;
// Only the active build's planner state is live in the shared modal iframes at boot - the
// other build's wheel code / proficiency token would otherwise sit un-decoded (and so
// contribute zero bonus) until its editor happens to be opened. These two hidden iframes
// resolve it once in the background instead. See hydratePlannerPerks().
//
// Each hidden frame serves one build at a time: pointing it at a second token while the first
// is still in flight loses the first build's perks (its reply lands after we've stopped
// listening for it), which is easy to trigger now that loading a saved build hydrates too.
// `key` is the build a frame is currently resolving, `queue` the builds waiting their turn.
const hydrateSlots = {
  wheel: { selector: "#wheelHydrateFrame", key: null, queue: [], timer: null, settled: null, resolveSettled: null },
  proficiency: { selector: "#proficiencyHydrateFrame", key: null, queue: [], timer: null, settled: null, resolveSettled: null },
};
// A hidden frame that never reports back (a network hiccup, a planner that failed to boot) must
// not leave its slot busy for the rest of the session, or every later hydration queues behind it.
const HYDRATE_TIMEOUT_MS = 8000;

const defaultState = () => ({
  stats: {
    vocation: "knight", level: 1000, bonus: 0, skill: DEFAULT_SKILL_BY_VOCATION.knight, magicLevel: 13,
    critChance: BASE_CRIT_CHANCE, critDamage: BASE_CRIT_DAMAGE, transcendenceChance: 0,
    hitPoints: 0, manaPoints: 0, baseMagicLevel: 0, axe: 0, club: 0,
    sword: 0, fist: 0, distance: 0, shielding: defaultShielding("knight"), fishing: 0,
    imbuementElement: "", imbuementValue: 0, stanceIds: [],
  },
  // `tier` is the forge tier of the weapon, which is only there to drive Onslaught
  // (stats.fatalChance); 0 means unforged.
  weapon: { id: 1, ammoId: null, shieldId: null, tier: 0 },
  wheelPlanner: { code: "", vocation: "knight", promotionPoints: 0, bonus: 0, effects: [], gemGrades: {} },
  proficiencyPlanner: { token: "", weaponName: "", weaponSprite: "", vocation: "knight", effects: [] },
  wheelPerks: [],
  proficiencyPerks: [],
  manualPerks: [],
  // Which option of a PLANNER_EFFECT_CHOICES perk this build models, keyed by effect name.
  effectChoices: {},
  rotation: [{ id: 1, targets: 1, ratio: 1 }],
  targets: [],
});

function item(resource, id) {
  return metadata[resource]?.find((candidate) => String(candidate.id) === String(id));
}

// Weapon id 1 ("Fists") is the API's placeholder for "no weapon selected" — it has no
// proficiency tree of its own, so show it as "No Weapon" instead of its literal name.
function weaponDisplayName(weapon) {
  return weapon && weapon.id !== 1 ? weapon.name : "No Weapon";
}

const DEFAULT_AMMO_NAME_BY_TYPE = { arrows: "Diamond Arrow", bolts: "Spectral Bolt" };

// T2 is by far the most common charm tier people actually run, so a freshly added target
// starts there instead of at T1.
const DEFAULT_CHARM_TIER = 2;

// Overpower and Overflux hit for a share of the character's own max HP / mana, which the API reads
// from these stats (the charm's `requiresStat`). Nothing else uses them, so 0 means "not entered"
// and the inputs only show while a target runs one of those charms - see renderCharmStatFields().
// Until the user enters their own, estimatedCharmStat() stands in for them.
const CHARM_STAT_KEYS = ["hitPoints", "manaPoints"];
const CHARM_STAT_LABELS = { hitPoints: "max HP", manaPoints: "max mana" };
// Every character has 185 HP / 90 mana at level 8 (gaining 5 of each per level before that),
// and from there gains a fixed amount per level for its vocation. That's the naked base value:
// wheel, equipment and other bonuses all come on top, so the estimate always runs low.
const CHARM_STAT_LEVEL_8 = { hitPoints: 185, manaPoints: 90 };
const CHARM_STAT_GAIN_BY_VOCATION = {
  knight: { hitPoints: 15, manaPoints: 5 },
  paladin: { hitPoints: 10, manaPoints: 15 },
  druid: { hitPoints: 5, manaPoints: 30 },
  sorcerer: { hitPoints: 5, manaPoints: 30 },
  monk: { hitPoints: 10, manaPoints: 10 },
};

function estimatedCharmStat(stats, key) {
  const level = Math.max(1, Math.round(numberOrZero(stats.level)));
  const gain = CHARM_STAT_GAIN_BY_VOCATION[stats.vocation]?.[key] ?? 5;
  return CHARM_STAT_LEVEL_8[key] + (Math.min(level, 8) - 8) * 5 + Math.max(level - 8, 0) * gain;
}

function charmStatsRequiredBy(targets) {
  return new Set((targets ?? []).map((row) => row.charmId && item("charms", row.charmId)?.requiresStat).filter(Boolean));
}

// Average auto-attack hits per turn for a paladin. The storm arrows cover a smaller area than
// diamond arrows, so they land on fewer creatures per shot.
const PALADIN_AUTO_ATTACK_HITS = 6;
const STORM_ARROW_AUTO_ATTACK_HITS = 5.3;
const STORM_ARROW_NAMES = new Set(["Firestorm Arrow", "Froststorm Arrow", "Terrastorm Arrow", "Thunderstorm Arrow", "Shatterstorm Arrow"]);

function defaultAmmoId(weapon) {
  const name = DEFAULT_AMMO_NAME_BY_TYPE[weapon?.ammoType];
  return name ? metadata.ammo.find((entry) => entry.name === name)?.id ?? null : null;
}

function paladinAutoAttackHits(ammoId) {
  const ammo = item("ammo", ammoId);
  return STORM_ARROW_NAMES.has(ammo?.name) ? STORM_ARROW_AUTO_ATTACK_HITS : PALADIN_AUTO_ATTACK_HITS;
}

function normalized(value) {
  return String(value ?? "").trim().toLocaleLowerCase().replaceAll("‑", "-");
}

// Weapons that can't take a Critical Hit ("Strike") imbuement at all - they carry critical hit
// chance/damage in their own weapon proficiency tree instead, so CIP blocks the imbuement. Every
// Rending Inferniarch weapon is in this group, matched by prefix so future ones are covered too.
// Some of them additionally have crit built into the item itself; that innate part is the value
// mapped here, in percentage points on top of the `none` profile. It is *only* the item's own
// modifier - whatever the user then picks in the proficiency planner is added separately, as
// perks, exactly as it is for every other weapon.
const NO_STRIKE_WEAPON_PREFIX = "rending inferniarch ";
const NO_STRIKE_WEAPONS = new Map([
  ["Cobra Wand", { chance: 5, damage: 25 }],
  ["Deepling Fork", null],
  ["Lion Claws", { chance: 5, damage: 0 }],
  ["Lion Rod", { chance: 5, damage: 25 }],
].map(([name, innate]) => [normalized(name), innate]));

// Wands and rods that top out at Intricate Strike. That's every wand/rod below Jungle Rod /
// Jungle Wand (level 150), plus a few above it that are capped anyway - listed first below.
// A closed historical list: everything else from Jungle upwards takes Powerful, so a wand or
// rod that isn't named here - including any added by a future update - falls through to Powerful.
// The (Charged)/(Heavily Charged)/(Overcharged) upgrades of the level-100 wands and rods are
// level 150+ themselves, which is why only the base items are listed.
const INTRICATE_STRIKE_WANDS = new Set([
  "Deepling Ceremonial Dagger", "Energized Limb",
  "Dream Blossom Staff",
  "Ferumbras' Staff (Enchanted)", "Ferumbras' Staff (Failed)", "Glacial Rod", "Hailstorm Rod",
  "Moonlight Rod", "Muck Rod", "Necrotic Rod", "Northwind Rod", "Ogre Scepta", "Rod of Carving",
  "Rod of Mayhem", "Rod of Remedy", "Shimmer Rod", "Shimmer Wand", "Snakebite Rod",
  "Sorcerer and Druid Staff", "Springsprout Rod", "Terra Rod", "The Chiller", "The Scorcher",
  "Underworld Rod", "Wand of Carving", "Wand of Cosmic Energy", "Wand of Darkness",
  "Wand of Decay", "Wand of Defiance", "Wand of Dimensions", "Wand of Draconia",
  "Wand of Dragonbreath", "Wand of Everblazing", "Wand of Inferno", "Wand of Mayhem",
  "Wand of Remedy", "Wand of Starstorm", "Wand of Voodoo", "Wand of Vortex",
  // Quest/decorative variants of the carving, mayhem and remedy wands and rods.
  "Ornate Carving Rod", "Ornate Carving Wand", "Ornate Mayhem Rod", "Ornate Mayhem Wand",
  "Ornate Remedy Rod", "Ornate Remedy Wand", "Plain Carving Rod", "Plain Carving Wand",
  "Plain Mayhem Rod", "Plain Mayhem Wand", "Plain Remedy Rod", "Plain Remedy Wand",
  "Valuable Carving Rod", "Valuable Carving Wand", "Valuable Mayhem Rod", "Valuable Mayhem Wand",
  "Valuable Remedy Rod", "Valuable Remedy Wand",
].map(normalized));

// Which of CRIT_PROFILES a build's weapon implies. Falls back to the Powerful profile whenever
// the weapon can't be resolved - metadata still loading, or the Fists placeholder.
function critProfileForWeapon(weaponId) {
  const name = normalized(item("weapons", weaponId)?.name);
  if (!name) return CRIT_PROFILES.powerful;
  if (!name.startsWith(NO_STRIKE_WEAPON_PREFIX) && !NO_STRIKE_WEAPONS.has(name)) {
    return INTRICATE_STRIKE_WANDS.has(name) ? CRIT_PROFILES.intricate : CRIT_PROFILES.powerful;
  }
  const innate = NO_STRIKE_WEAPONS.get(name);
  if (!innate) return CRIT_PROFILES.none;
  return {
    chance: CRIT_PROFILES.none.chance + innate.chance,
    damage: CRIT_PROFILES.none.damage + innate.damage,
    label: `${CRIT_PROFILES.none.label} + innate crit`,
  };
}

// Critical hit is never edited directly - it's derived from the weapon every time the build is
// rendered, saved or calculated, so switching weapons can't leave a stale value behind.
function applyCritDefaults(stats, weaponId) {
  const profile = critProfileForWeapon(weaponId);
  stats.critChance = profile.chance;
  stats.critDamage = profile.damage;
  return profile;
}

function matchByName(resource, value, allowed = () => true) {
  const query = normalized(value);
  if (!query) return null;
  const candidates = metadata[resource].filter(allowed);
  // The base-name pass lets a plain "Divine Grenade" / "Ice Burst" match the API's suffixed
  // card ("... (Stage 1)", "... (No Bonus)"), which is what both the spell datalist and the
  // rotation presets now spell out. Base names are unique among selectable spells, and for
  // unsuffixed names it's the same comparison as the exact pass above, so it's a no-op there.
  return candidates.find((candidate) => normalized(candidate.name) === query)
    ?? candidates.find((candidate) => normalized(spellNameParts(candidate.name).base) === query)
    ?? candidates.find((candidate) => normalized(candidate.name).startsWith(query))
    ?? null;
}

// Parses the "Killed Monsters:" block out of a pasted Tibia Hunt Analyser session
// log, e.g. "  6x cave rat" -> { name: "cave rat", count: 6 }. Returns null when the
// text doesn't look like a hunt log at all, so callers can tell "not a log" from "no kills".
function parseHuntAnalyserKills(text) {
  const startMarker = "Killed Monsters:";
  const startIndex = String(text ?? "").indexOf(startMarker);
  if (startIndex === -1) return null;
  const afterStart = text.slice(startIndex + startMarker.length);
  const endMatch = afterStart.match(/\n\s*Looted Items:/i);
  const section = endMatch ? afterStart.slice(0, endMatch.index) : afterStart;
  const kills = [];
  section.split(/\r?\n/).forEach((line) => {
    const match = line.trim().match(/^(\d[\d,]*)\s*[x×]\s*(.+)$/i);
    if (match) kills.push({ name: match[2].trim(), count: Number(match[1].replaceAll(",", "")) });
  });
  return kills;
}

function numberOrZero(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function option(value, label, selected = false) {
  const element = document.createElement("option");
  element.value = value;
  element.textContent = label;
  element.selected = selected;
  return element;
}

function setDatalist(id, items, label = (entry) => entry.name) {
  const list = document.querySelector(`#${id}`);
  if (!list) return;
  list.replaceChildren(...items.map((entry) => option(label(entry), label(entry))));
}

function bytesToBase64Url(bytes) {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(token) {
  const padded = token.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(token.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

function encodeBuild(build) {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(build)));
}

function decodeBuild(token) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(token)));
}

// ---------------------------------------------------------------------------
// Share links.
//
// A link used to be plain base64url of the whole shareableBuild() JSON, which ran to ~1800
// characters for an A/B comparison - long enough that chat clients wrapped it over several lines
// and linkified only part of it. The payload is now rewritten as positional arrays (no repeated
// key names, defaults trimmed off the end) and deflated before base64url, which gets that same
// comparison down to ~280 characters.
//
// The first character of the token says which format it is. Legacy tokens are base64 of a string
// starting `{"`, so they always begin "ey" and can never collide with these markers. Links posted
// to Discord and forums long ago still have to open, so that branch stays for good.
const SHARE_FORMAT_DEFLATE = "3";
const SHARE_FORMAT_PLAIN = "2"; // positional but uncompressed, for browsers without CompressionStream
// Append-only: a vocation's index here is baked into every link ever shared with it, so new
// vocations go on the end. Anything not listed falls back to its literal name.
const SHARE_VOCATIONS = ["knight", "paladin", "druid", "sorcerer", "monk"];

async function deflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Empty strings/arrays/objects mean "default" on the way back in, so they're worth no characters.
function blank(value) {
  if (value == null || value === "") return null;
  if (Array.isArray(value)) return value.length ? value : null;
  if (typeof value === "object") return Object.keys(value).length ? value : null;
  return value;
}

function trimTrailingBlanks(values) {
  let end = values.length;
  while (end > 0 && values[end - 1] == null) end -= 1;
  return values.slice(0, end);
}

// The proficiency planner hands us its own base64url-of-JSON token, so a share link would
// otherwise carry base64 nested inside base64: ~47 characters per build that deflate can't
// compress and that don't dedupe between Build A and Build B. Unpack it to the underlying
// {w,p,s} arrays here and re-encode on the way back out. Anything that doesn't parse to that
// shape is carried through verbatim, so a later change to the token format can't break links.
function compactProficiencyToken(token) {
  if (!token) return null;
  try {
    const decoded = decodeBuild(token);
    if (decoded && typeof decoded === "object" && Array.isArray(decoded.p) && Array.isArray(decoded.s)) {
      return [decoded.w ?? null, decoded.p, decoded.s];
    }
  } catch { /* not a token we recognise - keep it as-is below */ }
  return token;
}

function expandProficiencyToken(value) {
  if (Array.isArray(value)) return encodeBuild({ w: value[0], p: value[1] ?? [], s: value[2] ?? [] });
  return typeof value === "string" ? value : "";
}

// Positional form of one shareableBuild(). Append-only: every index below is baked into links
// that are already public, so new fields go on the END and nothing ever moves.
//   0 vocation (index into SHARE_VOCATIONS, or the literal name)   8 wheel code
//   1 level      2 skill      3 magicLevel      4 stanceIds        9 wheel gemGrades
//   5 weapon id  6 ammoId     7 shieldId                          10 proficiency [w,p,s]
//  11 manualPerks [[id,value]]        12 effectChoices            13 rotation [[id,targets,ratio,sideTargets?]]
//  14 targets [[id,ratio,charmId,charmTier]]   15/16 imbuement element+value (knight-only)
//  17 weapon forge tier (Onslaught)   18/19 max hitPoints/manaPoints (Overpower/Overflux)
//  20 shielding skill (only when it differs from the vocation's default)
//  21 base magic level (Runic Mastery; only when entered)
// The same rule holds inside a tuple: sideTargets (a beam's outer-beam count) was appended to the
// rotation tuple and is only written when the row has one.
function compactBuild(build) {
  const stats = build.stats ?? {};
  const weapon = build.weapon ?? {};
  const vocationIndex = SHARE_VOCATIONS.indexOf(stats.vocation);
  return trimTrailingBlanks([
    vocationIndex === -1 ? blank(stats.vocation) : vocationIndex,
    stats.level ?? null,
    stats.skill ?? null,
    stats.magicLevel ?? null,
    blank(stats.stanceIds),
    weapon.id ?? null,
    weapon.ammoId ?? null,
    weapon.shieldId ?? null,
    blank(build.wheelPlanner?.code),
    blank(build.wheelPlanner?.gemGrades),
    compactProficiencyToken(build.proficiencyPlanner?.token),
    blank((build.manualPerks ?? []).map((row) => [row.id, row.value])),
    blank(build.effectChoices),
    blank((build.rotation ?? []).map((row) => (row.sideTargets == null ? [row.id, row.targets, row.ratio] : [row.id, row.targets, row.ratio, row.sideTargets]))),
    blank((build.targets ?? []).map((row) => [row.id, row.ratio, row.charmId, row.charmTier])),
    blank(stats.imbuementElement),
    stats.imbuementElement ? stats.imbuementValue ?? null : null,
    weapon.tier || null,
    stats.hitPoints || null,
    stats.manaPoints || null,
    stats.shielding ?? null,
    stats.baseMagicLevel || null,
  ]);
}

// Rebuilds the shareableBuild() shape. No validation happens here on purpose - the result goes
// straight to sanitizeState(), which already merges over defaultState(), drops unknown enums and
// re-derives magicLevel for paladins/casters. Absent keys therefore have to stay absent rather
// than become null, or they'd override those defaults.
function expandBuild(compact) {
  const row = Array.isArray(compact) ? compact : [];
  const at = (index) => row[index] ?? null;
  const stats = {};
  const vocation = typeof at(0) === "number" ? SHARE_VOCATIONS[at(0)] : at(0);
  if (vocation != null) stats.vocation = vocation;
  if (at(1) != null) stats.level = at(1);
  if (at(2) != null) stats.skill = at(2);
  if (at(3) != null) stats.magicLevel = at(3);
  if (Array.isArray(at(4))) stats.stanceIds = at(4);
  if (at(15) != null) {
    stats.imbuementElement = at(15);
    stats.imbuementValue = at(16);
  }
  if (at(18) != null) stats.hitPoints = at(18);
  if (at(19) != null) stats.manaPoints = at(19);
  if (at(20) != null) stats.shielding = at(20);
  if (at(21) != null) stats.baseMagicLevel = at(21);
  const weapon = {};
  if (at(5) != null) weapon.id = at(5);
  if (at(6) != null) weapon.ammoId = at(6);
  if (at(7) != null) weapon.shieldId = at(7);
  if (at(17) != null) weapon.tier = at(17);
  const list = (index, map) => (Array.isArray(at(index)) ? at(index).map(map) : []);
  return {
    stats,
    weapon,
    wheelPlanner: { code: at(8) ?? "", gemGrades: at(9) ?? {} },
    proficiencyPlanner: { token: expandProficiencyToken(at(10)) },
    manualPerks: list(11, ([id, value]) => ({ id, value })),
    effectChoices: at(12) ?? {},
    rotation: list(13, ([id, targets, ratio, sideTargets]) => ({ id, targets, ratio, ...(sideTargets != null ? { sideTargets } : {}) })),
    targets: list(14, ([id, ratio, charmId, charmTier]) => ({ id, ratio, charmId, charmTier })),
  };
}

async function encodeShareToken(shared) {
  const compact = [compactBuild(shared.a), compactBuild(shared.b)];
  // Most links only customise Build A, so drop an untouched Build B rather than spend a few
  // hundred characters restating the defaults.
  if (JSON.stringify(compact[1]) === JSON.stringify(compactBuild(shareableFromState(defaultState())))) compact.pop();
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  if (typeof CompressionStream === "undefined") return SHARE_FORMAT_PLAIN + bytesToBase64Url(bytes);
  return SHARE_FORMAT_DEFLATE + bytesToBase64Url(await deflateRaw(bytes));
}

// Returns { a, b } in shareableBuild() shape, with b === null when the link only carries one
// build. Throws on anything malformed; the caller falls back to stored builds.
async function decodeShareToken(token) {
  const marker = token.slice(0, 1);
  if (marker === SHARE_FORMAT_DEFLATE || marker === SHARE_FORMAT_PLAIN) {
    const bytes = base64UrlToBytes(token.slice(1));
    const json = new TextDecoder().decode(marker === SHARE_FORMAT_DEFLATE ? await inflateRaw(bytes) : bytes);
    const compact = JSON.parse(json);
    if (!Array.isArray(compact) || !compact.length) throw new Error("Malformed share payload.");
    return { a: expandBuild(compact[0]), b: compact.length > 1 ? expandBuild(compact[1]) : null };
  }
  const decoded = decodeBuild(token);
  if (!decoded || typeof decoded !== "object") throw new Error("Malformed share payload.");
  // Old single-build share links carry the build itself rather than an { a, b } envelope.
  return decoded.a || decoded.b ? { a: decoded.a, b: decoded.b ?? null } : { a: decoded, b: null };
}

function sanitizeState(candidate) {
  const fallback = defaultState();
  if (!candidate || typeof candidate !== "object") return fallback;
  const stats = { ...fallback.stats, ...(candidate.stats && typeof candidate.stats === "object" ? candidate.stats : {}) };
  stats.vocation = typeof stats.vocation === "string" ? stats.vocation : fallback.stats.vocation;
  stats.stanceIds = Array.isArray(stats.stanceIds) ? stats.stanceIds.map(Number).filter((id) => Number.isInteger(id) && !PURE_SKILL_STANCE_IDS.has(id) && !NON_DAMAGE_STANCE_IDS.has(id)) : [];
  if (stats.vocation === "paladin" && candidate.stats?.magicLevel == null) stats.magicLevel = DEFAULT_PALADIN_MAGIC_LEVEL;
  if ((stats.vocation === "druid" || stats.vocation === "sorcerer") && candidate.stats?.magicLevel == null) stats.magicLevel = DEFAULT_CASTER_MAGIC_LEVEL;
  // Re-derived for the same reason as the magic levels above: share links and presets only carry
  // shielding when it differs from the vocation's default (see shareableFromState), and links
  // made before the field existed carry none at all.
  stats.shielding = candidate.stats?.shielding == null
    ? defaultShielding(stats.vocation)
    : Math.max(0, Math.round(numberOrZero(stats.shielding)));
  // Restored state can come from an old localStorage entry or a hand-edited share link; an
  // imbuement outside the API's enums would 400 the whole calculation, so drop it here.
  if (stats.vocation !== "knight" || !IMBUEMENT_ELEMENTS.includes(stats.imbuementElement)) stats.imbuementElement = "";
  if (!stats.imbuementElement || !IMBUEMENT_VALUES.includes(Number(stats.imbuementValue))) stats.imbuementValue = 0;
  else stats.imbuementValue = Number(stats.imbuementValue);
  CHARM_STAT_KEYS.forEach((key) => { stats[key] = Math.max(0, Math.round(numberOrZero(stats[key]))); });
  stats.baseMagicLevel = Math.max(0, Math.round(numberOrZero(stats.baseMagicLevel)));
  const rows = (key, defaults) => Array.isArray(candidate[key])
    ? candidate[key].filter((row) => row && Number.isInteger(Number(row.id))).map((row) => ({ ...defaults, ...row, id: Number(row.id) }))
    : [];
  // Only known effects and known option ids survive: a stale or hand-edited entry would
  // otherwise silently fall back to the default option anyway.
  const effectChoices = {};
  if (candidate.effectChoices && typeof candidate.effectChoices === "object" && !Array.isArray(candidate.effectChoices)) {
    Object.entries(candidate.effectChoices).forEach(([name, choice]) => {
      const choices = PLANNER_EFFECT_CHOICES[name];
      if (!choices || typeof choice !== "string") return;
      // A spellChoice's options are the build's own rotation, so only the shape can be checked
      // here - a spell that is no longer in the rotation falls back to "no spell boosted".
      if (choices.spellChoice ? /^\d*$/.test(choice) : choices.options.some((option) => option.id === choice)) effectChoices[name] = choice;
    });
  }
  const weapon = { ...fallback.weapon, ...(candidate.weapon && typeof candidate.weapon === "object" ? candidate.weapon : {}) };
  // Same reasoning as the imbuement above: the tier only exists to pick an Onslaught chance,
  // so anything outside the forge's 0-10 range is treated as an unforged weapon.
  const tier = Math.round(Number(weapon.tier));
  weapon.tier = Number.isFinite(tier) ? Math.min(Math.max(tier, 0), MAX_WEAPON_TIER) : 0;
  // After the weapon, because the assumed Strike imbuement depends on it. A stored or shared
  // critChance/critDamage is always overwritten - it isn't a field the user gets to set.
  applyCritDefaults(stats, weapon.id);
  const wheelPlanner = { ...fallback.wheelPlanner, ...(candidate.wheelPlanner && typeof candidate.wheelPlanner === "object" ? candidate.wheelPlanner : {}) };
  wheelPlanner.gemGrades = wheelPlanner.gemGrades && typeof wheelPlanner.gemGrades === "object" && !Array.isArray(wheelPlanner.gemGrades) ? wheelPlanner.gemGrades : {};
  return {
    stats,
    weapon,
    wheelPlanner,
    proficiencyPlanner: { ...fallback.proficiencyPlanner, ...(candidate.proficiencyPlanner && typeof candidate.proficiencyPlanner === "object" ? candidate.proficiencyPlanner : {}) },
    wheelPerks: rows("wheelPerks", { value: 0 }),
    proficiencyPerks: rows("proficiencyPerks", { value: 0 }),
    manualPerks: rows("manualPerks", { value: 0 }),
    effectChoices,
    rotation: rows("rotation", { targets: 1, ratio: 1 }),
    targets: rows("targets", { ratio: 1, charmId: null, charmTier: DEFAULT_CHARM_TIER }),
  };
}

// The subset of a build that travels in share links and named presets: everything the calculator
// can't re-derive on its own. Notably absent are wheelPerks/proficiencyPerks and the planners'
// `effects` - those are recomputed from the wheel code and proficiency token by the hidden
// planner iframes (see hydratePlannerPerks).
function shareableFromState(state) {
  const s = state.stats;
  const stats = { vocation: s.vocation, level: s.level, skill: s.skill, magicLevel: s.magicLevel };
  if (s.stanceIds?.length) stats.stanceIds = s.stanceIds;
  // Only carried when actually set, to keep share links short. sanitizeState() re-validates
  // both on the way back in, so a tampered link can't smuggle a bad enum into the request.
  if (IMBUEMENT_ELEMENTS.includes(s.imbuementElement) && IMBUEMENT_VALUES.includes(Number(s.imbuementValue))) {
    stats.imbuementElement = s.imbuementElement;
    stats.imbuementValue = Number(s.imbuementValue);
  }
  // Kept even while no target runs Overpower/Overflux, so switching the charm off and back on
  // doesn't lose what was typed.
  CHARM_STAT_KEYS.forEach((key) => { if (Number(s[key]) > 0) stats[key] = Number(s[key]); });
  // Only carried once it has been changed from the pre-filled default, which sanitizeState()
  // re-derives from the vocation on the way back in - so the common build stays as short as it
  // was before the field existed.
  if (Number(s.shielding) !== defaultShielding(s.vocation)) stats.shielding = Math.max(0, Math.round(numberOrZero(s.shielding)));
  // 0 means "not entered" (the request falls back to the magic level), so only a typed value travels.
  if (Number(s.baseMagicLevel) > 0) stats.baseMagicLevel = Math.round(Number(s.baseMagicLevel));
  return {
    stats,
    weapon: state.weapon,
    wheelPlanner: { code: state.wheelPlanner.code, gemGrades: state.wheelPlanner.gemGrades },
    proficiencyPlanner: { token: state.proficiencyPlanner.token },
    manualPerks: state.manualPerks,
    effectChoices: state.effectChoices,
    rotation: state.rotation,
    targets: state.targets,
  };
}

function words(value) {
  const ignored = new Set(["a", "an", "and", "as", "at", "for", "from", "of", "the", "this", "to", "your", "aug", "augmented"]);
  return normalized(value).replace(/[^a-z0-9]+/g, " ").split(/\s+/).filter((word) => word && !ignored.has(word) && !/^\d+$/.test(word));
}

function effectText(effect) {
  return [effect.name, effect.value, effect.detail, effect.label].filter(Boolean).join(" ");
}

function plainName(value) {
  return normalized(value).replace(/[^a-z0-9]+/g, " ").trim();
}

// Revelation perks are reported by the wheel planner as "Stage N" (LargePerkLevelNames), but
// roman numerals show up in other places the same text can come from, so accept both.
function revelationStage(text) {
  const value = String(text ?? "");
  const staged = value.match(/stage\s*([0-3])/i)?.[1];
  if (staged != null) return Number(staged);
  const roman = value.match(/\b(III|II|I)\b/i)?.[1]?.toUpperCase();
  return roman ? ({ I: 1, II: 2, III: 3 })[roman] : 0;
}

function effectNumber(effect, perk) {
  const text = [effect.detail, effect.label, effect.value].filter(Boolean).join(" ").replace(",", ".");
  // Only a stage reads as a stage: falling through to "the first number in the text" below is
  // how a points row (see isRevelationMasteryEffect) became a stage in the hundreds.
  if (perk.valueType === "stage") {
    const stage = revelationStage(text);
    if (stage) return stage;
    return /stage\s*0/i.test(text) ? 0 : null;
  }
  if (perk.valueType === "ignored") return 0;
  if (perk.valueType === "spellId") return null;
  const displayed = text.match(/[-+]?\d+(?:\.\d+)?/)?.[0];
  if (displayed != null) return Math.abs(Number(displayed));
  const raw = Number(effect.rawValue ?? effect.value);
  if (!Number.isFinite(raw)) return 0;
  return perk.valueType === "percent" && Math.abs(raw) <= 2 ? Math.abs(raw * 100) : Math.abs(raw);
}

// A proficiency row's `spellId` is the Tibia client's spell id, not the damage API's - the API's
// 105 is Homing missile (holy), the client's is Fierce Berserk - so it is never looked up in
// metadata.spells. Doing that scoped every augment on a colliding id (Fierce Berserk, Berserk,
// Groundshaker, Front Sweep, the beams, ...) onto an unrelated spell with no perks, and the row
// silently mapped to nothing. The planner sends the name instead (`spellName`), matched exactly;
// the API writes runes as "<Name> Rune". A named spell the API doesn't model (Lesser Front Sweep)
// resolves to null so mapPlannerEffect drops it, rather than the text match below crediting
// it to Front Sweep.
function effectSpell(effect) {
  if (effect.spellName) {
    const name = plainName(effect.spellName);
    return metadata.spells.find((spell) => {
      const base = plainName(spellNameParts(spell.name).base);
      return base === name || base === `${name} rune`;
    }) ?? null;
  }
  const text = normalized([effect.name, effect.label].filter(Boolean).join(" "));
  return metadata.spells
    .filter((spell) => spell.spellType !== "rune" && text.includes(normalized(spell.name.replace(/\s*\([^)]*\)\s*$/, ""))))
    .sort((left, right) => right.name.length - left.name.length)[0] ?? null;
}

function formatDamage(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—";
}

function spellMetric(spell, group, key) {
  return spell?.[group]?.[key];
}

function resultIcon(spell, spellMeta) {
  const icon = document.createElement("span");
  icon.className = "dc-result-icon";
  const image = document.createElement("img");
  image.alt = "";
  const scope = spellMeta?.scope ?? normalized(spell.name).replace(/[^a-z0-9]+/g, "-");
  if (spellMeta?.spellType === "auto") {
    icon.classList.add("fallback");
    return icon;
  }
  image.src = `/images/damage-calculator/${FANDOM_ICON_ALIASES[scope] ?? scope}.gif`;
  image.addEventListener("error", () => { image.remove(); icon.classList.add("fallback"); }, { once: true });
  icon.append(image);
  return icon;
}

function removeButton(callback) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "dc-remove";
  button.setAttribute("aria-label", "Remove");
  button.textContent = "×";
  button.addEventListener("click", callback);
  return button;
}

function numericRowInput(row, key, minimum, label, onChange) {
  const input = document.createElement("input");
  input.type = "number";
  input.min = String(minimum);
  input.step = "0.1";
  input.value = row[key];
  input.setAttribute("aria-label", label);
  input.addEventListener("input", () => { row[key] = numberOrZero(input.value); onChange(); });
  return input;
}

// The "Average targets" cell of a beam row with Beam Mastery: central line and outer beams as
// two counts. Editing either writes both, so a row still on the legacy combined count (see
// beamTargetSplit) switches to the explicit split as soon as it's touched.
function beamTargetsInput(row, split, onChange) {
  const wrap = document.createElement("div");
  wrap.className = "dc-beam-targets";
  const field = (caption, value, description) => {
    const label = document.createElement("label");
    label.title = description;
    const text = document.createElement("span");
    text.textContent = caption;
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "0.1";
    input.value = value;
    input.setAttribute("aria-label", description);
    label.append(text, input);
    wrap.append(label);
    return input;
  };
  const central = field("Center", split.central, "Average targets hit by the central beam");
  const outer = field("Sides", split.outer, "Average targets hit by the side beams");
  const update = () => {
    row.targets = numberOrZero(central.value);
    row.sideTargets = numberOrZero(outer.value);
    onChange();
  };
  central.addEventListener("input", update);
  outer.addEventListener("input", update);
  return wrap;
}

async function fetchDamage(request, signal) {
  const response = await fetch(`${API_ROOT}/damage`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const issues = body.error?.issues?.map((issue) => `${issue.field}: ${issue.message}`).join(" · ");
    throw new Error(issues || body.error?.message || `TibiaTools returned HTTP ${response.status}.`);
  }
  return body;
}

// Applies a "+X% damage dealt" effect the API can't model (Divine Empowerment) to its /damage
// result. Every figure in it is linear in the damage dealt except the charms: the per-turn total
// is the rotation's damage plus `damageFromCharms`, and a charm hits for a share of max HP rather
// than of the attack - so that part is taken out, the rest scaled, and the charm part added back.
// Only averages are scaled; a raw min/max is the bound of a single hit, which lands either inside
// the field or outside it, and nothing displays them anyway.
function scaleDamageResult(result, multiplier) {
  if (!result || multiplier === 1) return result;
  const scale = (value) => (typeof value === "number" ? value * multiplier : value);
  const summary = result.summary ?? {};
  const charms = numberOrZero(summary.damageFromCharms);
  return {
    ...result,
    summary: {
      ...summary,
      effectiveDamagePerTurn: typeof summary.effectiveDamagePerTurn === "number"
        ? (summary.effectiveDamagePerTurn - charms) * multiplier + charms
        : summary.effectiveDamagePerTurn,
      effectiveDamagePerHit: scale(summary.effectiveDamagePerHit),
    },
    spells: (result.spells ?? []).map((spell) => ({
      ...spell,
      ...(spell.raw ? { raw: { ...spell.raw, avg: scale(spell.raw.avg) } } : {}),
      ...(spell.effective ? { effective: { ...spell.effective, avg: scale(spell.effective.avg) } } : {}),
    })),
  };
}

function plannerUrl(path, values) {
  const url = new URL(path, window.location.origin);
  Object.entries(values).forEach(([key, value]) => { if (value) url.searchParams.set(key, value); });
  return `${url.pathname}${url.search}`;
}

function loadHtml2Canvas() {
  if (window.html2canvas) return Promise.resolve(window.html2canvas);
  loadHtml2Canvas.promise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/damage-calculator/html2canvas.min.js?v=1.4.1";
    script.onload = () => resolve(window.html2canvas);
    script.onerror = () => reject(new Error("Could not load the image exporter."));
    document.head.append(script);
  });
  return loadHtml2Canvas.promise;
}

function exportSpellIcon(spell, meta) {
  const icon = document.createElement("span");
  icon.className = "dc-result-icon";
  // html2canvas can't render the CSS background-image sprite crop that the live tab's
  // .fallback icon uses (it comes out as a blank box), so auto-attack needs its own
  // glyph fallback here rather than matching the live markup exactly.
  if (meta?.spellType === "auto") {
    icon.classList.add("dc-export-icon-glyph");
    icon.textContent = "⚔";
    return icon;
  }
  const image = document.createElement("img");
  image.alt = "";
  const scope = meta?.scope ?? normalized(spell.name).replace(/[^a-z0-9]+/g, "-");
  image.src = `/images/damage-calculator/${FANDOM_ICON_ALIASES[scope] ?? scope}.gif`;
  image.addEventListener("error", () => { image.remove(); icon.classList.add("dc-export-icon-glyph"); icon.textContent = "✦"; }, { once: true });
  icon.append(image);
  return icon;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function withBusyButton(button, busyLabel, task) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = busyLabel;
  try { await task(); }
  finally { button.disabled = false; button.textContent = label; }
}

function percentDiff(base, next) {
  if (!Number.isFinite(base) || !Number.isFinite(next)) return null;
  if (base === 0) return next === 0 ? 0 : null;
  return ((next - base) / Math.abs(base)) * 100;
}

function diffBadgeEl(pct) {
  const badge = document.createElement("span");
  badge.className = "dc-diff-badge";
  if (pct == null) { badge.classList.add("dc-diff-na"); badge.textContent = "N/A"; return badge; }
  const rounded = Math.round(pct * 100) / 100;
  badge.textContent = `${rounded > 0 ? "+" : ""}${rounded.toFixed(2)}%`;
  badge.classList.add(rounded > 0.05 ? "dc-diff-up" : rounded < -0.05 ? "dc-diff-down" : "dc-diff-flat");
  return badge;
}

// Green-chips the better of the two values in a comparison row, so the winning build is
// readable at a glance instead of only via the sign of the % badge. Takes the raw values
// rather than the badge's percentage so that a build having a spell the other one lacks
// still counts as a win (percentDiff can't express that - it returns null). Ties use the
// same +/-0.05% dead zone as diffBadgeEl() so a row shown as "0.00%" claims no winner.
// Pass a non-finite value (NaN/null) for a build that doesn't have the attack at all.
// Toggles rather than adds because the summary rows are live markup re-rendered in place.
function applyWinnerHighlight(aEl, bEl, aValue, bValue) {
  const aHas = Number.isFinite(aValue);
  const bHas = Number.isFinite(bValue);
  let aWins = aHas && !bHas;
  let bWins = bHas && !aHas;
  if (aHas && bHas) {
    // Note the argument order: percentDiff(bValue, aValue) is A relative to B, so a
    // positive percentage means A is ahead - same convention as the badge next to it.
    const pct = percentDiff(bValue, aValue);
    const rounded = pct == null ? null : Math.round(pct * 100) / 100;
    // pct is null when B is 0 and A isn't (no meaningful percentage) - still a clear win.
    aWins = rounded == null ? aValue > bValue : rounded > 0.05;
    bWins = rounded == null ? bValue > aValue : rounded < -0.05;
  }
  aEl.classList.toggle("dc-cmp-win", aWins);
  bEl.classList.toggle("dc-cmp-win", bWins);
  aEl.classList.toggle("dc-cmp-lose", bWins);
  bEl.classList.toggle("dc-cmp-lose", aWins);
}

// ---------------------------------------------------------------------------
// Per-build module: everything that reads/writes a single build's state and
// its own half of the page. Instantiated once per build slot ("a" and "b").
// ---------------------------------------------------------------------------
function createBuild(key) {
  const root = document.querySelector(`#build-${key}`);
  const $ = (id) => document.querySelector(`#${id}-${key}`);
  let state = defaultState();
  let hasCalculated = false;
  let lastResult = null;
  let requestController = null;
  let savedName = null;
  let dirty = false;

  function markSaved(name) {
    savedName = name;
    dirty = false;
    updateBuildHeading(key);
    saveBuildMeta();
    renderComparisonColumnLabels();
  }

  function restoreMeta(meta) {
    savedName = typeof meta?.savedName === "string" ? meta.savedName : null;
    dirty = Boolean(meta?.dirty) && savedName != null;
  }

  function vocationAllows(entry) {
    return Boolean(entry) && (!Array.isArray(entry.vocations) || entry.vocations.includes(state.stats.vocation));
  }

  function populateStaticControls() {
    const vocation = $("vocation");
    vocation.replaceChildren(...metadata.vocations.map((entry) => option(entry.id, entry.name, entry.id === state.stats.vocation)));
    setDatalist(`perkOptions-${key}`, metadata.perks.filter((entry) => entry.selectable !== false && vocationAllows(entry)));
    // Staged spells are listed under their plain name: the selectable card's suffix is an
    // artifact of which tier the API happens to expose ("(No Bonus)", "(Central)", and for
    // Divine Grenade "(Stage 1)", since it has no stage-0 card), never a choice the user
    // makes - the live tier comes from the wheel via resolveStagedSpell().
    setDatalist(`spellOptions-${key}`, metadata.spells.filter((entry) => entry.selectable !== false && vocationAllows(entry)),
      (entry) => spellNameParts(entry.name).base);
    setDatalist(`creatureOptions-${key}`, metadata.creatures);
    renderStatControls();
    renderStances();
    renderEquipment();
    renderSyncedEffects("wheel");
    renderSyncedEffects("proficiency");
    renderPerks();
    renderShieldingField();
    renderRotation();
    renderRotationPresets();
    renderTargets();
  }

  function renderRotationPresets() {
    const select = $("rotationPresetSelect");
    if (!select) return;
    const presets = ROTATION_PRESETS[state.stats.vocation] ?? [];
    const previous = select.value;
    select.replaceChildren(option("", "Choose a preset…"), ...presets.map((preset) => option(preset.name, preset.name)));
    if (presets.some((preset) => preset.name === previous)) select.value = previous;
  }

  function applyRotationPreset() {
    const select = $("rotationPresetSelect");
    const preset = (ROTATION_PRESETS[state.stats.vocation] ?? []).find((entry) => entry.name === select.value);
    if (!preset) return;
    const rows = [{ id: 1, targets: state.stats.vocation === "paladin" ? paladinAutoAttackHits(state.weapon.ammoId) : 1, ratio: 1 }];
    preset.spells.forEach((entry) => {
      const matched = matchByName("spells", entry.name, (candidate) => candidate.selectable !== false && vocationAllows(candidate));
      const spell = resolveStagedSpell(matched);
      if (spell && !rows.some((row) => row.id === spell.id)) rows.push(newRotationRow(spell, numberOrZero(entry.ratio) || 1));
    });
    state.rotation = rows;
    renderRotation();
    renderPerks();
    changed();
  }

  function renderStatControls() {
    applyCritDefaults(state.stats, state.weapon.id);
    const usesMagicLevel = state.stats.vocation === "druid" || state.stats.vocation === "sorcerer";
    const skillField = $("skillField");
    const magicLevelField = $("magicLevelField");
    skillField.hidden = usesMagicLevel;
    magicLevelField.hidden = !usesMagicLevel && state.stats.vocation !== "paladin";
    $("skillFieldLabel").textContent = state.stats.vocation === "paladin"
      ? "Distance fighting"
      : state.stats.vocation === "monk"
        ? "Fist fighting"
        : "Main skill";
    root.querySelectorAll("[data-stat]").forEach((control) => {
      const statKey = control.dataset.stat;
      // Written with their pre-fills by renderRunicMasteryField / renderCharmStatFields below.
      if (statKey === "baseMagicLevel" || CHARM_STAT_KEYS.includes(statKey)) return;
      const value = state.stats[statKey] ?? "";
      if ("value" in control) control.value = value;
      else control.textContent = value;
    });
    // Must come after the loop above: it writes imbuementValue 0 (the "no imbuement" sentinel)
    // straight onto the tier <select>, which matches no option and would blank it out.
    renderImbuement();
    renderRunicMasteryField();
    renderCharmStatFields();
  }

  function renderStances() {
    const fieldset = $("stanceChoices");
    const choices = metadata.stances.filter((stance) => !PURE_SKILL_STANCE_IDS.has(stance.id) && !NON_DAMAGE_STANCE_IDS.has(stance.id) && (stance.selectable || LOCAL_STANCE_MODS[stance.id]) && stance.vocation === state.stats.vocation);
    const legend = document.createElement("legend");
    legend.textContent = "Active stances";
    fieldset.replaceChildren(legend);
    if (!choices.length) {
      const message = document.createElement("span");
      message.className = "dc-no-options";
      message.textContent = "No selectable stance for this vocation.";
      fieldset.append(message);
      return;
    }
    choices.forEach((stance) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = stance.id;
      input.checked = state.stats.stanceIds.includes(stance.id);
      input.addEventListener("change", () => {
        state.stats.stanceIds = choices.filter((choice) => fieldset.querySelector(`input[value="${choice.id}"]`)?.checked).map((choice) => choice.id);
        changed();
      });
      label.append(input, document.createTextNode(stance.name));
      const mod = LOCAL_STANCE_MODS[stance.id];
      if (mod) {
        const note = document.createElement("small");
        note.className = "dc-stance-note";
        note.textContent = mod.note;
        label.append(note);
      }
      fieldset.append(label);
    });
  }

  // Only the "character" scope is unconditional. Every other crit perk scope (auto-attacks,
  // runes, a single element, a named spell) applies to part of the rotation at most, so folding
  // those into one headline number would claim a crit the build doesn't actually run at.
  const UNCONDITIONAL_CRIT_SCOPE = "character";

  function unconditionalCritBonus() {
    const bonus = { chance: 0, damage: 0 };
    aggregatePerks().forEach((row) => {
      const perk = item("perks", row.id);
      if (!perkHasScope(perk, UNCONDITIONAL_CRIT_SCOPE)) return;
      if (perk.bonusType === "crit-chance") bonus.chance += numberOrZero(row.value);
      if (perk.bonusType === "crit-damage") bonus.damage += numberOrZero(row.value);
    });
    return bonus;
  }

  // The weapon's own stats, followed by the critical hit the build actually runs at. Crit is not
  // an input anywhere on the page, so without this line neither the weapon's Strike imbuement
  // (or lack of one) nor the crit picked up from the wheel and proficiency trees would show up
  // anywhere - the damage would just quietly differ from the build next to it.
  function renderWeaponMeta() {
    const weapon = item("weapons", state.weapon.id);
    const crit = applyCritDefaults(state.stats, state.weapon.id);
    const bonus = unconditionalCritBonus();
    const critNote = bonus.chance || bonus.damage
      ? `crit ${crit.chance + bonus.chance}% / ${crit.damage + bonus.damage}% (${crit.chance}% / ${crit.damage}% ${crit.label} + ${bonus.chance}% / ${bonus.damage}% from wheel/proficiency perks)`
      : `crit ${crit.chance}% / ${crit.damage}% (${crit.label})`;
    const details = [
      weapon?.skill,
      weapon?.hands ? `${weapon.hands}-handed` : null,
      weapon?.attack != null ? `${weapon.attack} atk` : null,
      weapon?.damage != null ? `${weapon.damage} ${weapon.damageType ?? ""} damage` : null,
      // Fists are the "no weapon" placeholder and can't be imbued at all, so the note would
      // only be describing a weapon that isn't equipped.
      weapon?.id === 1 ? null : critNote,
    ].filter(Boolean);
    $("weaponMeta").textContent = details.join(" · ");
  }

  function renderEquipment() {
    let weapon = item("weapons", state.weapon.id);
    if (!weapon || !vocationAllows(weapon)) weapon = metadata.weapons.find((entry) => entry.id === 1);
    state.weapon.id = weapon?.id ?? 1;
    const weaponInput = $("weaponSearch");
    weaponInput.value = weaponDisplayName(weapon);
    renderWeaponMeta();

    // Fists can't be forged, so the tier - and with it Onslaught - only applies to a real weapon.
    const tierSelect = $("weaponTierSelect");
    const canForge = weapon?.id !== 1;
    if (!canForge) state.weapon.tier = 0;
    tierSelect.replaceChildren(option(0, "Not forged", !state.weapon.tier), ...ONSLAUGHT_CHANCE_BY_TIER.slice(1)
      .map((chance, index) => option(index + 1, `Tier ${index + 1} · ${chance}% Onslaught`, index + 1 === Number(state.weapon.tier))));
    tierSelect.disabled = !canForge;

    const ammoField = $("ammoField");
    const ammoSelect = $("ammoSelect");
    const showAmmo = state.stats.vocation === "paladin";
    ammoField.hidden = !showAmmo;
    const ammo = metadata.ammo.filter((entry) => weapon?.ammoType && entry.type === weapon.ammoType);
    ammoSelect.replaceChildren(option("", "None"), ...ammo.map((entry) => option(entry.id, `${entry.name} · ${entry.attack} atk`, entry.id === Number(state.weapon.ammoId))));
    ammoSelect.disabled = !ammo.length;
    if (!showAmmo || !ammo.some((entry) => entry.id === Number(state.weapon.ammoId))) state.weapon.ammoId = null;

    const shieldField = $("shieldField");
    const shieldSelect = $("shieldSelect");
    const showShield = state.stats.vocation === "knight";
    shieldField.hidden = !showShield;
    const canUseShield = showShield && weapon?.hands === "one";
    const sortedShields = [...metadata.shields].sort((a, b) => b.defense - a.defense);
    shieldSelect.replaceChildren(option("", "None"), ...sortedShields.map((entry) => option(entry.id, `${entry.name} · ${entry.defense} def`, entry.id === Number(state.weapon.shieldId))));
    shieldSelect.disabled = !canUseShield;
    if (!canUseShield) state.weapon.shieldId = null;

    renderImbuement();
  }

  // Elemental imbuements are a knight-only control here. Kept in its own function because the
  // element/tier pair also has to be re-synced from the change handler, without re-running the
  // whole equipment render.
  function renderImbuement() {
    const showImbuement = state.stats.vocation === "knight";
    $("imbuementField").hidden = !showImbuement;
    $("imbuementTierField").hidden = !showImbuement;
    if (!showImbuement) {
      state.stats.imbuementElement = "";
      state.stats.imbuementValue = 0;
    }
    const tierSelect = $("imbuementTierSelect");
    tierSelect.disabled = !state.stats.imbuementElement;
    tierSelect.value = IMBUEMENT_VALUES.includes(Number(state.stats.imbuementValue))
      ? String(state.stats.imbuementValue)
      : String(DEFAULT_IMBUEMENT_VALUE);
  }

  // The fighting skill the equipped weapon uses. The API's weapon list has no "magic" skill
  // value - wands and rods simply carry no `skill` field at all, and every skill-less entry in
  // /meta/weapons is one - so a missing skill is what identifies a magic weapon. Reading
  // `.skill` and comparing it to "magic" therefore never matched, and every perk below that
  // branches on the weapon's skill silently mapped to nothing on a wand or rod.
  function weaponSkillKind() {
    const weapon = item("weapons", state.weapon.id);
    return weapon ? weapon.skill ?? "magic" : null;
  }

  // The bonus type of the equipped weapon's own skill, for perks that say "weapon skill"
  // instead of naming one (the Weapon Skill Boost conviction perk, Battle Instinct).
  function weaponSkillBonusType() {
    const skill = weaponSkillKind();
    return skill === "magic" ? "magic-level" : skill ? `${skill}-fighting` : null;
  }

  function skillBoostPerk(effect) {
    const name = normalized(effect.name ?? effect.label);
    let bonusType = null;
    if (name.includes("distance skill boost")) bonusType = "distance-fighting";
    else if (name.includes("magic skill boost")) bonusType = "magic-level";
    else if (name.includes("fist fighting skill boost")) bonusType = "fist-fighting";
    else if (name.includes("weapon skill boost")) bonusType = weaponSkillBonusType();
    return bonusType ? metadata.perks.find((perk) => perk.bonusType === bonusType && perk.selectable !== false) : null;
  }

  function typedProficiencyPerk(effect, scopedSpell) {
    const type = Number(effect.type);
    if (type === 5 && scopedSpell) {
      const bonusType = SPELL_AUGMENT_BONUS_TYPES[Number(effect.augmentType)];
      return bonusType ? metadata.perks.find((perk) => perkHasScope(perk, scopedSpell.scope) && perk.bonusType === bonusType
        && perk.selectable !== false) ?? null : null;
    }
    // Bestiary-family damage rows carry the family in `bestiaryName`, so the perk is looked up
    // by it instead of by the row's wording. The text matcher below scores its tokens with
    // `includes()` - a substring test - so "human" also matches inside "humanoid": both perks
    // tied at full coverage and the stable sort handed every Humanoid row to "Damage against
    // Human". Every family the proficiency data uses has a `damage-<family>` perk; an unknown
    // one falls through to the text matcher rather than dropping the row.
    if (type === 6 && effect.bestiaryName) {
      const family = normalized(effect.bestiaryName).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const perk = family && metadata.perks.find((candidate) => candidate.bonusType === `damage-${family}`
        && candidate.selectable !== false);
      if (perk) return perk;
    }
    if (type === 25 || type === 26) {
      // The row says which skill it scales off in `skillId` (PROFICIENCY_SKILLS), so take it from
      // there rather than assuming the weapon's own. Assuming it credited a falcon battleaxe's
      // "+10% of your Shielding" as 10% of axe fighting, the falcon wand/rod's +100% as a whole
      // extra magic level's worth of damage, and every magic-level hybrid's scaling as its full
      // weapon skill.
      // A row naming the vocation's own skill is then credited back against the equipped weapon's
      // skill, the one `stats.skill` carries: an eldritch greataxe's axe rows and an incredible
      // mumpiz slayer's axe rows are both just "your main skill" to a knight.
      const rowSkill = PROFICIENCY_SKILLS[Number(effect.skillId)] ?? weaponSkillKind();
      const skill = (MAIN_SKILLS_BY_VOCATION[state.stats.vocation] ?? []).includes(rowSkill) ? weaponSkillKind() : rowSkill;
      const prefix = skill === "magic" ? "magic-level" : skill;
      const scope = type === 25 ? "auto-attack" : "spell";
      return prefix ? metadata.perks.find((perk) => perk.bonusType === `${prefix}-percent-extra` && perkHasScope(perk, scope) && perk.selectable !== false) ?? null : null;
    }
    const crit = PROFICIENCY_CRIT_PERKS[type];
    if (crit) {
      const scope = crit.element ? PROFICIENCY_ELEMENTS[Number(effect.elementId)] : crit.scope;
      return scope
        ? metadata.perks.find((perk) => perkHasScope(perk, scope) && perk.bonusType === crit.bonusType && perk.selectable !== false) ?? null
        : null;
    }
    let bonusType = null;
    if (type === 28) bonusType = "alpha-strike";
    if (type === 29) bonusType = "omega-strike";
    if (type === 30) bonusType = "armor-penetration";
    if (type === 31) {
      const element = PROFICIENCY_ELEMENTS[Number(effect.elementId)];
      if (element) bonusType = `${element}-pierce-weapon`;
    }
    return bonusType ? metadata.perks.find((perk) => perk.bonusType === bonusType && perk.selectable !== false) : null;
  }

  // Focus Mastery boosts one spell of the rotation, so its options are the rotation itself.
  // Auto-attack is excluded (the perk only applies to a damage spell), and so is the focus
  // spell that triggers it.
  function effectChoiceOptions(choices) {
    if (!choices.spellChoice) return choices.options;
    return [
      { id: "", label: "No spell boosted", perks: [] },
      ...state.rotation.flatMap((row) => {
        const spell = row.id === 1 ? null : item("spells", row.id);
        const name = spell ? spellNameParts(spell.name).base : "";
        if (!spell || FOCUS_MASTERY_TRIGGER_SPELLS.has(plainName(name))) return [];
        return [{ id: String(spell.id), label: name, perks: [{ bonusType: "focus-mastery", value: spell.id }] }];
      }),
    ];
  }

  function activeEffectChoice(effect, choices) {
    const options = effectChoiceOptions(choices);
    return options.find((entry) => entry.id === state.effectChoices?.[normalized(effect.name)]) ?? options[0];
  }

  function perkFromSpec(spec) {
    const bonusType = spec.weaponSkill ? weaponSkillBonusType() : spec.bonusType;
    const perk = bonusType && metadata.perks.find((candidate) => candidate.bonusType === bonusType
      && (!spec.scope || perkHasScope(candidate, spec.scope))
      && candidate.selectable !== false && vocationAllows(candidate));
    return perk ? { id: perk.id, value: spec.value, apiName: perk.name } : null;
  }

  // A situational perk carries no value of its own: either the option the user picked in
  // renderEffectChoices or - for PLANNER_EFFECT_AUTO - the equipped weapon decides which API
  // perks it becomes. Returns a list because one perk can map onto several (Ballistic Mastery).
  function situationalPerks(effect) {
    const auto = plannerEffectAuto(effect);
    if (auto) return auto(item("weapons", state.weapon.id)).perks.map(perkFromSpec).filter(Boolean);
    const choices = plannerEffectChoices(effect);
    if (!choices) return null;
    return (activeEffectChoice(effect, choices).perks ?? []).map(perkFromSpec).filter(Boolean);
  }

  // Every mapping path funnels through here so a single effect can contribute more than one perk.
  // `keepSkillBonuses` is only for the synced-effect chips, which need to know whether a row was
  // dropped as an already-on-the-character-sheet skill bonus or genuinely didn't map to anything.
  function mapPlannerEffectPerks(effect, { keepSkillBonuses = false } = {}) {
    // Augmented Focus Spells grants the same base damage bonus to two spells. Its second-stage
    // cooldown detail does not carry a damage bonus.
    if (normalized(effect.name) === "augmented focus spells") {
      const percent = normalized(effect.detail).match(/^\+(\d+(?:[.,]\d+)?)%\s+base damage\b/)?.[1];
      if (percent == null) return [];
      const value = Number(percent.replace(",", "."));
      return ["hells-core", "rage-of-the-skies"]
        .map((scope) => perkFromSpec({ scope, bonusType: "base-damage", value }))
        .filter(Boolean);
    }
    const situational = situationalPerks(effect);
    if (situational) return situational;
    const mapped = mapPlannerEffect(effect, { keepSkillBonuses });
    return mapped ? [mapped] : [];
  }

  function mapPlannerEffect(effect, { keepSkillBonuses = false } = {}) {
    const text = normalized(effectText(effect));
    if (!text || /damage and healing/.test(text) || isHealingOnlyEffect(effect) || isRevelationMasteryEffect(effect)) return null;
    const scopedSpell = effectSpell(effect);
    // See effectSpell: the row is about one spell and the API doesn't model it.
    if (effect.spellName && !scopedSpell) return null;
    let perk = typedProficiencyPerk(effect, scopedSpell) ?? skillBoostPerk(effect);
    if (!perk) {
      const name = normalized(effect.name ?? "");
      perk = metadata.perks.find((candidate) => normalized(candidate.name) === name && candidate.selectable !== false);
    }
    if (!perk) {
      const candidates = metadata.perks.filter((candidate) => candidate.selectable !== false && vocationAllows(candidate)
        && (!scopedSpell || perkHasScope(candidate, scopedSpell.scope))).map((candidate) => {
        const tokens = words(candidate.name);
        const matches = tokens.filter((token) => text.includes(token)).length;
        return { candidate, matches, coverage: tokens.length ? matches / tokens.length : 0 };
      }).filter((entry) => entry.matches >= 1 && entry.coverage >= .72)
        .sort((left, right) => right.coverage - left.coverage || right.matches - left.matches);
      perk = candidates[0]?.candidate ?? null;
    }
    if (!perk) return null;
    // See CHARACTER_SHEET_SKILL_BONUS_TYPES: a planner's flat skill rows are already part of the
    // skill the user types in the character section, so they map to nothing.
    if (!keepSkillBonuses && isCharacterSheetSkillPerk(perk)) return null;
    const value = effectNumber(effect, perk);
    if (value == null || !Number.isFinite(value)) return null;
    return { id: perk.id, value, apiName: perk.name, sourceLabel: effect.label ?? `${effect.name}${effect.value ? ` ${effect.value}` : ""}` };
  }

  function expandedEffects(source) {
    const effects = source === "wheel" ? state.wheelPlanner.effects : state.proficiencyPlanner.effects;
    return effects.flatMap((effect) => effect.details?.length
      ? effect.details.map((detail) => ({ ...effect, detail, label: `${effect.name}: ${detail}` }))
      : [{ ...effect, rawValue: effect.rawValue ?? effect.value }]);
  }

  function mappedPlannerPerks(source) {
    const grouped = new Map();
    expandedEffects(source).forEach((effect) => {
      mapPlannerEffectPerks(effect).forEach((mapped) => {
        const perk = item("perks", mapped.id);
        const previous = grouped.get(mapped.id);
        // A spellId perk (Focus mastery) names a spell rather than carrying an amount, so the
        // last one wins - adding two spell ids together would point at an unrelated spell.
        const value = perk?.valueType === "stage" ? Math.max(previous?.value ?? 0, mapped.value)
          : perk?.valueType === "spellId" ? mapped.value
            : (previous?.value ?? 0) + mapped.value;
        grouped.set(mapped.id, { id: mapped.id, value, apiName: mapped.apiName });
      });
    });
    return [...grouped.values()];
  }

  // Situational perks can't be read off the planner - which half of Positional Tactics is live
  // depends on where the character is standing - so they get a real dropdown in the planner's
  // own section, appearing only while the synced build actually contains the perk.
  function renderEffectChoices(source) {
    const container = $(source === "wheel" ? "wheelEffectChoices" : "proficiencyEffectChoices");
    if (!container) return;
    const effects = (source === "wheel" ? state.wheelPlanner.effects : state.proficiencyPlanner.effects) ?? [];
    const rows = effects.flatMap((effect) => {
      const choices = plannerEffectChoices(effect);
      return choices ? [{ effect, choices }] : [];
    });
    container.replaceChildren();
    container.hidden = rows.length === 0;
    rows.forEach(({ effect, choices }) => {
      const key = normalized(effect.name);
      const label = document.createElement("label");
      label.append(document.createTextNode(effect.name));
      const select = document.createElement("select");
      select.setAttribute("aria-label", `${effect.name} active bonus`);
      const active = activeEffectChoice(effect, choices);
      select.replaceChildren(...effectChoiceOptions(choices).map((entry) => option(entry.id, entry.label, entry.id === active.id)));
      select.addEventListener("change", () => {
        state.effectChoices = { ...state.effectChoices, [key]: select.value };
        state.wheelPerks = mappedPlannerPerks("wheel");
        state.proficiencyPerks = mappedPlannerPerks("proficiency");
        renderSyncedEffects(source);
        changed();
      });
      label.append(select);
      container.append(label);
    });
  }

  function renderSyncedEffects(source) {
    const planner = source === "wheel" ? state.wheelPlanner : state.proficiencyPlanner;
    const container = $(source === "wheel" ? "wheelSyncedEffects" : "proficiencySyncedEffects");
    const countEl = $(source === "wheel" ? "wheelEffectsCount" : "proficiencyEffectsCount");
    const effectCount = planner.effects?.length ?? 0;
    if (countEl) { countEl.textContent = String(effectCount); countEl.hidden = effectCount === 0; }
    renderEffectChoices(source);
    container.replaceChildren();
    if (!planner.effects?.length) {
      const empty = document.createElement("div");
      empty.className = "dc-empty-row";
      empty.textContent = `Open the ${source === "wheel" ? "Wheel" : "Proficiency"} planner to choose this part of the build.`;
      container.append(empty);
      return;
    }
    planner.effects.forEach((effect) => {
      const details = [...new Set((Array.isArray(effect.details) ? effect.details : []).map((detail) => String(detail).trim()).filter(Boolean))];
      const perksOf = (options) => (details.length
        ? details.flatMap((detail) => mapPlannerEffectPerks({ ...effect, detail }, options))
        : mapPlannerEffectPerks(effect, options));
      const local = localEffectState(effect);
      const mapped = perksOf().length > 0 || Boolean(local?.applied);
      // Situational perks report which branch is live; the user picks it in the planner
      // section's own dropdown (renderEffectChoices), not in this hover popover.
      const choices = plannerEffectChoices(effect);
      const auto = plannerEffectAuto(effect);
      const chosen = choices ? activeEffectChoice(effect, choices) : null;
      const situationalNote = local ? local.note
        : auto ? auto(item("weapons", state.weapon.id)).note
          : chosen ? (choices.spellChoice && chosen.id ? `Boosts ${chosen.label}` : chosen.label) : null;
      const chip = document.createElement("span");
      chip.className = `dc-synced-effect ${mapped ? "mapped" : "unmapped"}${details.length || situationalNote ? " has-details" : ""}`;
      const label = document.createElement("strong");
      label.textContent = effect.label ?? `${effect.name}${effect.value ? ` ${effect.value}` : ""}`;
      chip.append(label);
      if (situationalNote) {
        const description = document.createElement("small");
        description.textContent = situationalNote;
        chip.append(description);
      }
      if (details.length) {
        const description = document.createElement("small");
        description.textContent = details.join(" · ");
        chip.append(description);
      }
      // A flat-skill row does map to a real API perk - it is dropped on purpose (see
      // CHARACTER_SHEET_SKILL_BONUS_TYPES), so say that rather than calling it unsupported.
      const bakedIntoSkill = !mapped && perksOf({ keepSkillBonuses: true }).length > 0;
      chip.title = local?.applied ? "Included in damage calculation - applied on top of the API's result, which has no perk for it"
        : mapped ? "Included in damage calculation"
          : isRevelationMasteryEffect(effect) ? "Already counted in the revelation perk's stage - not added again"
          : bakedIntoSkill ? "Already part of the skill you enter in the character section - not added again"
            : "Informational or not supported by the damage API";
      container.append(chip);
    });
  }

  function valueControl(perk, row) {
    const control = perk.valueType === "spellId" ? document.createElement("select") : document.createElement("input");
    if (perk.valueType === "spellId") {
      const spells = metadata.spells.filter((spell) => state.rotation.some((entry) => entry.id === spell.id));
      control.replaceChildren(option("", "Choose spell"), ...spells.map((spell) => option(spell.id, spell.name, spell.id === Number(row.value))));
    } else {
      control.type = "number";
      control.step = perk.valueType === "stage" ? "1" : "0.1";
      control.min = "0";
      if (perk.valueType === "stage") control.max = "3";
      control.value = perk.valueType === "ignored" ? "0" : row.value;
      control.disabled = perk.valueType === "ignored";
    }
    control.setAttribute("aria-label", `${perk.name} value`);
    control.addEventListener("change", () => {
      row.value = numberOrZero(control.value);
      changed();
    });
    return control;
  }

  function renderPerks() {
    const container = $("manualPerks");
    container.replaceChildren();
    if (!state.manualPerks.length) {
      const empty = document.createElement("div");
      empty.className = "dc-empty-row";
      empty.textContent = "No additional API perks added.";
      container.append(empty);
      return;
    }
    state.manualPerks.forEach((row) => {
      const perk = item("perks", row.id);
      if (!perk) return;
      const element = document.createElement("div");
      element.className = "dc-data-row dc-perk-row";
      const identity = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = perk.name;
      const hint = document.createElement("small");
      hint.textContent = perk.valueType === "ignored" ? "Enabled" : perk.valueDescription;
      identity.append(title, hint);
      const remove = removeButton(() => {
        state.manualPerks = state.manualPerks.filter((candidate) => candidate !== row);
        renderPerks();
        changed();
      });
      element.append(identity, valueControl(perk, row), remove);
      container.append(element);
    });
  }

  function renderRotation() {
    const container = $("rotationRows");
    container.replaceChildren();
    state.rotation = state.rotation.filter((row) => item("spells", row.id));
    // A Beam Mastery row fits two counts into the targets cell, so that column (header included)
    // widens while one is in the rotation - at the usual width the numbers get clipped.
    container.parentElement.classList.toggle("dc-rotation-has-beam", state.rotation.some((row) => beamTargetSplit(row)));
    // Focus Mastery's dropdown lists the rotation's spells, so it follows every rotation edit.
    renderEffectChoices("wheel");
    if (!state.rotation.length) {
      const empty = document.createElement("div");
      empty.className = "dc-empty-row";
      empty.textContent = "Add auto-attack and the spells used in your rotation.";
      container.append(empty);
      return;
    }
    state.rotation.forEach((row) => {
      const spell = item("spells", row.id);
      const element = document.createElement("div");
      element.className = "dc-data-row dc-rotation-row";
      const identity = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = spellNameParts(spell.name).base;
      const hint = document.createElement("small");
      hint.textContent = [spell.spellType, spell.element, rotationHitsLabel(spell), spell.stage ? `Stage ${spell.stage}` : null].filter(Boolean).join(" · ");
      identity.append(title, hint);
      const beamSplit = beamTargetSplit(row);
      const targets = beamSplit ? beamTargetsInput(row, beamSplit, changed) : numericRowInput(row, "targets", 0, "Average targets", changed);
      const ratio = numericRowInput(row, "ratio", 0, "Cast ratio", changed);
      // The API adds the basic attack once per turn on top of the ratio-weighted average of the
      // spells, so its own ratio is ignored server-side (0 included). An editable field here
      // would be a control that silently does nothing.
      if (row.id === 1) { ratio.type = "text"; ratio.value = "N/A"; ratio.disabled = true; }
      element.append(identity, targets, ratio, removeButton(() => {
        state.rotation = state.rotation.filter((candidate) => candidate !== row);
        renderRotation();
        renderPerks();
        changed();
      }));
      container.append(element);
    });
  }

  function renderTargets() {
    const container = $("targetRows");
    container.replaceChildren();
    state.targets = state.targets.filter((row) => item("creatures", row.id));
    renderCharmStatFields();
    if (!state.targets.length) {
      const empty = document.createElement("div");
      empty.className = "dc-empty-row";
      empty.textContent = "No targets: results will show raw damage without creature defenses.";
      container.append(empty);
      return;
    }
    state.targets.forEach((row) => {
      const creature = item("creatures", row.id);
      const element = document.createElement("div");
      element.className = "dc-data-row dc-target-row";
      const identity = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = creature.name;
      const hint = document.createElement("small");
      hint.textContent = `${Number(creature.hitpoints).toLocaleString()} HP · ${creature.bestiaryClass ?? "Creature"}`;
      identity.append(title, hint);
      const ratio = numericRowInput(row, "ratio", 0, "Kill ratio", changed);
      const charm = document.createElement("select");
      charm.setAttribute("aria-label", `${creature.name} charm`);
      charm.replaceChildren(option("", "No charm"), ...metadata.charms.map((entry) => option(entry.id, entry.name, entry.id === Number(row.charmId))));
      const tier = document.createElement("select");
      tier.setAttribute("aria-label", `${creature.name} charm tier`);
      const selectedTier = Number(row.charmTier) || DEFAULT_CHARM_TIER;
      tier.replaceChildren(...[1, 2, 3].map((value) => option(value, `T${value}`, value === selectedTier)));
      tier.disabled = !row.charmId;
      charm.addEventListener("change", () => {
        row.charmId = charm.value ? Number(charm.value) : null;
        row.charmTier = Number(tier.value) || DEFAULT_CHARM_TIER;
        tier.disabled = !row.charmId;
        renderCharmStatFields();
        changed();
      });
      tier.addEventListener("change", () => { row.charmTier = Number(tier.value); changed(); });
      element.append(identity, ratio, charm, tier, removeButton(() => {
        state.targets = state.targets.filter((candidate) => candidate !== row);
        renderTargets();
        changed();
      }));
      container.append(element);
    });
  }

  // Max HP / max mana under the target list, each shown only while some target's charm reads it.
  // A stat left at 0 is pre-filled with its estimate from vocation and level, with a warning that
  // it leaves out wheel and gear. As with Runic Mastery, the pre-fill isn't written while the field
  // has focus, so clearing it to type a new number doesn't refill it mid-edit.
  function renderCharmStatFields() {
    const required = charmStatsRequiredBy(state.targets);
    const estimated = [];
    root.querySelectorAll("[data-charm-stat]").forEach((field) => {
      const key = field.dataset.charmStat;
      field.hidden = !required.has(key);
      if (required.has(key) && !state.stats[key]) estimated.push(key);
      const input = field.querySelector("input");
      if (input && input !== document.activeElement) input.value = state.stats[key] || estimatedCharmStat(state.stats, key);
    });
    $("charmStatFields").hidden = !required.size;
    const warning = $("charmStatEstimate");
    warning.hidden = !estimated.length;
    if (estimated.length) {
      const stats = estimated.map((key) => CHARM_STAT_LABELS[key]).join(" and ");
      const vocation = item("vocations", state.stats.vocation)?.name ?? state.stats.vocation;
      warning.textContent = `Estimated ${stats} for a level ${state.stats.level} ${vocation} without wheel, gear or other bonuses, so the charm damage comes out low. Enter your in-game ${stats} for an accurate result.`;
    }
  }

  // Whether any perk in the build scales its damage off shielding. Checked against the perks
  // themselves rather than the planner rows, so a perk added by hand in the "Additional API
  // perks" section counts too - it would otherwise be sent with no skill to scale and score 0.
  function usesShieldingPerks(perks = aggregatePerks()) {
    return perks.some((row) => item("perks", row.id)?.bonusType === "shield-percent-extra" && numberOrZero(row.value) > 0);
  }

  // Shielding is the one skill a bonus can scale off that the Character section never asks for
  // and that is worth asking for at all (every other one falls back to DEFAULT_OFF_SKILL), so
  // rather than a field every build has to scroll past, it appears under the proficiency that
  // needs it. The value itself is written by renderStatControls with every other [data-stat]
  // control, already pre-filled for the vocation.
  function renderShieldingField() {
    const field = $("shieldingFields");
    if (field) field.hidden = !usesShieldingPerks();
  }

  // Runic Mastery (API perk "Runic mastery", an on/off perk whose value is ignored) raises a rune's
  // magic level by a share of stats.baseMagicLevel - the magic level without buffs - and the API
  // silently adds nothing when that stat is missing. Unlike shielding its value is 0, so the
  // check is presence rather than a positive value.
  function usesRunicMastery(perks = aggregatePerks()) {
    return perks.some((row) => item("perks", row.id)?.bonusType === "runic-mastery");
  }

  // What stats.baseMagicLevel stands in for while the user hasn't typed one (it's 0), recomputed
  // as the magic level changes. Only druids and sorcerers have Runic Mastery on their wheel, and
  // both type their magic level in the Character section.
  function fallbackBaseMagicLevel() {
    return Math.round(numberOrZero(state.stats.magicLevel) * BASE_MAGIC_LEVEL_SHARE);
  }

  // Lives in the wheel section, since Runic Mastery is a wheel perk. The pre-fill is written as the
  // field's value, but not while the field has focus: clearing it to type a new number would
  // otherwise refill it mid-edit.
  function renderRunicMasteryField() {
    const field = $("runicMasteryFields");
    if (!field) return;
    field.hidden = !usesRunicMastery();
    const input = field.querySelector("input");
    if (!input || input === document.activeElement) return;
    input.value = numberOrZero(state.stats.baseMagicLevel) || fallbackBaseMagicLevel();
  }

  function addPerk() {
    const input = $("manualPerkSearch");
    const perk = matchByName("perks", input.value, (entry) => entry.selectable !== false && vocationAllows(entry));
    if (!perk) { input.setCustomValidity("Choose a perk from the list."); input.reportValidity(); return; }
    input.setCustomValidity("");
    if (!state.manualPerks.some((row) => row.id === perk.id)) state.manualPerks.push({ id: perk.id, value: perk.valueType === "stage" ? 1 : 0 });
    input.value = "";
    renderPerks();
    changed();
  }

  function addSpell() {
    const input = $("spellSearch");
    const matched = matchByName("spells", input.value, (entry) => entry.selectable !== false && vocationAllows(entry));
    if (!matched) { input.setCustomValidity("Choose a spell from the list."); input.reportValidity(); return; }
    input.setCustomValidity("");
    const spell = resolveStagedSpell(matched);
    if (!state.rotation.some((row) => row.id === spell.id)) state.rotation.push(newRotationRow(spell));
    input.value = "";
    renderRotation();
    renderPerks();
    changed();
  }

  function addTarget() {
    const input = $("creatureSearch");
    const creature = matchByName("creatures", input.value);
    if (!creature) { input.setCustomValidity("Choose a creature from the list."); input.reportValidity(); return; }
    input.setCustomValidity("");
    if (!state.targets.some((row) => row.id === creature.id)) state.targets.push({ id: creature.id, ratio: 1, charmId: null, charmTier: DEFAULT_CHARM_TIER });
    input.value = "";
    renderTargets();
    changed();
  }

  // Storm arrows hit a smaller area than diamond arrows, so the auto-attack row's average
  // targets follows the equipped ammunition. Only a row still sitting on one of the two known
  // defaults is moved — anything else is the user's own measured value.
  function syncAutoAttackTargets() {
    if (state.stats.vocation !== "paladin") return;
    const row = state.rotation.find((entry) => entry.id === 1);
    if (!row) return;
    const current = Number(row.targets);
    if (current !== PALADIN_AUTO_ATTACK_HITS && current !== STORM_ARROW_AUTO_ATTACK_HITS) return;
    row.targets = paladinAutoAttackHits(state.weapon.ammoId);
  }

  function setHuntLogStatus(message, isError) {
    const status = $("huntLogStatus");
    status.textContent = message;
    status.classList.toggle("dc-hunt-import-error", Boolean(isError));
  }

  function importHuntLog() {
    const input = $("huntAnalyserLog");
    const kills = parseHuntAnalyserKills(input.value);
    if (!kills) { setHuntLogStatus("Couldn't find a \"Killed Monsters\" section — paste the full session log.", true); return; }
    if (!kills.length) { setHuntLogStatus("No creatures found in that log.", true); return; }
    const total = kills.reduce((sum, kill) => sum + kill.count, 0);
    const unmatched = [];
    let added = 0;
    kills.forEach(({ name, count }) => {
      const creature = matchByName("creatures", name);
      if (!creature) { unmatched.push(name); return; }
      const ratio = Math.round((count / total) * 100) / 100;
      const existing = state.targets.find((row) => row.id === creature.id);
      if (existing) existing.ratio = ratio; else state.targets.push({ id: creature.id, ratio, charmId: null, charmTier: DEFAULT_CHARM_TIER });
      added++;
    });
    if (!added) { setHuntLogStatus(`Couldn't match any creatures from the log: ${unmatched.join(", ")}.`, true); return; }
    setHuntLogStatus(
      unmatched.length
        ? `Added ${added} target${added === 1 ? "" : "s"} with kill ratios. Couldn't match: ${unmatched.join(", ")}.`
        : `Added ${added} target${added === 1 ? "" : "s"} with kill ratios from the log.`,
      false,
    );
    input.value = "";
    renderTargets();
    changed();
  }

  function aggregatePerks(groups = [state.wheelPerks, state.proficiencyPerks, state.manualPerks]) {
    const totals = new Map();
    groups.flat().forEach((row) => {
      const perk = item("perks", row.id);
      const previous = totals.get(row.id);
      // The API takes a stage perk's value as-is rather than rejecting one outside 0-3, so it's
      // clamped here, on the one path every planner and manual perk takes to the request.
      if (perk?.valueType === "stage") totals.set(row.id, Math.min(3, Math.max(previous ?? 0, numberOrZero(row.value))));
      // Same as in mappedPlannerPerks: a spellId value is an id, not an amount to add up.
      else if (perk?.valueType === "spellId") totals.set(row.id, numberOrZero(row.value));
      else totals.set(row.id, (previous ?? 0) + numberOrZero(row.value));
    });
    return [...totals].map(([id, value]) => ({ id, value }));
  }

  function damageRequest({ wheel = true, proficiency = true, manual = true } = {}) {
    // The proficiency planner can swap the weapon without a stat re-render, so the Strike
    // assumption is refreshed here rather than trusted from the last render.
    applyCritDefaults(state.stats, state.weapon.id);
    const stats = { vocation: state.stats.vocation };
    const usesMagicLevel = state.stats.vocation === "druid" || state.stats.vocation === "sorcerer";
    const apiStanceIds = [];
    const statMultipliers = {};
    const statAdders = {};
    const stancePerks = [];
    state.stats.stanceIds.forEach((id) => {
      const mod = LOCAL_STANCE_MODS[id];
      if (!mod) { apiStanceIds.push(id); return; }
      if (mod.asPerks) {
        // Rounded like the statKeys loop below: magic level is a whole number in game.
        const value = numberOrZero(state.stats[mod.stat]);
        const gain = Math.round(value * mod.multiplier) - value;
        if (gain > 0) mod.asPerks.forEach((perkId) => stancePerks.push({ id: perkId, value: gain }));
        return;
      }
      if (mod.multiplier) statMultipliers[mod.stat] = (statMultipliers[mod.stat] ?? 1) * mod.multiplier;
      if (mod.addFromStat) statAdders[mod.stat] = (statAdders[mod.stat] ?? 0) + numberOrZero(state.stats[mod.addFromStat]) * mod.addFactor;
    });
    const statKeys = ["level", "bonus", "critChance", "critDamage", usesMagicLevel ? "magicLevel" : "skill"];
    if (state.stats.vocation === "paladin") statKeys.push("magicLevel");
    statKeys.forEach((key) => {
      const value = key === "bonus" && !wheel ? 0 : Number(state.stats[key]);
      if (!Number.isFinite(value)) return;
      const boosted = (statMultipliers[key] ? value * statMultipliers[key] : value) + (statAdders[key] ?? 0);
      // Skills and magic level are whole numbers in game, so a stance that adds a share of
      // another stat (Divine Defiance: 6% of distance fighting) or scales its own rounds to
      // the nearest integer rather than handing the formula a fractional
      // magic level - which is what made otherwise-correct paladin builds come out slightly off.
      stats[key] = boosted === value ? value : Math.round(boosted);
    });
    const imbuementValue = Number(state.stats.imbuementValue);
    if (state.stats.vocation === "knight" && IMBUEMENT_ELEMENTS.includes(state.stats.imbuementElement) && IMBUEMENT_VALUES.includes(imbuementValue)) {
      stats.imbuementElement = state.stats.imbuementElement;
      stats.imbuementValue = imbuementValue;
    }
    if (apiStanceIds.length) stats.stanceIds = apiStanceIds;
    // Without these the API scores Overpower/Overflux as 0 rather than rejecting the request, so a
    // charm whose stat wasn't entered gets the same estimate renderCharmStatFields pre-fills.
    const charmStats = charmStatsRequiredBy(state.targets);
    CHARM_STAT_KEYS.forEach((key) => {
      const value = Math.round(numberOrZero(state.stats[key])) || (charmStats.has(key) ? estimatedCharmStat(state.stats, key) : 0);
      if (value > 0) stats[key] = value;
    });
    // The API has no field for the forge tier itself - it only takes the Onslaught chance the
    // tier grants, under its in-game name for that hit type ("Fatal").
    const fatalChance = ONSLAUGHT_CHANCE_BY_TIER[state.weapon.tier] ?? 0;
    if (fatalChance) stats.fatalChance = fatalChance;
    const weapon = { id: Number(state.weapon.id) || 1 };
    if (state.weapon.ammoId) weapon.ammoId = Number(state.weapon.ammoId);
    if (state.weapon.shieldId) weapon.shieldId = Number(state.weapon.shieldId);
    const rotation = state.rotation.flatMap((row) => {
      const spell = item("spells", row.id);
      const ids = spell?.bundledSpellIds?.length ? spell.bundledSpellIds : [row.id];
      // Every other bundle's extra card lands on the same creatures as its base card, so they
      // share one count; a beam's central and outer hits land on different ones.
      const beamSplit = beamTargetSplit(row);
      return ids.map((id) => {
        const targets = beamSplit ? (item("spells", id)?.isExtra ? beamSplit.outer : beamSplit.central) : row.targets;
        return { id, targets: Math.max(0, numberOrZero(targets)), ...(id === 1 ? {} : { ratio: Math.max(0, numberOrZero(row.ratio)) }) };
      });
    });
    const targets = state.targets.map((row) => ({
      id: row.id,
      ratio: Math.max(0, numberOrZero(row.ratio)),
      ...(row.charmId ? { charmId: Number(row.charmId), charmTier: Number(row.charmTier) || 1 } : {}),
    }));
    const perkGroups = [];
    if (wheel) perkGroups.push(state.wheelPerks);
    if (proficiency) perkGroups.push(state.proficiencyPerks);
    if (manual) perkGroups.push(state.manualPerks);
    perkGroups.push(stancePerks);
    const perks = aggregatePerks(perkGroups);
    // The API scores a "% shielding as extra damage" perk against stats.shielding and silently
    // adds nothing when it is missing, so the stat rides along with the perk - and only with it,
    // since a build without one never shows the input (see renderShieldingField). A contribution
    // run that drops the proficiency group drops the perk, and with it the stat.
    if (usesShieldingPerks(perks)) stats.shielding = Math.max(0, Math.round(numberOrZero(state.stats.shielding)));
    if (usesRunicMastery(perks)) stats.baseMagicLevel = Math.round(numberOrZero(state.stats.baseMagicLevel)) || fallbackBaseMagicLevel();
    // Same reasoning for every other skill a perk can scale off. The weapon's own is already in
    // `stats.skill` and the API reads it from there, so only the ones nobody in this vocation
    // trains are left - they ride along at DEFAULT_OFF_SKILL rather than as a field to fill in.
    // `??=`, so a magic level the statKeys loop above already wrote - a paladin's or a caster's,
    // with its stance bonuses applied (Divine Defiance) - isn't replaced by the floor here.
    const ownSkillStat = SKILL_STATS[weaponSkillKind()];
    const offSkillValue = (statKey) => (statKey === "magicLevel"
      ? OFF_MAGIC_LEVEL_BY_VOCATION[state.stats.vocation] ?? DEFAULT_OFF_SKILL
      : DEFAULT_OFF_SKILL);
    perks.forEach((row) => {
      const statKey = skillStatForPerk(item("perks", row.id));
      if (!statKey || statKey === ownSkillStat || statKey === "shielding") return;
      if (numberOrZero(row.value) > 0) stats[statKey] ??= offSkillValue(statKey);
    });
    return { stats, weapon, perks, rotation, targets };
  }

  function changed() {
    // Perks move from many places - planner syncs, manual perk rows, effect choices - and they
    // all land here, so this is the one hook that keeps the crit summary from going stale.
    renderWeaponMeta();
    renderShieldingField();
    renderRunicMasteryField();
    renderCharmStatFields();
    saveState();
    if (savedName && !dirty) {
      dirty = true;
      updateBuildHeading(key);
      saveBuildMeta();
    }
  }

  // The stage of a staged spell comes from the wheel's *revelation* perk ("Spiritual Outburst",
  // "Twin Bursts", "Beam Mastery", ...), which the planner reports as its own summary row with a
  // "Stage N" value. It is read straight off those rows because state.wheelPerks can't carry it:
  // the damage API has no perk for the revelation itself, only percent perks named
  // "<Spell> base damage" / "... critical hit damage", so mappedPlannerPerks drops the revelation
  // row entirely. Matching those percent perks by name prefix instead (the previous approach) read
  // an augment's percentage as a stage, so a monk with Spiritual Outburst III but no Augmented
  // Spiritual Outburst scored stage 0 and lost the whole repeat hit, while any augment at all
  // pinned it to stage 3.
  function activeSpellStages() {
    return Object.fromEntries(Object.entries(STAGED_SCOPE_PERK).map(([scope, perkName]) => [scope, wheelRevelationStage(perkName)]));
  }

  // The unlocked stage (0-3) of a revelation perk, read off its wheel summary row.
  function wheelRevelationStage(perkName) {
    // Older saved builds predate the planner's `group` field, so only reject a wrong group.
    // Names are compared punctuation-insensitively: the planner renders "Executioner's Throw"
    // with whichever apostrophe the client string uses.
    const effect = (state.wheelPlanner.effects ?? []).find((entry) => (entry.group ?? "revelation") === "revelation"
      && plainName(entry.name) === plainName(perkName));
    return effect ? revelationStage(effectText(effect)) : 0;
  }

  // What Divine Empowerment is worth to this build, or null while the wheel hasn't unlocked it.
  // `uptime` is the share of combat turns fought inside the field: with the default "cooldown"
  // choice that's the 3 turns (6s) it covers out of every cast interval - 6 of 30s at stage 3,
  // 6 of 22.5s with the gem mod - so the multiplier is the turn-weighted average of hits landing
  // inside (+12%) and outside it. See DIVINE_EMPOWERMENT for where those numbers come from.
  function divineEmpowerment() {
    const stage = wheelRevelationStage(DIVINE_EMPOWERMENT.perkName);
    if (!stage) return null;
    // The planner sums every copy of the mod into one row valued like "-6s".
    const reduction = (state.wheelPlanner.effects ?? [])
      .filter((entry) => plainName(entry.name) === DIVINE_EMPOWERMENT.augmentName)
      .reduce((total, entry) => total + Math.abs(numberOrZero(String(entry.value ?? "").replace(",", ".").match(/[-+]?\d+(?:\.\d+)?/)?.[0])), 0);
    const baseCooldown = DIVINE_EMPOWERMENT.cooldownByStage[stage];
    const cooldown = Math.max(DIVINE_EMPOWERMENT.durationSeconds, baseCooldown - reduction);
    const bonus = DIVINE_EMPOWERMENT.bonusByStage[stage];
    const choice = activeEffectChoice({ name: DIVINE_EMPOWERMENT.perkName }, PLANNER_EFFECT_CHOICES[DIVINE_EMPOWERMENT.perkName]).id;
    const turns = Math.ceil(DIVINE_EMPOWERMENT.durationSeconds / COMBAT_TURN_SECONDS);
    const interval = cooldown / DIVINE_EMPOWERMENT.usageEfficiency;
    const uptime = choice === "field" ? 1 : choice === "off" ? 0 : Math.min(1, (turns * COMBAT_TURN_SECONDS) / interval);
    return { stage, bonus, baseCooldown, cooldown, turns, interval, choice, uptime, multiplier: 1 + (bonus / 100) * uptime };
  }

  // Divine Empowerment's two summary rows - the revelation perk and the gem mod that shortens its
  // cooldown - map to no API perk, but they aren't dead: divineEmpowerment() scales the result
  // with them. Returns the chip's note and whether the row currently changes the damage, or null
  // for every other row.
  function localEffectState(effect) {
    const name = plainName(effect.name);
    const isPerk = name === DIVINE_EMPOWERMENT.perkName && (effect.group ?? "revelation") === "revelation";
    if (!isPerk && name !== DIVINE_EMPOWERMENT.augmentName) return null;
    const model = divineEmpowerment();
    if (!model) return isPerk ? { applied: false, note: "Not unlocked - no bonus" } : null;
    if (!isPerk) {
      return model.choice === "cooldown"
        ? { applied: true, note: `Divine Empowerment cooldown ${model.baseCooldown}s → ${model.cooldown}s` }
        : { applied: false, note: "Only matters when Divine Empowerment is set to regular use" };
    }
    if (model.choice === "off") return { applied: false, note: "Not used - no bonus" };
    if (model.choice === "field") return { applied: true, note: `+${model.bonus}% damage (always inside the field)` };
    const average = Math.round((model.multiplier - 1) * 10000) / 100;
    const interval = Math.round(model.interval * 10) / 10;
    const usage = Math.round(DIVINE_EMPOWERMENT.usageEfficiency * 100);
    return { applied: true, note: `+${model.bonus}% on ${model.turns} turns every ${interval}s (${model.cooldown}s cooldown, used at ${usage}%): +${average}% average damage` };
  }

  // The tier-matched card for a staged scope (Ice Burst, Terra Burst, the beam spells, ...) at
  // whatever stage the wheel currently has unlocked - "No Bonus" when the perk isn't active yet.
  // The stage 1-3 sibling cards are marked selectable:false (they're hidden from the spell
  // search so users can't add them directly) but that's exactly the card we need here, so
  // selectability isn't part of this match - only the search step (addSpell) should filter on it.
  function stagedSpellFor(scope) {
    const stage = activeSpellStages()[scope] ?? 0;
    return metadata.spells.find((candidate) => candidate.scope === scope && (candidate.stage ?? 0) === stage
      && vocationAllows(candidate));
  }

  // Swaps a matched spell for its wheel-stage-correct sibling card, so picking "Ice Burst" always
  // lands on the tier that matches the character's current Twin Bursts (etc.) stage.
  function resolveStagedSpell(spell) {
    if (!spell?.scope || !(spell.scope in STAGED_SCOPE_PERK)) return spell;
    return stagedSpellFor(spell.scope) ?? spell;
  }

  // Called whenever the wheel changes: re-points existing rotation rows at the sibling card for
  // their scope's new stage, so a rotation built before a wheel edit doesn't keep scoring the
  // stale tier.
  function syncStagedRotationStages() {
    let mutated = false;
    state.rotation = state.rotation.map((row) => {
      const spell = item("spells", row.id);
      if (!spell?.scope || !(spell.scope in STAGED_SCOPE_PERK)) return row;
      const staged = stagedSpellFor(spell.scope);
      if (!staged || staged.id === row.id) return row;
      mutated = true;
      return { ...row, id: staged.id };
    });
    if (mutated) renderRotation();
    return mutated;
  }

  function visibleResultSpells(spells) {
    // The API returns every vocation spell regardless of what's in the rotation request, so
    // this filter is what actually narrows the results down to the rotation the user built -
    // plus, for staged beam/burst spells, the tier-matched companion card (e.g. the "Sides"
    // hit of Great Energy Beam) even though only the "Central" id was added to the rotation.
    const stages = activeSpellStages();
    const rotationIds = new Set(state.rotation.flatMap((row) => {
      const meta = item("spells", row.id);
      return meta?.bundledSpellIds?.length ? meta.bundledSpellIds : [row.id];
    }));
    const rotationScopes = new Set(state.rotation.map((row) => item("spells", row.id)?.scope).filter(Boolean));
    return spells.filter((spell) => {
      if (rotationIds.has(spell.id)) return true;
      const meta = item("spells", spell.id);
      const scope = meta?.scope;
      if (!scope || !rotationScopes.has(scope) || !(scope in STAGED_SCOPE_PERK)) return false;
      const active = stages[scope] ?? 0;
      return active > 0 && (meta.stage ?? 0) === active;
    });
  }

  async function calculate() {
    requestController?.abort();
    requestController = new AbortController();
    const result = await fetchDamage(damageRequest(), requestController.signal);
    lastResult = scaleDamageResult(result, divineEmpowerment()?.multiplier ?? 1);
    hasCalculated = true;
  }

  function saveState() {
    saveAllState();
  }

  function shareableBuild() {
    return shareableFromState(state);
  }

  function replaceState(nextState) {
    state = nextState;
    hasCalculated = false;
    lastResult = null;
    savedName = null;
    dirty = false;
    saveState();
    saveBuildMeta();
    populateStaticControls();
    updateBuildHeading(key);
    renderComparisonColumnLabels();
  }

  function reset() {
    replaceState(defaultState());
  }

  function wireEvents() {
    root.querySelectorAll("[data-stat]").forEach((control) => {
      control.addEventListener("input", () => {
        const statKey = control.dataset.stat;
        // imbuementValue is a <select>, so it would arrive as a string ("0.5") - the API wants a
        // number, and this is the single place that coercion happens.
        state.stats[statKey] = statKey === "imbuementValue"
          ? numberOrZero(control.value)
          : control.tagName === "SELECT" || statKey === "imbuementElement" ? control.value : numberOrZero(control.value);
        if (statKey === "imbuementElement") {
          // Picking an element with no tier yet lands on Powerful, the tier most builds run;
          // clearing the element clears the tier so nothing stale is ever sent.
          if (!state.stats.imbuementElement) state.stats.imbuementValue = 0;
          else if (!IMBUEMENT_VALUES.includes(Number(state.stats.imbuementValue))) state.stats.imbuementValue = DEFAULT_IMBUEMENT_VALUE;
          renderImbuement();
        }
        if (statKey === "vocation") {
          state.stats.stanceIds = [];
          state.stats.bonus = 0;
          state.stats.imbuementElement = "";
          state.stats.imbuementValue = 0;
          if (state.stats.vocation === "paladin") state.stats.magicLevel = DEFAULT_PALADIN_MAGIC_LEVEL;
          if (state.stats.vocation === "druid" || state.stats.vocation === "sorcerer") state.stats.magicLevel = DEFAULT_CASTER_MAGIC_LEVEL;
          if (DEFAULT_SKILL_BY_VOCATION[state.stats.vocation]) state.stats.skill = DEFAULT_SKILL_BY_VOCATION[state.stats.vocation];
          state.stats.shielding = defaultShielding(state.stats.vocation);
          state.stats.baseMagicLevel = 0;
          state.wheelPlanner = { code: "", vocation: state.stats.vocation, promotionPoints: 0, bonus: 0, effects: [], gemGrades: {} };
          state.proficiencyPlanner = { token: "", weaponName: "", weaponSprite: "", vocation: state.stats.vocation, effects: [] };
          state.manualPerks = state.manualPerks.filter((row) => vocationAllows(item("perks", row.id)));
          state.rotation = state.rotation.filter((row) => vocationAllows(item("spells", row.id)));
          const autoAttackRow = state.rotation.find((row) => row.id === 1);
          if (autoAttackRow) autoAttackRow.targets = state.stats.vocation === "paladin" ? paladinAutoAttackHits(state.weapon.ammoId) : 1;
          state.wheelPerks = mappedPlannerPerks("wheel");
          state.proficiencyPerks = mappedPlannerPerks("proficiency");
          populateStaticControls();
        }
        changed();
      });
    });
    // A base magic level cleared and left empty goes back to showing its pre-fill, which
    // renderRunicMasteryField holds off on while the field has focus.
    root.querySelector('[data-stat="baseMagicLevel"]')?.addEventListener("blur", renderRunicMasteryField);
    // Same for a cleared max HP / mana and its estimate.
    CHARM_STAT_KEYS.forEach((key) => root.querySelector(`[data-stat="${key}"]`)?.addEventListener("blur", renderCharmStatFields));
    root.querySelectorAll("[data-add-perk]").forEach((button) => button.addEventListener("click", addPerk));
    $("addSpell").addEventListener("click", addSpell);
    $("rotationPresetSelect").addEventListener("change", applyRotationPreset);
    $("importHuntLog").addEventListener("click", importHuntLog);
    $("manualPerkSearch").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addPerk(); } });
    $("spellSearch").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addSpell(); } });
    $("creatureSearch").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addTarget(); } });
    // Picking a creature from the datalist adds it straight away, so the "Add" button is only
    // needed when typing the name by hand. Browsers report the pick either as
    // "insertReplacementText" or with no inputType at all, and the name has to match an entry
    // exactly - a plain keystroke that happens to be a prefix ("rat") must not fire this.
    $("creatureSearch").addEventListener("input", (event) => {
      if (event.inputType && event.inputType !== "insertReplacementText") return;
      if (metadata.creatures.some((entry) => normalized(entry.name) === normalized(event.target.value))) addTarget();
    });
    $("ammoSelect").addEventListener("change", (event) => {
      state.weapon.ammoId = event.target.value ? Number(event.target.value) : null;
      syncAutoAttackTargets();
      renderRotation();
      changed();
    });
    $("shieldSelect").addEventListener("change", (event) => { state.weapon.shieldId = event.target.value ? Number(event.target.value) : null; changed(); });
    $("weaponTierSelect").addEventListener("change", (event) => { state.weapon.tier = numberOrZero(event.target.value); changed(); });
    root.querySelectorAll("[data-open-planner]").forEach((button) => button.addEventListener("click", () => openPlanner(build, button.dataset.openPlanner)));
  }

  const build = {
    key,
    root,
    $,
    get state() { return state; },
    set state(value) { state = value; },
    get hasCalculated() { return hasCalculated; },
    get lastResult() { return lastResult; },
    get savedName() { return savedName; },
    get dirty() { return dirty; },
    markSaved,
    restoreMeta,
    vocationAllows,
    populateStaticControls,
    renderStatControls,
    renderSyncedEffects,
    renderEquipment,
    renderRotation,
    syncAutoAttackTargets,
    mappedPlannerPerks,
    visibleResultSpells,
    syncStagedRotationStages,
    wireEvents,
    changed,
    calculate,
    replaceState,
    reset,
    shareableBuild,
  };
  return build;
}

// ---------------------------------------------------------------------------
// Shared state that spans both builds: combined save/share, the planner
// modal (a singleton editing whichever build is "active"), tab switching
// and the Results-tab comparison.
// ---------------------------------------------------------------------------

const builds = { a: createBuild("a"), b: createBuild("b") };

function saveAllState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ a: builds.a.state, b: builds.b.state }));
  syncBuildUrl();
}

// Keeps the address bar in step with the builds, the way /weapon-proficiency.html already does.
// "Copy build link" always encodes the live state, so it was never stale - but someone who opened
// a link, tweaked it, then copied the URL straight out of the browser would have re-shared the
// ORIGINAL build without noticing. This closes that gap, and incidentally rewrites an old-format
// link to the short one as soon as the page settles.
const SHARE_TOKEN_KEY = "tibiapalDamageShareTokenV1";
// Long enough that typing a level doesn't deflate a payload per keystroke, short enough that the
// URL is current by the time anyone reaches for the address bar.
const URL_SYNC_DEBOUNCE_MS = 500;
let urlSyncReady = false;
let urlSyncTimer = null;
let urlSyncSequence = 0;

// sessionStorage throws outright in some privacy modes rather than just failing to persist.
function sessionStorageItem(key) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function syncBuildUrl() {
  // Boot calls saveAllState() while the builds are still being wired up; nothing goes into the
  // URL until the page is actually ready (see the tail of loadMetadata).
  if (!urlSyncReady) return;
  window.clearTimeout(urlSyncTimer);
  urlSyncTimer = window.setTimeout(async () => {
    const sequence = ++urlSyncSequence;
    let token = null;
    // An untouched calculator gets a clean URL rather than a token describing nothing; resetting
    // both builds takes the param back off again.
    if (!buildsAreDefault()) {
      try {
        token = await encodeShareToken(shareableBuilds());
      } catch (error) {
        console.warn("Could not mirror the build into the URL", error);
        return;
      }
      // Encoding is async (deflate), so a slow earlier run must not land on top of a newer one.
      if (sequence !== urlSyncSequence) return;
    }
    const url = new URL(window.location.href);
    if ((url.searchParams.get("build") ?? null) === token) return;
    if (token === null) url.searchParams.delete("build");
    else url.searchParams.set("build", token);
    // replaceState, never pushState: every edit would otherwise become a Back-button step.
    window.history.replaceState(null, "", url.href);
    // Remember what we wrote so a refresh can tell our own mirror from a link the user was
    // genuinely sent — see isSharedLink in loadMetadata. sessionStorage is per-tab, so two tabs
    // editing different builds don't confuse each other.
    try { sessionStorage.setItem(SHARE_TOKEN_KEY, token ?? ""); } catch { /* private mode - not important */ }
  }, URL_SYNC_DEBOUNCE_MS);
}

function buildsAreDefault() {
  const fallback = JSON.stringify(compactBuild(shareableFromState(defaultState())));
  return ["a", "b"].every((key) => JSON.stringify(compactBuild(builds[key].shareableBuild())) === fallback);
}

// Which named saved build (if any) each tab currently reflects, so a refresh reopens the same
// preset instead of a generically-labeled "Build A/B" — even though the draft content in
// STORAGE_KEY already survives a refresh on its own.
function saveBuildMeta() {
  localStorage.setItem(BUILD_META_KEY, JSON.stringify({
    a: { savedName: builds.a.savedName, dirty: builds.a.dirty },
    b: { savedName: builds.b.savedName, dirty: builds.b.dirty },
  }));
}

function loadBuildMeta() {
  try {
    const stored = JSON.parse(localStorage.getItem(BUILD_META_KEY));
    return stored && typeof stored === "object" ? stored : {};
  } catch { return {}; }
}

function shareableBuilds() {
  return { a: builds.a.shareableBuild(), b: builds.b.shareableBuild() };
}

function loadStoredBuilds() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored && typeof stored === "object") return { a: sanitizeState(stored.a), b: sanitizeState(stored.b) };
  } catch { /* ignore malformed storage */ }
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY));
    if (legacy) return { a: sanitizeState(legacy), b: defaultState() };
  } catch { /* ignore malformed storage */ }
  return { a: defaultState(), b: defaultState() };
}

async function restoreBuilds() {
  const shared = new URLSearchParams(window.location.search).get("build");
  if (shared) {
    try {
      const decoded = await decodeShareToken(shared);
      // A link that only carries Build A leaves Build B on its defaults.
      return { a: sanitizeState(decoded.a), b: decoded.b ? sanitizeState(decoded.b) : defaultState() };
    } catch (error) { console.warn("Ignored invalid shared damage build", error); }
  }
  return loadStoredBuilds();
}

function setupEffectsInfo() {
  document.querySelectorAll(".dc-info").forEach((info) => {
    const toggle = info.querySelector(".dc-info-toggle");
    const popover = info.querySelector(".dc-info-popover");
    let hideTimer = null;
    const place = () => {
      const rect = toggle.getBoundingClientRect();
      const width = popover.offsetWidth;
      const left = Math.max(10, Math.min(rect.left, window.innerWidth - width - 10));
      popover.style.top = `${rect.bottom + 8}px`;
      popover.style.left = `${left}px`;
    };
    const open = () => { window.clearTimeout(hideTimer); info.classList.add("open"); toggle.setAttribute("aria-expanded", "true"); place(); };
    const close = () => { info.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); };
    toggle.addEventListener("click", (event) => { event.stopPropagation(); info.classList.contains("open") ? close() : open(); });
    info.addEventListener("mouseenter", open);
    info.addEventListener("mouseleave", () => { hideTimer = window.setTimeout(close, 160); });
    popover.addEventListener("mouseenter", () => window.clearTimeout(hideTimer));
    document.addEventListener("click", (event) => { if (!info.contains(event.target)) close(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
    window.addEventListener("scroll", () => { if (info.classList.contains("open")) place(); }, true);
    window.addEventListener("resize", () => { if (info.classList.contains("open")) place(); });
  });
}

// Setting an iframe's src to a new URL doesn't tear down its current document immediately —
// the outgoing document keeps running (and can still fetch/postMessage) until the new one
// finishes loading. Both embedded planners publish their state proactively (not just in reply
// to a request), so a slow-loading outgoing document can report its stale vocation/build after
// we've already moved on. Mark a frame "pending" whenever we point it at a new URL so the
// message handler can ignore anything that arrives before the matching "load" event confirms
// the new document is the one actually talking to us.

// The embedded planner pages re-fetch their own data and re-render in a couple of visible
// steps as they boot (default weapon, then the actual saved build), which otherwise reads as
// the window "flashing" a few times right after it opens. Cover the frame with a spinner
// while a navigation is in flight and only lift it once the frame's settled build has been
// received, so the user sees a single loading state instead of that flicker.
function setPlannerLoading(name, loading) {
  const overlay = document.querySelector(`#${name}PlannerLoading`);
  if (name === "wheel") {
    const disabled = loading || Boolean(document.querySelector("#wheelPlannerFrame").dataset.pendingNav);
    for (const id of ["wheelTemplateSelect", "wheelResetBtn", "wheelCopyCode", "wheelCopyLink"]) {
      document.getElementById(id).disabled = disabled;
    }
  }
  window.clearTimeout(plannerLoadingTimers[name]);
  if (loading) {
    plannerLoadingShownAt[name] = Date.now();
    if (overlay) overlay.hidden = false;
    // Safety net: if the frame never reports back (e.g. a network hiccup), don't leave the
    // user staring at a spinner forever.
    plannerLoadingTimers[name] = window.setTimeout(() => setPlannerLoading(name, false), 8000);
    return;
  }
  const remaining = PLANNER_LOADING_MIN_MS - (Date.now() - plannerLoadingShownAt[name]);
  if (remaining > 0) plannerLoadingTimers[name] = window.setTimeout(() => { if (overlay) overlay.hidden = true; }, remaining);
  else if (overlay) overlay.hidden = true;
}

// Assigning src always navigates, even to the URL the frame is already showing - so the outgoing
// document's replies are stale every time, not just when the URL changed. They matter most when it
// is the same URL: a wheel preset or code imported in the modal changes the document without
// changing its src, so reopening a saved build whose code matches that src would otherwise take
// the imported wheel for the saved build's own (and, if the modal was closed before the reload
// reported back, keep it, since receivePlannerReply() then rejects the correct report).
function setPlannerFrameSrc(frame, url) {
  frame.dataset.pendingNav = "1";
  frame.src = url;
}

function wheelPlannerUrl(build) {
  return plannerUrl("/wheel-planner.html", { embed: "damage", v: "20261207-2", vocation: build.state.stats.vocation, code: build.state.wheelPlanner.code });
}

function initializePlannerFrames(build) {
  setPlannerFrameSrc(document.querySelector("#wheelPlannerFrame"), wheelPlannerUrl(build));
  setPlannerFrameSrc(document.querySelector("#proficiencyPlannerFrame"), plannerUrl("/weapon-proficiency.html", { embed: "damage", v: "20261127-2", vocation: build.state.stats.vocation, build: build.state.proficiencyPlanner.token }));
}

// Silently resolves a build's wheel code / proficiency token into perks via the hidden
// hydrate iframes, for a build that isn't backed by the live modal iframes (see the
// module-level comment above hydrateSlots). No-ops for a build with nothing to resolve
// or whose effects are already populated (e.g. its editor has already been opened).
function hydratePlannerPerks(build) {
  const wheelCode = build.state.wheelPlanner.code;
  if (wheelCode && (!build.state.wheelPlanner.effects.length || /^(?:[KDPSM]0|TPW26_)/.test(wheelCode))) {
    requestHydration("wheel", build.key, wheelPlannerUrl(build));
  }
  if (build.state.proficiencyPlanner.token && !build.state.proficiencyPlanner.effects.length) {
    requestHydration("proficiency", build.key, plannerUrl("/weapon-proficiency.html", { embed: "damage", v: "20261127-2", vocation: build.state.stats.vocation, build: build.state.proficiencyPlanner.token }));
  }
}

function requestHydration(name, key, url) {
  const slot = hydrateSlots[name];
  // Already resolving another build: wait. A build queued twice (preset loaded, swapped, loaded
  // again) only needs its newest token, so the older entry is replaced rather than stacked.
  if (slot.key && slot.key !== key) {
    const queued = slot.queue.find((entry) => entry.key === key);
    if (queued) queued.url = url; else slot.queue.push({ key, url });
    return;
  }
  startHydration(name, key, url);
}

function startHydration(name, key, url) {
  const slot = hydrateSlots[name];
  const frame = document.querySelector(slot.selector);
  slot.key = key;
  if (!slot.settled) slot.settled = new Promise((resolve) => { slot.resolveSettled = resolve; });
  window.clearTimeout(slot.timer);
  slot.timer = window.setTimeout(() => finishHydration(name), HYDRATE_TIMEOUT_MS);
  // Same URL as the document already loaded (the same preset loaded back into the same build):
  // no navigation, so no "load" event will fire to ask for the build - ask straight away.
  if (frame.getAttribute("src") === url) {
    requestHydrateBuild(name);
    return;
  }
  // Same idea as the live frames' pendingNav (see setPlannerFrameSrc): the outgoing document
  // keeps running until the new one loads, and its stale reply must not be taken for this one's.
  frame.dataset.pendingNav = "1";
  frame.src = url;
}

// Asks a hydrate frame for the build it has settled on. The wheel's summary rows are scored at
// the build's own mod grades, which aren't part of the wheel code, so they have to be sent first.
function requestHydrateBuild(name) {
  const slot = hydrateSlots[name];
  const build = builds[slot.key];
  if (!build) return;
  const frame = document.querySelector(slot.selector);
  if (name === "wheel") syncWheelGrades(build, slot.selector);
  frame.contentWindow?.postMessage({ type: `tibiapal:request-${name}-build` }, window.location.origin);
}

// Frees the slot and starts whatever was waiting on it. Returns the build whose reply this was,
// so the caller applies the payload to the build that actually asked for it.
function finishHydration(name) {
  const slot = hydrateSlots[name];
  const build = builds[slot.key];
  window.clearTimeout(slot.timer);
  slot.key = null;
  const next = slot.queue.shift();
  if (next) startHydration(name, next.key, next.url);
  else {
    slot.resolveSettled?.();
    slot.settled = null;
    slot.resolveSettled = null;
  }
  return build;
}

// Resolves once neither hidden frame has a build left to resolve. Same purpose as bootSettled, for
// a hydration started later: a saved build loaded a moment ago would otherwise be calculated
// before its wheel/proficiency perks have come back, scoring it without any of their bonuses.
function hydrationSettled() {
  return Promise.all(Object.values(hydrateSlots).map((slot) => slot.settled));
}

// Hydration only re-derives perks the stored wheel code / proficiency token already described, so
// a build must come out of it exactly as saved or unsaved as it went in - receiveWheelBuild() and
// receiveProficiencyBuild() both call changed(), which would otherwise pin the unsaved-changes
// marker on a saved build the user hasn't touched.
function withPreservedSaveState(build, apply) {
  const { savedName, dirty } = build;
  apply();
  if (build.savedName !== savedName || build.dirty === dirty) return;
  build.restoreMeta({ savedName, dirty });
  updateBuildHeading(build.key);
  saveBuildMeta();
}

// The live modal frames answer for the build the user is editing, so their replies normally *are*
// edits. The exception is a build whose stored code/token had never been decoded into effects yet:
// opening the planner right after loading a saved build (before the hidden frame has answered)
// hydrates it through the live frame instead, and that isn't a change the user made.
function receivePlannerReply(build, name, payload) {
  const planner = name === "wheel" ? build.state.wheelPlanner : build.state.proficiencyPlanner;
  const stored = name === "wheel" ? planner.code : planner.token;
  const reported = name === "wheel" ? payload?.code : payload?.token;
  // With the modal closed, a live frame can still be finishing a navigation started for an earlier
  // build - or its cold boot, which carried no build at all and so reports the planner's own
  // default weapon. Either way the report describes a different build than the one this slot holds
  // now, and must not overwrite a build that already carries its own code/token: that is what made
  // a freshly loaded preset flip back to a default weapon a second later.
  if (plannerModal.hidden && stored && reported !== stored) return;
  const receive = () => (name === "wheel" ? receiveWheelBuild(build, payload) : receiveProficiencyBuild(build, payload));
  // Two cases that are hydration rather than an edit, and so must leave the saved/unsaved state
  // alone: the modal is closed, so the user isn't editing anything and the report can only be an
  // echo of state we already have; or it's open on a build whose stored code/token hadn't been
  // decoded into effects yet, because the planner was opened before the hidden frame answered.
  if (plannerModal.hidden || (stored && !planner.effects?.length)) withPreservedSaveState(build, receive);
  else receive();
}

// `selector` picks the frame: the live modal one by default, or a hidden hydrate frame when
// resolving a build in the background. Sending a hydrating build's grades to the live frame would
// both leave the hydrate frame scoring at default grades and overwrite the grades of whichever
// build the modal is holding.
function syncWheelGrades(build, selector = "#wheelPlannerFrame") {
  // Preview codes carry their own grades. Their migration remaps the old mod IDs.
  if (build.state.wheelPlanner.code.startsWith("TPW26_")) return;
  document.querySelector(selector).contentWindow?.postMessage({
    type: "tibiapal:set-wheel-grades",
    grades: build.state.wheelPlanner.gemGrades,
  }, window.location.origin);
}

function syncPlannerVocation(build, target = "both") {
  const message = { type: "tibiapal:set-vocation", vocation: build.state.stats.vocation };
  if (target !== "proficiency") document.querySelector("#wheelPlannerFrame").contentWindow?.postMessage(message, window.location.origin);
  if (target !== "wheel") document.querySelector("#proficiencyPlannerFrame").contentWindow?.postMessage(message, window.location.origin);
}

const WHEEL_PRESETS_KEY = "tibiapalWheelPresetsV1";
const WHEEL_CODE_PATTERN = /^(?:[-_.~a-zA-Z0-9]{3,160}|TPW26_[-_a-zA-Z0-9]{1,19994})$/;

async function copyCurrentWheel(button, asLink) {
  const frame = document.querySelector("#wheelPlannerFrame");
  if (plannerModal.hidden || frame.hidden || frame.dataset.pendingNav) return;
  // The wheel's live snapshot includes edits made since its last debounced calculator sync.
  const snapshot = frame.contentWindow?.tibiapalWheelSnapshot?.();
  if (!snapshot?.initialized || !snapshot.code) return;

  const kind = asLink ? "link" : "code";
  let text = snapshot.code;
  if (asLink) {
    const url = new URL("/wheel-planner.html", window.location.origin);
    url.searchParams.set("code", snapshot.code);
    if (Object.keys(snapshot.grades).length) url.searchParams.set("grades", JSON.stringify(snapshot.grades));
    text = url.href;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    window.prompt(`Copy this wheel ${kind}`, text);
    return;
  }
  button.textContent = "Copied!";
  window.setTimeout(() => { button.textContent = `Copy ${kind}`; }, 1500);
}

function resetWheelPlanner() {
  const build = builds[activeBuildKey];
  const frame = document.querySelector("#wheelPlannerFrame");
  if (!build || plannerModal.hidden || frame.hidden || frame.dataset.pendingNav) return;

  setWheelImportError("");
  hydrateSlots.wheel.queue = hydrateSlots.wheel.queue.filter((entry) => entry.key !== build.key);
  receiveWheelBuild(build, {
    code: "", vocation: build.state.stats.vocation, promotionPoints: 0, bonus: 0,
    effects: [], gemGrades: {}, gradesHydrated: true,
  });
  setPlannerFrameSrc(frame, wheelPlannerUrl(build));
  setPlannerLoading("wheel", true);
}

function parseWheelCode(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  try {
    const query = new URL(trimmed).searchParams;
    const parsed = query.get("winter") || query.get("code");
    if (parsed) return parsed.trim();
  } catch { /* not a full URL */ }
  const match = trimmed.match(/[?&](?:winter|code)=([^&\s]+)/i);
  return match ? decodeURIComponent(match[1]).trim() : trimmed;
}

function setWheelImportError(message) {
  const element = document.querySelector("#wheelImportError");
  if (!element) return;
  element.textContent = message ?? "";
  element.hidden = !message;
}

function importWheelCode(build, value) {
  const code = parseWheelCode(value);
  if (!WHEEL_CODE_PATTERN.test(code)) { setWheelImportError("Enter a valid wheel link or code."); return false; }
  setWheelImportError("");
  build.state.wheelPlanner.code = code;
  document.querySelector("#wheelPlannerFrame").contentWindow?.postMessage({ type: "tibiapal:import-wheel-code", code }, window.location.origin);
  return true;
}

function importWheelFromInput() {
  const build = builds[activeBuildKey];
  if (!build) return;
  const input = document.querySelector("#wheelImportInput");
  if (importWheelCode(build, input.value)) input.value = "";
}

function refreshWheelTemplateOptions(build, reset = false) {
  const select = document.querySelector("#wheelTemplateSelect");
  const vocation = build.state.stats.vocation;
  if (!reset && select.dataset.vocation === vocation) return;
  select.dataset.vocation = vocation;
  const templates = WHEEL_TEMPLATES[vocation]?.builds ?? [];
  const options = templates.map((template) => {
    const label = [`${template.points} points`, template.notes].filter(Boolean).join(" — ");
    return option(template.link, label);
  });
  select.replaceChildren(option("", "Choose a wheel template…"), ...options);
}

function loadSelectedWheelTemplate() {
  const build = builds[activeBuildKey];
  const select = document.querySelector("#wheelTemplateSelect");
  if (!build || select.disabled || document.querySelector("#wheelPlannerFrame").dataset.pendingNav) return;
  const template = WHEEL_TEMPLATES[build.state.stats.vocation]?.builds?.find((entry) => entry.link === select.value);
  if (template) importWheelCode(build, template.link);
}

function loadWheelPresets() {
  try { const stored = JSON.parse(localStorage.getItem(WHEEL_PRESETS_KEY)); return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {}; }
  catch { return {}; }
}

function wheelPresetsFor(vocation) {
  const list = loadWheelPresets()[vocation];
  return Array.isArray(list) ? list.filter((entry) => entry && typeof entry.name === "string" && typeof entry.code === "string") : [];
}

function refreshWheelPresetOptions(build, selectedName = "") {
  const select = document.querySelector("#wheelPresetSelect");
  if (!select) return;
  const presets = wheelPresetsFor(build.state.stats.vocation);
  select.replaceChildren(option("", presets.length ? "Choose a saved wheel…" : "No saved wheels"), ...presets.map((preset) => option(preset.name, preset.name)));
  select.value = selectedName;
  document.querySelector("#wheelPresetLoad").disabled = !presets.length;
  document.querySelector("#wheelPresetDelete").disabled = !presets.length;
}

function saveCurrentWheelPreset(build) {
  const code = String(build.state.wheelPlanner.code ?? "").trim();
  if (!WHEEL_CODE_PATTERN.test(code)) { setWheelImportError("Build or import a wheel before saving it as a preset."); return; }
  const selectedName = document.querySelector("#wheelPresetSelect")?.value ?? "";
  const name = window.prompt("Name this wheel preset:", selectedName)?.trim();
  if (!name) return;
  const vocation = build.state.stats.vocation;
  const all = loadWheelPresets();
  const list = wheelPresetsFor(vocation);
  const index = list.findIndex((preset) => preset.name.toLowerCase() === name.toLowerCase());
  if (index >= 0) list[index] = { name, code }; else list.push({ name, code });
  all[vocation] = list;
  localStorage.setItem(WHEEL_PRESETS_KEY, JSON.stringify(all));
  refreshWheelPresetOptions(build, name);
}

function loadSelectedWheelPreset(build) {
  const name = document.querySelector("#wheelPresetSelect").value;
  if (!name) return;
  const preset = wheelPresetsFor(build.state.stats.vocation).find((entry) => entry.name === name);
  if (preset) importWheelCode(build, preset.code);
}

function deleteSelectedWheelPreset(build) {
  const name = document.querySelector("#wheelPresetSelect").value;
  if (!name || !window.confirm(`Delete saved wheel "${name}"?`)) return;
  const all = loadWheelPresets();
  all[build.state.stats.vocation] = wheelPresetsFor(build.state.stats.vocation).filter((preset) => preset.name !== name);
  localStorage.setItem(WHEEL_PRESETS_KEY, JSON.stringify(all));
  refreshWheelPresetOptions(build);
}

const PROFICIENCY_TOKEN_PATTERN = /^[-_A-Za-z0-9]{4,}$/;

function parseProficiencyToken(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  try { const parsed = new URL(trimmed).searchParams.get("build"); if (parsed) return parsed.trim(); } catch { /* not a full URL */ }
  const match = trimmed.match(/[?&]build=([^&\s]+)/i);
  return match ? decodeURIComponent(match[1]).trim() : trimmed;
}

function setProficiencyImportError(message) {
  const element = document.querySelector("#proficiencyImportError");
  if (!element) return;
  element.textContent = message ?? "";
  element.hidden = !message;
}

function importProficiencyBuild(build, value) {
  const token = parseProficiencyToken(value);
  if (!PROFICIENCY_TOKEN_PATTERN.test(token)) { setProficiencyImportError("Enter a valid proficiency link or code."); return false; }
  setProficiencyImportError("");
  build.state.proficiencyPlanner.token = token;
  document.querySelector("#proficiencyPlannerFrame").contentWindow?.postMessage({ type: "tibiapal:load-proficiency-build", token }, window.location.origin);
  return true;
}

function importProficiencyFromInput() {
  const build = builds[activeBuildKey];
  if (!build) return;
  const input = document.querySelector("#proficiencyImportInput");
  if (importProficiencyBuild(build, input.value)) input.value = "";
}

// ---------------------------------------------------------------------------
// Named saved builds: a shared library (not tied to Build A or B specifically)
// that can be saved from, and loaded into, either tab. Unlike the STORAGE_KEY
// draft above, these only ever change when the user explicitly saves.
// ---------------------------------------------------------------------------

const SAVED_BUILDS_KEY = "tibiapalSavedBuildsV1";

function loadSavedBuilds() {
  try {
    const stored = JSON.parse(localStorage.getItem(SAVED_BUILDS_KEY));
    return Array.isArray(stored) ? stored.filter((entry) => entry && typeof entry.name === "string" && entry.state && typeof entry.state === "object") : [];
  } catch { return []; }
}

function persistSavedBuilds(list) {
  localStorage.setItem(SAVED_BUILDS_KEY, JSON.stringify(list));
}

function refreshSavedBuildOptions(key, selectedName = "") {
  const select = document.querySelector(`#savedBuildSelect-${key}`);
  if (!select) return;
  const savedList = loadSavedBuilds();
  select.replaceChildren(option("", savedList.length ? "Choose a saved build…" : "No saved builds"), ...savedList.map((entry) => option(entry.name, entry.name)));
  select.value = selectedName;
  document.querySelector(`#savedBuildDelete-${key}`).disabled = !savedList.length;
}

function refreshAllSavedBuildOptions() {
  refreshSavedBuildOptions("a", builds.a.savedName ?? "");
  refreshSavedBuildOptions("b", builds.b.savedName ?? "");
}

function updateBuildHeading(key) {
  const build = builds[key];
  if (!build) return;
  const defaultLabel = `Build ${key.toUpperCase()}`;
  const label = build.savedName ?? defaultLabel;
  const tabButton = document.querySelector(`#damageTabs [data-dc-tab="${key}"]`);
  const resultHeading = document.querySelector(`#buildHeading-${key}`);
  [tabButton, resultHeading].forEach((element) => {
    if (!element) return;
    element.textContent = label;
    if (build.dirty) {
      const marker = document.createElement("span");
      marker.className = "dc-unsaved-marker";
      marker.title = "Unsaved changes";
      marker.textContent = " •";
      element.append(marker);
    }
  });
}

function saveCurrentBuild(build) {
  const name = window.prompt("Name this build:", build.savedName ?? "")?.trim();
  if (!name) return;
  const list = loadSavedBuilds();
  const index = list.findIndex((entry) => entry.name.toLowerCase() === name.toLowerCase());
  const entry = { name, state: build.shareableBuild(), savedAt: Date.now() };
  if (index >= 0) list[index] = entry; else list.push(entry);
  persistSavedBuilds(list);
  build.markSaved(name);
  refreshAllSavedBuildOptions();
}

function loadSelectedSavedBuild(build) {
  const select = document.querySelector(`#savedBuildSelect-${build.key}`);
  const name = select.value;
  if (!name) return;
  const entry = loadSavedBuilds().find((candidate) => candidate.name === name);
  if (!entry) return;
  if (build.dirty) {
    const current = build.savedName ?? `Build ${build.key.toUpperCase()}`;
    if (!window.confirm(`Discard unsaved changes to "${current}" and load "${name}"?`)) {
      select.value = build.savedName ?? "";
      return;
    }
  }
  build.replaceState(sanitizeState(entry.state));
  build.markSaved(entry.name);
  refreshSavedBuildOptions(build.key, entry.name);
  // A saved build stores only the wheel code and proficiency token (see shareableFromState), so
  // the perks they stand for have to be resolved again - otherwise the build calculates with no
  // wheel or proficiency bonuses at all until its planner is opened, which is what made switching
  // presets look like it needed a trip through the Weapon & Proficiency window to "take".
  hydratePlannerPerks(build);
}

function deleteSelectedSavedBuild(key) {
  const select = document.querySelector(`#savedBuildSelect-${key}`);
  const name = select?.value;
  if (!name || !window.confirm(`Delete saved build "${name}"?`)) return;
  persistSavedBuilds(loadSavedBuilds().filter((entry) => entry.name !== name));
  ["a", "b"].forEach((buildKey) => {
    if (builds[buildKey].savedName === name) builds[buildKey].markSaved(null);
  });
  refreshAllSavedBuildOptions();
}

function openPlanner(build, name) {
  activeBuildKey = build.key;
  const wheel = document.querySelector("#wheelPlannerFrame");
  const proficiency = document.querySelector("#proficiencyPlannerFrame");
  wheel.hidden = name !== "wheel";
  proficiency.hidden = name !== "proficiency";
  document.querySelector("#plannerModalTitle").textContent = `${name === "wheel" ? "Edit Wheel of Destiny" : "Edit Weapon Proficiency"} — Build ${build.key.toUpperCase()}`;
  plannerModal.dataset.planner = name;
  const points = document.querySelector("#plannerModalPoints");
  points.hidden = name !== "wheel";
  points.querySelector("strong").textContent = Number(build.state.wheelPlanner.promotionPoints ?? 0).toLocaleString("en-US");
  document.querySelector("#wheelToolbar").hidden = name !== "wheel";
  document.querySelector("#proficiencyToolbar").hidden = name !== "proficiency";
  if (name === "wheel") { setWheelImportError(""); refreshWheelPresetOptions(build); refreshWheelTemplateOptions(build, true); }
  if (name === "proficiency") setProficiencyImportError("");
  window.clearTimeout(plannerCloseTimer);
  plannerModal.classList.remove("dc-closing");
  plannerModal.hidden = false;
  document.body.style.overflow = "hidden";
  // Both frames navigate (see setPlannerFrameSrc), and their "load" listeners in wireGlobalEvents()
  // sync the grades/vocation and ask for the build - asking now would only reach the outgoing
  // document, which can be holding another build's wheel or an imported preset.
  initializePlannerFrames(build);
  // Only the planner actually on screen needs a spinner — the other one navigates silently
  // in the background (its content isn't visible either way). It also covers the outgoing
  // document, which keeps showing until the new one is ready.
  setPlannerLoading("wheel", name === "wheel");
  setPlannerLoading("proficiency", name === "proficiency");
}

function closePlanner() {
  if (plannerModal.hidden || plannerModal.classList.contains("dc-closing")) return;
  plannerModal.classList.add("dc-closing");
  window.clearTimeout(plannerCloseTimer);
  plannerCloseTimer = window.setTimeout(() => {
    plannerModal.hidden = true;
    plannerModal.classList.remove("dc-closing");
    document.body.style.overflow = "";
    activeBuildKey = null;
  }, 280);
}

// Both planner iframes proactively push their current build on every "load" (not just in
// response to an actual edit) — including the boot-time hydration right after a saved build
// restores. Diff against the pre-sync snapshot so that harmless echoes of state we already
// have don't flip a freshly-loaded (or freshly-saved) build to "unsaved changes".
function receiveWheelBuild(build, payload) {
  if (!payload || typeof payload !== "object") return;
  const state = build.state;
  // wheelPerks is a pure derivative of wheelPlanner.effects (already covered below) recomputed
  // via mappedPlannerPerks(), so it's left out here — after a restore its key order differs from
  // a value restored through sanitizeState's rows() helper even when the content is identical.
  const before = JSON.stringify({ wheelPlanner: state.wheelPlanner, bonus: state.stats.bonus, vocation: state.stats.vocation });
  const { gemGrades, gradesHydrated, ...plannerPayload } = payload;
  state.wheelPlanner = { ...state.wheelPlanner, ...plannerPayload, effects: Array.isArray(payload.effects) ? payload.effects : [] };
  if (gradesHydrated && gemGrades && typeof gemGrades === "object" && !Array.isArray(gemGrades)) state.wheelPlanner.gemGrades = gemGrades;
  state.stats.bonus = numberOrZero(payload.bonus);
  if (metadata.vocations.some((entry) => entry.id === payload.vocation) && state.stats.vocation !== payload.vocation) {
    state.stats.vocation = payload.vocation;
    state.stats.stanceIds = [];
    state.rotation = state.rotation.filter((row) => build.vocationAllows(item("spells", row.id)));
    state.manualPerks = state.manualPerks.filter((row) => build.vocationAllows(item("perks", row.id)));
    build.populateStaticControls();
    if (build.key === activeBuildKey) refreshWheelTemplateOptions(build);
    syncPlannerVocation(build, "proficiency");
  }
  state.wheelPerks = build.mappedPlannerPerks("wheel");
  build.syncStagedRotationStages();
  build.renderStatControls();
  build.renderSyncedEffects("wheel");
  document.querySelector("#plannerModalPoints strong").textContent = Number(payload.promotionPoints ?? 0).toLocaleString("en-US");
  const after = JSON.stringify({ wheelPlanner: state.wheelPlanner, bonus: state.stats.bonus, vocation: state.stats.vocation });
  if (before !== after) build.changed();
}

function receiveProficiencyBuild(build, payload) {
  if (!payload || typeof payload !== "object") return;
  const state = build.state;
  // proficiencyPerks is likewise a pure derivative of proficiencyPlanner.effects — left out for
  // the same reason as wheelPerks above.
  const before = JSON.stringify({ proficiencyPlanner: state.proficiencyPlanner, weapon: state.weapon });
  const previousWeapon = Number(state.weapon.id);
  state.proficiencyPlanner = { ...state.proficiencyPlanner, ...payload, effects: Array.isArray(payload.effects) ? payload.effects : [] };
  const weapon = metadata.weapons.find((candidate) => normalized(candidate.name) === normalized(payload.weaponName));
  if (weapon) {
    state.weapon.id = weapon.id;
    if (previousWeapon !== weapon.id) {
      state.weapon.ammoId = defaultAmmoId(weapon);
      state.weapon.shieldId = null;
      build.syncAutoAttackTargets();
      build.renderRotation();
    }
  }
  state.wheelPerks = build.mappedPlannerPerks("wheel");
  state.proficiencyPerks = build.mappedPlannerPerks("proficiency");
  build.renderEquipment();
  build.renderSyncedEffects("proficiency");
  // Wheel perks can depend on the weapon too (Ballistic Mastery's bow/crossbow branch,
  // Battle Instinct's weapon skill), so their chips and dropdowns refresh with it.
  build.renderSyncedEffects("wheel");
  const after = JSON.stringify({ proficiencyPlanner: state.proficiencyPlanner, weapon: state.weapon });
  if (before !== after) build.changed();
}

function filterResultCards(query) {
  let visibleTotal = 0;
  let cardTotal = 0;
  document.querySelectorAll("#compareResults .dc-result-group").forEach((group) => {
    let visible = 0;
    const cards = [...group.querySelectorAll(".dc-result-card")];
    cardTotal += cards.length;
    cards.forEach((card) => {
      const matches = !query || card.dataset.filterText.includes(query);
      card.hidden = !matches;
      if (matches) visible += 1;
    });
    group.hidden = visible === 0;
    const count = group.querySelector("[data-result-count]");
    if (count) count.textContent = `${visible} result${visible === 1 ? "" : "s"}`;
    visibleTotal += visible;
  });
  const empty = document.querySelector("#resultFilterEmpty");
  if (empty) empty.hidden = cardTotal === 0 || visibleTotal > 0;
}

function renderComparisonColumnLabels() {
  document.querySelector("#compareColLabel-a").textContent = builds.a.savedName ?? "Build A";
  document.querySelector("#compareColLabel-b").textContent = builds.b.savedName ?? "Build B";
}

function renderComparisonSummary(a, b) {
  document.querySelectorAll("#compareSummary .dc-cmp-row").forEach((row) => {
    const summaryKey = row.dataset.summaryKey;
    const aValue = Number(a.summary?.[summaryKey]);
    const bValue = Number(b.summary?.[summaryKey]);
    const aEl = row.querySelector(".dc-cmp-value-a");
    const bEl = row.querySelector(".dc-cmp-value-b");
    aEl.textContent = formatDamage(aValue);
    bEl.textContent = formatDamage(bValue);
    const pct = percentDiff(bValue, aValue);
    row.querySelector(".dc-diff-badge-slot").replaceChildren(diffBadgeEl(pct));
    applyWinnerHighlight(aEl, bEl, aValue, bValue);
  });
}

// A single row per spell, showing both builds' values side by side - instead of two
// independent A/B lists, which duplicated every icon/name and made the tab twice as tall.
// iconFn is swappable because the "Save image" export reuses this same row layout but needs
// html2canvas-safe icons (see exportSpellIcon) instead of the CSS sprite-sheet fallback.
function comparisonResultRow(name, spellMeta, aSpell, bSpell, iconFn = resultIcon) {
  const row = document.createElement("article");
  row.className = `dc-result-card dc-cmp-row${spellMeta?.spellType === "rune" ? " dc-result-card-rune" : ""}`;
  row.dataset.filterText = normalized([name, spellMeta?.name, spellMeta?.spellType, spellMeta?.element].filter(Boolean).join(" "));
  const identity = document.createElement("div");
  identity.className = "dc-result-identity";
  const nameEl = document.createElement("strong"); nameEl.textContent = name;
  // The row is a single number covering every hit of the cast, so name them on hover rather than
  // splitting the row - see mergeStagedResults().
  const hitLabels = aSpell?.hitLabels ?? bSpell?.hitLabels;
  const [aNote, bNote] = [aSpell?.hitNote, bSpell?.hitNote];
  if (aNote && bNote && aNote !== bNote) nameEl.title = `Build A - ${aNote}\nBuild B - ${bNote}`;
  else if (aNote || bNote) nameEl.title = aNote || bNote;
  else if (hitLabels?.length > 1) nameEl.title = `${hitLabels.length} hits per cast: ${hitLabels.join(" + ")}`;
  identity.append(iconFn({ name }, spellMeta), nameEl);
  const aValue = Number(spellMetric(aSpell, "effective", "avg"));
  const bValue = Number(spellMetric(bSpell, "effective", "avg"));
  const aEl = document.createElement("span"); aEl.className = "dc-cmp-value dc-cmp-value-a"; aEl.textContent = aSpell ? formatDamage(aValue) : "—";
  const bEl = document.createElement("span"); bEl.className = "dc-cmp-value dc-cmp-value-b"; bEl.textContent = bSpell ? formatDamage(bValue) : "—";
  const pct = aSpell && bSpell ? percentDiff(bValue, aValue) : null;
  applyWinnerHighlight(aEl, bEl, aSpell ? aValue : NaN, bSpell ? bValue : NaN);
  row.append(identity, aEl, diffBadgeEl(pct), bEl);
  return row;
}

function comparisonResultGroup(title, entries, iconFn = resultIcon) {
  const section = document.createElement("section");
  section.className = "dc-result-group";
  const heading = document.createElement("header");
  heading.className = "dc-result-group-heading";
  const name = document.createElement("strong"); name.textContent = title;
  const count = document.createElement("span"); count.dataset.resultCount = ""; count.textContent = `${entries.length} result${entries.length === 1 ? "" : "s"}`;
  const grid = document.createElement("div"); grid.className = "dc-result-grid";
  grid.append(...entries.map((entry) => comparisonResultRow(entry.name, entry.meta, entry.aSpell, entry.bSpell, iconFn)));
  heading.append(name, count); section.append(heading, grid);
  return section;
}

// A staged scope's wheel-unlocked extra hit (Spiritual Outburst's Repeat, the beams' Sides,
// Ice/Terra Burst's Green HP, Executioner's Throw's Red HP) is its own API card, but it always
// lands on the same cast as the base card and is sent with the same target count - so the two are
// folded into one row here. Reading them as separate same-named rows made a working Repeat hit
// look like it wasn't counted at all, and the API's own per-turn total already sums them.
// The beams are the exception: their central and outer hits land on different creatures (see
// beamTargetSplit), so their row is the average damage per creature hit, weighted by the build's
// central/outer counts, rather than the two hits added together.
function mergeStagedResults(spells, rotation = []) {
  const sum = (left, right) => {
    const total = Number(left) + Number(right);
    return Number.isFinite(total) ? total : null;
  };
  const byId = new Map(spells.map((spell) => [String(spell.id), spell]));
  const combined = new Map();
  const absorbed = new Set();
  spells.forEach((spell) => {
    const meta = item("spells", spell.id);
    if (!meta?.isExtra) return;
    const baseId = (meta.bundledSpellIds ?? []).map(String).find((id) => id !== String(meta.id));
    const base = baseId ? byId.get(baseId) : null;
    if (!base) return;
    const beamRow = isBeamSpell(meta) ? rotation.find((row) => String(row.id) === String(meta.id)) : null;
    const beamSplit = beamRow ? beamTargetSplit(beamRow) : null;
    if (beamSplit) {
      const hits = beamSplit.central + beamSplit.outer;
      const perCreature = (central, outer) => {
        const value = hits > 0 ? (Number(central) * beamSplit.central + Number(outer) * beamSplit.outer) / hits : Number(central);
        return Number.isFinite(value) ? value : null;
      };
      combined.set(baseId, {
        ...base,
        raw: { min: perCreature(base.raw?.min, spell.raw?.min), avg: perCreature(base.raw?.avg, spell.raw?.avg), max: perCreature(base.raw?.max, spell.raw?.max) },
        effective: { ...base.effective, avg: perCreature(base.effective?.avg, spell.effective?.avg) },
        hitNote: `Average per creature hit: ${beamSplit.central} on the central beam, ${beamSplit.outer} on the side beams`,
      });
      absorbed.add(String(spell.id));
      return;
    }
    const into = combined.get(baseId) ?? { ...base, hitLabels: [item("spells", base.id)?.targetsLabel].filter(Boolean) };
    combined.set(baseId, {
      ...into,
      raw: { min: sum(into.raw?.min, spell.raw?.min), avg: sum(into.raw?.avg, spell.raw?.avg), max: sum(into.raw?.max, spell.raw?.max) },
      effective: { ...into.effective, avg: sum(into.effective?.avg, spell.effective?.avg) },
      hitLabels: [...into.hitLabels, meta.targetsLabel].filter(Boolean),
    });
    absorbed.add(String(spell.id));
  });
  return spells.filter((spell) => !absorbed.has(String(spell.id)))
    .map((spell) => combined.get(String(spell.id)) ?? spell);
}

// Merged rows carry the plain spell name; only a lone extra card (its base somehow missing from
// the results) keeps the API's role label, so it can't show up as an unexplained duplicate.
function resultSpellName(spell, meta) {
  const base = spellNameParts(spell.name).base;
  const label = meta?.targetsLabel;
  return meta?.isExtra && label ? `${base} · ${label}` : base;
}

// Union of both builds' visible spells, each carrying whichever side(s) it appears on -
// shared by the live results list and the "Save image" export so both stay in sync.
function comparisonEntries(a, b) {
  const aSpells = mergeStagedResults(builds.a.visibleResultSpells(a.spells ?? []), builds.a.state.rotation);
  const bSpells = mergeStagedResults(builds.b.visibleResultSpells(b.spells ?? []), builds.b.state.rotation);
  const idOf = (spell) => String(spell.id ?? normalized(spell.name));
  const entries = new Map();
  const order = [];
  [aSpells, bSpells].forEach((list) => list.forEach((spell) => {
    const id = idOf(spell);
    if (!entries.has(id)) {
      const meta = item("spells", spell.id) ?? metadata.spells.find((candidate) => candidate.name === spell.name);
      entries.set(id, { id, name: resultSpellName(spell, meta), meta });
      order.push(id);
    }
  }));
  order.forEach((id) => {
    const entry = entries.get(id);
    entry.aSpell = aSpells.find((spell) => idOf(spell) === id) ?? null;
    entry.bSpell = bSpells.find((spell) => idOf(spell) === id) ?? null;
  });
  const all = order.map((id) => entries.get(id));
  return {
    spells: all.filter((entry) => entry.meta?.spellType !== "rune"),
    runes: all.filter((entry) => entry.meta?.spellType === "rune"),
  };
}

function renderComparisonResults(a, b) {
  const container = document.querySelector("#compareResults");
  container.replaceChildren();
  const { spells, runes } = comparisonEntries(a, b);
  if (!spells.length && !runes.length) {
    const empty = document.createElement("p");
    empty.className = "dc-empty"; empty.textContent = "No spell results returned.";
    container.append(empty); return;
  }
  if (spells.length) container.append(comparisonResultGroup("Spells & Attacks Breakdown", spells));
  if (runes.length) container.append(comparisonResultGroup("Runes", runes));
  const filterEmpty = document.createElement("p");
  filterEmpty.id = "resultFilterEmpty";
  filterEmpty.className = "dc-filter-empty";
  filterEmpty.textContent = "No attacks match this filter.";
  filterEmpty.hidden = true;
  container.append(filterEmpty);
  filterResultCards(normalized(document.querySelector("#resultFilterCompare")?.value ?? ""));
}

function renderComparison() {
  const a = builds.a.lastResult;
  const b = builds.b.lastResult;
  if (!a || !b) return;
  renderComparisonColumnLabels();
  renderComparisonSummary(a, b);
  renderComparisonResults(a, b);
}

// --- "Save image" export: a side-by-side comparison of both builds ---

// These three mirror the live #compareResults markup exactly (dc-cmp-columns-header,
// dc-result-group summary, comparisonResultGroup) so the exported image matches the tab.
function exportColumnsHeader(nameA, nameB) {
  const header = document.createElement("div");
  header.className = "dc-cmp-row dc-cmp-columns-header";
  const labelA = document.createElement("span"); labelA.className = "dc-cmp-col-label dc-cmp-col-a"; labelA.textContent = nameA;
  const labelB = document.createElement("span"); labelB.className = "dc-cmp-col-label dc-cmp-col-b"; labelB.textContent = nameB;
  header.append(document.createElement("span"), labelA, document.createElement("span"), labelB);
  return header;
}

function exportSummarySection(a, b) {
  const section = document.createElement("section");
  section.className = "dc-result-group";
  const heading = document.createElement("header");
  heading.className = "dc-result-group-heading";
  const title = document.createElement("strong"); title.textContent = "Damage Comparison Summary";
  heading.append(title);
  const summary = document.createElement("div");
  summary.className = "dc-compare-summary";
  [["effectiveDamagePerTurn", "Effective / turn"], ["effectiveDamagePerHit", "Effective / hit"], ["damageFromCharms", "Charm damage"]].forEach(([summaryKey, label]) => {
    const row = document.createElement("div");
    row.className = "dc-cmp-row";
    const labelEl = document.createElement("span"); labelEl.className = "dc-cmp-row-label"; labelEl.textContent = label;
    const aValue = Number(a.summary?.[summaryKey]);
    const bValue = Number(b.summary?.[summaryKey]);
    const aEl = document.createElement("span"); aEl.className = "dc-cmp-value dc-cmp-value-a"; aEl.textContent = formatDamage(aValue);
    const bEl = document.createElement("span"); bEl.className = "dc-cmp-value dc-cmp-value-b"; bEl.textContent = formatDamage(bValue);
    const pct = percentDiff(bValue, aValue);
    applyWinnerHighlight(aEl, bEl, aValue, bValue);
    row.append(labelEl, aEl, diffBadgeEl(pct), bEl);
    summary.append(row);
  });
  section.append(heading, summary);
  return section;
}

function buildComparisonExportCard() {
  const a = builds.a.lastResult;
  const b = builds.b.lastResult;
  const nameA = builds.a.savedName ?? "Build A";
  const nameB = builds.b.savedName ?? "Build B";

  const card = document.createElement("div");
  card.className = "dc-export-comparison";

  const header = document.createElement("header");
  header.className = "dc-export-comparison-header";
  const logo = document.createElement("img");
  logo.className = "dc-export-logo";
  logo.src = "/images/mainlogo.png";
  logo.alt = "TibiaPal";
  const headerText = document.createElement("div");
  headerText.className = "dc-export-header-text";
  const kicker = document.createElement("span");
  kicker.className = "dc-export-kicker";
  kicker.textContent = "TIBIAPAL · BUILD COMPARISON";
  const title = document.createElement("h2");
  title.textContent = `${nameA} vs ${nameB}`;
  headerText.append(kicker, title);
  const statsA = builds.a.state.stats;
  const statsB = builds.b.state.stats;
  if (statsA.vocation === statsB.vocation && numberOrZero(statsA.level) === numberOrZero(statsB.level)) {
    const shared = document.createElement("p");
    shared.className = "dc-export-shared-meta";
    shared.textContent = `${item("vocations", statsA.vocation)?.name ?? statsA.vocation} · Level ${numberOrZero(statsA.level)}`;
    headerText.append(shared);
  }
  // The logo comes after the text (not before) so headerText's left edge lines up with the
  // comparison table below instead of being pushed right by the logo's width.
  header.append(headerText, logo);

  const comparison = document.createElement("div");
  comparison.className = "dc-comparison";
  comparison.append(exportColumnsHeader(nameA, nameB), exportSummarySection(a, b));
  const { spells, runes } = comparisonEntries(a, b);
  if (spells.length) comparison.append(comparisonResultGroup("Spells & Attacks Breakdown", spells, exportSpellIcon));
  if (runes.length) comparison.append(comparisonResultGroup("Runes", runes, exportSpellIcon));

  const footer = document.createElement("div");
  footer.className = "dc-export-footer";
  footer.textContent = `${window.location.host}/damage-calculator`;

  card.append(header, comparison, footer);
  return card;
}

function comparisonIsReady(message) {
  if (builds.a.hasCalculated && builds.a.lastResult && builds.b.hasCalculated && builds.b.lastResult) return true;
  compareStatus.classList.remove("error");
  compareStatus.classList.add("dc-status-stale");
  compareStatus.textContent = message;
  return false;
}

function comparisonImageFilename() {
  return `tibiapal-build-comparison-${builds.a.state.stats.vocation}-vs-${builds.b.state.stats.vocation}.png`;
}

async function renderComparisonImageBlob() {
  const card = buildComparisonExportCard();
  const stage = document.createElement("div");
  stage.className = "dc-export-stage";
  stage.append(card);
  document.body.append(stage);
  try {
    const html2canvas = await loadHtml2Canvas();
    const canvas = await html2canvas(card, { backgroundColor: null, scale: 2, useCORS: true, logging: false });
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  } finally {
    stage.remove();
  }
}

async function saveComparisonImage() {
  if (!comparisonIsReady("Switch to the Results tab and let both builds calculate first, then save the comparison as an image.")) return;
  await withBusyButton(document.querySelector("#saveBuildImage"), "Rendering…", async () => {
    try { downloadBlob(await renderComparisonImageBlob(), comparisonImageFilename()); }
    catch (error) { compareStatus.classList.add("error"); compareStatus.textContent = error.message || "Could not save the comparison image."; }
  });
}

function buildSignature() {
  return `${JSON.stringify(builds.a.state)}|${JSON.stringify(builds.b.state)}`;
}

function setResultsLoading(isLoading) {
  resultsLoading.hidden = !isLoading;
  resultsContent.hidden = isLoading;
}

async function triggerCompare(force = false) {
  const signature = buildSignature();
  if (!force && signature === compareSignature && builds.a.lastResult && builds.b.lastResult) return;
  if (compareInFlight) return compareInFlight;
  compareStatus.classList.remove("error");
  compareStatus.textContent = "Calculating both builds…";
  setResultsLoading(true);
  compareInFlight = (async () => {
    try {
      await bootSettled;
      await hydrationSettled();
      // Taken after the grace period, not before: planner reports landing during it change the
      // state, and the signature must describe what's actually being calculated.
      compareSignature = buildSignature();
      await Promise.all([builds.a.calculate(), builds.b.calculate()]);
      renderComparison();
      document.querySelector("#saveBuildImage").disabled = !(builds.a.hasCalculated && builds.b.hasCalculated);
      compareStatus.classList.remove("error");
      compareStatus.textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`;
    } catch (error) {
      if (error.name !== "AbortError") {
        compareStatus.classList.add("error");
        compareStatus.textContent = error.message || "Could not calculate one or both builds.";
      }
    } finally {
      compareInFlight = null;
      setResultsLoading(false);
    }
  })();
  return compareInFlight;
}

// Showing/hiding the tab panels themselves is handled by the site-wide
// .tablinks/.tabcontent system (scripts/onload.js's show_tab, wired via the
// inline onclick on each button, and initial_show_tab on page load) so this
// page's tabs match every other tool. This just layers on the two bits that
// are specific to the damage calculator: hiding Reset outside Build A/B, and
// kicking off the comparison when the Results tab is opened.
function wireTabs() {
  const resetButton = document.querySelector("#resetBuild");
  const activateTab = (tabKey) => {
    activeTabKey = tabKey;
    resetButton.hidden = tabKey === "results" || tabKey === "howto";
    if (tabKey === "results") triggerCompare();
  };
  document.querySelectorAll("#damageTabs .tablinks").forEach((button) => {
    button.addEventListener("click", () => activateTab(button.dataset.dcTab));
  });
  // onload.js's enable_default_tabs() already shows the right panel for a "#results" deep
  // link (it matches the hash to a .tabcontent id directly), but it only flips CSS display -
  // it doesn't know about the dc-tab click handler above, so the comparison never actually
  // ran. Mirror that same activation here so a shared link's Results tab isn't stuck on "-".
  if (location.hash.slice(1) === "results") activateTab("results");
  else { activeTabKey = "a"; resetButton.hidden = false; }
}

function wireGlobalEvents() {
  document.querySelector("#wheelTemplateSelect").addEventListener("change", loadSelectedWheelTemplate);
  document.querySelector("#wheelResetBtn").addEventListener("click", resetWheelPlanner);
  document.querySelector("#wheelCopyCode").addEventListener("click", (event) => copyCurrentWheel(event.currentTarget, false));
  document.querySelector("#wheelCopyLink").addEventListener("click", (event) => copyCurrentWheel(event.currentTarget, true));
  document.querySelector("#wheelImportBtn").addEventListener("click", importWheelFromInput);
  document.querySelector("#wheelImportInput").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); importWheelFromInput(); } });
  document.querySelector("#wheelPresetLoad").addEventListener("click", () => { const build = builds[activeBuildKey]; if (build) loadSelectedWheelPreset(build); });
  document.querySelector("#wheelPresetSave").addEventListener("click", () => { const build = builds[activeBuildKey]; if (build) saveCurrentWheelPreset(build); });
  document.querySelector("#wheelPresetDelete").addEventListener("click", () => { const build = builds[activeBuildKey]; if (build) deleteSelectedWheelPreset(build); });
  document.querySelector("#proficiencyImportBtn").addEventListener("click", importProficiencyFromInput);
  document.querySelector("#proficiencyImportInput").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); importProficiencyFromInput(); } });
  ["a", "b"].forEach((key) => {
    document.querySelector(`#savedBuildSave-${key}`).addEventListener("click", () => saveCurrentBuild(builds[key]));
    document.querySelector(`#savedBuildSelect-${key}`).addEventListener("change", () => loadSelectedSavedBuild(builds[key]));
    document.querySelector(`#savedBuildDelete-${key}`).addEventListener("click", () => deleteSelectedSavedBuild(key));
  });
  document.querySelector("#wheelPlannerFrame").addEventListener("load", (event) => {
    delete event.currentTarget.dataset.pendingNav;
    const build = builds[activeBuildKey];
    if (!build) return;
    syncPlannerVocation(build, "wheel");
    syncWheelGrades(build);
    document.querySelector("#wheelPlannerFrame").contentWindow?.postMessage({ type: "tibiapal:request-wheel-build" }, window.location.origin);
  });
  document.querySelector("#proficiencyPlannerFrame").addEventListener("load", (event) => {
    delete event.currentTarget.dataset.pendingNav;
    const build = builds[activeBuildKey];
    if (!build) return;
    syncPlannerVocation(build, "proficiency");
    document.querySelector("#proficiencyPlannerFrame").contentWindow?.postMessage({ type: "tibiapal:request-proficiency-build" }, window.location.origin);
  });
  document.querySelector("#wheelHydrateFrame").addEventListener("load", (event) => {
    delete event.currentTarget.dataset.pendingNav;
    requestHydrateBuild("wheel");
  });
  document.querySelector("#proficiencyHydrateFrame").addEventListener("load", (event) => {
    delete event.currentTarget.dataset.pendingNav;
    requestHydrateBuild("proficiency");
  });
  setupEffectsInfo();
  document.querySelector("#closePlannerModal").addEventListener("click", closePlanner);
  document.querySelector("#donePlannerModal").addEventListener("click", closePlanner);
  plannerModal.addEventListener("click", (event) => { if (event.target === plannerModal) closePlanner(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !plannerModal.hidden) closePlanner(); });
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const wheelFrame = document.querySelector("#wheelPlannerFrame");
    const proficiencyFrame = document.querySelector("#proficiencyPlannerFrame");
    const wheelHydrateFrame = document.querySelector("#wheelHydrateFrame");
    const proficiencyHydrateFrame = document.querySelector("#proficiencyHydrateFrame");
    const build = builds[activeBuildKey];
    // A "#results" deep link kicks off triggerCompare() before any planner can report back (it's
    // a cross-frame round trip) - recompute once a report lands so the Results tab doesn't stick
    // with pre-sync (zero-bonus) numbers. That covers Build A's live frames as well as Build B's
    // hydration: a "?build=" token carries no wheelPerks/proficiencyPerks, and show_tab() writes
    // "#results" into the URL, so a refresh on the Results tab boots exactly like this. The live
    // frames' early reports are dropped while pendingNav is set, and the heavy wheel planner can
    // take longer than BOOT_SETTLE_MS to fire "load", so its report often arrives after the boot
    // compare. Chained after whatever compare is already in flight, rather than called directly,
    // since triggerCompare treats an in-flight call as a no-op and would otherwise ignore the
    // recompute. Not forced: a report that lands inside the boot grace period, or an echo of
    // state we already have, leaves the signature unchanged and costs no second calculation.
    const recomputeResultsIfNeeded = () => { if (activeTabKey === "results") Promise.resolve(compareInFlight).finally(() => triggerCompare()); };
    if (build) {
      if (event.source === wheelFrame.contentWindow && event.data?.type === "tibiapal:wheel-build" && !wheelFrame.dataset.pendingNav) { receivePlannerReply(build, "wheel", event.data.payload); setPlannerLoading("wheel", false); recomputeResultsIfNeeded(); }
      if (event.source === proficiencyFrame.contentWindow && event.data?.type === "tibiapal:proficiency-build" && !proficiencyFrame.dataset.pendingNav) { receivePlannerReply(build, "proficiency", event.data.payload); setPlannerLoading("proficiency", false); recomputeResultsIfNeeded(); }
    }
    if (event.source === wheelHydrateFrame.contentWindow && event.data?.type === "tibiapal:wheel-build" && !wheelHydrateFrame.dataset.pendingNav) {
      const requestedUrl = wheelHydrateFrame.getAttribute("src");
      const target = finishHydration("wheel");
      // The wheel may have been reset or replaced while this frame was loading.
      if (target && requestedUrl === wheelPlannerUrl(target)) { withPreservedSaveState(target, () => receiveWheelBuild(target, event.data.payload)); recomputeResultsIfNeeded(); }
    }
    if (event.source === proficiencyHydrateFrame.contentWindow && event.data?.type === "tibiapal:proficiency-build" && !proficiencyHydrateFrame.dataset.pendingNav) {
      const target = finishHydration("proficiency");
      if (target) { withPreservedSaveState(target, () => receiveProficiencyBuild(target, event.data.payload)); recomputeResultsIfNeeded(); }
    }
  });
  document.querySelector("#resetBuild").addEventListener("click", () => {
    const build = builds[activeTabKey];
    if (!build) return;
    if (!window.confirm(`Reset every field in Build ${activeTabKey.toUpperCase()}?`)) return;
    build.reset();
  });
  document.querySelector("#shareBuild").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const url = new URL(window.location.href);
    url.searchParams.set("build", await encodeShareToken(shareableBuilds()));
    try {
      await navigator.clipboard.writeText(url.href);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = url.href;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    button.textContent = "Link copied!";
    window.setTimeout(() => { button.textContent = "Copy build link"; }, 1500);
  });
  document.querySelector("#saveBuildImage").addEventListener("click", saveComparisonImage);
  document.querySelector("#importBuildA").addEventListener("click", () => {
    if (!window.confirm("Replace Build B with a copy of Build A?")) return;
    builds.b.replaceState(structuredClone(builds.a.state));
  });
  document.querySelector("#importBuildB").addEventListener("click", () => {
    if (!window.confirm("Replace Build A with a copy of Build B?")) return;
    builds.a.replaceState(structuredClone(builds.b.state));
  });
  document.querySelector("#recalculateBoth").addEventListener("click", () => triggerCompare(true));
  document.querySelector("#resultFilterCompare").addEventListener("input", (event) => filterResultCards(normalized(event.target.value)));
}

function loadCachedMetadata() {
  try {
    const cached = JSON.parse(localStorage.getItem(METADATA_CACHE_KEY));
    if (!cached || typeof cached !== "object" || !cached.data) return null;
    if (Date.now() - cached.savedAt > METADATA_CACHE_TTL_MS) return null;
    if (META_RESOURCES.some((resource) => !(resource in cached.data))) return null;
    return cached.data;
  } catch { return null; }
}

function saveCachedMetadata(data) {
  try { localStorage.setItem(METADATA_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data })); }
  catch { /* storage full/unavailable - just skip caching */ }
}

async function loadMetadata() {
  try {
    const cached = loadCachedMetadata();
    if (cached) {
      Object.assign(metadata, cached);
    } else {
      const responses = await Promise.all(META_RESOURCES.map((resource) => fetch(`${API_ROOT}/meta/${resource}`, { headers: { Accept: "application/json" } })));
      const failed = responses.find((response) => !response.ok);
      if (failed) throw new Error(`TibiaTools metadata returned HTTP ${failed.status}.`);
      const bodies = await Promise.all(responses.map((response) => response.json()));
      bodies.forEach((body) => { metadata[body.resource] = body.items; });
      saveCachedMetadata(metadata);
    }

    const restored = await restoreBuilds();
    builds.a.state = restored.a;
    builds.b.state = restored.b;
    // A shared "?build=" link describes an ad-hoc build, not the user's own saved presets —
    // don't relabel it with whichever preset name happened to be active before. The calculator
    // now mirrors its own state into that same param (syncBuildUrl), so a refresh would otherwise
    // look like an incoming shared link and drop the preset name; a token this tab wrote itself
    // doesn't count.
    const shared = new URLSearchParams(window.location.search).get("build");
    const isSharedLink = Boolean(shared) && shared !== sessionStorageItem(SHARE_TOKEN_KEY);
    const meta = isSharedLink ? {} : loadBuildMeta();
    ["a", "b"].forEach((key) => {
      const build = builds[key];
      if (!item("vocations", build.state.stats.vocation)) build.state.stats.vocation = "knight";
      build.restoreMeta(meta[key]);
      build.wireEvents();
      build.populateStaticControls();
    });
    initializePlannerFrames(builds.a);
    // Has to start before wireTabs(), which runs the comparison straight away for a "#results" link.
    bootSettled = new Promise((resolve) => window.setTimeout(resolve, BOOT_SETTLE_MS));
    // Resolve both builds in the background as needed. Older wheel codes must migrate
    // even when a local draft cached pre-winter effects; a closed live frame deliberately
    // cannot replace a stored code with a different code.
    activeBuildKey = "a";
    wireGlobalEvents();
    hydratePlannerPerks(builds.a);
    hydratePlannerPerks(builds.b);
    wireTabs();
    saveAllState();
    refreshAllSavedBuildOptions();
    updateBuildHeading("a");
    updateBuildHeading("b");

    metadataStatus.hidden = true;
    document.querySelector("#damageTabs").hidden = false;
    damageForm.hidden = false;
    appRoot.setAttribute("aria-busy", "false");
    // From here on every saveAllState() also mirrors the builds into the address bar. The first
    // run rewrites a legacy or hand-trimmed "?build=" into the current short format.
    urlSyncReady = true;
    syncBuildUrl();
  } catch (error) {
    metadataStatus.classList.add("dc-error");
    metadataStatus.replaceChildren(document.createTextNode(`${error.message} Please reload to try again.`));
    appRoot.setAttribute("aria-busy", "false");
  }
}

loadMetadata();
