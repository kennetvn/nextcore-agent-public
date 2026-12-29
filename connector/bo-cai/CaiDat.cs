// Bộ cài Windows một tệp: xả gói nhúng vào thư mục tạm, chạy lệnh cài bằng Node kèm theo, rồi xoá thư mục tạm. Dịch bằng csc có sẵn của .NET Framework.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;

static class CaiDat {
  static string Boc(string s) {
    var b = new StringBuilder("\""); int g = 0;
    foreach (char c in s) { if (c == '\\') { g++; continue; } b.Append('\\', c == '"' ? g * 2 + 1 : g); g = 0; b.Append(c); }
    return b.Append('\\', g * 2).Append('"').ToString();
  }
  static int Main(string[] thamSo) {
    Console.OutputEncoding = new UTF8Encoding(false); Console.Title = "NextCore Connector";
    Console.CancelKeyPress += (s, e) => { e.Cancel = true; };
    string tam = Path.Combine(Path.GetTempPath(), "nc-connector-cai-" + Guid.NewGuid().ToString("N")); int ma = 1;
    try {
      Directory.CreateDirectory(tam);
      using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("goi.zip")) using (var z = new ZipArchive(s, ZipArchiveMode.Read)) z.ExtractToDirectory(tam);
      var a = new StringBuilder("--disable-warning=ExperimentalWarning --use-system-ca " + Boc(Path.Combine(tam, "ban", "connector", "may-khach", "lenh.mjs")) + " cai");
      foreach (string t in thamSo) a.Append(' ').Append(Boc(t));
      using (var p = Process.Start(new ProcessStartInfo(Path.Combine(tam, "node.exe"), a.ToString()) { UseShellExecute = false })) { p.WaitForExit(); ma = p.ExitCode; }
    } catch (Exception e) { Console.Error.WriteLine("Không chạy được bộ cài: " + e.Message); }
    finally { for (int i = 0; i < 20 && Directory.Exists(tam); i++) try { Directory.Delete(tam, true); } catch (Exception) { Thread.Sleep(250); } }
    if (thamSo.Length == 0) { Console.Write("\nNhấn Enter để đóng. "); Console.ReadLine(); }
    return ma;
  }
}
