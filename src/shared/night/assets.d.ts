// The virtual module 'night-assets': esbuild.config.mjs builds it from three files, so the extension, the preview
// and the pages demo carry the text of the Sample_Game and of the Game_API_Doc inside their bundles.
declare module 'night-assets' {
  /** src/shared/night/sample/moth-meadow/manifest.json */
  export const SAMPLE_MANIFEST: string;
  /** src/shared/night/sample/moth-meadow/game.js */
  export const SAMPLE_SOURCE: string;
  /** .kiro/steering/night-game-api.md without its front matter: one copy of the doc. */
  export const GAME_API_DOC: string;
}