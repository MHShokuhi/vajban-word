using System;
using System.Collections.Generic;
using Microsoft.Office.Core;

namespace Vajban.WordAddin
{
    /// <summary>
    /// The task panes and their controls, one per Word window handle. Every
    /// read and write of the two dictionaries happens under this one lock;
    /// the hwnd-reuse heuristics (a closed window's handle can come back on a
    /// new window) live here too.
    /// </summary>
    internal sealed class PaneRegistry
    {
        readonly Dictionary<int, CustomTaskPane> _panes = new Dictionary<int, CustomTaskPane>();
        readonly Dictionary<int, TaskPaneControl> _controls = new Dictionary<int, TaskPaneControl>();
        readonly object _gate = new object();

        /// <summary>
        /// Shows the pane for hwnd, creating it with createPane when there is
        /// none (createPane returns null when no pane can be created).
        /// </summary>
        public void Show(int hwnd, Func<CustomTaskPane> createPane)
        {
            CustomTaskPane pane;
            lock (_gate) _panes.TryGetValue(hwnd, out pane);
            if (pane != null)
            {
                // hwnd may have been reused by a new window: poke the stored
                // pane once and drop it when it no longer answers
                try { pane.Visible = true; }
                catch
                {
                    Forget(hwnd);
                    pane = null;
                }
            }
            if (pane == null)
            {
                pane = createPane();
                if (pane == null) return;
                lock (_gate) _panes[hwnd] = pane;
            }
            TaskPaneControl control = ControlFor(hwnd);
            if (control == null)
            {
                // ContentControl can be unavailable right after CreateCTP:
                // retry the lookup on every show instead of caching the failure
                try { control = pane.ContentControl as TaskPaneControl; } catch { }
                if (control == null)
                {
                    // only take the last-created control if it belongs to this window.
                    TaskPaneControl last = TaskPaneControl.Current;
                    if (last != null && (last.WindowHwnd == 0 || last.WindowHwnd == hwnd)) control = last;
                }
                if (control != null)
                {
                    control.WindowHwnd = hwnd;
                    lock (_gate) _controls[hwnd] = control;
                }
                else Log.Info("pane control not found for hwnd " + hwnd + " (will retry)");
            }
            pane.Visible = true;
            control = ControlFor(hwnd);
            if (control != null) control.SendState();
        }

        public TaskPaneControl ControlFor(int hwnd)
        {
            lock (_gate)
            {
                TaskPaneControl c;
                _controls.TryGetValue(hwnd, out c);
                return c;
            }
        }

        public void Forget(int hwnd)
        {
            lock (_gate)
            {
                _controls.Remove(hwnd);
                _panes.Remove(hwnd);
            }
        }

        /// <summary>Drops the panes of windows that are no longer open.</summary>
        public void Prune(ICollection<int> openHwnds)
        {
            lock (_gate)
            {
                foreach (int h in new List<int>(_panes.Keys))
                {
                    if (!openHwnds.Contains(h)) { _panes.Remove(h); _controls.Remove(h); }
                }
            }
        }

        public List<CustomTaskPane> Panes()
        {
            lock (_gate) return new List<CustomTaskPane>(_panes.Values);
        }

        public List<TaskPaneControl> Controls()
        {
            lock (_gate) return new List<TaskPaneControl>(_controls.Values);
        }

        public void Clear()
        {
            lock (_gate)
            {
                _panes.Clear();
                _controls.Clear();
            }
        }
    }
}
