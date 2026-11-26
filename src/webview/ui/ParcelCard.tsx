// The morning card: "The night crew made you a game: <title>", with Play and Later. It is not a calling card of
// an agent (no bell, no freeze curtain): it comes from snapshot.night.parcelCard.

import { send } from '../bridge';

export function ParcelCard({ card, onPlay }: { card: { id: string; title: string }; onPlay: (id: string) => void }) {
  return (
    <article className="parcel-card" aria-label="A game from the night crew">
      <p className="parcel-card-kicker">From the Night Workshop</p>
      <p className="parcel-card-text">The night crew made you a game: {card.title}</p>
      <div className="parcel-card-actions">
        <button type="button" className="button-candle" onClick={() => onPlay(card.id)}>
          Play
        </button>
        <button type="button" className="button-outline" onClick={() => send({ type: 'night:card-later', id: card.id })}>
          Later
        </button>
      </div>
    </article>
  );
}