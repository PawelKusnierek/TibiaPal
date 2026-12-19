# Wheel optimizer solver

`highs.js` and `highs.wasm` are unmodified files from the MIT-licensed
`highs` npm package, pinned to **1.16.0**:

- Package: https://registry.npmjs.org/highs/-/highs-1.16.0.tgz
- JavaScript wrapper: https://github.com/lovasoa/highs-js
- Native solver: https://github.com/ERGO-Code/HiGHS
- Included licenses: `LICENSE` and `LICENSE-HiGHS.txt`.

SHA-256:

```
highs.js    4e21caba96b452eb70c7796779082b7997727850a468d8ce5b0a3ee82e030e6e
highs.wasm  69a85477acde13876c8fe83357959724e795abdfd144af0531f920d41b5f813e
```

The runtime is loaded locally in `wheel-optimizer-worker.js` when a user first
generates a wheel. Opening the optimizer loads the native wheel engine and
perk catalog; it does not load the solver binary. Cancelling terminates the
worker. The solver has a 20-second search budget and reports whether all
optimization phases were proven optimal.

`wheel-optimizer-core.js` derives slice connections and perk values from the
native engine. Its integer model enforces connected allocations, exact
promotion-point spending, completed-slice perks, ordered vessel unlocks,
Revelation thresholds, and configured Revelation Mastery gem grades. Required
conviction perks and minimum vessel counts are constraints. Selected Revelation
targets are optimized first, with higher requested stages first. Unaffordable
targets return the closest valid progress and are explicitly marked unmet.
Optional perk counts follow lexicographically. Unless explicitly enabled,
unselected Revelation stages are minimized and excluded from the damage goal
when any targets are selected. The selected main goal follows, then health as
a damage-goal tie-breaker. For damage optimization, the solver maximizes
points spent, then mitigation, mana, and capacity. Slice consolidation and
progress beyond the final Revelation stage break remaining ties.
The damage objective is the wheel's selected Revelation and vessel
damage/healing bonus. Rotation-specific damage is calculated by the Damage
Calculator.

Every candidate is rebuilt and checked with CipSoft's engine before it is
offered to the user. Apply uses the existing native importer and restores the
grade preferences through the damage bridge. Generation leaves the current
wheel intact.

## Gem selection

The UI's **Use gems** checkbox maps to four model modes:

- `none`: generate a wheel with no configured gems.
- `current`: keep the planner's configured gems and their independent mod grades.
- `all`: assume unlimited compatible gems at the chosen common mod grade and
  fill every unlocked vessel. Basic modifiers are chosen for the selected stat;
  the candidate set retains every mastery modifier and a goal-matching special
  alternative. This removes dominated combinations without enumerating every
  possible modifier tuple.
- `selected`: use only the listed complete gems, with their quality, first/second
  basic modifiers, special modifier, and ownership quantity. The common grade
  applies to every modifier in the selected inventory.

`wheel-optimizer-gems.js` reads allowed modifiers and effects from the native
engine and its matching strings. The integer model assigns candidate gems only
to unlocked vessels of the matching quality, with ownership constraints for
selected inventories. Mastery bonuses participate in Revelation targets during
the solve; they are not added after the allocation. Gem HP, mana, capacity and
mitigation bonuses contribute to the corresponding numerical goal and preview.
Other special modifiers are ranked to match selected perks as a tie-breaker;
rotation-specific DPS remains the Damage Calculator's responsibility.

Generated codes are checked for matching native gem assignments, and selected
grades are applied through the existing bridge. The preview lists every active
gem's vessel, quality, modifiers, grade, and effects.

Run `node --test _tests/wheel-optimizer*.test.cjs` for native engine, real WASM
worker, grade, priority, cancellation, stale-result and import coverage. Follow
`AGENTS.md` for owner-run visual review.
