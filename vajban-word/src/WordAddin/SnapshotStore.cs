using System.Collections.Generic;

namespace Vajban.WordAddin
{
    /// <summary>
    /// The pulled texts the pane may still apply, keyed by id. At most
    /// <see cref="MaxCount"/> are kept: the oldest is evicted first, not
    /// whatever key the dictionary happens to enumerate first.
    /// </summary>
    internal sealed class SnapshotStore
    {
        const int MaxCount = 8;

        readonly Dictionary<string, Snapshot> _snapshots = new Dictionary<string, Snapshot>();
        readonly List<string> _order = new List<string>();
        readonly object _gate = new object();

        public void Remember(Snapshot snap)
        {
            lock (_gate)
            {
                if (!_snapshots.ContainsKey(snap.Id)) _order.Add(snap.Id);
                _snapshots[snap.Id] = snap;
                while (_order.Count > MaxCount)
                {
                    string oldest = _order[0];
                    _order.RemoveAt(0);
                    _snapshots.Remove(oldest);
                }
            }
        }

        public bool TryGet(string id, out Snapshot snap)
        {
            lock (_gate)
            {
                if (id == null) { snap = null; return false; }
                return _snapshots.TryGetValue(id, out snap);
            }
        }

        public void Forget(string id)
        {
            if (id == null) return;
            lock (_gate)
            {
                _snapshots.Remove(id);
                _order.Remove(id);
            }
        }

        public void Clear()
        {
            lock (_gate)
            {
                _snapshots.Clear();
                _order.Clear();
            }
        }
    }
}
