import { useState } from 'react';
import type { FormEvent } from 'react';
import { europe } from '@accords/maps';
import type { NationAssignment } from './game-service';
import { games } from './games';
import { navigate } from './router';

const DAY = 1440;
const lengths = [
  { minutes: 60, label: '1 hour' },
  { minutes: 360, label: '6 hours' },
  { minutes: 720, label: '12 hours' },
  { minutes: DAY, label: '1 day' },
  { minutes: 2 * DAY, label: '2 days' },
  { minutes: 3 * DAY, label: '3 days' },
];

function Length(props: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label>
      {props.label}
      <select value={props.value} onChange={(e) => props.onChange(Number(e.target.value))}>
        {lengths.map((l) => (
          <option key={l.minutes} value={l.minutes}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function NewGame() {
  const [name, setName] = useState('');
  const [assignment, setAssignment] = useState<NationAssignment>('random');
  const [orders, setOrders] = useState(DAY);
  const [retreats, setRetreats] = useState(720);
  const [adjustments, setAdjustments] = useState(720);
  const [computers, setComputers] = useState<string[]>([]);
  const [error, setError] = useState('');

  async function create(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const id = await games.createGame(name, {
        map_id: europe.id,
        nation_assignment: assignment,
        orders_minutes: orders,
        retreats_minutes: retreats,
        adjustments_minutes: adjustments,
        computer_nations: computers,
      });
      navigate(`/games/${id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="paper">
      <h1>Create a Game</h1>
      <form onSubmit={create}>
        <label>
          Game name
          <input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Map
          <select disabled value={europe.id}>
            <option value={europe.id}>{europe.name}</option>
          </select>
        </label>
        <Length label="Orders Phase length" value={orders} onChange={setOrders} />
        <Length label="Retreat Phase length" value={retreats} onChange={setRetreats} />
        <Length label="Adjustment Phase length" value={adjustments} onChange={setAdjustments} />
        <label>
          Nations
          <select
            value={assignment}
            onChange={(e) => setAssignment(e.target.value as NationAssignment)}
          >
            <option value="random">Dealt at random</option>
            <option value="pick">Players pick</option>
          </select>
        </label>
        <fieldset>
          <legend>Computer Seats</legend>
          {europe.nations.map((n) => (
            <label key={n.id}>
              <input
                type="checkbox"
                checked={computers.includes(n.id)}
                onChange={(e) =>
                  setComputers(
                    e.target.checked ? [...computers, n.id] : computers.filter((c) => c !== n.id),
                  )
                }
              />
              {n.name}
            </label>
          ))}
        </fieldset>
        <button type="submit">Create Game</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
