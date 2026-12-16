import { useEffect, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import type { Task, TodoItem } from './types';
import { todoHeight } from './types';

const count = (tasks: Task[]) => `${tasks.filter((t) => t.done).length}/${tasks.length}`;

/** Editable checklist on the canvas. Enter adds a task below; Backspace on an empty task removes it. */
export function TodoCard({ item, onChange, grip }: {
  item: TodoItem; onChange: (p: Partial<TodoItem>) => void; grip: (e: React.PointerEvent) => void;
}) {
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    if (focus) { inputs.current.get(focus)?.focus(); setFocus(null); }
  }, [focus, item.tasks]);

  const set = (tasks: Task[]) => onChange({ tasks, h: todoHeight(tasks.length) });
  const update = (id: string, p: Partial<Task>) => set(item.tasks.map((t) => (t.id === id ? { ...t, ...p } : t)));
  const insertAfter = (i: number) => {
    const t: Task = { id: nanoid(8), text: '', done: false };
    set([...item.tasks.slice(0, i + 1), t, ...item.tasks.slice(i + 1)]);
    setFocus(t.id);
  };
  const remove = (i: number) => {
    const prev = item.tasks[i - 1] ?? item.tasks[i + 1];
    set(item.tasks.filter((_, j) => j !== i));
    if (prev) setFocus(prev.id);
  };
  const stop = (e: React.PointerEvent) => e.stopPropagation();

  return (
    <>
      <div className="grip label row" onPointerDown={grip}>
        <input className="label" value={item.title} aria-label="Titre de la liste" size={Math.max(6, item.title.length)}
          onPointerDown={stop} onChange={(e) => onChange({ title: e.target.value })} />
        <span className="dim2">{count(item.tasks)}</span>
      </div>
      <ul className="tasks">
        {item.tasks.map((t, i) => (
          <li key={t.id} className={'task' + (t.done ? ' done' : '')}>
            <button className="check" role="checkbox" aria-checked={t.done} aria-label={t.done ? 'Marquer à faire' : 'Marquer fait'}
              onPointerDown={stop} onClick={() => update(t.id, { done: !t.done })} />
            <input className="body" value={t.text} placeholder="Tâche" aria-label={'Tâche ' + (i + 1)}
              ref={(el) => { if (el) inputs.current.set(t.id, el); else inputs.current.delete(t.id); }}
              onPointerDown={stop}
              onChange={(e) => update(t.id, { text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); insertAfter(i); }
                if (e.key === 'Backspace' && !t.text && item.tasks.length > 1) { e.preventDefault(); remove(i); }
              }} />
          </li>
        ))}
      </ul>
      <button className="label add-task" onPointerDown={stop} onClick={() => insertAfter(item.tasks.length - 1)}>+ Tâche</button>
    </>
  );
}

/** Read-only checklist for the client view. */
export function StaticTodo({ item }: { item: TodoItem }) {
  return (
    <>
      <div className="label grip row"><span>{item.title}</span><span className="dim2">{count(item.tasks)}</span></div>
      <ul className="tasks">
        {item.tasks.filter((t) => t.text.trim()).map((t) => (
          <li key={t.id} className={'task' + (t.done ? ' done' : '')}>
            <span className="check" aria-hidden="true" data-checked={t.done} />
            <span className="body">{t.text}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
