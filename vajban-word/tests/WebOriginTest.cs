using System;
using Vajban.WordAddin;

static class WebOriginTest
{
    static int fails;

    static void Check(bool cond, string what)
    {
        if (cond) Console.WriteLine("ok: " + what);
        else { fails++; Console.WriteLine("FAIL: " + what); }
    }

    static void Main()
    {
        Check(WebOrigin.IsLocal("https://vajban.local/index.html"), "local page is local");
        Check(WebOrigin.IsLocal("https://VAJBAN.LOCAL/"), "host is case-insensitive");
        Check(!WebOrigin.IsLocal("http://vajban.local/index.html"), "plain http is not trusted");
        Check(!WebOrigin.IsLocal("https://vajban.local.evil.example/"), "lookalike host is not trusted");
        Check(!WebOrigin.IsLocal("https://vajban.local:8443/index.html"), "non-default port is not trusted");
        Check(!WebOrigin.IsLocal("https://example.com/"), "external page is not trusted");
        Check(!WebOrigin.IsLocal(""), "empty source is not trusted");
        Check(!WebOrigin.IsLocal("https://vajban.local@evil.example/"), "userinfo does not make a lookalike host local");
        Check(WebOrigin.IsLocal("https://user@vajban.local/"), "userinfo on the real host stays local");
        Check(!WebOrigin.IsLocal("javascript:alert(1)"), "javascript: is not local");
        Check(!WebOrigin.IsLocal("data:text/html,<b>x</b>"), "data: is not local");
        Check(!WebOrigin.IsLocal("mailto:someone@example.com"), "mailto: is not local");
        Check(!WebOrigin.IsLocal(null), "null source is not local");
        Check(WebOrigin.IsExternalWeb("https://github.com/MHShokuhi/vajban-word"), "github is an external web link");
        Check(!WebOrigin.IsExternalWeb("file:///C:/x.html"), "file links are not opened externally");
        Check(!WebOrigin.IsExternalWeb("https://vajban.local/about.html"), "local page is not external");
        Check(WebOrigin.IsExternalWeb("http://example.com/"), "plain http external page is web");
        Check(!WebOrigin.IsExternalWeb("javascript:alert(1)"), "javascript: is not an external web link");
        Check(!WebOrigin.IsExternalWeb("data:text/html,x"), "data: is not an external web link");
        Check(!WebOrigin.IsExternalWeb("mailto:someone@example.com"), "mailto: is not an external web link");
        Check(!WebOrigin.IsExternalWeb("https://evil.example@vajban.local/"), "userinfo on the local host is not external");
        Check(!WebOrigin.IsExternalWeb(""), "empty source is not external");
        Check(!WebOrigin.IsExternalWeb(null), "null source is not external");

        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
