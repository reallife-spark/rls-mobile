# Intent

Invariants that must hold for this repo:

- The numbered spine `00_` through `07_` stays in place and the root identity names stay symlinked to their canonical files.
- The upstream app remains under `06_Projects/opencode-mobile/`; its MIT license and the provenance note are never removed.
- Home holds only a registry row, a glossary-map row, a pointer doc and a one-line log transition. Detailed evidence stays here.
- The tracker is GitHub Issues in `reallife-spark/rls-mobile`; labels and domain layout are recorded in `docs/agents/`.
- No secrets or credential values are committed; upstream environment-driven configuration stays environment-driven.
- `02_Daily/PLAN.md` carries the active cursor and `00_System/log.md` is append-only.
