# Card illustrations

Optional art files are read from this folder using the canonical path

    art/<card-id>-<level>.png

where `<level>` is `1`, `2` or `3` (card evolution level). The game ships
without the PNGs: if a file is absent, `CardView` keeps the class-emblem
fallback and no console error is produced.

Source format:

- 4:3 landscape, 2048×1536 px recommended.
- The illustration focus should sit in the centre; `CardView` uses cover
  cropping into the portrait art slot, so the sides are trimmed and the bottom
  edge is partially covered by the stat row.
- Keep the main subject above the bottom ~15% of the canvas.

The full set is 4 factions × 5 cards × 3 levels = 60 files. `cards.json`
already contains the exact paths; the loader validates that every level points
at `art/<id>-<1|2|3>.png`.
