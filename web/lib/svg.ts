// Small, careful touches on an SVG document's root element. No server imports.

interface Size {
  width: number;
  height: number;
}

// The opening <svg ...> tag, allowing ">" inside a quoted attribute value.
const OPEN_TAG = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i;

const attrValue = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[1] ?? m[2]) : undefined;
};

// A length with a fixed size on screen: a plain number or one with an absolute unit.
const isAbsolute = (value: string | undefined) => value !== undefined && /^\s*\d+(\.\d+)?\s*(px|pt|pc|mm|cm|in)?\s*$/i.test(value);

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Gives the SVG a size of its own. An SVG shown in an <img> with only a viewBox,
 * or with percentage sizes, has no intrinsic size and comes out at whatever the
 * browser guesses; one with a real width and height behaves like any picture, so
 * it fits its space and stays sharp at every zoom. An SVG that already has an
 * absolute width and height is returned untouched.
 *
 * The size comes from the viewBox when there is one, otherwise from `fallback`
 * (the picture the SVG was made from).
 */
export function normalizeSvgSize(svg: string, fallback: Size): string {
  const head = svg.slice(0, 16384);
  const match = OPEN_TAG.exec(head);
  if (!match) return svg;
  const tag = match[0];
  if (isAbsolute(attrValue(tag, "width")) && isAbsolute(attrValue(tag, "height"))) return svg;

  let width = fallback.width;
  let height = fallback.height;
  const viewBox = attrValue(tag, "viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (viewBox && viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0) {
    width = viewBox[2];
    height = viewBox[3];
  }

  const stripped = tag.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
  const patched = stripped.replace(/^<svg\b/i, `<svg width="${round(width)}" height="${round(height)}"`);
  return svg.slice(0, match.index) + patched + svg.slice(match.index + tag.length);
}
