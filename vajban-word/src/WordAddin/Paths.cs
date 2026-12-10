using System;
using System.IO;
using System.Reflection;

namespace Vajban.WordAddin
{
    /// <summary>Everything the add-in writes lives outside Program Files, so no admin rights are needed.</summary>
    public static class Paths
    {
        public static string InstallDir
        {
            get { return Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location); }
        }

        public static string UiDir { get { return Path.Combine(InstallDir, "ui"); } }

        public static string AppDataDir
        {
            get
            {
                string d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "vajban");
                Directory.CreateDirectory(d);
                return d;
            }
        }

        public static string LocalDataDir
        {
            get
            {
                string d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "vajban");
                Directory.CreateDirectory(d);
                return d;
            }
        }

        public static string WebViewData
        {
            get
            {
                string d = Path.Combine(LocalDataDir, "webview2");
                Directory.CreateDirectory(d);
                return d;
            }
        }

        public static string SettingsFile { get { return Path.Combine(AppDataDir, "settings.ini"); } }
        public static string LogFile { get { return Path.Combine(AppDataDir, "vajban.log"); } }
        public static string VersionFile { get { return Path.Combine(InstallDir, "version.ini"); } }
    }
}
