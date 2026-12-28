// Field-level diffs, so two devices editing different things never overwrite each other.
export const COLLECTIONS = ['stops', 'flights', 'stays', 'cars', 'places', 'legs', 'costs'];
// How many levels below the top are compared one by one: id > field, or for route options id > plan > stops|places > id > field.
const DEPTH = { ...Object.fromEntries(COLLECTIONS.map((c) => [c, 2])), options: 5, rates: 1, money: 2 };
const isMap = (x) => x && typeof x === 'object' && !Array.isArray(x);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const clone = (x) => JSON.parse(JSON.stringify(x));
/** Returns [{ path:[...], value|undefined, was|undefined }] turning a into b. undefined = delete. */
export function diffTrip(a, b) {
  const out = [];
  const walk = (path, was, value, depth) => {
    if (depth && isMap(was) && isMap(value)) { for (const k of new Set([...Object.keys(was), ...Object.keys(value)])) walk([...path, k], was[k], value[k], depth - 1); return; }
    if (!same(was, value)) out.push({ path, value, was });
  };
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'id') continue;
    const depth = DEPTH[k] || 0;
    walk([k], depth ? a[k] || {} : a[k], depth ? b[k] || {} : b[k], depth);
  }
  return out;
}
export function applyDiff(trip, changes) {
  const t = clone(trip);
  for (const { path, value } of changes) {
    let o = t;
    for (const p of path.slice(0, -1)) o = o[p] ||= {};
    if (value === undefined) delete o[path.at(-1)]; else o[path.at(-1)] = clone(value);
  }
  return t;
}
export const invert = (changes) => changes.map(({ path, value, was }) => ({ path, value: was, was: value }));
