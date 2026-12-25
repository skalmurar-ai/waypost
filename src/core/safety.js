// House rules: no bars, clubs, alcohol or gambling; no booking references or ticket numbers.
const BAD_TAGS = {
  amenity: ['bar', 'pub', 'nightclub', 'casino', 'biergarten', 'gambling', 'stripclub', 'brothel', 'swingerclub', 'love_hotel', 'hookah_lounge'],
  leisure: ['adult_gaming_centre', 'bandstand_bar'],
  shop: ['alcohol', 'wine', 'beer', 'winery', 'bookmaker', 'lottery', 'brewing_supplies'],
  tourism: ['wine_cellar'],
  craft: ['brewery', 'winery', 'distillery'],
  industrial: ['brewery', 'winery', 'distillery'],
};
const YES = /^(yes|served|only|designated|limited)$/i;
const NOT_ALCOHOL_BARS = /\b(juice|smoothie|snack|salad|sushi|coffee|espresso|cereal|dessert|milk|tea|noodle|falafel|kebab|sandwich|oxygen|sand)[\s-]*bar\b|\bbar harbor\b/gi;
const BAD_NAME = /\b(bars?|pubs?|nightclubs?|night clubs?|strip clubs?|beer|beers|casinos?|brewery|breweries|brewpub|brewing|winery|wineries|wines?|vineyards?|distillery|distilleries|taproom|tavern|cocktails?|liquor|whisk(e)?y|vodka|gin|biergarten|beer garden|gambling|betting|sportsbook|slots|poker)\b/i;

export function blockedReason(place) {
  const t = place.tags || {};
  for (const [k, list] of Object.entries(BAD_TAGS)) if (list.includes(t[k])) return `it is listed as “${t[k].replace(/_/g, ' ')}”`;
  if (t.gambling) return 'it is listed as a gambling venue';
  for (const k of ['drink:alcohol', 'drink:beer', 'drink:wine', 'drink:cocktail', 'drink:liquor', 'drink:whisky', 'microbrewery', 'brewery', 'bar', 'alcohol'])
    if (t[k] && (YES.test(t[k]) || (k === 'brewery' && t[k] !== 'no'))) return 'it is listed as serving alcohol';
  const name = `${place.name || ''} ${t['name:en'] || ''}`.replace(NOT_ALCOHOL_BARS, ' ');
  const m = name.match(BAD_NAME);
  return m ? `its name includes “${m[0]}”` : null;
}

const LABELLED = /\b(pnr|ref(?:erence)?|locator|confirmation|booking|reservation|ticket|itinerary|e-?ticket)\b[\s_-]*(?:code|no|number|num|id|ref(?:erence)?)?\.?[\s:#=is-]{1,6}([A-Za-z0-9-]{5,})/gi;
export function findBookingRef(text) {
  const s = String(text || '');
  const ticket = s.match(/(?<!\d)\d{3}[- ]?\d{10}(?!\d)/);
  if (ticket) return ticket[0];
  for (const m of s.matchAll(LABELLED)) {
    const v = m[2].replace(/-/g, '');
    if (/\d/.test(v) ? !/^\d{4}-\d{2}-\d{2}$/.test(m[2]) : /^[A-Z]{5,8}$/.test(v)) return m[2];
  }
  for (const m of s.matchAll(/(?<![A-Za-z0-9])[A-Z0-9]{6}(?![A-Za-z0-9])/g)) {
    const v = m[0];
    const letters = v.replace(/\d/g, '').length;
    const flight = /^([A-Z]{2}|[A-Z]\d|\d[A-Z])\d{1,4}[A-Z]?$/.test(v);
    if (letters >= 2 && letters < 6 && !flight) return v;
  }
  return null;
}
export function safeUrl(u) {
  try {
    const x = new URL(/^[a-z]+:/i.test(u) ? u : `https://${u}`);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null;
  } catch { return null; }
}
