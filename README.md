# TibiaPal.com
https://tibiapal.com/

## About the project
TibiaPal is a fansite for players of MMORPG video game 'Tibia'.

## Features
The site is a large collection of features to help with the day-to-day life of the players, in the form of tools, guides and information.

## Contact
Through our Discord server:
discord.gg/kbjqY2VRa9

## Application Techstack
HTML (Generated with Jekyll), CSS (SASS) and plain JavaScript.

## Editing Equipment Priority

Edit [`_data/equipment_priority.json`](_data/equipment_priority.json) under the vocation name. Jekyll embeds the file when it builds the page.

- **Move a purchase** by moving its exact name within `order`. Higher numbered groups come first. Inside each group the first name wins. An item without an override uses its required level and follows any explicitly ranked items in that group.
- **Promote a lower-level item** by moving it to a higher group. The `"1100"` group holds the first purchases across levels. For example, Alicorn Headguard still unlocks at 400. To put Sanguine Greaves second at 500, move it above Soulbleeder in `"1100"`. Keep each name in just one group.
- **Recommend complementary items** by including their names in `alsoBuy` as well as `order`. This lets Pendulet stay on the shopping list alongside Sleep Shawl and Flamingo Amulet of Precision. Checking one leaves the others available.
- **Limit a second purchase by level** with `alsoBuyUntil`. A value of 399 keeps the extra helmet on Buy next through level 399. At 400 it appears in the new helmet's alternatives.
- **Limit a ranking by level** with `rankUntil`. After the specified level, the item uses its required level as its rank again. This lets inexpensive early purchases come first without blocking later upgrades.
- **Move purchases to the top at a level** with `rankFrom`. The named items keep their relative order from `order` and come first from that level onward.
- **Prefer physical protection** with `preferPhysical`. Druids and Sorcerers use the highest-ranked item with physical protection in each slot. When none is available, the usual ranking applies. List slot names in `preferPhysicalExcept` to use the normal ranking for those slots.
- **Hide an item from a level onward** with `skipFrom`.
- **Move purchases around another item** with `buyBefore` or `buyAfter` for a level range. These change the displayed order without changing slot selection.
- **Group purchases by level** with `buyGroups`. Groups accept item names, types, `Weapon`, `Elemental Weapon` and `Rending Weapon`. `last` places named items at the end in the given order.
- **Set Knight starter weapons** with `earlyWeapons` by skill. The highest eligible level comes first for each damage type. List order breaks ties. `earlyWeaponUntil` sets the handoff to the normal rankings.
- **Keep an item in popups only** with `alternativesOnly`. It appears once a recommendation for its slot unlocks. For example, Shield of Corruption has `"skill": "Sword"` in the equipment catalog, so it appears only under Sword Knight shields.
- **Delay the Flamingo amulet** with `flamingoAfter`. Use `"physical"` to prioritize gear with physical protection or list the equipment types that should come first.
- **Remove a purchase** by moving its name from `order` to `skip`. Remove any matching entry in `alsoBuy` or `alsoBuyUntil`. This hides it from the tool and leaves it in the reference.

The first eligible item of each slot goes into Buy next. By default the slot is the item type, or the type and damage element for weapons. Set `slot` in the equipment catalog when different item types compete for the same slot. For example, the mage Spike Sword competes with rods or wands, and Demon Shield competes with spellbooks. Knight and Monk weapons compete within each damage type. Knight weapons for all three skills share one order and the skill filter selects the relevant ones.

Each top pick's Alternatives button shows the remaining eligible items for its slot in priority order. Multiple top picks share the same alternatives. For example, both Alicorn Headguard and Moonsilver Trail Hood list Falcon Coif and Lion Spangenhelm first. Move those two names within `order` to change their relative order in both popups. Marking a top pick as owned keeps its slot covered and its popup available from Owned. Checking an alternative leaves the recommended purchase in place.

Plasma rings and collars appear only as alternatives. Knights also see the skill ring matching their selected weapon. The tool omits Amber weapons. The Monk `minItemLevel` excludes gear below level 100 except for names in `includeBelowMin`. The `rending` map pairs base Inferniarch names with Rending sprites from the proficiency planner. Use the full Rending name in the ranking and skip list.

Add new equipment to [`_data/equipment.json`](_data/equipment.json), which also generates the reference tables. Copy a similar row and keep it in level order. The name is also the saved checklist key. The wiki slug defaults to the name with underscores and the image defaults to the slug plus `.gif`. Use `wiki` and `image` for exceptions.

Run `node --test _tests/equipment-priority.test.cjs` to check names, eligibility, and example rankings. Update the example expectations when intentionally changing the top picks.

### Ranking sources

The starting order favors general hunting. Market prices, proficiency and damage taken at a particular spawn can change the best buy. Useful discussions to revisit when tuning the order include the [TibiaGG upgrade guide](https://tibia.gg/en/articles/equipment-upgrade-priority) and these player reports.

- Paladin [budget bows](https://www.reddit.com/r/TibiaMMO/comments/1w1omwt/) and [level 400 priorities](https://www.reddit.com/r/TibiaMMO/comments/1um4815/)
- Knight [mid-level gear](https://www.reddit.com/r/TibiaMMO/comments/1uxejnn/) and [weapons versus armor](https://www.reddit.com/r/TibiaMMO/comments/1xfr9x1/)
- Druid [Cobra Rod](https://www.reddit.com/r/TibiaMMO/comments/1wgdhp1/) and [level 500 priorities](https://www.reddit.com/r/TibiaMMO/comments/1x7byzv/)
- Sorcerer [level 400 upgrades](https://www.reddit.com/r/TibiaMMO/comments/1tdx3dz/) and [first Soul items](https://www.reddit.com/r/TibiaMMO/comments/1u7l60u/)
- Monk [weapon progression](https://www.reddit.com/r/TibiaMMO/comments/1wh4f3n/) and [level 400 tradeoffs](https://www.reddit.com/r/TibiaMMO/comments/1tlgv65/)

## Hosting
The site is hosted on GitHub Pages.
