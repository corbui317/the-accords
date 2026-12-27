import { useState } from 'react';
import type { FormEvent } from 'react';
import { artCatalogue, catalogue } from '@accords/maps';
import type { MapArt } from '@accords/maps';
import type { MapData } from '@accords/engine';
import { Scenery, ink, provinceFill } from './BoardArt';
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

/** The chosen Map's drawing, with each home Supply Center Province in its Nation's colour. */
function MapPicture({ map, art }: { map: MapData; art: MapArt }) {
  const color = new Map(map.nations.map((n) => [n.id, n.color]));
  return (
    <svg
      viewBox={`0 0 ${art.width} ${art.height}`}
      style={{ width: '100%', maxHeight: '18rem' }}
      role="img"
      aria-label={`Map of ${map.name}`}
    >
      {map.provinces.map((p) => (
        <path
          key={p.id}
          d={art.shapes[p.id]}
          fill={provinceFill(p.kind, p.home && color.get(p.home))}
          stroke={ink}
          strokeWidth={1.3}
          strokeLinejoin="round"
        />
      ))}
      {art.scenery && <Scenery {...art.scenery} />}
    </svg>
  );
}

export function NewGame({
  maps = Object.values(catalogue),
  arts = artCatalogue,
}: {
  maps?: MapData[];
  arts?: Record<string, MapArt>;
}) {
  const [mapId, setMapId] = useState(maps[0]?.id ?? '');
  const map = maps.find((m) => m.id === mapId);
  const art = arts[mapId];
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
        map_id: mapId,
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
          <select
            disabled={maps.length < 2}
            value={mapId}
            onChange={(e) => {
              setMapId(e.target.value);
              setComputers([]);
            }}
          >
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {map && art && <MapPicture map={map} art={art} />}
        {map && (
          <p>
            {map.nations.length} {map.nations.length === 1 ? 'Nation' : 'Nations'}
          </p>
        )}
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
          {map?.nations.map((n) => (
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
