import Holidays from 'date-holidays';
const cal = new Map();
export function holidayLookup(cc, date, lon = 0) {
  const k = cc.toUpperCase();
  if (!cal.has(k)) { try { cal.set(k, new Holidays(k, { types: ['public'], languages: ['en'] })); } catch { cal.set(k, null); } }
  const h = cal.get(k);
  if (!h) return null;
  try {
    const noonThere = new Date(Date.parse(date + 'T12:00:00Z') - (lon / 15) * 36e5);
    const r = h.isHoliday(noonThere);
    return r ? r.filter((x) => x.type === 'public')[0]?.name || null : null;
  } catch { return null; }
}
