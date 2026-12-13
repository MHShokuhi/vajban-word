using System;

namespace Vajban.WordAddin
{
    /// <summary>The local page is served from this virtual host inside WebView2.</summary>
    public static class WebOrigin
    {
        public const string Host = "vajban.local";

        public static bool IsLocal(string uriString)
        {
            Uri uri;
            return Uri.TryCreate(uriString, UriKind.Absolute, out uri) &&
                   uri.Scheme == Uri.UriSchemeHttps &&
                   uri.IsDefaultPort &&
                   uri.Host.Equals(Host, StringComparison.OrdinalIgnoreCase);
        }

        public static bool IsExternalWeb(string uriString)
        {
            Uri uri;
            return Uri.TryCreate(uriString, UriKind.Absolute, out uri) &&
                   (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps) &&
                   !uri.Host.Equals(Host, StringComparison.OrdinalIgnoreCase);
        }
    }
}
