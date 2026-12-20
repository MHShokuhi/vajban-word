using System;
using System.Collections.Generic;
using System.Text;
using Vajban.WordAddin;

static class DiffTest
{
    static int fails = 0;

    static void Check(string a, string b)
    {
        List<DiffHunk> hunks = Diff.Compute(a, b);
        string got = Diff.Apply(a, hunks);
        if (got != b)
        {
            fails++;
            Console.WriteLine("FAIL\n  a=" + Esc(a) + "\n  b=" + Esc(b) + "\n  got=" + Esc(got));
        }
        // WordDocument.Apply edits in reverse order and relies on hunks being
        // ascending, non-overlapping and inside the original text.
        for (int i = 0; i < hunks.Count; i++)
        {
            bool bad = hunks[i].Start < 0 || hunks[i].End > a.Length ||
                       hunks[i].Start > hunks[i].End ||
                       (i > 0 && hunks[i].Start < hunks[i - 1].End);
            if (bad)
            {
                fails++;
                Console.WriteLine("FAIL: bad hunk order/bounds at " + i + " (" + hunks[i].Start + "," +
                    hunks[i].End + ") after (" + (i > 0 ? hunks[i - 1].Start + "," + hunks[i - 1].End : "-") +
                    ") for a=" + Esc(a));
                break;
            }
        }
    }

    static string Esc(string s)
    {
        return s.Replace("\r", "\\r").Replace("\n", "\\n").Replace("\a", "\\a");
    }

    static void Main()
    {
        Check("", "");
        Check("", "a");
        Check("a", "");
        Check("a", "a");
        Check("a", "b");
        Check("abc", "abd");
        Check("سلام دنیا", "سلام دنیا!");
        Check("یک دو سه", "یک  دو سه");     // whitespace change
        Check("الف ب ب ج", "الف ب ج");      // deletion
        Check("الف ج", "الف ب ب ج");        // insertion
        Check("مي‌خواهم بروم", "می‌خواهم بروم");

        // minimality: a small change stays a small hunk, not one whole-text replacement
        List<DiffHunk> one = Diff.Compute("abc def", "abc def ghi");
        bool ok = one.Count == 1 && one[0].Start == 7 && one[0].End == 7 && one[0].Text == " ghi";
        if (!ok) { fails++; Console.WriteLine("FAIL: an appended word is not one insertion hunk"); }
        one = Diff.Compute("xxx middle yyy", "xxx CHANGED yyy");
        ok = one.Count == 1 && one[0].Start == 4 && one[0].End == 10 && one[0].Text == "CHANGED";
        if (!ok) { fails++; Console.WriteLine("FAIL: a replaced word does not give one tight hunk"); }
        if (Diff.Compute("abc", "abc").Count != 0) { fails++; Console.WriteLine("FAIL: identical text gives hunks"); }

        var rnd = new Random(1234);
        // Word text: Persian letters, digits, whitespace, table marks, control
        // chars, a zero-width non-joiner and surrogate halves (emoji).
        string alphabet = "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی 0123.\n\a\r\u200C\uD83D\uDE00";
        for (int t = 0; t < 3000; t++)
        {
            int la = rnd.Next(0, 60), lb = rnd.Next(0, 60);
            var a = new StringBuilder(); var b = new StringBuilder();
            for (int i = 0; i < la; i++) a.Append(alphabet[rnd.Next(alphabet.Length)]);
            for (int i = 0; i < lb; i++) b.Append(alphabet[rnd.Next(alphabet.Length)]);
            Check(a.ToString(), b.ToString());
        }
        // a long document with a handful of edits
        var doc = new StringBuilder();
        for (int i = 0; i < 400; i++) doc.Append("این بند شمارهٔ ").Append(i).Append(" از سند آزمایشی است.\n");
        string original = doc.ToString();
        string revised = original.Replace("شمارهٔ 20 ", "شمارهٔ بیست ").Replace("آزمایشی", "نمونه").Replace("بند", "پاراگراف");
        Check(original, revised);

        // many paragraphs with one small edit each: the paragraph-chunked diff must
        // stay exact instead of falling back to one whole-document replacement
        var manyDoc = new StringBuilder();
        for (int i = 0; i < 2000; i++) manyDoc.Append("این بند شمارهٔ ").Append(i).Append(" از سند آزمایشی است.\n");
        string manyOrig = manyDoc.ToString();
        string manyRev = manyOrig.Replace("بند", "پاراگراف");
        bool manyApprox;
        List<DiffHunk> manyHunks = Diff.Compute(manyOrig, manyRev, out manyApprox);
        Check(manyOrig, manyRev);
        if (manyApprox) { fails++; Console.WriteLine("FAIL: sparse edits in a long document are approximated"); }
        if (manyHunks.Count != 2000) { fails++; Console.WriteLine("FAIL: expected one hunk per paragraph, got " + manyHunks.Count); }

        // paragraphs inserted, removed, and blank lines kept
        string withInsert = manyOrig.Insert(manyOrig.IndexOf("شمارهٔ 1000"), "یک بند تازه.\n");
        Check(manyOrig, withInsert);
        Check(withInsert, manyOrig);
        Check("الف\n\nب\n\nج\n", "الف\n\nب ب\n\nج\n");
        Check("الف ب\nج د\nه و\n", "الف ب\nه و\n");

        // two large, mostly different texts: the Myers memory budget must make it
        // fall back to one replacement instead of allocating an unbounded trace
        var bigA = new StringBuilder();
        var bigB = new StringBuilder();
        for (int i = 0; i < 10000; i++)
        {
            bigA.Append("الف").Append(i).Append(' ');
            bigB.Append("ب").Append(i).Append(' ');
        }
        Check(bigA.ToString(), bigB.ToString());

        // the fallback must be reported, so Word write-back can refuse it instead
        // of replacing a huge range and losing its formatting
        bool approximate;
        Diff.Compute(bigA.ToString(), bigB.ToString(), out approximate);
        if (!approximate) { fails++; Console.WriteLine("FAIL: the huge diff is not marked approximate"); }
        Diff.Compute("الف ب", "الف ج", out approximate);
        if (approximate) { fails++; Console.WriteLine("FAIL: a small diff is marked approximate"); }

        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
