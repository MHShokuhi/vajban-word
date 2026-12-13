using System;
using System.Collections.Generic;
using System.Web.Script.Serialization;

namespace Vajban.WordAddin
{
    public static class Json
    {
        static readonly JavaScriptSerializer Ser = Create();
        // Serialize runs on the UI thread while the release check parses on a
        // background thread; JavaScriptSerializer is not documented thread-safe.
        static readonly object Gate = new object();

        static JavaScriptSerializer Create()
        {
            var s = new JavaScriptSerializer();
            s.MaxJsonLength = int.MaxValue;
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
            if (d != null && d.TryGetValue(key, out v) && v != null) return Convert.ToString(v);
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
