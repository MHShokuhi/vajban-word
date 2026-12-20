using System;
using System.Globalization;
using System.IO;
using Vajban.WordAddin;

// Load/Save go through Paths.SettingsFile, the real per-user file: the test
// backs it up and restores it, so a developer's settings survive a run.
static class SettingsTest
{
    static int fails = 0;

    static void True(bool cond, string what)
    {
        if (!cond) { fails++; Console.WriteLine("FAIL: " + what); }
    }

    static void Eq(int expected, int actual, string what)
    {
        if (expected != actual) { fails++; Console.WriteLine("FAIL: " + what + " (expected " + expected + ", got " + actual + ")"); }
    }

    static void WriteSettings(string text)
    {
        File.WriteAllText(Paths.SettingsFile, text);
    }

    static void Main()
    {
        string file = Paths.SettingsFile;
        string backup = File.Exists(file) ? File.ReadAllText(file) : null;
        var original = CultureInfo.CurrentCulture;
        try
        {
            // --- the defaults of a fresh Settings object ---
            var fresh = new Settings();
            True(fresh.Enabled, "default: enabled");
            True(!fresh.TrackedChanges, "default: tracked changes off");
            Eq(440, fresh.PaneWidth, "default: pane width");

            // --- no file: Load returns the defaults ---
            if (File.Exists(file)) File.Delete(file);
            var none = Settings.Load();
            True(none.Enabled && !none.TrackedChanges, "no file: defaults");
            Eq(440, none.PaneWidth, "no file: default width");

            // --- round trip through Save and Load ---
            var saved = new Settings();
            saved.Enabled = false;
            saved.TrackedChanges = true;
            saved.PaneWidth = 600;
            saved.Save();
            var loaded = Settings.Load();
            True(!loaded.Enabled, "round trip: enabled");
            True(loaded.TrackedChanges, "round trip: tracked changes");
            Eq(600, loaded.PaneWidth, "round trip: pane width");
            string text = File.ReadAllText(file);
            True(text.IndexOf("enabled=0") >= 0, "round trip: enabled written as 0");
            True(text.IndexOf("trackedChanges=1") >= 0, "round trip: tracked written as 1");
            True(text.IndexOf("paneWidth=600") >= 0, "round trip: width written");

            // --- parsing: comments, junk and unknown keys are skipped ---
            WriteSettings("# comment\r\n; comment\r\n\r\ngarbage\r\n=x\r\nenabled=false\r\ntrackedChanges=true\r\npaneWidth=512\r\n");
            var parsed = Settings.Load();
            True(!parsed.Enabled, "parse: enabled=false");
            True(parsed.TrackedChanges, "parse: trackedChanges=true");
            Eq(512, parsed.PaneWidth, "parse: paneWidth=512");

            // --- value forms ---
            WriteSettings("enabled=no\r\n");
            True(Settings.Load().Enabled, "parse: only 0/false disable");
            WriteSettings("enabled=0\r\n");
            True(!Settings.Load().Enabled, "parse: enabled=0");
            WriteSettings("trackedChanges=TRUE\r\n");
            True(Settings.Load().TrackedChanges, "parse: trackedChanges is case-insensitive");
            WriteSettings("trackedChanges=yes\r\n");
            True(!Settings.Load().TrackedChanges, "parse: trackedChanges only accepts 1/true");
            WriteSettings("paneWidth=239\r\n");
            Eq(440, Settings.Load().PaneWidth, "parse: a width below the minimum is ignored");
            WriteSettings("paneWidth=240\r\n");
            Eq(240, Settings.Load().PaneWidth, "parse: the minimum width is accepted");
            WriteSettings("paneWidth=abc\r\n");
            Eq(440, Settings.Load().PaneWidth, "parse: a non-numeric width is ignored");
            WriteSettings("paneWidth = 700 \r\n");
            Eq(700, Settings.Load().PaneWidth, "parse: key and value are trimmed");

            // --- invariant culture: a Persian UI culture must not write or
            //     read Persian digits for the width ---
            CultureInfo.CurrentCulture = new CultureInfo("fa-IR");
            var fa = new Settings();
            fa.PaneWidth = 512;
            fa.Save();
            True(File.ReadAllText(file).IndexOf("paneWidth=512") >= 0, "culture: width saved with ASCII digits");
            Eq(512, Settings.Load().PaneWidth, "culture: width read back under fa-IR");

            // --- unreadable file: Load logs and returns the defaults ---
            WriteSettings("enabled=0\r\n");
            using (var _ = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.None))
            {
                var locked = Settings.Load();
                True(locked.Enabled, "locked file: defaults, no exception");
            }

            // --- Save leaves no temp file behind ---
            new Settings().Save();
            True(Directory.GetFiles(Path.GetDirectoryName(file), Path.GetFileName(file) + "*.tmp").Length == 0,
                "save: no .tmp file left");
        }
        finally
        {
            CultureInfo.CurrentCulture = original;
            if (backup != null) File.WriteAllText(file, backup);
            else if (File.Exists(file)) File.Delete(file);
        }

        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
