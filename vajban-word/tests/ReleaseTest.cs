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

        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
