// Orchestra.exe — double-click launcher for the desktop app.
//   1. first run: installs dependencies, approves native build scripts, downloads Electron, builds the UI (visible console)
//   2. starts the Electron desktop app (apps/desktop/main.cjs), which runs the daemon and opens the native window
// Flags:  --simulate   simulated providers (no real CLIs / paid calls)
//         --handover   open docs/handover.html instead of the app
// Build:  tools\launcher\build.ps1   (uses the .NET Framework csc.exe present on every Windows machine)
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Launcher
{
    [STAThread]
    private static int Main(string[] args)
    {
        string root = Path.GetDirectoryName(Process.GetCurrentProcess().MainModule.FileName);
        bool handover = Array.IndexOf(args, "--handover") >= 0;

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
        if (!HasCommand("node") || !HasCommand("npm"))
        {
            MessageBox.Show("Node.js 22+ (with npm) is required but was not found on PATH.\nInstall it from https://nodejs.org and run Orchestra.exe again.", "Orchestra", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        string electron = Path.Combine(root, "node_modules", "electron", "dist", "electron.exe");
        if (!Directory.Exists(Path.Combine(root, "node_modules")) || !File.Exists(electron))
        {
            if (RunVisible(root, "npm run setup", "Orchestra — first run: installing dependencies (this takes a few minutes)") != 0 || !File.Exists(electron))
            { MessageBox.Show("Setup failed. See the console output, then run `npm run setup` manually.", "Orchestra"); return 1; }
        }
        if (!File.Exists(Path.Combine(root, "apps", "web", "dist", "index.html")))
        {
            if (RunVisible(root, "npm run build:web", "Orchestra — building UI") != 0)
            { MessageBox.Show("UI build failed. See the console output.", "Orchestra"); return 1; }
        }

        var psi = new ProcessStartInfo(electron, ". " + string.Join(" ", args))
        {
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        Process.Start(psi);
        return 0;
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
