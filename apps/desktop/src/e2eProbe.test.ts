import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import * as path from "node:path";
import { it } from "vite-plus/test";
const run = (label: string, cmd: string, timeout = 240_000) => {
  const t = Date.now();
  const r = spawnSync("pwsh", ["-NoProfile", "-Command", cmd], { timeout, maxBuffer: 1 << 28 });
  const clean = (b: Buffer | null) => (b ?? Buffer.alloc(0)).toString("utf8").replaceAll("\0", "").slice(-3500);
  console.log(`### ${label} exit=${r.status} ${Date.now() - t}ms\n${clean(r.stdout)}\n${clean(r.stderr)}`);
};
it("probe", { timeout: 1_500_000 }, () => {
  run("os", "Get-ComputerInfo OsName,OsVersion,HyperVisorPresent,CsProcessors | fl; whoami; query session; [Environment]::UserInteractive; Get-Process | select -Unique ProcessName | ft -HideTableHeaders | Out-String -Width 80");
  run("tools", "Get-Command cargo,wsl,opencode,docker,gh,python -EA SilentlyContinue | ft Name,Source");
  run("wsl features", "dism /online /get-featureinfo /featurename:Microsoft-Windows-Subsystem-Linux | sls State; dism /online /get-featureinfo /featurename:VirtualMachinePlatform | sls State; wsl --status; wsl --version; wsl -l -v");
  run("wsl enable", "dism /online /enable-feature /featurename:Microsoft-Windows-Subsystem-Linux /all /norestart; echo rc=$LASTEXITCODE; Get-Service lxss*,wsl* | ft Name,Status; Start-Service LxssManager -EA Continue");
  run("wsl install", "wsl --install --no-distribution --web-download; echo rc=$LASTEXITCODE; wsl --version; Get-Service lxss*,wsl* | ft Name,Status", 400_000);
  run("rootfs", "curl.exe -fsSL -o $env:TEMP\\u.tar.gz https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.3-base-amd64.tar.gz; (gi $env:TEMP\\u.tar.gz).Length; wsl --import Ubuntu C:\\wslu $env:TEMP\\u.tar.gz --version 1; echo rc=$LASTEXITCODE; wsl -l -v; wsl -d Ubuntu -- uname -a", 300_000);
  run("wsl2", "wsl --import Ubuntu2 C:\\wslu2 $env:TEMP\\u.tar.gz --version 2; echo rc=$LASTEXITCODE; wsl -l -v; wsl -d Ubuntu2 -- uname -a", 300_000);
  const root = path.resolve("../..");
  run("bundle", `cd '${root}'; vp run build:desktop:bundle 2>&1 | select -Last 25`, 600_000);
  console.log("bundle files", existsSync("dist-electron/main.cjs"), existsSync(path.join(root, "apps/server/dist/bin.mjs")), existsSync(path.join(root, "apps/web/dist/index.html")));
});
