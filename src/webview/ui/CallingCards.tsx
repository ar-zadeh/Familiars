// Calling cards: the snapshot's notifications as parchment cards at the top centre. At most two
// show, newest on top. They never hide on their own. Later dismisses a card.

import { send } from '../bridge';
import { ROOKERY_ID } from '../../shared/crew';
import { plainText } from '../../shared/roomText';
import type { Notification, PendingApproval, Snapshot } from '../../shared/types';
import { Seal } from './glyphs';
import { formatAgo, useNow } from './hooks';

const MAX_VISIBLE = 2;

/** The request text of an approval card: its action, or "run <command>" for demo approvals. */
function approvalText(pending: PendingApproval | undefined, card: Notification): string {
  if (pending !== undefined) return plainText(pending.action ?? `run ${pending.command}`);
  return plainText(card.action ?? 'continue');
}

interface CallingCardsProps {
  snapshot: Snapshot;
  onVisit: (card: Notification) => void;
}

export function CallingCards({ snapshot, onVisit }: CallingCardsProps) {
  const now = useNow();
  const cards = snapshot.notifications.slice(-MAX_VISIBLE).reverse();
  if (cards.length === 0) return null;

  return (
    <div className="cards ui-layer" aria-live="polite">
      {cards.map((card) => {
        const room = snapshot.rooms.find((candidate) => candidate.id === card.roomId);
        const session = snapshot.sessions.find((candidate) => candidate.id === card.sessionId);
        return (
          <article key={card.id} className={`card card-${card.kind}`}>
            <Seal kind={card.kind} />
            <div className="card-body">
              <p className="card-kicker">
                {card.roomId === ROOKERY_ID ? 'the Rookery' : room ? room.name : 'a room'}/ &middot; {formatAgo(card.at, now)}
              </p>
              <p className="card-text">
                {card.kind === 'approval'
                  ? `${card.name} asks to ${approvalText(session?.pendingApproval, card)}`
                  : card.text}
              </p>
              <div className="card-actions">
                {card.kind === 'approval' ? (
                  <>
                    <button
                      type="button"
                      className="button-candle"
                      onClick={() => send({ type: 'approval:answer', sessionId: card.sessionId, allow: true })}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="button-paper button-paper-deny"
                      onClick={() => send({ type: 'approval:answer', sessionId: card.sessionId, allow: false })}
                    >
                      Deny
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="button-candle" onClick={() => onVisit(card)}>
                      Visit the table
                    </button>
                    <button
                      type="button"
                      className="button-paper"
                      onClick={() => send({ type: 'notification:dismiss', id: card.id })}
                    >
                      Later
                    </button>
                  </>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
