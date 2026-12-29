using System;
using System.Collections.Generic;

// Shared assertions for the small C# test programs: each test compiles this
// file together with the source it exercises and ends with Finish().
class TestAssert
{
    public static int fails;

    public static void True(bool cond, string what)
    {
        if (!cond) { fails++; Console.WriteLine("FAIL: " + what); }
    }

    public static void Eq(string expected, string actual, string what)
    {
        if (expected != actual)
        {
            fails++;
            Console.WriteLine("FAIL: " + what + " (expected \"" + expected + "\", got \"" + actual + "\")");
        }
    }

    public static void Eq(int expected, int actual, string what)
    {
        if (expected != actual)
        {
            fails++;
            Console.WriteLine("FAIL: " + what + " (expected " + expected + ", got " + actual + ")");
        }
    }

    // prints ok on success as well, for the tests that report every check
    public static void Check(bool cond, string what)
    {
        if (cond) Console.WriteLine("ok: " + what);
        else { fails++; Console.WriteLine("FAIL: " + what); }
    }

    public static string Esc(string s)
    {
        if (s == null) return "<null>";
        return "\"" + s.Replace("\\", "\\\\").Replace("\r", "\\r").Replace("\n", "\\n")
            .Replace("\a", "\\a").Replace("\u0001", "\\u0001").Replace("\u0002", "\\u0002")
            .Replace("\u0003", "\\u0003").Replace("\u0005", "\\u0005").Replace("\u0008", "\\u0008")
            .Replace("\uFFFC", "\\uFFFC") + "\"";
    }

    public static void Finish()
    {
        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
