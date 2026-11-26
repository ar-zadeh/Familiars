// The Night Workshop's consent card: parchment, with the one bright candle button. The card is the only way to
// turn the Night Workshop on. It names the cap, the models and the sealed frame.

import { NIGHT_ROLES } from '../../shared/night/types';
import type { NightSnapshot } from '../../shared/night/types';
import { send } from '../bridge';

const ROLE_LABEL = { scout: 'Scout', builder: 'Builder', tester: 'Tester', reviewer: 'Reviewer' } as const;

export function ConsentCard({ night }: { night: NightSnapshot }) {
  const { settings } = night;
  return (
    <section className="night-consent" role="alertdialog" aria-label="Turn on the Night Workshop">
      <p className="night-consent-kicker">The Night Workshop</p>
      <p className="night-consent-text">
        The Night Workshop runs a Kiro crew once a night while Kiro is open. It uses up to {settings.creditCap} credits a
        night with these models:{' '}
        {NIGHT_ROLES.map((role, i) => (
          <span key={role}>
            {ROLE_LABEL[role]} <code>{settings.models[role]}</code>
            {i < NIGHT_ROLES.length - 1 ? ', ' : '. '}
          </span>
        ))}
        Games run in a sealed frame with no network.
      </p>
      {night.demo ? (
        <p className="night-consent-fine">This is the browser demo: the crew plays a scripted night and uses no credits.</p>
      ) : (
        <p className="night-consent-fine">
          The crew can read and write only its own workshop folder. It never sees your project, and a question or a
          permission it needs stops the run until you read about it here.
        </p>
      )}
      <div className="night-consent-actions">
        <button type="button" className="button-candle" autoFocus onClick={() => send({ type: 'night:consent', accept: true })}>
          Turn on
        </button>
        <button type="button" className="button-outline" onClick={() => send({ type: 'night:consent', accept: false })}>
          Not now
        </button>
      </div>
    </section>
  );
}