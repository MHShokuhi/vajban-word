using System;
using System.Net;
using System.Text;

namespace Vajban.WordAddin
{
    public sealed class ReleaseInfo
    {
        public string Version;
        public string Url;
        public string Name;
    }

    /// <summary>
    /// Checks the public GitHub releases of the Word add-in. It never downloads or
    /// installs anything: the pane only offers a link to the release page.
    /// </summary>
    public static class ReleaseChecker
    {
        public const string Owner = "MHShokuhi";
        public const string Repo = "vajban-word";
        const string LatestReleaseUrl = "https://api.github.com/repos/" + Owner + "/" + Repo + "/releases/latest";

        /// <summary>The latest published release, or null when there is none.</summary>
        public static ReleaseInfo Latest()
        {
            UseTls12();
            using (var wc = new TimeoutWebClient())
            {
                wc.Headers["User-Agent"] = "Vajban-Word-Addin";
                wc.Encoding = Encoding.UTF8;
                string json;
                try
                {
                    json = wc.DownloadString(LatestReleaseUrl);
                }
                catch (WebException ex)
                {
                    var response = ex.Response as HttpWebResponse;
                    if (response != null && (int)response.StatusCode == 404) return null;
                    throw;
                }
                var data = Json.ParseObject(json);
                string tag = Json.Str(data, "tag_name");
                string url = Json.Str(data, "html_url");
                if (tag.Length == 0 || url.Length == 0) return null;
                return new ReleaseInfo
                {
                    Version = Clean(tag),
                    Url = url,
                    Name = Json.Str(data, "name")
                };
            }
        }

        /// <summary>True when the release version is greater than the installed one.</summary>
        public static bool IsNewer(string latest, string current)
        {
            Version l, c;
            if (!Version.TryParse(Clean(latest), out l)) return false;
            if (!Version.TryParse(Clean(current), out c)) return false;
            return l > c;
        }

        static string Clean(string version)
        {
            if (version == null) return "";
            version = version.Trim();
            if (version.StartsWith("v", StringComparison.OrdinalIgnoreCase)) version = version.Substring(1);
            int cut = version.IndexOfAny(new[] { '-', '+', ' ' });
            if (cut >= 0) version = version.Substring(0, cut);
            return version;
        }

        sealed class TimeoutWebClient : WebClient
        {
            protected override WebRequest GetWebRequest(Uri address)
            {
                WebRequest request = base.GetWebRequest(address);
                request.Timeout = 15000;
                // Timeout only bounds the connect and the response headers; a
                // stalled body read is bounded by ReadWriteTimeout.
                HttpWebRequest http = request as HttpWebRequest;
                if (http != null) http.ReadWriteTimeout = 15000;
                return request;
            }
        }

        static void UseTls12()
        {
            try
            {
                ServicePointManager.SecurityProtocol = ServicePointManager.SecurityProtocol | SecurityProtocolType.Tls12;
            }
            catch { }
        }
    }
}
