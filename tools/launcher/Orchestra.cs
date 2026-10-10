// Orchestra.exe — double-click launcher.
//   1. ensures dependencies / web build exist (runs npm the first time)
//   2. starts the local daemon in a visible console window (logs + Ctrl+C to stop)
//   3. waits for http://127.0.0.1:7777 and opens the cockpit in the default browser
// Flags:  --simulate   use simulated providers (no real CLIs / paid calls)
//         --handover   open docs/handover.html instead of the app
//         --port N     use a different port
// Build:  tools\launcher\build.ps1   (uses the .NET Framework csc.exe present on every Windows machine)
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

internal static class Launcher
{
    [STAThread]
    private static int Main(string[] args)
    {
        string root = Path.GetDirectoryName(Process.GetCurrentProcess().MainModule.FileName);
        bool simulate = Array.IndexOf(args, "--simulate") >= 0;
        bool handover = Array.IndexOf(args, "--handover") >= 0;
        int port = 7777;
        for (int i = 0; i < args.Length - 1; i++) if (args[i] == "--port") int.TryParse(args[i + 1], out port);

        if (handover)
        {
            string doc = Path.Combine(root, "docs", "handover.html");
            if (!File.Exists(doc)) { MessageBox.Show("docs\\handover.html not found next to Orchestra.exe", "Orchestra"); return 1; }
            Process.Start(new ProcessStartInfo(doc) { UseShellExecute = true });
            return 0;
        }

        if (!File.Exists(Path.Combine(root, "package.json")))
        {
            MessageBox.Show("Orchestra.exe must live in the Orchestra repository root (package.json not found).", "Orchestra", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        if (!HasCommand("node"))
        {
            MessageBox.Show("Node.js 22+ is required but 'node' was not found on PATH.\nInstall it from https://nodejs.org and run Orchestra.exe again.", "Orchestra", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        string url = "http://127.0.0.1:" + port + "/";
        if (IsUp(url + "api/state"))
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            return 0;
        }

        if (!Directory.Exists(Path.Combine(root, "node_modules")))
        {
            if (RunVisible(root, "npm install && npm approve-scripts esbuild node-pty && npm rebuild node-pty esbuild", "Orchestra — first run: installing dependencies") != 0)
            { MessageBox.Show("npm install failed. See the console output.", "Orchestra"); return 1; }
        }
        if (!File.Exists(Path.Combine(root, "apps", "web", "dist", "index.html")))
        {
            if (RunVisible(root, "npm run build:web", "Orchestra — building UI") != 0)
            { MessageBox.Show("UI build failed. See the console output.", "Orchestra"); return 1; }
        }

        var psi = new ProcessStartInfo("cmd.exe", "/k title Orchestra daemon (close this window or press Ctrl+C to stop) && npm run start:server")
        {
            WorkingDirectory = root,
            UseShellExecute = true,
            WindowStyle = ProcessWindowStyle.Normal,
        };
        psi.EnvironmentVariables.Clear();
        foreach (System.Collections.DictionaryEntry e in Environment.GetEnvironmentVariables()) psi.EnvironmentVariables[(string)e.Key] = (string)e.Value;
        psi.UseShellExecute = false; // required to pass environment
        psi.EnvironmentVariables["ORCHESTRA_PORT"] = port.ToString();
        if (simulate) psi.EnvironmentVariables["ORCHESTRA_SIMULATE"] = "1";
        psi.CreateNoWindow = false;
        Process.Start(psi);

        for (int i = 0; i < 120; i++)
        {
            Thread.Sleep(500);
            if (IsUp(url + "api/state"))
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                return 0;
            }
        }
        MessageBox.Show("The daemon did not answer on " + url + " within 60 seconds. Check the 'Orchestra daemon' console window.", "Orchestra", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        return 2;
    }

    private static bool IsUp(string url)
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Timeout = 1500;
            using (var res = (HttpWebResponse)req.GetResponse()) return (int)res.StatusCode < 500;
        }
        catch { return false; }
    }

    private static bool HasCommand(string name)
    {
        foreach (string dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            try
            {
                if (dir.Length == 0) continue;
                if (File.Exists(Path.Combine(dir, name + ".exe")) || File.Exists(Path.Combine(dir, name + ".cmd"))) return true;
            }
            catch { }
        }
        return false;
    }

    private static int RunVisible(string cwd, string command, string title)
    {
        var p = Process.Start(new ProcessStartInfo("cmd.exe", "/c title " + title + " && " + command) { WorkingDirectory = cwd, UseShellExecute = true });
        p.WaitForExit();
        return p.ExitCode;
    }
}
