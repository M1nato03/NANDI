/**
 * After P14 (b2/a9 14 Nov): content text uses curly quotes (‘ ’ “ ”), so a straight ' or " in a text field is flagged.
 * Skipped, as the P14 curl skipped them: a fact check's notes (factCheck, shown on no screen); the Gita verse lines
 * (v[].s and v[].i, a transliteration where ' marks a dropped vowel); a skill track's typed-answer fields (accepted,
 * nearMisses, tests, parts), which a learner's typing is matched against; and id, ref, url, key, kind and type values.
 */
// a9 14 Nov: whole names match in any case; the camelCase endings (conceptId, imageUrl) match case-sensitively, so
// a text key such as avoid or mid is still checked.
const SKIP_NAME = /^(?:id|ids|ref|refs|src|slug|key|kind|type|url|href)$/i;
const SKIP_ENDING = /(?:Id|Ids|Ref|Refs|Url|Href)$/;
const TRACK_ANSWER_KEYS = new Set(['accepted', 'nearMisses', 'tests', 'parts']);

export function straightQuoteErrors(path: string, value: unknown): string[] {
  const errors: string[] = [];
  const track = !!value && typeof value === 'object' && (value as { kind?: unknown }).kind === 'skill-track';
  const gita = path.replace(/\\/g, '/').endsWith('lessons.gita-restless-mind.json');
  const skipped = (keys: readonly (string | number)[]) => {
    const names = keys.filter((key): key is string => typeof key === 'string');
    if (names.includes('factCheck')) return true;
    const last = names.at(-1);
    if (last !== undefined && (SKIP_NAME.test(last) || SKIP_ENDING.test(last))) return true;
    if (track && names.some(name => TRACK_ANSWER_KEYS.has(name))) return true;
    return gita && keys.length >= 3 && keys.at(-3) === 'v' && (keys.at(-1) === 's' || keys.at(-1) === 'i');
  };
  const walk = (node: unknown, keys: (string | number)[]) => {
    if (typeof node === 'string') {
      if (/['"]/.test(node) && !node.includes('://') && !skipped(keys)) errors.push(`${path}: ${keys.join('.')}: a straight quote in text (use ‘ ’ “ ”): ${node.slice(0, 80)}`);
    } else if (Array.isArray(node)) node.forEach((child, index) => walk(child, [...keys, index]));
    else if (node && typeof node === 'object') for (const [key, child] of Object.entries(node)) walk(child, [...keys, key]);
  };
  walk(value, []);
  return errors;
}
