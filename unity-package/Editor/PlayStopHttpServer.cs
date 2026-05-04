using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using UnityEditor;
using UnityEngine;
using Debug = UnityEngine.Debug;

namespace Adrian.Quickplay
{
    [InitializeOnLoad]
    internal static class PlayStopHttpServer
    {
        private const string Prefix = "http://localhost:17777/";

        private static HttpListener _listener;
        private static Thread _thread;
        private static readonly ConcurrentQueue<Action> _mainThreadQueue = new ConcurrentQueue<Action>();
        private static volatile bool _running;
        private static volatile bool _cachedIsPlaying;
        private static volatile bool _cachedIsPaused;
        private static volatile bool _cachedIsCompiling;
        private static volatile int _cachedCompileErrors;

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        private const int SW_RESTORE = 9;

        static PlayStopHttpServer()
        {
            if (Application.isBatchMode) return;

            EditorApplication.update += DrainQueue;
            EditorApplication.quitting += Stop;
            AssemblyReloadEvents.beforeAssemblyReload += Stop;

            Start();
        }

        private static void Start()
        {
            if (_running) return;

            try
            {
                _listener = new HttpListener();
                _listener.Prefixes.Add(Prefix);
                _listener.Start();
                _running = true;

                _thread = new Thread(Loop) { IsBackground = true, Name = "PlayStopHttpServer" };
                _thread.Start();

                Debug.Log($"[PlayStopHttpServer] Listening on {Prefix}");
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[PlayStopHttpServer] Could not start: {ex.Message}");
                _running = false;
                _listener = null;
            }
        }

        private static void Stop()
        {
            _running = false;
            try { _listener?.Stop(); } catch { }
            try { _listener?.Close(); } catch { }
            _listener = null;
        }

        private static void Loop()
        {
            while (_running)
            {
                HttpListenerContext ctx;
                try
                {
                    ctx = _listener.GetContext();
                }
                catch
                {
                    return;
                }

                try
                {
                    string path = ctx.Request.Url.AbsolutePath.Trim('/').ToLowerInvariant();
                    string response = Dispatch(path);
                    byte[] buffer = System.Text.Encoding.UTF8.GetBytes(response);
                    ctx.Response.ContentType = "text/plain; charset=utf-8";
                    ctx.Response.ContentLength64 = buffer.Length;
                    ctx.Response.OutputStream.Write(buffer, 0, buffer.Length);
                    ctx.Response.OutputStream.Close();
                }
                catch (Exception ex)
                {
                    try
                    {
                        ctx.Response.StatusCode = 500;
                        var buffer = System.Text.Encoding.UTF8.GetBytes(ex.Message);
                        ctx.Response.OutputStream.Write(buffer, 0, buffer.Length);
                        ctx.Response.OutputStream.Close();
                    }
                    catch { }
                }
            }
        }

        private static string Dispatch(string path)
        {
            switch (path)
            {
                case "play":
                    Enqueue(() => { if (!EditorApplication.isPlaying) EditorApplication.EnterPlaymode(); });
                    return "ok play";
                case "stop":
                    Enqueue(() => { if (EditorApplication.isPlaying) EditorApplication.ExitPlaymode(); });
                    return "ok stop";
                case "toggle":
                    Enqueue(() => { if (EditorApplication.isPlaying) EditorApplication.ExitPlaymode(); else EditorApplication.EnterPlaymode(); });
                    return "ok toggle";
                case "pause":
                    Enqueue(() => EditorApplication.isPaused = !EditorApplication.isPaused);
                    return "ok pause";
                case "step":
                    Enqueue(EditorApplication.Step);
                    return "ok step";
                case "focus-refresh":
                    Enqueue(FocusAndRefresh);
                    return "ok focus-refresh";
                case "state":
                    return $"isPlaying={_cachedIsPlaying};isPaused={_cachedIsPaused};isCompiling={_cachedIsCompiling};errors={_cachedCompileErrors}";
                default:
                    return "routes: /play /stop /toggle /pause /step /focus-refresh /state";
            }
        }

        private static void FocusAndRefresh()
        {
            try
            {
                IntPtr handle = Process.GetCurrentProcess().MainWindowHandle;
                if (handle != IntPtr.Zero)
                {
                    ShowWindow(handle, SW_RESTORE);
                    SetForegroundWindow(handle);
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[PlayStopHttpServer] Focus failed: {ex.Message}");
            }

            AssetDatabase.Refresh();
        }

        private static void Enqueue(Action action) => _mainThreadQueue.Enqueue(action);

        private static void DrainQueue()
        {
            _cachedIsPlaying = EditorApplication.isPlaying;
            _cachedIsPaused = EditorApplication.isPaused;
            _cachedIsCompiling = EditorApplication.isCompiling;
            _cachedCompileErrors = CompileErrorTracker.CurrentErrorCount;

            while (_mainThreadQueue.TryDequeue(out var action))
            {
                try { action(); }
                catch (Exception ex) { Debug.LogError($"[PlayStopHttpServer] {ex}"); }
            }
        }
    }
}
