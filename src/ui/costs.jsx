import { useState } from 'preact/hooks';
import { list, stayDates, uid } from '../core/route.js';
import { fmtRange, fmtShort, today } from '../core/dates.js';
import { alsoCur, CURRENCIES, convert, fmtMoney, inAlso, isAmount, KINDS, mainCur, owed, parseAmount, ratePair, spending, sumText } from '../core/money.js';
import { update } from '../store.js';
import { COPY } from '../core/moneycopy.js';
import { MoneyCopy } from './moneycopy.jsx';
import { Dialog, Field, Form, Icon, toast } from './bits.jsx';

const num = (text) => { try { return parseAmount(text); } catch { return null; } };
/** How much was paid, in full or in part, for any form. Read it back with moneyFrom. */
export function MoneyFields({ trip, item = {}, required }) {
  const txt = (n) => (isAmount(n) ? String(n) : '');
  const [pay, setPay] = useState(owed(item) ? (item.cost > 0 ? 'part' : 'none') : 'full');
  const [paid, setPaid] = useState(txt(item.cost)), [full, setFull] = useState(owed(item) ? txt(item.full) : '');
  const [cur, setCur] = useState(item.cur || mainCur(trip));
  const pick = (to) => {
    // Paying the rest: the full amount becomes the amount paid. Saying “not all of it” keeps the number already typed.
    if (to === 'full' && full) setPaid(full);
    if (pay === 'full' && to === 'none' && paid && !full) setFull(paid);
    if (pay === 'none' && to === 'part') setPaid('');
    setPay(to);
  };
  const box = (name, value, set) => <input name={name} inputmode="decimal" autocomplete="off" placeholder="0.00" required={required || pay !== 'full'} value={value} onInput={(e) => set(e.currentTarget.value)} />;
  const f = num(full), p = num(paid), left = f !== null && p !== null ? f - p : null;
  return <>
    <Field label="Payment" class="span"><select name="pay" value={pay} onChange={(e) => pick(e.currentTarget.value)}>{[['full', 'Paid in full'], ['part', 'Paid partially'], ['none', 'Not paid yet']].map(([k, l]) => <option key={k} value={k} selected={k === pay}>{l}</option>)}</select></Field>
    {pay === 'full' ? <Field key="p" label="Amount paid">{box('cost', paid, setPaid)}</Field> : <Field key="f" label="Full amount">{box('full', full, setFull)}</Field>}
    <Field label="Currency"><select name="cur" value={cur} onChange={(e) => setCur(e.currentTarget.value)}>{CURRENCIES.map((c) => <option key={c} value={c} selected={c === cur}>{c}</option>)}</select></Field>
    {pay === 'part' && <><Field key="s" label="Paid so far">{box('cost', paid, setPaid)}</Field>
      <div class="field"><span class="lbl">Amount left</span><output class="left">{left === null ? 'Worked out for you' : left < 0 ? 'More than the full amount' : fmtMoney(left, cur)}</output></div></>}
  </>;
}
export function moneyFrom(v) {
  const cost = v.pay === 'none' ? 0 : parseAmount(v.cost), full = v.pay === 'full' ? null : parseAmount(v.full);
  if (v.pay !== 'full' && full === null) throw new Error('Type the full amount.');
  if (v.pay === 'part' && cost === null) throw new Error('Type how much you have paid so far.');
  if (full !== null && cost > full) throw new Error('Paid so far is more than the full amount. Check the two numbers.');
  return cost === null ? { cost: undefined, full: undefined, cur: undefined } : { cost, full: full !== null && full > cost ? full : undefined, cur: v.cur };
}

export function CostsView({ trip, tripId, a }) {
  const [ed, setEd] = useState(null);
  const s = spending(trip), also = alsoCur(trip), pair = also && ratePair(also, s.cur), needRate = also && !(trip.rates?.[pair.key] > 0);
  const Also = ({ sum }) => { const t = inAlso(trip, sum); return t && <small class="also">{t}</small>; };
  const by = (g) => s.rows.filter((r) => r.group === g);
  const close = () => setEd(null);
  const Row = (r, sub) => <li key={r.id}><button class="costrow" onClick={() => setEd(r)} aria-label={`${r.cost === null ? 'Add price for' : 'Edit price of'} ${r.name}`}>
    <span class="r-main"><b>{r.name}</b>{sub && <span class="sub">{sub}</span>}</span>
    {r.cost === null ? <span class="addprice">Add price</span> : <span class="amt">{fmtMoney(r.cost, r.cur)}{r.cost > 0 && [s.cur, also].filter((c) => c && c !== r.cur).map((c) => [c, convert(trip, r.cost, r.cur, c)]).filter(([, n]) => n !== null).map(([c, n]) => <small key={c}>{fmtMoney(n, c)}</small>)}{r.left > 0 && <small class="owe">{fmtMoney(r.left, r.cur)} left of {fmtMoney(r.item.full, r.cur)}</small>}</span>}
  </button></li>;
  const staySub = (h) => { const d = stayDates(h, a.route); return [trip.stops[h.stopId]?.name, d && fmtRange(d.in, d.out)].filter(Boolean).join(', '); };
  const extras = by('costs').sort((x, y) => (y.item.date || '').localeCompare(x.item.date || '') || (y.item.added || 0) - (x.item.added || 0));
  const hotels = by('stays').sort((x, y) => (stayDates(x.item, a.route)?.in || '9').localeCompare(stayDates(y.item, a.route)?.in || '9'));
  const missing = hotels.filter((r) => r.cost === null).length;
  const complete = !Object.keys(s.full.apart).length;
  const setRate = (key) => (e) => {
    const text = e.currentTarget.value.trim(), n = Number(text.replace(',', '.'));
    if (text && !(n > 0 && n < 1e6)) { toast('Type the rate as a number, like 4.30.'); return; }
    update(tripId, (t) => { t.rates ||= {}; if (text) t.rates[key] = n; else delete t.rates[key]; });
  };
  const rateField = (c) => { const { base, quote, key } = ratePair(c, s.cur); return <Field key={key} label={`1 ${base} in ${quote}`} hint={c === also && needRate ? `Type your bank's rate once to see ${also} too` : 'Use the rate from your bank or card'}><input key={trip.rates?.[key] || 'none'} inputmode="decimal" autocomplete="off" placeholder="0.00" defaultValue={trip.rates?.[key] ?? ''} onChange={setRate(key)} /></Field>; };
  return (
    <div class="page">
      <header class="page-head"><h2>Costs</h2><button class="btn primary" onClick={() => setEd({ group: 'costs', id: null, item: {} })}><Icon n="plus" />Add spending</button></header>
      <section class="card total">
        <p class="lbl">You have spent</p>
        <p class="big">{sumText(s, s.cur)}</p>
        {inAlso(trip, s) && <p class="bigalso">{inAlso(trip, s)}</p>}
        {needRate && <div class="needrate">{rateField(also)}</div>}
        {!complete && <p class="msg warn">Add the exchange rate below to get one total.</p>}
        {s.owing && <dl class="split owing"><div><dt>Still to pay</dt><dd class="owe">{sumText(s.left, s.cur)}<Also sum={s.left} /></dd></div><div><dt>Full cost when all is paid</dt><dd>{sumText(s.full, s.cur)}<Also sum={s.full} /></dd></div></dl>}
        {s.groups.length > 0 && <dl class="split" aria-label="Paid so far, by type">{s.groups.map((g) => <div key={g.k}><dt>{g.label}</dt><dd>{sumText(g, s.cur)}<Also sum={g} /></dd></div>)}</dl>}
      </section>
      <MoneyCopy trip={trip} tripId={tripId} route={a.route} />
      <section><h3>Hotels</h3>
        {hotels.length ? <ul class="card costlist">{hotels.map((r) => Row(r, staySub(r.item)))}</ul> : <p class="hint">Hotels you have booked appear here. Add them in “Stays and car”.</p>}
        {missing > 0 && <p class="hint">{missing} {missing === 1 ? 'hotel has' : 'hotels have'} no price yet, so the total is not complete.</p>}
      </section>
      {(by('flights').length > 0 || by('cars').length > 0) && <section><h3>Flights and car</h3>
        <ul class="card costlist">{by('flights').sort((x, y) => (x.item.depDate || '').localeCompare(y.item.depDate || '')).map((r) => Row(r, [[r.item.from, r.item.to].filter(Boolean).join(' to '), fmtShort(r.item.depDate)].filter(Boolean).join(', ')))}{by('cars').map((r) => Row(r, r.item.model || 'Car'))}</ul>
        {by('flights').length > 1 && <p class="hint">If you paid one price for several flights, put it on one of them.</p>}
      </section>}
      <section><h3>Other spending</h3>
        {extras.length ? <ul class="card costlist">{extras.map((r) => Row(r, [KINDS[r.item.kind] || KINDS.other, r.item.date && fmtShort(r.item.date), r.id.startsWith(COPY) && 'from Money Tracker'].filter(Boolean).join(', ')))}</ul> : <p class="hint">Food, tickets, fuel and anything else. Tap “Add spending”.</p>}
      </section>
      <section><h3>Currency</h3>
        <div class="grid2">
          <Field label="Show the total in"><select onChange={(e) => { const c = e.currentTarget.value; update(tripId, (t) => { const old = mainCur(t); for (const k of ['stays', 'flights', 'cars', 'costs']) for (const x of list(t[k])) if ((isAmount(x.cost) || isAmount(x.full)) && !x.cur) t[k][x.id].cur = old; t.cur = c; }); }}>{CURRENCIES.map((c) => <option key={c} value={c} selected={c === s.cur}>{c}</option>)}</select></Field>
          <Field label="Also show in"><select onChange={(e) => { const c = e.currentTarget.value; update(tripId, (t) => { t.also = c; }); }}>{['', ...CURRENCIES.filter((c) => c !== s.cur)].map((c) => <option key={c} value={c} selected={c === (also || '')}>{c || 'Nothing else'}</option>)}</select></Field>
          {[...new Set([...s.others, also].filter(Boolean))].filter((c) => !(needRate && c === also)).map(rateField)}
        </div>
      </section>
      {ed && <CostForm trip={trip} tripId={tripId} row={ed} route={a.route} onClose={close} />}
    </div>
  );
}
function CostForm({ trip, tripId, row, route, onClose }) {
  const { item, group, id } = row, own = group === 'costs';
  const now = today(), date = item.date ?? (id ? '' : now >= route.start && now <= route.end ? now : '');
  return <Dialog title={own ? (id ? 'Edit spending' : 'Add spending') : row.name} onClose={onClose}>
    <Form onCancel={onClose} skip={['cost', 'full', 'pay', 'cur', 'kind']} danger={own && id && <button type="button" class="btn danger" onClick={() => { const u = update(tripId, (t) => { delete t.costs[id]; }); onClose(); toast(`${row.name} removed`, u); }}>Remove</button>}
      onSave={(v) => {
        const money = moneyFrom(v);
        if (own && money.cost === undefined) throw new Error('Type the amount.');
        update(tripId, (t) => {
          if (!own) { if (t[group]?.[id]) Object.assign(t[group][id], money); return; }
          t.costs ||= {}; const k = id || uid();
          t.costs[k] = { added: Date.now(), ...t.costs[k], ...money, name: v.name, kind: v.kind, date: v.date || undefined };
        });
        onClose();
      }}>
      {own && <Field label="What was it for?"><input name="name" required maxlength="80" autocomplete="off" defaultValue={item.name} placeholder="Lunch, ski passes, fuel" /></Field>}
      <div class="grid2">
        <MoneyFields trip={trip} item={item} required={own} />
        {own && <><Field label="Type"><select name="kind">{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k} selected={k === (item.kind || 'food')}>{l}</option>)}</select></Field>
          <Field label="Date"><input name="date" type="date" defaultValue={date} /></Field></>}
      </div>
      {!own && <p class="hint">To remove the price, choose “Paid in full” and clear the amount.</p>}
    </Form>
  </Dialog>;
}
