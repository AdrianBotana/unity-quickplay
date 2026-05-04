import * as vscode from 'vscode';
import * as http from 'http';

type BridgeState = {
    isPlaying: boolean;
    isPaused: boolean;
    isCompiling: boolean;
    errors: number;
} | null;

const CMD = {
    play: 'unityQuickplay.play',
    stop: 'unityQuickplay.stop',
    focusRefresh: 'unityQuickplay.focusRefresh',
    toggle: 'unityQuickplay.toggle',
};

let pollTimer: NodeJS.Timeout | undefined;
let connectionItem: vscode.StatusBarItem;
let playItem: vscode.StatusBarItem;
let stopItem: vscode.StatusBarItem;
let focusRefreshItem: vscode.StatusBarItem;
let lastState: BridgeState = null;
let lastReachable: boolean | null = null;
let lastLatencyMs = 0;

export function activate(context: vscode.ExtensionContext) {
    connectionItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 103);
    connectionItem.text = '$(circle-slash) Unity';
    context.subscriptions.push(connectionItem);

    playItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 102);
    playItem.command = CMD.play;
    playItem.text = '$(debug-start)';
    context.subscriptions.push(playItem);

    stopItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 101);
    stopItem.command = CMD.stop;
    stopItem.text = '$(debug-stop)';
    context.subscriptions.push(stopItem);

    focusRefreshItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    focusRefreshItem.command = CMD.focusRefresh;
    focusRefreshItem.text = '$(refresh)';
    focusRefreshItem.tooltip = 'Focus Unity window + AssetDatabase.Refresh()';
    context.subscriptions.push(focusRefreshItem);

    context.subscriptions.push(
        vscode.commands.registerCommand(CMD.play, () => callBridge('play')),
        vscode.commands.registerCommand(CMD.stop, () => callBridge('stop')),
        vscode.commands.registerCommand(CMD.focusRefresh, () => callBridge('focus-refresh')),
        vscode.commands.registerCommand(CMD.toggle, () => callBridge('toggle')),
        vscode.workspace.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('unityQuickplay')) {
                applyVisibility();
                restartPolling();
            }
        }),
    );

    applyVisibility();
    restartPolling();
}

export function deactivate() {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = undefined;
    }
}

function config() {
    return vscode.workspace.getConfiguration('unityQuickplay');
}

function applyVisibility() {
    const show = config().get<boolean>('showButtons', true);
    const items = [connectionItem, playItem, stopItem, focusRefreshItem];
    for (const item of items) {
        if (show) item.show(); else item.hide();
    }
}

function restartPolling() {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = undefined;
    }
    const interval = Math.max(250, config().get<number>('pollIntervalMs', 2000));
    void pollOnce();
    pollTimer = setInterval(() => { void pollOnce(); }, interval);
}

async function pollOnce(): Promise<void> {
    const start = Date.now();
    try {
        const body = await httpGet('state', 1500);
        lastLatencyMs = Date.now() - start;
        lastState = parseState(body);
        lastReachable = true;
    } catch {
        lastState = null;
        lastReachable = false;
    }
    renderButtons();
}

function parseState(body: string): BridgeState {
    const out: Record<string, string> = {};
    for (const part of body.split(';')) {
        const [k, v] = part.split('=');
        if (k && v !== undefined) out[k.trim()] = v.trim();
    }
    if (!('isPlaying' in out)) return null;
    return {
        isPlaying: out['isPlaying'].toLowerCase() === 'true',
        isPaused: out['isPaused']?.toLowerCase() === 'true',
        isCompiling: out['isCompiling']?.toLowerCase() === 'true',
        errors: parseInt(out['errors'] ?? '0', 10) || 0,
    };
}

function renderButtons() {
    const errorBg = new vscode.ThemeColor('statusBarItem.errorBackground');
    const warnBg = new vscode.ThemeColor('statusBarItem.warningBackground');

    if (lastReachable === false) {
        connectionItem.text = '$(circle-slash) Unity';
        connectionItem.backgroundColor = errorBg;
        connectionItem.tooltip = `Unity offline (${config().get<string>('host', 'localhost')}:${config().get<number>('port', 17777)})`;
        for (const item of [playItem, stopItem, focusRefreshItem]) {
            item.backgroundColor = undefined;
            item.tooltip = 'Unity offline';
        }
        return;
    }

    const s = lastState;
    if (!s) {
        connectionItem.text = '$(question) Unity';
        connectionItem.backgroundColor = undefined;
        connectionItem.tooltip = 'Unity bridge replied with unrecognised state';
        return;
    }

    const compilingBg = new vscode.ThemeColor('statusBarItem.remoteBackground');

    if (s.errors > 0) {
        connectionItem.text = `$(warning) Unity ${s.errors}`;
        connectionItem.backgroundColor = warnBg;
        connectionItem.tooltip = `${s.errors} compile error(s) in last build  •  ${lastLatencyMs} ms`;
    } else if (s.isCompiling) {
        connectionItem.text = '$(sync~spin) Unity';
        connectionItem.backgroundColor = compilingBg;
        connectionItem.tooltip = `Unity compiling…  •  ${lastLatencyMs} ms`;
    } else {
        connectionItem.text = '$(zap) Unity';
        connectionItem.backgroundColor = undefined;
        connectionItem.tooltip = `Unity online  •  ${lastLatencyMs} ms`;
    }

    playItem.backgroundColor = s.isPlaying ? warnBg : undefined;
    playItem.tooltip = s.isPlaying ? 'Unity is playing' : 'Enter Play Mode';

    stopItem.backgroundColor = undefined;
    stopItem.tooltip = s.isPlaying ? 'Exit Play Mode' : 'Stop (already stopped)';

    focusRefreshItem.backgroundColor = undefined;
    focusRefreshItem.tooltip = 'Focus Unity window + AssetDatabase.Refresh()';
}

function callBridge(route: string): void {
    httpGet(route, 2000)
        .then(() => { void pollOnce(); })
        .catch(err => {
            vscode.window.setStatusBarMessage(`Unity Quickplay: ${route} failed (${err.message})`, 4000);
        });
}

function httpGet(route: string, timeoutMs: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        const host = config().get<string>('host', 'localhost');
        const port = config().get<number>('port', 17777);
        const req = http.get({ host, port, path: '/' + route, timeout: timeoutMs }, res => {
            let data = '';
            res.setEncoding('utf8');
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) resolve(data);
                else reject(new Error(`HTTP ${res.statusCode}`));
            });
        });
        req.on('timeout', () => { req.destroy(new Error('timeout')); });
        req.on('error', err => reject(err));
    });
}
