# FFXIV Icons

A collection of icons from FINAL FANTASY XIV Companion app & other sources.

Cleaned up for modern use with a simplified repository structure.

Includes:

- `app/`: Data from the companion app
  - `app/svg/`: SVGs from the companion app (job icons, etc.)
  - `app/font/`: Font files from the companion app (bundled)
  - `app/sounds/`: Sound files from the companion app (some renamed)

## Updating

1. Put the APKMirror `.apkm` bundle in `temp/`.
2. Run `bun run app:extract`.

The script extracts the nested APKs with a 7-Zip-compatible CLI, finds
`assets/font/FFXIVAppIcons.ttf`, converts it to an SVG font locally, and runs
`font-blast` to regenerate the individual icons under `app/svg/svg/`. The
intermediate files are kept under `temp/.ffxiv-icons-work/`, which is ignored
by Git. Use `bun run app:extract -- --dry-run` to generate and validate without
updating `app/`, or pass a specific file with `--apkm <path>`.

## LICENSE

Code upstream: https://github.com/xivapi/classjob-icons

All icons are proprietary and owned by Square Enix. This repository is for educational and personal use only. Do not use these icons for commercial purposes without permission from Square Enix.
