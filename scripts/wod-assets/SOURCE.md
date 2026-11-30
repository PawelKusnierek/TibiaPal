# Wheel of Destiny vendor assets

`skillgrid.js` is CipSoft's native Winter Update 2026 engine. The strings in
`data/wheel-planner/SkillwheelStringsJsonLibrary.json`, planner markup and images
under `images/wod-planner/community` and `images/wod-planner/global` belong to
the same snapshot. Do not mix them with the pre-winter engine.

Official planner: https://www.tibia.com/community/?subtopic=wheelofdestinyplanner.
Direct retrieval was blocked by Cloudflare on 2026-11-30. These assets came
from Tibia Watch's public mirror of CipSoft's planner, revision `20261130133334869`:
https://tibiawatch.com/wheel-planner-winter/r/20261130133334869/skillgrid.js.

The engine and JSON are unmodified. `wheelofdestinyplanner.min.js` has small
host patches: preserve TibiaPal URL parameters, expose a refresh hook for mod
grades, accept old `TPW26_` preview links and `?winter=` URLs, and use official
URLs for two chain tooltip icons missing from the mirror, grade-aware tooltip wording,
coordinate scaling for the responsive canvas, and a ready event after the first perk summary.
`scripts/wheel-planner.js` migrates preview builds transactionally to official
codes. Unsupported preview-only augments are omitted.

The former `/wheel-planner-winter` URL remains an alias. Old official codes use
CipSoft's migration and display its configuration warning. New exports use
official winter codes (`K1…`, `D1…`, `P1…`, `S1…`, `M1…`). Mod grades remain a
TibiaPal preference, saved separately from official codes in damage-calculator
builds and standalone planner URLs.

Run `node --test _tests/wheel-winter.test.cjs` for engine/import/grade checks.
The owner checks the UI in their Jekyll server (see `AGENTS.md`).
