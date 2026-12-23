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
it("a stuck tunnel is named after three minutes on Windows", { timeout: 900_000 }, async () => {
  log("os", os.version(), os.release(), process.version);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-tunnel-"));
  const home = path.join(dir, "home"), proj = path.join(dir, "proj");
  fs.mkdirSync(proj); fs.mkdirSync(path.join(home, "userdata", "secrets"), { recursive: true });
  const exe = path.join(dir, "cloudflared.exe");
  spawnSync("curl.exe", ["-fsSL", "-o", exe, "https://github.com/cloudflare/cloudflared/releases/download/2026.10.4/cloudflared-windows-amd64.exe"]);
  log("cloudflared", spawnSync(exe, ["--version"]).stdout.toString().trim());
  const hosts = path.join(process.env.SystemRoot!, "System32", "drivers", "etc", "hosts");
  const saved = fs.readFileSync(hosts, "utf8");
  fs.writeFileSync(hosts, `${saved}\r\n127.0.0.1 region1.v2.argotunnel.com\r\n127.0.0.1 region2.v2.argotunnel.com\r\n`);
  spawnSync("ipconfig", ["/flushdns"]);
  const socks = new Set<net.Socket>();
  let accepted = 0;
  const edge = () => new Promise<net.Server>((r) => { const s = net.createServer((c) => { accepted++; socks.add(c); c.on("error", () => {}); c.on("close", () => socks.delete(c)); }); s.listen(7844, "127.0.0.1", () => r(s)); });
  let listener = await edge();
  const port = await freePort();
  const config = { providerKind: "cloudflare_tunnel", connectorToken: Buffer.from(JSON.stringify({ a: "0".repeat(32), t: "11111111-2222-4333-8444-555555555555", s: Buffer.alloc(32, 7).toString("base64") })).toString("base64"), tunnelId: "11111111-2222-4333-8444-555555555555" };
  const secret = (n: string, v: unknown) => fs.writeFileSync(path.join(home, "userdata", "secrets", `${n}.bin`), JSON.stringify(v));
  secret("cloud-endpoint-runtime-config", config);
  secret("cloud-endpoint-confirmed-origin", { config, origin: { localHttpHost: "127.0.0.1", localHttpPort: port } });
  let server: ChildProcess | undefined;
  try {
    const started = Date.now();
    const s = await startServer(home, proj, port, { T3CODE_CLOUDFLARED_PATH: exe });
    server = s.child;
    log("server up on", port);
    const issued = await cli(home, ["auth", "session", "issue", "--token-only"]);
    const token = issued.out.trim().split(/\s+/).at(-1)!;
    log("token issued", issued.code, token.length > 10, issued.code ? issued.err.slice(-600) : "");
    const at = () => Math.round((Date.now() - started) / 1000);
    const check = async (label: string) => {
      const r = await fetch(`http://127.0.0.1:${port}/api/connect/reachability`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
      log(`CHECK ${label} at=${at()}s http=${r.status} edgeAccepts=${accepted}`, await r.text());
    };
    const waitTo = (sec: number) => sleep(Math.max(0, started + sec * 1000 - Date.now()));
    await waitTo(30); await check("early");
    await waitTo(120); await check("mid");
    await waitTo(170); await check("before-3min");
    await waitTo(240); await check("stalled");
    log("cloudflared processes", spawnSync("tasklist", ["/FI", "IMAGENAME eq cloudflared.exe", "/FO", "CSV", "/NH"]).stdout.toString().trim());
    await new Promise<void>((r) => { listener.close(() => r()); for (const c of socks) c.destroy(); });
    await check("edge-closed");
    listener = await edge();
    await sleep(1500); await check("edge-back");
    fs.writeFileSync(hosts, saved); spawnSync("ipconfig", ["/flushdns"]);
    await check("real-edge-made-up-token");
    const interesting = s.o.text.split("\n").filter((l) => /tunnel|cloudflare|T3 Connect|Wait a|Check relay|stuck/i.test(l)).map((l) => l.slice(0, 260));
    log("SERVER LOG\n" + interesting.slice(-60).join("\n"));
    const logs = path.join(home, "userdata", "logs");
    log("logs dir", fs.existsSync(logs) ? fs.readdirSync(logs) : "none");
    const rc = fs.existsSync(logs) ? fs.readdirSync(logs, { recursive: true }).map(String).find((f) => /relay-client\.ndjson$/.test(f)) : undefined;
    if (rc) log("relay-client.ndjson tail\n" + fs.readFileSync(path.join(logs, rc), "utf8").split("\n").slice(-6).map((l) => l.slice(0, 400)).join("\n"));
  } finally {
    fs.writeFileSync(hosts, saved);
    if (server) kill(server);
    listener.close(); for (const c of socks) c.destroy();
  }
});
