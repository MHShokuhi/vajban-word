using System;
using System.Collections.Generic;
using System.Globalization;
using System.Web.Script.Serialization;

namespace Vajban.WordAddin
{
    public static class Json
    {
        // Word caps a document at 32 MB of text; JSON escaping can double that.
        // Bounded so a corrupt or malicious message cannot exhaust memory, large
        // enough for a whole large document plus its escapes and envelope.
        public const int MaxJsonLength = 96 * 1024 * 1024;

        static readonly JavaScriptSerializer Ser = Create();
        // Serialize runs on the UI thread while the release check parses on a
        // background thread; JavaScriptSerializer is not documented thread-safe.
        static readonly object Gate = new object();

        static JavaScriptSerializer Create()
        {
            var s = new JavaScriptSerializer();
            s.MaxJsonLength = MaxJsonLength;
            s.RecursionLimit = 200;
            return s;
        }

        public static string Serialize(object value)
        {
            lock (Gate) return Ser.Serialize(value);
        }

        public static Dictionary<string, object> ParseObject(string json)
        {
            if (string.IsNullOrEmpty(json)) return new Dictionary<string, object>();
            lock (Gate) return Ser.Deserialize<Dictionary<string, object>>(json) ?? new Dictionary<string, object>();
        }

        public static string Str(Dictionary<string, object> d, string key)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null) return Convert.ToString(v, CultureInfo.InvariantCulture);
            return "";
        }

        public static bool Bool(Dictionary<string, object> d, string key, bool fallback)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null)
            {
                if (v is bool) return (bool)v;
                string s = Convert.ToString(v).Trim();
                return s == "1" || s.Equals("true", StringComparison.OrdinalIgnoreCase);
            }
            return fallback;
        }

        public static Dictionary<string, object> Msg(string type)
        {
            var d = new Dictionary<string, object>();
            d["type"] = type;
            return d;
        }
    }
}
