const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { Plugins, Actions, log } = require('./utils/plugin');

log('Codex Usage plugin process started');

const BASE_IMAGE = path.join(__dirname, '..', 'images', 'icon.png');
const RENDER_SCRIPT = path.join(__dirname, 'render.ps1');
const RENDER_OUT = path.join(__dirname, '..', 'images', 'rendered.png');
const CACHE_DIR = path.join(process.env.LOCALAPPDATA || os.homedir(), 'soomfon-codex-usage');
const CACHE_FILE = path.join(CACHE_DIR, 'rate-limit-cache.json');
const ROTATE_MS = 5 * 60_000;
const STALE_AFTER_SEC = 15 * 60;
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

// Stream Controller launches its bundled Node with a deliberately small PATH,
// so the `codex` command that works in an interactive terminal is usually not
// visible here. Prefer the user override, then locate Codex Desktop's bundled
// CLI in its MSIX package, and finally fall back to a normal PATH lookup.
function resolveCodexBin() {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN;

  // Codex Desktop installs versioned CLIs beneath LocalAppData. The unversioned
  // entry point can lag behind the Desktop app after an update, so prefer the
  // most recently installed version that exposes the current account API.
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const desktopBinRoot = path.join(localAppData, 'OpenAI', 'Codex', 'bin');
  const desktopBin = path.join(desktopBinRoot, 'codex.exe');
  try {
    const desktopBins = fs.readdirSync(desktopBinRoot)
      .map((name) => path.join(desktopBinRoot, name, 'codex.exe'))
      .filter((executable) => fs.existsSync(executable))
      .map((executable) => ({ executable, modifiedAt: fs.statSync(executable).mtimeMs }))
      .sort((a, b) => b.modifiedAt - a.modifiedAt);
    if (desktopBins.length) return desktopBins[0].executable;
  } catch {}
  if (fs.existsSync(desktopBin)) return desktopBin;

  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const windowsApps = path.join(programFiles, 'WindowsApps');
  try {
    const packages = fs.readdirSync(windowsApps)
      .filter((name) => /^OpenAI\\.Codex_.*_x64__2p2nqsd0c76g0$/i.test(name))
      .sort()
      .reverse();
    for (const packageName of packages) {
      const executable = path.join(windowsApps, packageName, 'app', 'resources', 'codex.exe');
      if (fs.existsSync(executable)) return executable;
    }
  } catch {}

  const nvmRoot = process.env.NVM_HOME || 'C:\\nvm4w';
  const npmCodex = path.join(
    nvmRoot,
    'nodejs',
    'node_modules',
    '@openai',
    'codex',
    'node_modules',
    '@openai',
    'codex-win32-x64',
    'vendor',
    'x86_64-pc-windows-msvc',
    'bin',
    'codex.exe',
  );
  return fs.existsSync(npmCodex) ? npmCodex : 'codex';
}

function readCache() {
  return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
}

function writeCache(value) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(value));
}

function field(object, ...names) {
  for (const name of names) if (object && object[name] != null) return object[name];
  return undefined;
}

function normaliseWindow(window) {
  if (!window) return null;
  const used = Number(field(window, 'usedPercent', 'used_percent'));
  const minutes = Number(field(window, 'windowDurationMins', 'windowMinutes', 'window_duration_mins', 'window_minutes'));
  const rawReset = field(window, 'resetsAt', 'resetAt', 'resets_at', 'reset_at');
  const reset = typeof rawReset === 'string' && !/^\d+(\.\d+)?$/.test(rawReset)
    ? Math.floor(Date.parse(rawReset) / 1000)
    : Number(rawReset);
  return Number.isFinite(used) && Number.isFinite(minutes) && Number.isFinite(reset)
    ? { left: Math.max(0, 100 - used), minutes, reset }
    : null;
}

function selectWindows(result) {
  // Codex has used both a single snapshot and a limit-id keyed collection
  // across app-server versions. Accept either shape.
  const rateLimits = result?.rateLimits || result?.rate_limits || result;
  const snapshots = Array.isArray(rateLimits)
    ? rateLimits
    : rateLimits?.primary || rateLimits?.secondary
      ? [rateLimits]
      : Object.values(rateLimits || {});
  const windows = snapshots.flatMap((snapshot) => [
    normaliseWindow(snapshot.primary),
    normaliseWindow(snapshot.secondary),
  ]).filter(Boolean);
  const fiveHour = windows.find((window) => Math.abs(window.minutes - 300) <= 5) || windows[0];
  const sevenDay = windows.find((window) => Math.abs(window.minutes - 10080) <= 60) || windows.find((window) => window !== fiveHour) || fiveHour;
  if (!fiveHour || !sevenDay) throw new Error('no usable rate-limit windows');
  return { fiveHour, sevenDay };
}

function readAccountUsageFromCodex(executable) {
  return new Promise((resolve, reject) => {
    log(`usage refresh: starting ${executable}`);
    let settled = false;
    let stdout = '';
    let rateLimits;
    let tokenUsage;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      child.kill();
      error ? reject(error) : resolve(result);
    };
    let child;
    try {
      child = spawn(executable, ['app-server', '--listen', 'stdio://'], { windowsHide: true });
    } catch (error) {
      reject(error);
      return;
    }
    const timeout = setTimeout(() => finish(new Error('Codex usage request timed out')), 15_000);
    child.on('error', (error) => {
      const startError = new Error(`could not start ${executable}: ${error.message}`);
      startError.code = error.code;
      finish(startError);
    });
    child.on('exit', (code, signal) => {
      if (!settled) finish(new Error(`Codex app-server exited before responding (code=${code}, signal=${signal})`));
    });
    child.stderr.on('data', (data) => log(`codex app-server: ${data.toString().trim()}`));
    child.stdout.on('data', (data) => {
      stdout += data.toString();
      const lines = stdout.split(/\r?\n/);
      stdout = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id === 1) {
          log('usage refresh: initialized; requesting account usage');
          // This notification completes the app-server handshake. Recent
          // Codex builds may defer normal RPC handling until it arrives.
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized', params: {} }) + '\n');
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read', params: {} }) + '\n');
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'account/usage/read', params: null }) + '\n');
        } else if (message.id === 2) {
          log('usage refresh: received rate-limit response');
          if (message.error) finish(new Error(message.error.message || 'Codex usage request failed'));
          else {
            rateLimits = message.result;
            if (tokenUsage !== undefined) finish(null, { rateLimits, tokenUsage });
          }
        } else if (message.id === 3) {
          log('usage refresh: received token-activity response');
          if (message.error) finish(new Error(message.error.message || 'Codex token-activity request failed'));
          else {
            tokenUsage = message.result;
            if (rateLimits !== undefined) finish(null, { rateLimits, tokenUsage });
          }
        }
      }
    });
    child.stdin.write(JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { clientInfo: { name: 'soomfon-codex-usage', version: '1.0.3' }, capabilities: {} },
    }) + '\n');
  });
}

async function refreshCache() {
  const executable = resolveCodexBin();
  let accountUsage;
  try {
    accountUsage = await readAccountUsageFromCodex(executable);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;

    const retryExecutable = resolveCodexBin();
    if (retryExecutable === executable) throw error;
    log(`usage refresh: retrying with ${retryExecutable}`);
    accountUsage = await readAccountUsageFromCodex(retryExecutable);
  }

  const windows = selectWindows(accountUsage.rateLimits);
  const lifetimeTokens = findLifetimeTokens(accountUsage.tokenUsage);
  if (lifetimeTokens === undefined) throw new Error('no lifetime token total in account usage response');
  writeCache({
    generatedAt: Math.floor(Date.now() / 1000),
    fiveHourLeftPct: windows.fiveHour.left,
    sevenDayLeftPct: windows.sevenDay.left,
    fiveHourResetsAt: windows.fiveHour.reset,
    sevenDayResetsAt: windows.sevenDay.reset,
    lifetimeTokens,
  });
}

function isStale(cache) {
  return !Number.isFinite(Number(cache.generatedAt)) || Math.floor(Date.now() / 1000) - Number(cache.generatedAt) > STALE_AFTER_SEC;
}

function formatCountdown(seconds) {
  const hours = Math.floor(seconds / 3600);
  if (seconds > 24 * 3600) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h`;
  }

  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function findLifetimeTokens(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 4) return undefined;
  const direct = field(value, 'lifetimeTokens', 'lifetimeTokenCount', 'totalTokens', 'totalTokenCount', 'tokensTotal');
  if (Number.isFinite(Number(direct)) && Number(direct) >= 0) return Number(direct);
  for (const [key, child] of Object.entries(value)) {
    // Daily buckets are a breakdown, not the account total shown by Codex.
    if (/^(daily|buckets|activity|days)/i.test(key)) continue;
    const total = findLifetimeTokens(child, depth + 1);
    if (total !== undefined) return total;
  }
  return undefined;
}

const sevenDaySlide = {
  label: '7D LEFT',
  value: (cache) => `${Number(cache.sevenDayLeftPct).toFixed(0)}%${isStale(cache) ? '*' : ''}`,
};
const resetSlide = {
  label: 'RESET IN',
  value: (cache) => {
    const reset = Number(cache.sevenDayResetsAt);
    if (!Number.isFinite(reset)) throw new Error('no reset timestamps');
    const seconds = reset - Math.floor(Date.now() / 1000);
    return seconds <= 0 ? (isStale(cache) ? 'stale' : 'now') : formatCountdown(seconds);
  },
};

function formatTokens(tokens) {
  if (!Number.isFinite(tokens) || tokens < 0) return 'N/A';
  const n = Math.round(tokens);
  if (n >= 1e9) {
    const scaled = Math.round((n / 1e9) * 10) / 10;
    return `${scaled % 1 === 0 ? Math.round(scaled) : scaled}B`;
  }
  const millions = Math.round(n / 1e6);
  if (millions >= 1000) return '1B';
  if (n >= 1e6) return `${millions}M`;
  const thousands = Math.round(n / 1e3);
  if (thousands >= 1000) return '1M';
  if (n >= 1e3) return `${thousands}K`;
  return `${n}`;
}

const tokensSlide = {
  label: 'TOKENS TOTAL',
  value: (cache) => `${formatTokens(Number(cache.lifetimeTokens))}${isStale(cache) ? '*' : ''}`,
};

const SLIDES = [
  sevenDaySlide,
  resetSlide,
  tokensSlide,
];

function renderImage(label, value) {
  fs.rmSync(RENDER_OUT, { force: true });
  const result = spawnSync(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RENDER_SCRIPT, '-Label', label, '-Value', value, '-BasePath', BASE_IMAGE, '-OutPath', RENDER_OUT], { windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(`render.ps1 failed: ${result.error || result.stderr}`);
  return 'data:image/png;base64,' + fs.readFileSync(RENDER_OUT).toString('base64');
}

const plugin = new Plugins();
const contexts = new Set();
let slideIndex = 0;
let rotateTimer = null;
let refreshing = null;
let lastRefreshError = null;

function refreshStatus(error) {
  const message = String(error?.message || error || '').toLowerCase();
  if (message.includes('authentication') || message.includes('unauthorized')) return 'AUTH';
  if (message.includes('timed out')) return 'TIMEOUT';
  if (message.includes('could not start') || message.includes('enoent')) return 'NO CLI';
  if (message.includes('no usable')) return 'FORMAT';
  return 'ERROR';
}

function renderCurrentSlide() {
  const slide = SLIDES[slideIndex];
  try {
    const image = renderImage(slide.label, slide.value(readCache()));
    for (const context of contexts) plugin.setImage(context, image);
  } catch (error) {
    log(`renderCurrentSlide: ${error.message}`);
    try {
      const image = renderImage(lastRefreshError ? 'CODEX' : slide.label, lastRefreshError ? refreshStatus(lastRefreshError) : 'WAIT');
      for (const context of contexts) plugin.setImage(context, image);
    } catch (renderError) { log(`n/a render: ${renderError.message}`); }
  }
}

function refreshAndRender() {
  if (!refreshing) {
    refreshing = refreshCache()
      .then(() => { lastRefreshError = null; })
      .catch((error) => {
        lastRefreshError = error;
        log(`refreshCache: ${error.message}`);
      })
      .finally(() => { refreshing = null; });
  }
  renderCurrentSlide();
  refreshing.then(renderCurrentSlide);
}

function startRotation() {
  if (rotateTimer) clearInterval(rotateTimer);
  rotateTimer = setInterval(() => {
    slideIndex = (slideIndex + 1) % SLIDES.length;
    refreshAndRender();
  }, ROTATE_MS);
}

plugin.weekly = new Actions({
  _willAppear({ context }) {
    contexts.add(context);
    refreshAndRender();
    startRotation();
  },
  _willDisappear({ context }) { contexts.delete(context); },
  keyDown() {
    slideIndex = (slideIndex + 1) % SLIDES.length;
    renderCurrentSlide();
    refreshAndRender();
    startRotation();
  },
});
