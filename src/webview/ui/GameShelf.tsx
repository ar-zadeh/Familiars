// The "While you wait" shelf: a pill at the bottom left with one round icon button per game in the
// registry. Pressing one opens the game overlay.

import { GAMES } from '../games/registry';

export function GameShelf({ onOpen }: { onOpen: (gameId: string) => void }) {
  return (
    <nav className="shelf ui-layer" aria-label="While you wait">
      <span className="shelf-label">While you wait</span>
      {GAMES.map((game) => {
        const Icon = game.icon;
        return (
          <button
            key={game.id}
            type="button"
            className="shelf-button"
            title={`${game.tab} (E at its table)`}
            aria-label={game.tab}
            onClick={() => onOpen(game.id)}
          >
            <Icon />
          </button>
        );
      })}
    </nav>
  );
}
