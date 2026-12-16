using System;
using System.IO;

namespace Vajban.WordAddin
{
    public static class Log
    {
        static readonly object Gate = new object();
        const long MaxBytes = 1024 * 1024;

        public static void Info(string message)
        {
            string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message + Environment.NewLine;
            lock (Gate)
            {
                // Every Word instance logs to the same file and may rotate it at
                // the same moment: a lost race is retried, never thrown.
                for (int attempt = 0; attempt < 3; attempt++)
                {
                    try
                    {
                        string file = Paths.LogFile;
                        Rotate(file);
                        File.AppendAllText(file, line);
                        return;
                    }
                    catch (IOException)
                    {
                        if (attempt == 2) return;
                        System.Threading.Thread.Sleep(20 * (attempt + 1));
                    }
                    catch
                    {
                        // logging must never take the add-in down
                        return;
                    }
                }
            }
        }

        static void Rotate(string file)
        {
            var info = new FileInfo(file);
            if (!info.Exists || info.Length <= MaxBytes) return;
            string old = file + ".old";
            try
            {
                if (File.Exists(old)) File.Delete(old);
                File.Move(file, old);
            }
            catch (IOException)
            {
                // another instance rotated it first (or has it open): keep writing
                // to the current file, the next log call will rotate again
            }
            catch (UnauthorizedAccessException)
            {
            }
        }
    }
}
