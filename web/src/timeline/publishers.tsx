import type { Publisher } from '../../../server/contract.ts';
import dcLogo from '../logos/dc.png';
import marvelLogo from '../logos/marvel.png';
import valiantLogo from '../logos/valiant.svg';

export const PUBLISHERS: [Publisher, string, string, number, number][] = [['marvel', 'Marvel', marvelLogo, 70, 28], ['dc', 'DC', dcLogo, 32, 32], ['valiant', 'Valiant', valiantLogo, 29, 32]];

export function PublisherSwitch({ publisher, onChange }: { publisher: Publisher; onChange: (p: Publisher) => void }) {
  return (
    <div className="pills publishers" role="group" aria-label="Publisher">
      {PUBLISHERS.map(([id, name, logo, width, height]) => (
        <button key={id} className={id} aria-pressed={id === publisher} aria-label={name} title={name} onClick={() => onChange(id)}><img src={logo} alt="" width={width} height={height} /></button>
      ))}
    </div>
  );
}
