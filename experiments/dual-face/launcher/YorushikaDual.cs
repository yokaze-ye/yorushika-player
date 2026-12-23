// Windows side of the PE/ZIP dual-face package.
// The file is a valid .NET PE (this program) with a valid ZIP central directory
// appended after it. Windows runs this stub; Linux opens the same file as ZIP.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

static class Program
{
    static readonly string LogFile = Path.Combine(Path.GetTempPath(), "YorushikaDual.log");

    static void Log(string message)
    {
        try
        {
            File.AppendAllText(LogFile, DateTime.Now.ToString("HH:mm:ss.fff") + " " + message + "\r\n");
        }
        catch { }
    }

    [STAThread]
    static void Main()
    {
        try
        {
            Log("start");
            string self = Assembly.GetExecutingAssembly().Location;
            // HIPS suites may block an unsigned stub from creating files, so let the
            // trusted Windows tar.exe unpack into a uniquely named folder beside this EXE.
            string dir = Path.GetDirectoryName(self);
            string dest = Path.Combine(dir, "YorushikaDual-windows");
            string exe = Path.Combine(dest, "Yorushika.exe");
            string asar = Path.Combine(dest, "resources", "app.asar");
            Log("self=" + self + " dest=" + dest);
            if (!File.Exists(exe) || !File.Exists(asar))
            {
                ExtractWindowsPayload(self, dest);
            }
            Log("launch " + exe);
            ProcessStartInfo psi = new ProcessStartInfo(exe);
            psi.WorkingDirectory = Path.GetDirectoryName(exe);
            Process.Start(psi);
        }
        catch (Exception ex)
        {
            Log("ERROR " + ex.ToString());
            MessageBox.Show(
                "无法启动夜鹿播放器：\r\n" + ex.Message,
                "Yorushika",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    static int RunTool(string file, string args)
    {
        ProcessStartInfo psi = new ProcessStartInfo(file, args);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        using (Process p = Process.Start(psi))
        {
            p.WaitForExit();
            return p.ExitCode;
        }
    }

    static void ExtractWindowsPayload(string zipPath, string dest)
    {
        Log("ensure dest");
        string tarExe = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            "System32",
            "tar.exe");
        if (!File.Exists(tarExe)) throw new Exception("需要 Windows 10 1809 或更新版本的 tar.exe");
        string parent = Path.GetDirectoryName(dest);
        if (!Directory.Exists(parent)) throw new Exception("找不到双面包所在目录：" + parent);
        Log("form");
        Form form = new Form();
        form.Text = "夜鹿播放器";
        form.StartPosition = FormStartPosition.CenterScreen;
        form.ClientSize = new Size(360, 62);
        form.FormBorderStyle = FormBorderStyle.FixedDialog;
        form.MaximizeBox = false;
        form.MinimizeBox = false;
        form.TopMost = true;
        Label label = new Label();
        label.AutoSize = false;
        label.Dock = DockStyle.Fill;
        label.TextAlign = ContentAlignment.MiddleCenter;
        label.Text = "第一次启动，正在准备 Windows 版本…";
        form.Controls.Add(label);
        form.Show();
        Application.DoEvents();
        Log("form shown");

        try
        {
            string args = "-xf \"" + zipPath + "\" -C \"" + parent + "\" YorushikaDual-windows";
            int rc = RunTool(tarExe, args);
            Log("tar rc=" + rc);
            if (rc != 0) throw new Exception("tar.exe 解包失败，退出码 " + rc);
        }
        finally
        {
            form.Close();
            form.Dispose();
        }
    }
}
