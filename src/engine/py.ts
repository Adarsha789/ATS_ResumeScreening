/**
 * Python compatibility helpers. The engine was first written in Python and its scores are
 * pinned by tests/parity/golden.json, so text handling must behave exactly like Python's:
 * Unicode-aware \w \d \s \b in regexes, str.split()/strip()/splitlines(), and round() with
 * ties to even.
 */

// Python's \w is str.isalnum() or "_"; \d is str.isdecimal(); \s is str.isspace().
const W = "\\p{L}\\p{N}_";
const S = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const BOUNDARY = `(?:(?<=[${W}])(?![${W}])|(?<![${W}])(?=[${W}]))`;
const SYNTAX = new Set("^$\\.*+?()[]{}|/".split(""));

/** Compile a Python-syntax regex with Python's Unicode semantics. Flags: i, m, g, y. */
export function pyRe(pattern: string, flags = ""): RegExp {
  let src = pattern;
  let extra = "";
  const inline = /^\(\?([aiLmsux]+)\)/.exec(src);
  if (inline) {
    extra = inline[1].replace(/[^ims]/g, "");
    src = src.slice(inline[0].length);
  }
  let out = "";
  let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      const n = src[++i];
      if (n === "w") out += inClass ? W : `[${W}]`;
      else if (n === "W" && !inClass) out += `[^${W}]`;
      else if (n === "d") out += "\\p{Nd}";
      else if (n === "D" && !inClass) out += "\\P{Nd}";
      else if (n === "s") out += inClass ? S : `[${S}]`;
      else if (n === "S" && !inClass) out += `[^${S}]`;
      else if (n === "b" && !inClass) out += BOUNDARY;
      else if (SYNTAX.has(n) || /[a-zA-Z0-9]/.test(n) || (inClass && n === "-")) out += "\\" + n;
      else out += n; // Python allows escaping any punctuation; the u flag does not
      continue;
    }
    if (!inClass && c === "(" && src.startsWith("(?P<", i)) {
      out += "(?<";
      i += 3;
      continue;
    }
    if (c === "[" && !inClass) inClass = true;
    else if (c === "]" && inClass) inClass = false;
    out += c;
  }
  const all = new Set((flags + extra).split("").filter(Boolean));
  all.add("u");
  return new RegExp(out, [...all].join(""));
}

/** Escape text for use inside pyRe (or a u-flag RegExp). */
export function reEscape(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}

const SPACE_RE = new RegExp(`[${S}]`, "u");
const SPACE_RUN = new RegExp(`[${S}]+`, "u");
const isSpace = (ch: string) => SPACE_RE.test(ch);

/** str.split() with no arguments. */
export function pySplit(text: string): string[] {
  return text.split(SPACE_RUN).filter(Boolean);
}

/** str.strip([chars]); without chars strips Python whitespace. */
export function pyStrip(text: string, chars?: string): string {
  return pyRStrip(pyLStrip(text, chars), chars);
}
export function pyLStrip(text: string, chars?: string): string {
  let i = 0;
  while (i < text.length && (chars === undefined ? isSpace(text[i]) : chars.includes(text[i]))) i++;
  return text.slice(i);
}
export function pyRStrip(text: string, chars?: string): string {
  let j = text.length;
  while (j > 0 && (chars === undefined ? isSpace(text[j - 1]) : chars.includes(text[j - 1]))) j--;
  return text.slice(0, j);
}

/** str.splitlines(). */
export function splitlines(text: string): string[] {
  if (!text) return [];
  // eslint-disable-next-line no-control-regex -- the separators Python's str.splitlines() uses
  const parts = text.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/u);
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

/** Value of a Unicode decimal digit (Devanagari "२" -> 2), or NaN. */
function digitValue(ch: string): number {
  if (ch >= "0" && ch <= "9") return ch.charCodeAt(0) - 48;
  if (!/^\p{Nd}$/u.test(ch)) return NaN;
  let cp = ch.codePointAt(0)!;
  let steps = 0;
  while (/^\p{Nd}$/u.test(String.fromCodePoint(cp - 1))) {
    cp--;
    steps++;
  }
  return steps % 10;
}

/** Replace any Unicode decimal digits with ASCII ones, as Python's int()/float() accept them. */
export function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (d) => String(digitValue(d)));
}
export const pyInt = (text: string) => parseInt(asciiDigits(pyStrip(text)), 10);
export const pyFloat = (text: string) => parseFloat(asciiDigits(pyStrip(text)));

/** round(x, ndigits) exactly as Python does it: on the exact binary value, ties to even. */
export function pyRound(x: number, ndigits = 0): number {
  if (!Number.isFinite(x) || x === 0) return x;
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const neg = bits >> 63n === 1n;
  const exp = Number((bits >> 52n) & 0x7ffn);
  let mant = bits & 0xfffffffffffffn;
  if (exp === 0) mant <<= 1n;
  else mant |= 1n << 52n;
  const e = (exp === 0 ? 1 : exp) - 1075; // |x| = mant * 2^e exactly
  if (e >= 0) return x;
  const den = 1n << BigInt(-e);
  const scaled = mant * 10n ** BigInt(ndigits);
  let q = scaled / den;
  const twice = 2n * (scaled % den);
  if (twice > den || (twice === den && q % 2n === 1n)) q += 1n;
  const value = Number(`${q}e-${ndigits}`);
  return neg ? -value : value;
}

/** f"{x:g}" for the small numbers the engine formats (years, counts). */
export function fmtG(x: number): string {
  return String(Number(x.toPrecision(6)));
}

/** str.title(). */
export function pyTitle(text: string): string {
  return text.replace(/\p{L}+/gu, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}

/** str.isupper(): at least one cased character, and no lower-case ones. */
export function pyIsUpper(text: string): boolean {
  return text === text.toUpperCase() && text !== text.toLowerCase();
}

/** Python sorted() for strings: by code point. */
export function pySorted(items: Iterable<string>): string[] {
  return [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** dict.fromkeys(items): de-duplicate keeping first occurrences. */
export function unique<T>(items: Iterable<T>): T[] {
  return [...new Set(items)];
}
