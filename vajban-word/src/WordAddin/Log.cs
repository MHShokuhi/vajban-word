using System;
using System.IO;

namespace Vajban.WordAddin
{
    public static class Log
    {
        static readonly object Gate = new object();

        public static void Info(string message)
        {
            try
            {
                lock (Gate)
                {
                    string file = Paths.LogFile;
                    if (File.Exists(file) && new FileInfo(file).Length > 1024 * 1024)
                    {
                        string old = file + ".old";
                        if (File.Exists(old)) File.Delete(old);
                        File.Move(file, old);
                    }
                    File.AppendAllText(file,
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message + Environment.NewLine);
                }
            }
            catch
            {
                // logging must never take the add-in down
            }
        }
    }
}
