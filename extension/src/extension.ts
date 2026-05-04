import * as vscode from 'vscode';
import * as http from 'http';

type BridgeState = {
    isPlaying: boolean;
    isPaused: boolean;
    isCompiling: boolean;
} | null;

const CMD = {
    play: 'unityQuickplay.play',
    stop: 'unityQuickplay.stop',
    pause: 'unityQuickplay.pause',
    toggle: 'unityQuickplay.toggle',
};

let pollTimer: NodeJS.Timeout | undefined;
let playItem: vscode.StatusBarItem;
let stopItem: vscode.StatusBarItem;
let pauseItem: vscode.StatusBarItem;
let lastState: BridgeState = null;
let lastReachable: boolean | null = null;

export function activate(context: vscode.ExtensionContext) {
    playItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 102);
    playItem.command = CMD.play;
    playItem.text = '$(debug-start)';
    context.subscriptions.push(playItem);

    stopItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 101);
    stopItem.command = CMD.stop;
    stopItem.text = '$(debug-stop)';
    context.subscriptions.push(stopItem);

    pauseItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    pauseItem.command = CMD.pause;
    pauseItem.text = '$(debug-pause)';
    context.subscriptions.push(pauseItem);

    context.subscriptions.push(
        vscode.commands.registerCommand(CMD.play, () => callBridge('play')),
        vscode.commands.registerCommand(CMD.stop, () => callBridge('stop')),
        vscode.commands.registerCommand(CMD.pause, () => callBridge('pause')),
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
    if (show) {
        playItem.show();
        stopItem.show();
        pauseItem.show();
    } else {
        playItem.hide();
        stopItem.hide();
        pauseItem.hide();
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
    try {
        const body = await httpGet('state', 1500);
        lastState = parseState(body);
        lastReachable = true;
    } catch {
        lastState = null;
        lastReachable = false;
    }
    renderButtons();
}

function parseState(body: string): BridgeState {
    const out: Record<string, boolean> = {};
    for (const part of body.split(';')) {
        const [k, v] = part.split('=');
        if (k && v) out[k.trim()] = v.trim().toLowerCase() === 'true';
    }
    if (!('isPlaying' in out)) return null;
    return {
        isPlaying: !!out['isPlaying'],
        isPaused: !!out['isPaused'],
        isCompiling: !!out['isCompiling'],
    };
}

function renderButtons() {
    const errorBg = new vscode.ThemeColor('statusBarItem.errorBackground');
    const warnBg = new vscode.ThemeColor('statusBarItem.warningBackground');

    if (lastReachable === false) {
        const tooltip = `Unity offline (${config().get<string>('host', 'localhost')}:${config().get<number>('port', 17777)})`;
        for (const item of [playItem, stopItem, pauseItem]) {
            item.backgroundColor = errorBg;
            item.tooltip = tooltip;
        }
        return;
    }

    const s = lastState;
    if (!s) {
        for (const item of [playItem, stopItem, pauseItem]) {
            item.backgroundColor = undefined;
            item.tooltip = 'Unity Quickplay';
        }
        return;
    }

    playItem.backgroundColor = s.isPlaying ? warnBg : undefined;
    playItem.tooltip = s.isPlaying ? 'Unity is playing' : 'Enter Play Mode';

    stopItem.backgroundColor = undefined;
    stopItem.tooltip = s.isPlaying ? 'Exit Play Mode' : 'Stop (already stopped)';

    pauseItem.backgroundColor = s.isPaused ? warnBg : undefined;
    pauseItem.tooltip = s.isPaused ? 'Unity is paused' : 'Toggle Pause';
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
