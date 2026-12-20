using System;
using Vajban.WordAddin;

static class ReleaseTest
{
    static int fails;

    static void Check(bool cond, string what)
    {
        if (cond) Console.WriteLine("ok: " + what);
        else { fails++; Console.WriteLine("FAIL: " + what); }
    }

    static void Main()
    {
        Check(ReleaseChecker.IsNewer("v1.1.0", "1.0.0"), "newer minor release");
        Check(ReleaseChecker.IsNewer("1.0.1", "1.0.0"), "newer patch release");
        Check(!ReleaseChecker.IsNewer("v1.0.0", "1.0.0"), "same version is not newer");
        Check(!ReleaseChecker.IsNewer("1.0.0", "1.0.1"), "older release is not newer");
        Check(ReleaseChecker.IsNewer("v2.0.0-beta.1", "1.9.9"), "pre-release tag compares by its version");
        Check(!ReleaseChecker.IsNewer("not-a-version", "1.0.0"), "invalid release tag is ignored");
        Check(!ReleaseChecker.IsNewer("1.1.0", "not-a-version"), "invalid installed version is ignored");

        // numeric, not lexicographic: "1.10.0" is newer than "1.9.0"
        Check(ReleaseChecker.IsNewer("1.10.0", "1.9.0"), "minor 10 beats minor 9");
        Check(!ReleaseChecker.IsNewer("1.9.0", "1.10.0"), "minor 9 is older than minor 10");
        // two-part versions compare as if the missing parts were -1
        Check(ReleaseChecker.IsNewer("1.0", "0.9.9"), "two-part release version");
        Check(ReleaseChecker.IsNewer("1.0.1", "1.0"), "two-part installed version");
        Check(!ReleaseChecker.IsNewer("v1.0", "1.0.0"), "two-part equal version is not newer");
        Check(!ReleaseChecker.IsNewer("1.0.0", "1.0.0.0"), "a four-part installed version compares numerically");
        Check(ReleaseChecker.IsNewer("1.0.0.1", "1.0.0"), "four-part release version");
        // build metadata and surrounding spaces are not part of the version
        Check(!ReleaseChecker.IsNewer("1.0.0+build.5", "1.0.0"), "build metadata is ignored");
        Check(ReleaseChecker.IsNewer("1.0.1+build.5", "1.0.0"), "build metadata does not hide a newer version");
        Check(ReleaseChecker.IsNewer("  v2.0.0  ", "1.0.0"), "surrounding spaces are trimmed");
        // null inputs must not throw
        Check(!ReleaseChecker.IsNewer(null, "1.0.0"), "null release tag is ignored");
        Check(!ReleaseChecker.IsNewer("1.0.0", null), "null installed version is ignored");
        Check(!ReleaseChecker.IsNewer(null, null), "two nulls are ignored");

        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
