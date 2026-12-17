// Stands in for node:test so the same test files run in a browser.
export const tests = [];
export default (name, run) => tests.push({ name, run });
