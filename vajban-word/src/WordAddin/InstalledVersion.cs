using System;
using System.Collections.Generic;
using System.IO;

namespace Vajban.WordAddin
{
    /// <summary>The upstream commit recorded in version.ini by build.ps1.</summary>
    public static class InstalledVersion
    {
        public static string Commit
        {
            get
            {
                Dictionary<string, string> v = ReadVersionFile();
                string commit;
                return v.TryGetValue("commit", out commit) ? commit : "";
            }
        }

        public static string CommitShort
        {
            get
            {
                string c = Commit;
                return c.Length > 7 ? c.Substring(0, 7) : (c.Length == 0 ? "?" : c);
            }
        }

        static Dictionary<string, string> ReadVersionFile()
        {
            var d = new Dictionary<string, string>();
            try
            {
                if (!File.Exists(Paths.VersionFile)) return d;
                foreach (string line in File.ReadAllLines(Paths.VersionFile))
                {
                    int eq = line.IndexOf('=');
                    if (eq > 0) d[line.Substring(0, eq).Trim()] = line.Substring(eq + 1).Trim();
                }
            }
            catch { }
            return d;
        }
    }
}
