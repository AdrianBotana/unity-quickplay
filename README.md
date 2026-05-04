# Unity Quickplay

Control Unity Editor's Play / Stop / Pause from VS Code via status bar buttons.

Two pieces:

- **`extension/`** — VS Code extension (TypeScript). Adds status bar buttons + commands.
- **`unity-package/`** — UPM package. Drops a tiny HTTP server inside Unity Editor that the extension talks to.

## Install

### 1. Unity side
Add to your Unity project's `Packages/manifest.json`:
```json
"com.adrian.quickplay": "file:../../unity-quickplay/unity-package"
```
Path is relative from `<UnityProject>/Packages/`. Adjust to wherever you cloned this repo.

Unity will compile the package on next focus. Verify by opening the Editor's Console — you should see `[PlayStopHttpServer] Listening on http://localhost:17777/`.

### 2. VS Code side
```bash
cd extension
npm install
npm run package
code --install-extension unity-quickplay-1.0.0.vsix
```

Reload VS Code. Three buttons appear at the left of the status bar: ▶ ■ ⏸.

## Configuration

| Setting | Default | Notes |
|---------|---------|-------|
| `unityQuickplay.host` | `localhost` | HTTP host of the bridge |
| `unityQuickplay.port` | `17777` | HTTP port of the bridge |
| `unityQuickplay.pollIntervalMs` | `2000` | How often to refresh button state |
| `unityQuickplay.showButtons` | `true` | Hide buttons without uninstalling |

## Endpoints (Unity HTTP bridge)

| Path | Effect |
|------|--------|
| `GET /play` | `EditorApplication.EnterPlaymode()` |
| `GET /stop` | `EditorApplication.ExitPlaymode()` |
| `GET /toggle` | Enter or exit based on current state |
| `GET /pause` | Toggle `EditorApplication.isPaused` |
| `GET /step` | `EditorApplication.Step()` |
| `GET /state` | `isPlaying=...;isPaused=...;isCompiling=...` |

The bridge binds to `localhost` only — not exposed on the network.

## Why `EnterPlaymode` instead of `EditorApplication.isPlaying = true`
The setter silently no-ops when Unity is not the focused window. `EnterPlaymode()` works regardless of focus, which is the whole point of remote control from VS Code.
