// Calling cards: the snapshot's notifications as parchment cards at the top centre. At most two
// show, newest on top. They never hide on their own. Later dismisses a card.

import { useState } from 'react';
import { send } from '../bridge';
import { ROOKERY_ID } from '../../shared/crew';
import { plainText } from '../../shared/roomText';
import type { Notification, PendingApproval, RoomOffer, Slot, Snapshot } from '../../shared/types';
import { Seal } from './glyphs';
import { formatAgo, useNow } from './hooks';
import { ParcelCard } from './ParcelCard';
import { QuestionPanel } from './QuestionPanel';

const MAX_VISIBLE = 2;

/** The request text of an approval card: its action, or "run <command>" for demo approvals. */
function approvalText(pending: PendingApproval | undefined, card: Notification): string {
  if (pending !== undefined) return plainText(pending.action ?? `run ${pending.command}`);
  return plainText(card.action ?? 'continue');
}

interface CallingCardsProps {
  snapshot: Snapshot;
  onVisit: (card: Notification) => void;
  /** Opens the Grimoire, on the spec when one is named. */
  onOpenSpec: (spec?: string) => void;
  /** Opens a night game: Play on the morning card. */
  onPlayNight: (gameId: string) => void;
}

export function CallingCards({ snapshot, onVisit, onOpenSpec, onPlayNight }: CallingCardsProps) {
  const now = useNow();
  const cards = snapshot.notifications.slice(-MAX_VISIBLE).reverse();
  // A chat in a folder with no room asks once. The oldest ask comes first.
  const offer = snapshot.roomOffers[0];
  const parcel = snapshot.night.parcelCard;
  if (cards.length === 0 && offer === undefined && parcel === null) return null;

  return (
    <div className="cards ui-layer" aria-live="polite">
      {parcel !== null ? <ParcelCard key={parcel.id} card={parcel} onPlay={onPlayNight} /> : null}
      {offer !== undefined ? <OfferCard key={offer.id} offer={offer} snapshot={snapshot} /> : null}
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
              {card.kind === 'question' && session?.question !== undefined ? (
                <QuestionPanel session={session} snapshot={snapshot} variant="card" onOpenSpec={onOpenSpec} />
              ) : null}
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
                    {card.review?.verdict === 'changes' ? (
                      <button
                        type="button"
                        className="button-candle"
                        onClick={() => send({ type: 'review:send-findings', sessionId: card.sessionId })}
                      >
                        Send to {card.review.builder}
                      </button>
                    ) : null}
                    {card.review?.verdict === 'approve' ? (
                      <button
                        type="button"
                        className="button-candle"
                        onClick={() => send({ type: 'review:approve-both', sessionId: card.sessionId })}
                      >
                        Approve both
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={card.review || card.kind === 'question' ? 'button-paper' : 'button-candle'}
                      onClick={() => onVisit(card)}
                    >
                      Visit the table
                    </button>
                    {card.kind === 'question' && card.ask !== 'chat' ? (
                      <button
                        type="button"
                        className="button-paper button-paper-deny"
                        onClick={() => send({ type: 'session:stop', sessionId: card.sessionId })}
                      >
                        Stop
                      </button>
                    ) : null}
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

/**
 * "A familiar is working in api/. Give it a room?" With a free slot, one press assigns the folder.
 * With all four taken, the card first asks which room to replace.
 */
function OfferCard({ offer, snapshot }: { offer: RoomOffer; snapshot: Snapshot }) {
  const [choosing, setChoosing] = useState(false);
  const rooms = [...snapshot.rooms].sort((a, b) => a.slot - b.slot);
  const full = rooms.length >= 4;
  const busy = (roomId: string): boolean =>
    snapshot.sessions.some((session) => session.roomId === roomId) ||
    snapshot.notes.some((note) => note.roomId === roomId && note.state !== 'signed-off');
  return (
    <article className="card card-offer">
      <span className="seal seal-offer" aria-hidden="true">
        <svg width="40" height="40" viewBox="0 0 40 40">
          <path
            d="M12 29V17a8 8 0 0 1 16 0v12l-3-2.4-2.5 2.4L20 26.6 17.5 29 15 26.6z"
            fill="none"
            stroke="#150f13"
            strokeOpacity="0.75"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <div className="card-body">
        <p className="card-kicker">a Kiro chat &middot; no room yet</p>
        <p className="card-text card-text-small">A familiar is working in {plainText(offer.label)} &mdash; give it a room?</p>
        {choosing ? (
          <>
            <p className="card-kicker card-kicker-spaced">All four rooms are taken. Replace which one?</p>
            <div className="card-actions card-actions-wrap">
              {rooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  className="button-paper"
                  disabled={busy(room.id)}
                  title={busy(room.id) ? `${room.name} still has agents or notes` : `Replace ${room.name}`}
                  onClick={() => send({ type: 'offer:accept', id: offer.id, slot: room.slot as Slot })}
                >
                  {room.name}/
                </button>
              ))}
              <button type="button" className="button-paper" onClick={() => setChoosing(false)}>
                Back
              </button>
            </div>
          </>
        ) : (
          <div className="card-actions">
            <button
              type="button"
              className="button-candle"
              onClick={() => (full ? setChoosing(true) : send({ type: 'offer:accept', id: offer.id }))}
            >
              Give it a room
            </button>
            <button type="button" className="button-paper" onClick={() => send({ type: 'offer:decline', id: offer.id })}>
              Not now
            </button>
          </div>
        )}
      </div>
    </article>
  );
}