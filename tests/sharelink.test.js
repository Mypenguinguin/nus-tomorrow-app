import test from 'node:test';
import assert from 'node:assert/strict';
import { ShareLinkError, parseShareLink } from '../js/core/sharelink.js';

const V1 = 'https://nusmods.com/timetable/sem-1/share?CS1101S=REC:11A,TUT:04A,LEC:1&CS1231S=TUT:25B,LEC:2&GEA1000=TUT:D10&MA1521=LEC:1&MA1522=LEC:2';
const fails = (text, code) => assert.throws(() => parseShareLink(text), (e) => e instanceof ShareLinkError && e.code === code && e.message.length > 10);

test('class number links', () => {
  const link = parseShareLink(V1);
  assert.equal(link.semester, 1);
  assert.equal(link.format, 1);
  assert.deepEqual(link.modules.map((m) => m.code), ['CS1101S', 'CS1231S', 'GEA1000', 'MA1521', 'MA1522']);
  assert.deepEqual(link.modules[0].picks, {
    Recitation: [{ kind: 'class', classNo: '11A' }], Tutorial: [{ kind: 'class', classNo: '04A' }], Lecture: [{ kind: 'class', classNo: '1' }],
  });
});

test('lesson position links', () => {
  const link = parseShareLink('https://nusmods.com/timetable/sem-2/share?CS4243=LEC:(5);LAB:(0,3)');
  assert.equal(link.semester, 2);
  assert.equal(link.format, 2);
  assert.deepEqual(link.modules[0].picks.Laboratory, [{ kind: 'index', index: 0 }, { kind: 'index', index: 3 }]);
});

test('full lesson detail links with teaching assistant modules', () => {
  const link = parseShareLink('https://nusmods.com/timetable/sem-1/share?CS1010S=LEC:(1|WED|1000|1200|LT26|1_2_3);TUT:(1|MON|0900|1000|COM1-0203|3_4,2|MON|1000|1100|COM1-0217|3_4)&CS2030S=LEC:1&ta=CS1010S&hidden=CS2030S');
  const [a, b] = link.modules;
  assert.equal(link.format, 3);
  assert.equal(a.isTa, true);
  assert.equal(a.picks.Tutorial.length, 2);
  assert.equal(a.picks.Tutorial[1].venue, 'COM1-0217');
  assert.equal(a.picks.Lecture[0].start, 600);
  assert.equal(b.hidden, true);
});

test('older teaching assistant format', () => {
  const link = parseShareLink('https://nusmods.com/timetable/sem-1/share?CS2100=LAB:1,TUT:1&ta=CS2100(TUT:2,TUT:3,LAB:1),CS2107(TUT:8)');
  const cs2100 = link.modules.find((m) => m.code === 'CS2100');
  assert.equal(cs2100.isTa, true);
  assert.deepEqual(cs2100.picks.Tutorial.map((p) => p.classNo), ['2', '3']);
  assert.ok(link.modules.some((m) => m.code === 'CS2107' && m.isTa));
});

test('special terms are not mistaken for Semester 1', () => {
  assert.equal(parseShareLink('https://nusmods.com/timetable/st-i/share?CS1010=LEC:1').semester, 3);
  assert.equal(parseShareLink('https://nusmods.com/timetable/st-ii/share?CS1010=LEC:1').semester, 4);
});

test('accepts links inside shared text, encoded links and links without https', () => {
  assert.equal(parseShareLink(`My timetable: ${V1} hope it helps`).modules.length, 5);
  assert.equal(parseShareLink('nusmods.com/timetable/sem-1/share?CS1101S=REC%3A11A%2CLEC%3A1').modules[0].picks.Recitation[0].classNo, '11A');
});

test('modules without lessons are kept', () => {
  assert.deepEqual(parseShareLink('https://nusmods.com/timetable/sem-1/share?CP2106=&CS1101S=LEC:1').modules[0], { code: 'CP2106', picks: {}, isTa: false, hidden: false });
});

test('helpful errors for links that cannot work', () => {
  fails('', 'empty');
  fails('hello', 'not-nusmods');
  fails('https://example.com/timetable/sem-1/share?CS1101S=LEC:1', 'not-nusmods');
  fails('https://evilnusmods.com.example.com/timetable/sem-1/share?CS1101S=LEC:1', 'not-nusmods');
  fails('https://shorten.nusmods.com?shortUrl=abc123', 'short-link');
  fails('https://nusmods.com/timetable/sem-1', 'not-share-link');
  fails('https://nusmods.com/courses/CS1101S', 'not-share-link');
  fails('https://nusmods.com/timetable/sem-1/share', 'no-modules');
});

test('markup in a link is never accepted as a module', () => {
  fails('https://nusmods.com/timetable/sem-1/share?%3Cimg%20src%3Dx%20onerror%3D%22alert(1)%22%3E=LEC:1', 'no-modules');
  const link = parseShareLink('https://nusmods.com/timetable/sem-1/share?%3Cb%3E=LEC:1&CS1101S=LEC:1,XXX:2');
  assert.deepEqual(link.modules.map((m) => m.code), ['CS1101S']);
  assert.equal(link.warnings.length, 2);
  assert.ok(link.warnings.every((w) => !w.includes('<')));
});
