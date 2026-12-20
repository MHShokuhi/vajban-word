using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;

namespace Vajban.WordAddin
{
    public class Settings
    {
        public bool Enabled = true;
        public bool TrackedChanges = false;
        public int PaneWidth = 440;

        public static Settings Load()
        {
            var s = new Settings();
            try
            {
                if (!File.Exists(Paths.SettingsFile)) return s;
                foreach (string raw in File.ReadAllLines(Paths.SettingsFile))
                {
                    string line = raw.Trim();
                    if (line.Length == 0 || line.StartsWith("#") || line.StartsWith(";")) continue;
                    int eq = line.IndexOf('=');
                    if (eq <= 0) continue;
                    string key = line.Substring(0, eq).Trim();
                    string value = line.Substring(eq + 1).Trim();
                    switch (key)
                    {
                        case "enabled": s.Enabled = value != "0" && value.ToLowerInvariant() != "false"; break;
                        case "trackedChanges": s.TrackedChanges = value == "1" || value.ToLowerInvariant() == "true"; break;
                        case "paneWidth":
                            int w;
                            if (int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out w) && w >= 240) s.PaneWidth = w;
                            break;
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Info("settings load failed: " + ex.Message);
            }
            return s;
        }

        public void Save()
        {
            string tmp = null;
            try
            {
                var lines = new List<string>();
                lines.Add("enabled=" + (Enabled ? "1" : "0"));
                lines.Add("trackedChanges=" + (TrackedChanges ? "1" : "0"));
                lines.Add("paneWidth=" + PaneWidth.ToString(CultureInfo.InvariantCulture));
                // write-then-replace: a crash mid-write must not corrupt the file.
                // Every Word instance saves here, so the temp name carries this
                // process id and a lost race on the replace is retried.
                string file = Paths.SettingsFile;
                tmp = file + "." + Process.GetCurrentProcess().Id + ".tmp";
                File.WriteAllLines(tmp, lines.ToArray());
                for (int attempt = 0; ; attempt++)
                {
                    try
                    {
                        if (File.Exists(file)) File.Replace(tmp, file, null);
                        else File.Move(tmp, file);
                        return;
                    }
                    catch (IOException ex)
                    {
                        // runs on Word's UI thread: keep the wait short
                        if (attempt >= 4)
                        {
                            Log.Info("settings save: replace still failing after retries: " + ex.Message);
                            throw;
                        }
                        System.Threading.Thread.Sleep(20);
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Info("settings save failed: " + ex.Message);
            }
            finally
            {
                // a failed save must not leave .tmp files behind (the name carries the pid)
                try { if (tmp != null && File.Exists(tmp)) File.Delete(tmp); } catch { }
            }
        }
    }
}
