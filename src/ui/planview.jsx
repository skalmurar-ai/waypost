import { useEffect, useRef } from 'preact/hooks';
import Sortable from 'sortablejs';
import { list, placeDate } from '../core/route.js';
import { fmtDur, fmtLong, isRamadan, today, toTime } from '../core/dates.js';
import { holidayName } from '../core/hours.js';
import { gmapsRoute, hasLoc } from '../core/geo.js';
import { DaySelect, doMove, HalalBadge, RemoveIdea } from './places.jsx';
import { ExtLink, Icon, stopColor } from './bits.jsx';

function DropList({ date, tripId, children, class: c }) {
  const ref = useRef();
  useEffect(() => {
    const s = Sortable.create(ref.current, {
      group: 'plan', handle: '.grip', animation: 150, draggable: 'li', fallbackTolerance: 4, delayOnTouchOnly: true, delay: 80,
      onEnd(e) {
        if (e.from === e.to && e.oldDraggableIndex === e.newDraggableIndex) return;
        // Put the element back; the app redraws it in its new place from the data.
        e.item.remove();
        e.from.insertBefore(e.item, e.from.querySelectorAll(':scope > li')[e.oldDraggableIndex] || null);
        doMove(tripId, e.item.dataset.id, e.to.dataset.date || null, e.newDraggableIndex);
      },
    });
    return () => s.destroy();
  }, []);
  return <ol ref={ref} class={`drop ${c || ''}`} data-date={date || ''}>{children}</ol>;
}
const Leg = ({ leg, to }) => {
  if (!leg || (!leg.none && leg.min < 1)) return null;
  return <div class="leg"><Icon n="car" size={16} />{leg.none ? `No road route${to ? ` to ${to}` : ''}` : `${leg.est ? 'About ' : ''}${fmtDur(Math.max(1, leg.min))}, ${leg.km < 10 ? leg.km.toFixed(1) : Math.round(leg.km)} km${to ? ` to ${to}` : ''}${leg.est ? ' (estimate)' : ''}`}</div>;
};
export function PlanView({ trip, tripId, a, openPlace, addPlace }) {
  const { route, days } = a;
  // During the trip, open on today.
  useEffect(() => { if (today() > route.start) document.getElementById(`day-${today()}`)?.scrollIntoView(); }, []);
  const places = list(trip.places);
  const ideas = places.filter((p) => p.day == null);
  const lost = places.filter((p) => p.day != null && !placeDate(p, route));
  const byPlace = {};
  for (const i of a.issues) if (i.placeId && i.level !== 'info') (byPlace[i.placeId] ||= []).push(i);
  const row = (p, extra = {}) => (
    <li key={p.id} data-id={p.id} style={{ '--c': stopColor(trip, p.stopId) }}>
      <Leg leg={extra.leg} />
      <div class={`stoprow ${byPlace[p.id] ? 'has-' + byPlace[p.id][0].level : ''}`}>
        <span class="grip" aria-hidden="true"><Icon n="grip" /></span>
        <button class="rowbtn" onClick={() => openPlace(p.id)}>
          {extra.start != null && <time>{toTime(extra.start)}</time>}
          <span class="tag"><Icon n={p.type} size={18} /></span>
          <span class="r-main"><b>{p.name}</b>
            {extra.end != null && <span class="sub">until {toTime(extra.end)}{extra.open?.state === 'unknown' ? ', opening hours not confirmed' : ''}</span>}
            {extra.city && <span class="sub">{trip.stops[p.stopId]?.name}</span>}
            <HalalBadge place={p} plain />
            {(byPlace[p.id] || []).map((i) => <span key={i.id} class={`${i.level}-t`}>{i.text}</span>)}
          </span>
        </button>
        <span class="mover"><DaySelect trip={trip} route={route} place={p} onPick={(d) => doMove(tripId, p.id, d)} /><Icon n="plan" /></span>
        {p.day == null && <RemoveIdea tripId={tripId} place={p} />}
      </div>
    </li>
  );
  return (
    <div class="planview">
      <aside class="trays">
        {lost.length > 0 && <section class="tray lost"><h2>Needs a new day</h2><p class="hint">Your route changed, so these no longer fit. Pick a new day, or put the city back.</p><ul class="drop">{lost.map((p) => row(p, { city: true }))}</ul></section>}
        <section class="tray ideas"><header><h2>Ideas</h2><button class="btn small" onClick={() => addPlace({})}><Icon n="plus" size={18} />Find places</button></header>
          <DropList tripId={tripId} class={ideas.length ? '' : 'is-empty'}>{ideas.map((p) => row(p, { city: true }))}</DropList>
          {!ideas.length && <p class="hint">Places you save without a day wait here. Drag them onto a day.</p>}
        </section>
      </aside>
      <div class="days">{days.map((d) => {
        const hol = holidayName(d.sleep?.cc || d.to?.cc, d.date, d.to?.lon);
        const pts = [d.from && d.travel ? d.from : d.bed, ...d.rows.map((r) => r.place), d.travel ? d.to : d.bed].filter(hasLoc);
        const full = d.issues.find((i) => i.kind === 'full');
        return (
          <section class="day" key={d.date} id={`day-${d.date}`} style={{ '--c': d.to ? stopColor(trip, d.to.id) : 'var(--line)' }}>
            <header>
              <span class="dayno"><small>Day</small>{d.n}</span>
              <div><h2>{fmtLong(d.date)}</h2><p class="sub">{d.travel ? `${d.from.name} to ${d.to.name}` : d.to?.name}</p></div>
              {hol && <span class="note">Public holiday: {hol}</span>}
              {isRamadan(d.date) && <span class="note">Ramadan: many places change their hours</span>}
            </header>
            {d.arr && <p class="fly"><Icon n="plane" size={18} />{d.arr.no} lands {d.arr.arrTime}</p>}
            {list(trip.cars).filter((c) => c.pickupDate === d.date).map((c) => <p key={c.id} class="fly"><Icon n="car" size={18} />Pick up the car{c.pickupTime ? ` ${c.pickupTime}` : ', time to agree'}{c.pickupPlace && `, ${c.pickupPlace}`}</p>)}
            <DropList date={d.date} tripId={tripId} class={d.rows.length ? '' : 'is-empty'}>{d.rows.map((r) => row(r.place, r))}</DropList>
            {!d.rows.length && <p class="hint blank">Nothing planned.</p>}
            {d.back && <Leg leg={d.back} to={d.bed?.name} />}
            {list(trip.cars).filter((c) => c.dropDate === d.date).map((c) => <p key={c.id} class="fly"><Icon n="car" size={18} />Return the car{c.dropTime ? ` ${c.dropTime}` : ', time to agree'}{c.dropPlace && `, ${c.dropPlace}`}</p>)}
            {d.dep && <p class="fly"><Icon n="plane" size={18} />{d.dep.no} leaves {d.dep.depTime}</p>}
            {full && <p class="msg warn">{full.text}</p>}
            <footer>
              <button class="btn small" onClick={() => addPlace({ date: d.date, stopId: (d.sleep || d.to)?.id })}><Icon n="plus" size={18} />Add place</button>
              {d.rows.some((r) => hasLoc(r.place)) && <ExtLink class="btn small" href={gmapsRoute(pts)}><Icon n="go" size={18} />Day in Google Maps</ExtLink>}
            </footer>
          </section>);
      })}</div>
    </div>
  );
}
