import { useState } from 'react';
import type { Comment } from './types';

const DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DURATIONS = [[30, '30 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h']] as const;
// Half-hours from 8 h to 20 h.
const SLOTS = Array.from({ length: 25 }, (_, i) => [8 + Math.floor(i / 2), (i % 2) * 30] as const);

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const pad = (n: number) => String(n).padStart(2, '0');

/** A small month calendar and the hours of the day, to plan a meeting from the board. */
export default function MeetingPicker({ onPlan, onCancel }: {
  onPlan: (start: Date, minutes: number, note: string) => Promise<void>;
  onCancel: () => void;
}) {
  const today = new Date();
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [day, setDay] = useState<Date | null>(null);
  const [slot, setSlot] = useState<readonly [number, number] | null>(null);
  const [minutes, setMinutes] = useState(60);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Monday-first grid of the month.
  const lead = (month.getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const canPrev = month > new Date(today.getFullYear(), today.getMonth(), 1);

  const at = (d: Date, s: readonly [number, number]) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), s[0], s[1]);
  const start = day && slot ? at(day, slot) : null;

  const submit = async () => {
    if (!start) return;
    setBusy(true); setErr('');
    try { await onPlan(start, minutes, note.trim()); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  return (
    <div className="meet-pick" role="dialog" aria-label="Planifier une rencontre">
      <div className="meet-cal">
        <div className="meet-month label">
          <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} disabled={!canPrev} aria-label="Mois précédent">←</button>
          <span>{month.toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' })}</span>
          <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Mois suivant">→</button>
        </div>
        <div className="meet-grid">
          {DAYS.map((d, i) => <span key={i} className="label dim2">{d}</span>)}
          {cells.map((d, i) => d ? (
            <button key={i} className={'meet-day' + (day && sameDay(d, day) ? ' on' : '') + (sameDay(d, today) ? ' today' : '')}
              disabled={d < startOfToday} onClick={() => { setDay(d); setErr(''); }}>{d.getDate()}</button>
          ) : <span key={i} />)}
        </div>
      </div>
      {day && (
        <div className="meet-slots" aria-label="Heure">
          {SLOTS.map((s) => {
            const past = at(day, s) <= today;
            const on = slot && slot[0] === s[0] && slot[1] === s[1];
            return <button key={s.join()} className={'meet-slot label' + (on ? ' on' : '')} disabled={past} onClick={() => setSlot(s)}>{s[0]} h {pad(s[1])}</button>;
          })}
        </div>
      )}
      <div className="meet-opts">
        <span className="label dim2">Durée</span>
        {DURATIONS.map(([m, l]) => <button key={m} className={'label meet-len' + (minutes === m ? ' on' : '')} onClick={() => setMinutes(m)}>{l}</button>)}
      </div>
      <input className="meet-note" placeholder="Objet (facultatif)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="meet-sum label">{start ? whenLabel(start.toISOString(), minutes) : day ? 'Choisir une heure' : 'Choisir un jour'}</p>
      <div className="meet-actions label">
        <span>
          <button onClick={onCancel}>Annuler</button>
          <button className="meet-go" disabled={!start || busy} onClick={submit}>{busy ? 'Envoi…' : 'Planifier →'}</button>
        </span>
      </div>
      {err && <p className="label login-err" role="alert">{err}</p>}
    </div>
  );
}

/** jeudi 8 janvier 2027, 14 h 00 – 15 h 00 */
export function whenLabel(iso: string, minutes: number) {
  const s = new Date(iso);
  const e = new Date(s.getTime() + minutes * 60_000);
  const t = (d: Date) => `${d.getHours()} h ${pad(d.getMinutes())}`;
  return s.toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ', ' + t(s) + ' – ' + t(e);
}

/** The next meeting still to come, if any. */
export function nextMeeting(msgs: Comment[]): Comment | null {
  const now = Date.now();
  return msgs.filter((m) => m.kind === 'meeting' && !m.meeting_cancelled && m.meeting_start
    && Date.parse(m.meeting_start) + (m.meeting_minutes ?? 60) * 60_000 > now)
    .sort((a, b) => Date.parse(a.meeting_start!) - Date.parse(b.meeting_start!))[0] ?? null;
}

/** A calendar file for the meeting, to add it to Apple Calendar, Google, Outlook… */
export function downloadIcs(m: Comment, title: string) {
  const s = new Date(m.meeting_start!);
  const e = new Date(s.getTime() + (m.meeting_minutes ?? 60) * 60_000);
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (t: string) => t.replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const summary = 'Stilla · ' + title + (m.body && m.body !== 'Rencontre' ? ' · ' + m.body : '');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Stilla//Mood board//FR', 'BEGIN:VEVENT',
    `UID:stilla-${m.id}@inspiration.biinome.app`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(s)}`, `DTEND:${f(e)}`,
    `SUMMARY:${esc(summary)}`, `DESCRIPTION:${esc('Planifiée par ' + m.author + '\n' + location.href)}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'rencontre-stilla.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
