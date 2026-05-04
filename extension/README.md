# Unity Quickplay (VS Code Extension)

Status bar buttons to control Unity Editor's play / stop / pause from VS Code.

Requires the companion Unity package `com.adrian.quickplay` installed in your Unity project. See the [repo root README](../README.md).

## Features

- Three status bar buttons (left side): ▶ Play | ■ Stop | ⏸ Pause
- Live state polling: Play turns orange when Unity is in play mode; Pause turns orange when paused
- Buttons fade with error background when Unity is offline
- Commands also exposed in the Command Palette (`Unity Quickplay: ...`)

## Settings

| Setting | Default | Notes |
|---------|---------|-------|
| `unityQuickplay.host` | `localhost` | |
| `unityQuickplay.port` | `17777` | Must match the Unity bridge port |
| `unityQuickplay.pollIntervalMs` | `2000` | Min `250` |
| `unityQuickplay.showButtons` | `true` | Hide buttons without uninstalling |
