interface Props {
  items: { id: string; name: string; current: boolean }[];
  tick: number;
  onJump: (id: string) => void;
}

export default function HistoryPanel({ items, tick, onJump }: Props) {
  void tick;
  return (
    <div className="history-list">
        {[...items].reverse().map((item) => (
          <button
            key={item.id}
            className={`history-item ${item.current ? 'current' : ''}`}
            onClick={() => onJump(item.id)}
          >
            {item.name}
          </button>
        ))}
    </div>
  );
}
