// The Evening Focus Ledger: an open book of two parchment pages that shows the focus stats. It only
// reads the snapshot and sends no messages.

import { CloseIcon } from './glyphs';
import { ABYSSAL_TREASURES_PER_DAY, hydrateAbyssalState, rollAbyssalDay, type AbyssalState } from '../../shared/abyssal';
import { doneToday } from '../../shared/todo';
import type { Snapshot } from '../../shared/types';

/** A return to code under this many milliseconds counts as quick. */
const QUICK_RETURN_MS = 30_000;

/** "42s", "3m 5s" or "1h 20m". */
export function formatSpan(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

function Figure({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="ledger-figure">
      <p className="ledger-value">
        {value}
        {note ? <span className="ledger-note"> {note}</span> : null}
      </p>
      <p className="ledger-label">{label}</p>
    </div>
  );
}

/** A room with any completed work gets at least this much bar, so a small count is still visible next to a large one. */
const MIN_BAR_PERCENT = 6;

export function Ledger({ snapshot, onClose }: { snapshot: Snapshot; onClose: () => void }) {
  const { stats, rooms, specs } = snapshot;
  const returns = stats.returnToCodeMs;
  const average = returns.length > 0 ? returns.reduce((sum, ms) => sum + ms, 0) / returns.length / 1000 : undefined;
  const quick = returns.filter((ms) => ms < QUICK_RETURN_MS).length;

  // Busiest room first. The sort is stable, so rooms with the same count stay in slot order.
  const counts = rooms.map((room) => ({ room, count: stats.completedByRoom[room.id] ?? 0 })).sort((a, b) => b.count - a.count);
  const busiest = Math.max(1, ...counts.map((entry) => entry.count));

  const tasks = specs.flatMap((spec) => spec.tasks);
  const tasksDone = tasks.filter((task) => task.status === 'done').length;

  const abyssal = rollAbyssalDay(hydrateAbyssalState(snapshot.games.abyssal as Partial<AbyssalState> | undefined));
  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="book ledger" role="dialog" aria-modal="true" aria-label="Evening Focus Ledger">
        <header className="book-head">
          <div className="book-heading">
            <h2 className="book-title">Evening Focus Ledger</h2>
            <p className="ledger-sub">
              A calm look at protected attention and work completed across the house. No streaks, no pressure.
            </p>
          </div>
          <div className="book-tools">
            <button type="button" className="icon-close" aria-label="Close the Evening Focus Ledger" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </header>

        <div className="book-pages ledger-pages">
          <section className="page page-left" aria-label="Left page">
            <div className="ledger-figures">
              <Figure value={String(stats.completedToday)} label="tasks signed off today" />
              <Figure value={formatSpan(stats.protectedWaitSeconds)} label="wait time guarded in the lounge" />
              <Figure
                value={average === undefined ? '\u2014' : formatSpan(average)}
                note={average === undefined ? undefined : `(${quick} under 30 s)`}
                label="average return to code"
              />
              <Figure value={String(stats.handoffs)} label="table review handoffs" />
            </div>
          </section>
          <section className="page page-right" aria-label="Right page">
            <p className="page-kicker">Completed work by room</p>
            {counts.length === 0 ? (
              <p className="page-note">No rooms mapped yet.</p>
            ) : (
              <ul className="ledger-rooms">
                {counts.map(({ room, count }) => (
                  <li key={room.id} className="ledger-room">
                    <span className="ledger-room-name">{room.name}</span>
                    <span className="ledger-bar" aria-hidden="true">
                      <span className="ledger-bar-fill" style={{ width: `${count === 0 ? 0 : Math.max(MIN_BAR_PERCENT, (count / busiest) * 100)}%` }} />
                    </span>
                    <span className="ledger-room-count">{count}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <footer className="ledger-foot">
          Mugs delivered: {stats.mugs} &middot; Safe rollbacks (undos): {stats.undos} &middot; Spec tasks checked:{' '}
          {tasksDone}/{tasks.length} &middot; To-dos done today: {doneToday(snapshot.todos, Date.now())} &middot; Abyssal treasures today: {abyssal.foundToday.length}/{ABYSSAL_TREASURES_PER_DAY} ({abyssal.totalFound} in all)
        </footer>
      </div>
    </div>
  );
}
