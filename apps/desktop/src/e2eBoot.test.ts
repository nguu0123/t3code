import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "vite-plus/test";

const T0 = Date.now();
const log = (...a: unknown[]) =>
  console.log(`[e2e +${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async <A>(what: string, read: () => A | undefined | Promise<A | undefined>, ms = 60_000): Promise<A> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await Promise.resolve().then(read).catch(() => undefined);
    if (v !== undefined && v !== false) return v as A;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${what}`);
};
const freePort = () => new Promise<number>((r) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
const BIN = path.resolve("src/bin.ts");
const cleanEnv = (extra: Record<string, string>) => {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(T3CODE_|VITEST|VITE_|NODE_OPTIONS|NODE_ENV|GITHUB_|ACTIONS_)/.test(k)) e[k] = v;
  return { ...e, T3CODE_TELEMETRY_ENABLED: "false", T3CODE_NO_BROWSER: "true", ...extra };
};
const cli = (home: string, args: string[], timeout = 90_000) => new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
  const c = spawn(process.execPath, [BIN, ...args, "--base-dir", home], { env: cleanEnv({}), windowsHide: true });
  let out = "", err = "";
  c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d));
  const t = setTimeout(() => c.kill(), timeout);
  c.once("close", (code) => { clearTimeout(t); resolve({ code, out, err }); });
});
const startServer = async (home: string, cwd: string, port: number, extra: Record<string, string> = {}) => {
  const c = spawn(process.execPath, [BIN, "serve", "--host", "127.0.0.1", "--port", String(port), "--base-dir", home], { cwd, windowsHide: true, env: cleanEnv({ T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD: "true", ...extra }) });
  const o = { text: "" };
  c.stdout.on("data", (d) => (o.text += d)); c.stderr.on("data", (d) => (o.text += d));
  await until("server to answer", async () => (await fetch(`http://127.0.0.1:${port}/.well-known/t3/environment`)).ok || undefined, 90_000)
    .catch((e) => { log("server output", o.text.slice(-3000)); throw e; });
  return { child: c, o };
};
const kill = (c: ChildProcess) => { if (c.pid && c.exitCode === null) spawnSync("taskkill", ["/F", "/T", "/PID", String(c.pid)]); };
import { createRequire } from "node:module";
import { chromium, type Browser, type Page } from "playwright-core";
const ROOT = path.resolve("../..");
const DESK = process.cwd();
const emit = (name: string, buf: Buffer) => {
  const b = buf.toString("base64");
  const n = Math.ceil(b.length / 6000);
  for (let i = 0; i < n; i++) console.log(`@@IMG ${name} ${i + 1}/${n} ${b.slice(i * 6000, (i + 1) * 6000)}`);
};
const ps = (cmd: string, timeout = 60_000) => spawnSync("pwsh", ["-NoProfile", "-Command", cmd], { timeout }).stdout?.toString().trim() ?? "";
const screen = (name: string) => {
  const f = path.join(os.tmpdir(), `${name}.jpg`);
  ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; $g=[Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save('${f}',[Drawing.Imaging.ImageFormat]::Jpeg)`);
  if (fs.existsSync(f)) emit(name, fs.readFileSync(f)); else log("no screen capture", name);
};
const build = (env: Record<string, string>) => {
  const t = Date.now();
  const r = spawnSync("vp", ["run", "build:desktop:bundle"], { cwd: ROOT, shell: true, env: { ...process.env, NODE_ENV: "", VITEST: "", ...env }, maxBuffer: 1 << 28, timeout: 500_000 });
  log("build", env, "exit", r.status, `${Date.now() - t}ms`);
  if (r.status !== 0) log(r.stdout.toString().slice(-2500), r.stderr.toString().slice(-1500));
};
const FIX = path.join(ROOT, "scripts/fixtures/desktop-launch/statev2.sqlite");
const profile = (name: string, o: { fixture?: boolean; client?: object; desktop?: object }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `e2e-${name}-`)), ud = path.join(dir, "t3", "userdata");
  fs.mkdirSync(ud, { recursive: true });
  for (const d of ["roaming", "local"]) fs.mkdirSync(path.join(dir, d));
  if (o.fixture) fs.copyFileSync(FIX, path.join(ud, "statev2.sqlite"));
  if (o.client) fs.writeFileSync(path.join(ud, "client-settings.json"), JSON.stringify(o.client));
  if (o.desktop) fs.writeFileSync(path.join(ud, "desktop-settings.json"), JSON.stringify(o.desktop));
  return dir;
};
const electronExe = createRequire(path.join(DESK, "package.json"))("electron") as unknown as string;
const launch = async (dir: string) => {
  const c = spawn(electronExe, ["dist-electron/main.cjs", "--no-sandbox", "--remote-debugging-port=0"], { cwd: DESK, env: cleanEnv({ T3CODE_HOME: path.join(dir, "t3"), APPDATA: path.join(dir, "roaming"), LOCALAPPDATA: path.join(dir, "local"), T3CODE_DISABLE_AUTO_UPDATE: "true" }) });
  const t = Date.now(); let err = "";
  c.stderr.on("data", (d) => (err += d)); c.stdout.on("data", (d) => (err += d));
  const ws = await until("DevTools", () => /DevTools listening on (ws:\/\/\S+)/.exec(err)?.[1], 60_000).catch((e) => { log(err.slice(-2000)); throw e; });
  return { c, t, ws, err: () => err };
};
const firstPage = async (b: Browser) => until("a window", () => b.contexts()[0]?.pages()[0], 90_000);
const SUSPEND = (parent: number, secs: number) => `
Add-Type -Name N -Namespace W -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);'
$end=(Get-Date).AddSeconds(40)
while((Get-Date) -lt $end){ $p=Get-CimInstance Win32_Process -Filter "Name='electron.exe' and ParentProcessId=${parent}" | ? { $_.CommandLine -match 'bin.mjs' } | select -First 1; if($p){break}; Start-Sleep -Milliseconds 60 }
if(!$p){'no backend found'; exit}
$h=(Get-Process -Id $p.ProcessId).Handle; [void][W.N]::NtSuspendProcess($h); "suspended $($p.ProcessId)"; Start-Sleep -Seconds ${secs}; [void][W.N]::NtResumeProcess($h); 'resumed'`;
const SNAP = `(() => { const p = document.getElementById("boot-shell-progress"); return { shell: !!document.getElementById("boot-shell"), hidden: p ? p.hidden : null, text: p && !p.hidden ? p.innerText.replace(/\\s+/g, " ").trim() : "", at: Math.round(performance.now() / 100) / 10 }; })()`;
const runCase = async (name: string, prof: Parameters<typeof profile>[1], hold: number, shots: number[], endAfter: number, reuse?: string) => {
  const dir = reuse ?? profile(name, prof);
  if (prof.client) fs.writeFileSync(path.join(dir, "t3", "userdata", "client-settings.json"), JSON.stringify(prof.client));
  const a = await launch(dir);
  let holder = "";
  if (hold) { const h = spawn("pwsh", ["-NoProfile", "-Command", SUSPEND(a.c.pid!, hold)]); h.stdout.on("data", (d) => { holder += d; log(`<${name}>`, String(d).trim()); }); }
  const b = await chromium.connectOverCDP(a.ws);
  try {
    const errors: string[] = [];
    const page = await firstPage(b); page.on("pageerror", (e) => errors.push(String(e)));
    let last = "", left = [...shots], opened = 0;
    while (Date.now() - a.t < endAfter * 1000) {
      const s: any = await page.evaluate(SNAP).catch(() => null);
      if (s) {
        const key = `${s.shell}|${s.hidden}|${s.text}`;
        if (key !== last) { log(`<${name}>`, s); last = key; }
        if (s.shell && left.length && s.at >= left[0]!) { emit(`${name}-${left[0]}s`, await page.screenshot()); left.shift(); }
        if (!s.shell && !opened) opened = Date.now();
        if (opened && Date.now() - opened > 2500) break;
      }
      await sleep(200);
    }
    log(`<${name}> END opened=${opened ? ((opened - a.t) / 1000).toFixed(1) + "s" : "no"} windows=${b.contexts()[0]!.pages().length} pageErrors=${JSON.stringify(errors)} holder=${holder.replace(/\s+/g, " ")}`);
    emit(`${name}-end`, await page.screenshot());
  } catch (e) { log(`<${name}> ERROR`, String(e).slice(0, 500), a.err().slice(-800)); }
  finally { await b.close().catch(() => {}); kill(a.c); await sleep(1500); }
  return dir;
};
it("the loading screen on Windows", { timeout: 1_200_000 }, async () => {
  log("os", os.version(), os.release());
  build({});
  const home = await runCase("first", { fixture: true }, 0, [], 45);
  await runCase("held-en", {}, 16, [4, 7, 12], 60, home);
  await runCase("normal", {}, 0, [], 30, home);
  await runCase("held-de", { client: { language: "de" } }, 13, [9], 60, home);
  await runCase("local-off", { desktop: { localEnvironmentEnabled: false } }, 0, [], 14);
});
