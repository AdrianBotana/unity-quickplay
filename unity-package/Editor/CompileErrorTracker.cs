using UnityEditor;
using UnityEditor.Compilation;

namespace Adrian.Quickplay
{
    [InitializeOnLoad]
    internal static class CompileErrorTracker
    {
        private const string SessionKey = "AdrianQuickplay.CompileErrorCount";

        static CompileErrorTracker()
        {
            CompilationPipeline.compilationStarted += OnCompilationStarted;
            CompilationPipeline.assemblyCompilationFinished += OnAssemblyFinished;
        }

        public static int CurrentErrorCount => SessionState.GetInt(SessionKey, 0);

        private static void OnCompilationStarted(object _)
        {
            SessionState.SetInt(SessionKey, 0);
        }

        private static void OnAssemblyFinished(string _, CompilerMessage[] messages)
        {
            int errors = SessionState.GetInt(SessionKey, 0);
            for (int i = 0; i < messages.Length; i++)
            {
                if (messages[i].type == CompilerMessageType.Error)
                {
                    errors++;
                }
            }
            SessionState.SetInt(SessionKey, errors);
        }
    }
}
