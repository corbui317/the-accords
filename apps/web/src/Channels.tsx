import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChannelRow, MessageRow, SeatRow } from './game-service';
import { games, nationName } from './games';

const pollMs = 3000;
const maxLength = 2000;

// The Game's Channels: the public one, a private one with each other Nation and any group Channels.
// Arrives by polling for messages after the last one seen. A Channel that is open while this is
// visible counts as read.
export function Channels({
  gameId,
  nations,
  seats,
  myNation,
  canSend,
  poll,
  visible,
  onUnread,
  phaseLabel,
}: {
  gameId: string;
  nations: { id: string; name: string }[];
  seats: SeatRow[];
  myNation: string;
  canSend: boolean;
  // Whether new messages can still arrive (the Game is in play).
  poll: boolean;
  // Whether the Player can see this panel now (on a phone, only on its tab).
  visible: boolean;
  // The messages from others not read yet, in all Channels.
  onUnread: (total: number) => void;
  phaseLabel: (phaseId: string) => string;
}) {
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  // 'public', `to:<nation>` for the private Channel with that Nation (it may not exist yet), or
  // `ch:<id>` for a group Channel.
  const [open, setOpen] = useState('public');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [muted, setMuted] = useState<string[]>([]);
  const [grouping, setGrouping] = useState(false);
  const [members, setMembers] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');
  const lastSeq = useRef(0);
  const known = useRef(new Set<string>());
  const log = useRef<HTMLOListElement>(null);
  // Refreshes run one at a time (each reads from the last seq the one before it saw), and one that
  // was started for an earlier Game is dropped.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const generation = useRef(0);

  const refresh = useCallback(
    (reloadChannels = false): Promise<void> => {
      const gen = generation.current;
      const run = async () => {
        if (gen !== generation.current) return;
        await load(gen, reloadChannels);
      };
      const next = queue.current.then(run, run);
      queue.current = next.catch(() => undefined);
      return next;
    },
    [gameId],
  );

  async function load(gen: number, reloadChannels: boolean) {
    // Counted before the messages are read, so a message that arrives between the two is never
    // marked read without having been shown.
    const [counts, mutedIds] = await Promise.all([
      games.unreadCounts(gameId),
      games.mutedChannels(gameId),
    ]);
    const fresh = await games.listMessages(gameId, lastSeq.current);
    const list =
      reloadChannels ||
      lastSeq.current === 0 ||
      // A message in a Channel not listed yet means someone just started it.
      fresh.some((m) => !known.current.has(m.channel_id))
        ? await games.listChannels(gameId)
        : undefined;
    if (gen !== generation.current) return;
    setMuted(mutedIds);
    setUnread(Object.fromEntries(counts.map((c) => [c.channel_id, c.unread])));
    if (list) {
      known.current = new Set(list.map((c) => c.id));
      setChannels(list);
    }
    if (fresh.length > 0) {
      lastSeq.current = fresh[fresh.length - 1]!.seq;
      setMessages((all) => {
        const have = new Set(all.map((m) => m.id));
        return [...all, ...fresh.filter((m) => !have.has(m.id))];
      });
    }
  }

  // A new Game starts from nothing; a refresh still in flight for the old one is dropped.
  useEffect(() => {
    generation.current += 1;
    lastSeq.current = 0;
    known.current = new Set();
    setMessages([]);
    setChannels([]);
    refresh().catch((e: Error) => setError(e.message));
  }, [refresh]);

  useEffect(() => {
    if (!poll) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh().catch((e: Error) => setError(e.message));
    }, pollMs);
    return () => clearInterval(timer);
  }, [refresh, poll]);

  const total = Object.values(unread).reduce((a, b) => a + b, 0);
  useEffect(() => onUnread(total), [onUnread, total]);

  const others = nations.filter((n) => n.id !== myNation);
  const privateWith = (nation: string) =>
    channels.find(
      (c) => c.kind === 'private' && c.nations.includes(nation) && c.nations.includes(myNation),
    );
  const channel =
    open === 'public'
      ? channels.find((c) => c.kind === 'public')
      : open.startsWith('ch:')
        ? channels.find((c) => c.id === open.slice('ch:'.length))
        : privateWith(open.slice('to:'.length));
  const groups = channels.filter((c) => c.kind === 'group');
  const shown = channel ? messages.filter((m) => m.channel_id === channel.id) : [];
  const withNation = open.startsWith('to:') ? open.slice('to:'.length) : undefined;
  const label = (nation: string) => {
    const seat = seats.find((s) => s.nation === nation);
    const empty = seat && seat.kind === 'player' && !seat.user_id;
    return nationName(nations, nation) + (empty ? ' (unoccupied)' : '');
  };

  const groupLabel = (c: ChannelRow) =>
    c.name ??
    c.nations
      .filter((n) => n !== myNation)
      .map((n) => nationName(nations, n))
      .join(', ');

  // Reading the open Channel clears its count.
  const openUnread = channel ? (unread[channel.id] ?? 0) : 0;
  const shownUpto = shown.reduce((seq, m) => Math.max(seq, m.seq), 0);
  useEffect(() => {
    if (!visible || !channel || openUnread === 0 || shownUpto === 0) return;
    setUnread((u) => ({ ...u, [channel.id]: 0 }));
    games.markChannelRead(channel.id, shownUpto).catch((e: Error) => setError(e.message));
  }, [visible, channel, openUnread, shownUpto]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [shown.length, open]);

  async function send() {
    const body = text.trim();
    if (!body) return;
    const to = channel ? { channel: channel.id } : withNation ? { nation: withNation } : undefined;
    if (!to) return;
    setError('');
    try {
      await games.sendMessage(gameId, body, to);
      setText('');
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function mute(id: string, on: boolean) {
    setError('');
    const set = (to: boolean) =>
      setMuted((m) => (to ? [...m.filter((x) => x !== id), id] : m.filter((x) => x !== id)));
    set(on);
    try {
      await games.setChannelMuted(id, on);
    } catch (e) {
      set(!on);
      setError((e as Error).message);
    }
  }

  async function createGroup() {
    setError('');
    try {
      const id = await games.createGroupChannel(gameId, members, groupName.trim() || undefined);
      setGrouping(false);
      setMembers([]);
      setGroupName('');
      await refresh(true);
      setOpen(`ch:${id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section aria-label="Channels">
      <h2>Channels</h2>
      <ul className="channel-list" aria-label="Conversations">
        {[
          { key: 'public', name: 'Everyone', id: channels.find((x) => x.kind === 'public')?.id },
          ...groups.map((c) => ({ key: `ch:${c.id}`, name: groupLabel(c), id: c.id })),
          ...others.map((n) => ({
            key: `to:${n.id}`,
            name: label(n.id),
            id: privateWith(n.id)?.id,
          })),
        ].map((c) => {
          const id = c.id;
          const n = id ? (unread[id] ?? 0) : 0;
          return (
            <li key={c.key}>
              <button type="button" aria-pressed={open === c.key} onClick={() => setOpen(c.key)}>
                {c.name}
                {n > 0 && (
                  <span className="unread" aria-label={`${n} unread`}>
                    {n}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {canSend &&
        (grouping ? (
          <form
            aria-label="New group"
            onSubmit={(e) => {
              e.preventDefault();
              void createGroup();
            }}
          >
            <fieldset>
              <legend>Talk with at least two other Nations</legend>
              {others.map((n) => (
                <label key={n.id}>
                  <input
                    type="checkbox"
                    checked={members.includes(n.id)}
                    onChange={(e) =>
                      setMembers((m) =>
                        e.target.checked ? [...m, n.id] : m.filter((x) => x !== n.id),
                      )
                    }
                  />{' '}
                  {label(n.id)}
                </label>
              ))}
            </fieldset>
            <label>
              Group name (optional)
              <input
                value={groupName}
                maxLength={60}
                onChange={(e) => setGroupName(e.target.value)}
              />
            </label>
            <button type="submit" disabled={members.length < 2}>
              Create group
            </button>{' '}
            <button type="button" onClick={() => setGrouping(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setGrouping(true)}>
            New group
          </button>
        ))}
      <h3>
        {withNation
          ? `Private with ${label(withNation)}`
          : channel?.kind === 'group'
            ? `Group: ${groupLabel(channel)}`
            : 'Everyone'}
      </h3>
      {channel && (
        <label>
          <input
            type="checkbox"
            checked={muted.includes(channel.id)}
            onChange={(e) => void mute(channel.id, e.target.checked)}
          />{' '}
          Mute notifications for this Channel
        </label>
      )}
      {channel?.kind === 'group' && (
        <p>
          <small>With {channel.nations.map((n) => nationName(nations, n)).join(', ')}</small>
        </p>
      )}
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
