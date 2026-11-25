---
name: package-vsix
description: Build and package the Kiro Familiars extension as a .vsix, check that it ships only the allowlisted files, and say how to install it. Use when the user asks to package, release or install the extension.
---

# Package the VSIX

1. Run `npm run check`. If it fails, stop and report what failed.
2. Run `npm run package`.
3. Run `npx @vscode/vsce ls --no-dependencies` and compare its output with the files that should ship:
   - `package.json`, the readme and `LICENSE`;
   - `dist/extension.js` and `dist/hook-bridge.cjs`;
   - `dist/webview/` (`index.html`, `bundle.js`, `bundle.css`, `assets/*` with the fonts and their licence);
   - the icon in `media/`;
   - any third-party notices.

   If anything else is listed (source maps, videos, notes, tests), report it and stop.
4. Report the .vsix file name and size. To install it: in the Extensions view, open the … menu, choose Install from VSIX, then run Developer: Reload Window.
5. Don't publish anything or create a GitHub release unless the user asks. When they do, use `gh release create v<version> <file>.vsix --title "<title>" --notes "<notes>"`.
