using System;
using System.Collections.Generic;
using System.Globalization;
using Vajban.WordAddin;

static class JsonTest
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

    static void Main()
    {
        var original = CultureInfo.CurrentCulture;
        try
        {
            // --- round trip: serialize a message-shaped object, parse it back ---
            var msg = Json.Msg("word-text");
            msg["id"] = "snap1";
            msg["mode"] = "document";
            msg["text"] = "سلام دنیا\nخط دوم";
            msg["ok"] = true;
            msg["count"] = 7;
            var nested = new Dictionary<string, object>();
            nested["inner"] = "مقدار";
            msg["nested"] = nested;

            string json = Json.Serialize(msg);
            Dictionary<string, object> back = Json.ParseObject(json);
            Eq("word-text", Json.Str(back, "type"), "round trip: type");
            Eq("snap1", Json.Str(back, "id"), "round trip: id");
            Eq("سلام دنیا\nخط دوم", Json.Str(back, "text"), "round trip: text with a newline");
            True(Json.Bool(back, "ok", false), "round trip: bool");
            Eq("7", Json.Str(back, "count"), "round trip: number as invariant text");
            var nestedBack = back["nested"] as Dictionary<string, object>;
            True(nestedBack != null && Json.Str(nestedBack, "inner") == "مقدار", "round trip: nested object");

            // --- ParseObject: empty and null payloads are empty objects ---
            True(Json.ParseObject(null).Count == 0, "ParseObject(null) is empty");
            True(Json.ParseObject("").Count == 0, "ParseObject(\"\") is empty");
            True(Json.ParseObject("null").Count == 0, "ParseObject(\"null\") is empty");

            // --- corrupt JSON throws instead of returning half a message ---
            bool threw = false;
            try { Json.ParseObject("{not json"); }
            catch (ArgumentException) { threw = true; }
            True(threw, "ParseObject on invalid JSON throws ArgumentException");

            // --- Str: always a string, never null ---
            Eq("", Json.Str(null, "x"), "Str: null dictionary");
            Eq("", Json.Str(Json.Msg("m"), "missing"), "Str: missing key");
            var withNull = new Dictionary<string, object>();
            withNull["x"] = null;
            Eq("", Json.Str(withNull, "x"), "Str: null value");

            // --- Str: numbers use the invariant culture, not the user's ---
            CultureInfo.CurrentCulture = new CultureInfo("fa-IR");
            var num = new Dictionary<string, object>();
            num["int"] = 1234;
            num["double"] = 1.5;
            Eq("1234", Json.Str(num, "int"), "Str: int is invariant (Persian culture would use Persian digits)");
            Eq("1.5", Json.Str(num, "double"), "Str: double is invariant (Persian culture would use a decimal comma)");
        }
        finally
        {
            CultureInfo.CurrentCulture = original;
        }

        // --- Bool: real booleans, 1/0 and true/false text, fallback otherwise ---
        True(Json.Bool(null, "x", true), "Bool: null dictionary returns the fallback");
        True(Json.Bool(Json.Msg("m"), "missing", true), "Bool: missing key returns the fallback");
        True(Json.Bool(Json.Msg("m"), "missing", false) == false, "Bool: false fallback");
        var b = new Dictionary<string, object>();
        b["t"] = true;
        b["f"] = false;
        b["one"] = "1";
        b["zero"] = "0";
        b["true"] = "TRUE";
        b["false"] = "false";
        b["yes"] = "yes";
        b["intOne"] = 1;
        b["null"] = null;
        True(Json.Bool(b, "t", false), "Bool: bool true");
        True(!Json.Bool(b, "f", true), "Bool: bool false wins over the fallback");
        True(Json.Bool(b, "one", false), "Bool: \"1\"");
        True(!Json.Bool(b, "zero", true), "Bool: \"0\"");
        True(Json.Bool(b, "true", false), "Bool: \"TRUE\" is case-insensitive");
        True(!Json.Bool(b, "false", true), "Bool: \"false\"");
        True(!Json.Bool(b, "yes", true), "Bool: unknown text uses the fallback");
        True(Json.Bool(b, "intOne", false), "Bool: number 1");
        True(Json.Bool(b, "null", true), "Bool: null value returns the fallback");

        // --- Msg: starts from the type ---
        var m = Json.Msg("state");
        Eq("state", Json.Str(m, "type"), "Msg: carries the type");
        True(m.Count == 1, "Msg: only the type by default");

        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
