import { expect, it } from 'vitest';
import { straightQuoteErrors } from './content-quotes';

it('after P14: a straight quote in content text is flagged; the skipped fields pass', () => {
  const topic = { kind: 'topic', id: 'topic.x', body: { modules: [{ concepts: [{ id: "it's-ok-in-an-id", rule: 'A label like “real fruit” can mislead.', factCheck: { checker: 'Source says "about 1455".' } }] }] } };
  expect(straightQuoteErrors('content/topics/topic.x.json', topic)).toEqual([]);
  const planted = { ...topic, body: { modules: [{ concepts: [{ id: 'c1', rule: "A label like 'real fruit' can mislead." }] }] } };
  expect(straightQuoteErrors('content/topics/topic.x.json', planted)).toEqual([
    "content/topics/topic.x.json: body.modules.0.concepts.0.rule: a straight quote in text (use ‘ ’ “ ”): A label like 'real fruit' can mislead.",
  ]);
  // A skill track's typed answers keep their own form (normalize folds quotes when a learner's answer is checked).
  const track = { kind: 'skill-track', id: 'track.x', lessons: [{ check: { kind: 'phrase', accepted: ["I can't make it"], feedback: { right: 'Right.', wrong: 'Try again.' } } }] };
  expect(straightQuoteErrors('content/tracks/track.x.json', track)).toEqual([]);
  expect(straightQuoteErrors('content/tracks/track.x.json', { ...track, title: "Kapi's track" })).toHaveLength(1);
  // The Gita verse lines are a transliteration: ' marks a dropped vowel.
  const gita = { kind: 'lessons', id: 'lessons.gita-restless-mind', body: { lessons: [{ v: [{ s: "shishyaste 'ham", i: "śiṣyaste 'haṃ", en: 'I am your student.' }] }] } };
  expect(straightQuoteErrors('content/lessons/lessons.gita-restless-mind.json', gita)).toEqual([]);
});

it('a9: a text key that ends in "id" (avoid, mid) is checked; a camelCase id key (conceptId) is not', () => {
  const at = (key: string) => straightQuoteErrors('content/topics/topic.x.json', { kind: 'topic', body: { [key]: "Don't rush." } });
  expect(at('avoid')).toHaveLength(1);
  expect(at('mid')).toHaveLength(1);
  expect(at('conceptId')).toEqual([]);
  expect(at('id')).toEqual([]);
});

it('the bundled content has no straight quote left in its text', async () => {
  const { loadPackFiles } = await import('./pack-files');
  const files = await loadPackFiles();
  expect(files.flatMap(({ path, value }) => straightQuoteErrors(path, value))).toEqual([]);
});
