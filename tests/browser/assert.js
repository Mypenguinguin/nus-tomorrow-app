// Stands in for the parts of node:assert/strict that the tests use.
const show = (value) => {
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
};
const fail = (message, fallback) => { throw new Error(message ? `${message}: ${fallback}` : fallback); };

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
}

export default {
  ok: (value, message) => value || fail(message, `expected something true, got ${show(value)}`),
  equal: (actual, expected, message) => Object.is(actual, expected) || fail(message, `expected ${show(expected)}, got ${show(actual)}`),
  deepEqual: (actual, expected, message) => same(actual, expected) || fail(message, `expected ${show(expected)}, got ${show(actual)}`),
  throws: (run, check) => {
    let error;
    try { run(); } catch (e) { error = e; }
    if (!error) fail('', 'expected an error, but none was thrown');
    if (check instanceof RegExp ? !check.test(error.message) : check && !check(error)) fail('', `the wrong error was thrown: ${error.message}`);
  },
};
