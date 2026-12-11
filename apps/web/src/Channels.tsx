import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChannelRow, MessageRow, SeatRow } from './game-service';
import { games, nationName } from './games';

const pollMs = 3000;
const maxLength = 2000;

// The Game's Channels: the public one and a private one with each other Nation. Arrives by polling
// for messages after the last one seen.
export function Channels({
  gameId,
  nations,
  seats,
  myNation,
  canSend,
  poll,
  phaseLabel,
}: {
  gameId: string;
  nations: { id: string; name: string }[];
  seats: SeatRow[];
  myNation: string;
  canSend: boolean;
  // Whether new messages can still arrive (the Game is in play).
  poll: boolean;
  phaseLabel: (phaseId: string) => string;
}) {
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  // 'public', or `to:<nation>` for the private Channel with that Nation (it may not exist yet).
  const [open, setOpen] = useState('public');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const lastSeq = useRef(0);
  const known = useRef(new Set<string>());
  const log = useRef<HTMLOListElement>(null);

  const refresh = useCallback(async () => {
    const fresh = await games.listMessages(gameId, lastSeq.current);
    // A message in a Channel not listed yet means someone just started it.
    const unknown = fresh.some((m) => !known.current.has(m.channel_id));
    if (unknown || lastSeq.current === 0) {
      const list = await games.listChannels(gameId);
      known.current = new Set(list.map((c) => c.id));
      setChannels(list);
    }
    if (fresh.length > 0) {
      lastSeq.current = fresh[fresh.length - 1]!.seq;
      setMessages((all) => [...all, ...fresh]);
    }
  }, [gameId]);

  useEffect(() => {
    lastSeq.current = 0;
    setMessages([]);
    refresh().catch((e: Error) => setError(e.message));
    if (!poll) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh().catch((e: Error) => setError(e.message));
    }, pollMs);
    return () => clearInterval(timer);
  }, [refresh, poll]);

  const others = nations.filter((n) => n.id !== myNation);
  const privateWith = (nation: string) =>
    channels.find(
      (c) => c.kind === 'private' && c.nations.includes(nation) && c.nations.includes(myNation),
    );
  const channel =
    open === 'public'
      ? channels.find((c) => c.kind === 'public')
      : privateWith(open.slice('to:'.length));
  const shown = channel ? messages.filter((m) => m.channel_id === channel.id) : [];
  const withNation = open === 'public' ? undefined : open.slice('to:'.length);
  const label = (nation: string) => {
    const seat = seats.find((s) => s.nation === nation);
    const empty = seat && seat.kind === 'player' && !seat.user_id;
    return nationName(nations, nation) + (empty ? ' (unoccupied)' : '');
  };

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [shown.length, open]);

  async function send() {
    const body = text.trim();
    if (!body) return;
    setError('');
    try {
      await games.sendMessage(
        gameId,
        body,
        channel ? { channel: channel.id } : { nation: withNation! },
      );
      setText('');
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section aria-label="Channels">
      <h2>Channels</h2>
      <ul className="channel-list" aria-label="Conversations">
        {[
          { key: 'public', name: 'Everyone' },
          ...others.map((n) => ({ key: `to:${n.id}`, name: label(n.id) })),
        ].map((c) => (
          <li key={c.key}>
            <button type="button" aria-pressed={open === c.key} onClick={() => setOpen(c.key)}>
              {c.name}
            </button>
          </li>
        ))}
      </ul>
      <h3>{withNation ? `Private with ${label(withNation)}` : 'Everyone'}</h3>
      <ol className="messages" aria-label="Messages" ref={log}>
        {shown.map((m) => (
          <li key={m.id} data-mine={m.sender === myNation}>
            <span className="message-head">
              <strong>{nationName(nations, m.sender)}</strong>
              <small> · {phaseLabel(m.phase_id)}</small>
            </span>
            <span className="message-body">{m.body}</span>
          </li>
        ))}
        {shown.length === 0 && <li className="quiet">No messages yet.</li>}
      </ol>
      {canSend ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label>
            Write a message
            <textarea
              value={text}
              maxLength={maxLength}
              rows={2}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
          </label>
          <button type="submit" disabled={!text.trim()}>
            Send
          </button>
        </form>
      ) : (
        <p>
          <small>The Game is over: Channels can be read but not written to.</small>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
