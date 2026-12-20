using System;
using System.IO;
using Vajban.WordAddin;

// InstalledVersion reads version.ini next to the executable: the test runs in
// the temp folder and writes its own fixture there.
static class InstalledVersionTest
{
    static int fails = 0;

    static void True(bool cond, string what)
    {
        if (!cond) { fails++; Console.WriteLine("FAIL: " + what); }
    }

    static void Eq(string expected, string actual, string what)
    {
        if (expected != actual) { fails++; Console.WriteLine("FAIL: " + what + " (expected \"" + expected + "\", got \"" + actual + "\")"); }
    }

    static void WriteVersion(string text)
    {
        File.WriteAllText(Paths.VersionFile, text);
    }

    static void Main()
    {
        string file = Paths.VersionFile;
        try
        {
            // --- no file ---
            if (File.Exists(file)) File.Delete(file);
            Eq("", InstalledVersion.Commit, "no file: empty commit");
            Eq("?", InstalledVersion.CommitShort, "no file: short commit is ?");

            // --- the build's version.ini shape ---
            WriteVersion("commit=abcdef1234567890\r\ndate=2026-01-01T00:00:00.0000000+03:30\r\nplugin=1.0.0\r\n");
            Eq("abcdef1234567890", InstalledVersion.Commit, "full commit");
            Eq("abcdef1", InstalledVersion.CommitShort, "short commit is 7 chars");

            // --- short and empty commits ---
            WriteVersion("commit=abc\r\n");
            Eq("abc", InstalledVersion.CommitShort, "a short commit is kept whole");
            WriteVersion("commit=\r\n");
            Eq("", InstalledVersion.Commit, "empty commit value");
            Eq("?", InstalledVersion.CommitShort, "empty commit short is ?");
            WriteVersion("commit=abcdefg\r\n");
            Eq("abcdefg", InstalledVersion.CommitShort, "exactly 7 chars is not cut");
            WriteVersion("commit=abcdefgh\r\n");
            Eq("abcdefg", InstalledVersion.CommitShort, "8 chars is cut to 7");

            // --- parsing: trimming, junk lines, duplicates (last wins) ---
            WriteVersion("no equals sign\r\n=x\r\n commit = spaced \r\ncommit=second\r\n");
            Eq("second", InstalledVersion.Commit, "parse: trimmed and last duplicate wins");
            WriteVersion(" commit = first \r\n");
            Eq("first", InstalledVersion.Commit, "parse: key and value are trimmed");
        }
        finally
        {
            if (File.Exists(file)) File.Delete(file);
        }

        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
