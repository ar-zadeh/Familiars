import { randomBytes } from 'node:crypto';

/** Values that fill the tokens of the Panel_HTML template. */
export interface PanelHtmlParts {
  /** webview.cspSource */
  cspSource: string;
  /** A value from createNonce(). */
  nonce: string;
  /** webview.asWebviewUri(dist/webview/bundle.css).toString() */
  styleUri: string;
  /** webview.asWebviewUri(dist/webview/bundle.js).toString() */
  scriptUri: string;
}

/** Returns a new Nonce: 16 random bytes, base64 encoded. */
export function createNonce(): string {
  return randomBytes(16).toString('base64');
}

/**
 * Fills the tokens of the Panel_HTML template and returns the document.
 * Values are inserted as written. Base64 nonces and VS Code URIs need no escaping.
 */
export function renderPanelHtml(template: string, parts: PanelHtmlParts): string {
  const { cspSource, nonce, styleUri, scriptUri } = parts;
  const csp =
    `default-src 'none'; img-src ${cspSource} data:; style-src ${cspSource} 'unsafe-inline'; ` +
    `script-src 'nonce-${nonce}'; font-src ${cspSource};`;

  return template
    .replaceAll('{{CSP}}', () => csp)
    .replaceAll('{{NONCE}}', () => nonce)
    .replaceAll('{{STYLE_URI}}', () => styleUri)
    .replaceAll('{{SCRIPT_URI}}', () => scriptUri);
}
