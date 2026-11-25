# media

Static image assets for the Kiro Familiars extension. This folder has no code.

## Contents

- `activity.svg`: the Activity Bar icon, a 24×24 ghost outline (a hooded body with a wavy hem and two eyes). It is drawn with `currentColor`, so the IDE tints it to match the theme and the selected or unselected state.

## Usage

`package.json` references the icon as `media/activity.svg` (line 80), in the Activity Bar view container. To change it, edit the SVG and keep the 24×24 viewBox and `currentColor`. Don't hard-code colours.

The extension icon is not here yet. When it is added, put it in this folder and reference it from `package.json`. Also re-include it in `.vscodeignore`, which ships only an allowlist of files.
