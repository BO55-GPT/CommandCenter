# Command Center

**Your PC. Your devices. One command center.**

[![Windows build](https://github.com/BO55-GPT/CommandCenter/actions/workflows/build.yml/badge.svg)](https://github.com/BO55-GPT/CommandCenter/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/BO55-GPT/CommandCenter?include_prereleases)](https://github.com/BO55-GPT/CommandCenter/releases)
[![License](https://img.shields.io/badge/license-MIT-647579)](LICENSE)

[Русская инструкция](README.ru.md) · [Download for Windows](https://github.com/BO55-GPT/CommandCenter/releases) · [Security](SECURITY.md)

Turn a spare tablet into a second screen for your Windows PC. Watch real hardware readings, exchange files over your LAN and check Codex limits. Free and open source.

![Live hardware dashboard with private fields hidden](docs/public.png)

## Start on Windows

1. Download the Windows x64 ZIP and its SHA-256 file from Releases. Compare the digest using Get-FileHash in PowerShell. Extract the entire folder and run CommandCenter.exe. Keep _internal beside the executable. This beta is unsigned. No Python installation or elevated privileges are needed for the portable build.
2. Open AirLink and choose Pair device. Use a phone or tablet on the same trusted private IPv4 network. Compare the certificate fingerprint in the PC dialog with the browser's certificate information. The local certificate is self-signed. If you cannot verify it, stop. Scan the QR code or use the displayed address and eight digits within two minutes. Use a new code for every device.
3. In Safari use Share → Add to Home Screen. A separate web app may require pairing again. Tap the sliders to select a profile, reorder or widen widgets and choose OLED or reduced frame rate. Full screen requests a screen wake lock when supported. Browser and system power settings can interrupt it.
4. Closing the window keeps the PC server in the tray. Exit through its tray menu before replacing the program. For the English preview, choose English / Русский in Settings. Some messages, units, detailed reports and the tray remain in Russian.

![Tablet layout with private fields hidden](docs/ipad.png)

## What is measured

One shared sampler tracks CPU threads, clock estimates, RAM, swap, network traffic, disk throughput and the first NVIDIA GPU via NVML. Sensors includes temperature, power, read-only processes, inventory and adapter totals. Windows storage counters and existing LibreHardwareMonitor or OpenHardwareMonitor WMI providers are optional. No drivers are installed. Missing readings stay unavailable. Other GPUs may appear in inventory or WMI. Dedicated live AMD, Intel and multi-GPU selection are not included.

The dashboard retains up to one hour of one-second samples and 24 hours of minute averages in memory. Long periods use completed minutes. Click a chart to inspect statistics or export CSV. Eight local profiles support visibility, order, full-width widgets and JSON exchange. History starts again on launch.

The optional [PresentMon console](https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md) must be available as PresentMon.exe on PATH with ETW access. On the PC select a running process in Game sessions. Recording ends on process exit or manual stop. The last eight reports are local. FPS is 1000 divided by mean frame duration in milliseconds. Lows use the slowest 1% and 0.1% of durations, rounded up to whole frames. Frame data can include multiple swap chains. Actual game capture and automatic game detection are not verified. Automatic profile switching is not included.

The [Codex App Server](https://developers.openai.com/codex/app-server/) supplies 300-minute and 10080-minute windows through account/rateLimits/read when a signed-in CLI is present. The app polls every five minutes and displays recent readings. Manual mode accepts remaining percent and local reset time. No sign-in is required for the rest of the app.

## AirLink

Pick a recipient and send files, text, code, prompts or HTTP(S) links. Multiple files upload sequentially, up to 4 GiB each. Two uploads can run concurrently. TLS protects transport. The server checks length and computes SHA-256 as it streams. Browser digest comparison is limited to 32 MiB when Web Crypto is available. Downloads over 96 MiB use the browser download manager. A completed upload means the PC stored the data. The recipient still needs to download it. Keep the PC on and keep mobile uploads in the foreground.

PC downloads default to Downloads/AirLink. Settings controls the folder, trusted clients, optional clipboard replacement and alert thresholds. Files are never launched automatically. Clear history removes all transfer records and queued server copies, including those for other devices. It preserves files saved to the Windows download folder. History is trimmed to 1000 entries every 100 transfers. Local data lives under %LOCALAPPDATA%/CommandCenter. Do not share that folder.

## Battery Hub and local API

On the PC open Sensors → Batteries and issue a dedicated key. In iOS Shortcuts use Get Battery Level, then Get Contents of URL. Choose POST at the displayed HTTPS origin plus /api/battery. Set Authorization to the entire Bearer value shown once by the PC. Supply a JSON number called level from the first action (0–100), optionally a boolean charging. Run the shortcut on a charger or battery automation. Keys can only submit battery readings. Revoke a key from the device history. The last 144 reports per name are in memory. The API was tested locally. Shortcuts may reject a self-signed certificate. Physical iOS, Watch and AirPods reporting has not been validated.

The web client uses same-origin JSON and HttpOnly cookies. Mutations except battery reports require X-Center with value 1. GET /api/hello reports pairing state. POST /api/login accepts name and a one-time code on LAN. GET /api/state takes span in seconds and since in Unix milliseconds. GET /api/messages accepts before as a numeric message ID. POST /api/text accepts dst, kind and content. POST /api/upload/{dst} accepts application/octet-stream with Content-Length and URL-encoded X-Name. GET /api/file/{id} returns an attachment to a participant. GET /api/inspector and /api/report/{index} are PC-only. Internal endpoints can change between betas.

## FAQ and troubleshooting

**Does it require internet?** Monitoring and transfers are local. Codex limits require the CLI's online service. Source installation needs package downloads.

**Phone cannot connect?** Check that both devices are on the same non-isolated network. Restart the tray app after an address change. Windows firewall policy can prevent incoming connections. Do not disable protection or forward port 8765. The local control window remains available on loopback. Startup errors are logged in center.log.

**No sensor or FPS?** Hardware, drivers and user permissions limit availability. No external monitoring software is bundled. The beta has been tested on one Windows system and Edge at desktop and mobile viewport sizes. Real iOS and Android devices, continuous 24-hour use and the maximum transfer size are unverified.

## Build and contribute

Use Windows x64 with Python 3.12. Double-click start.bat for source mode. For an isolated build run these PowerShell commands in the repository.

~~~powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt pyinstaller==6.22.3
.\.venv\Scripts\python.exe -m unittest -v test_center
.\.venv\Scripts\python.exe build.py
~~~

The build script packages the app, scans for local paths and unpackages the ZIP for a smoke test. CI builds artifacts on main and version tags. See [Contributing](CONTRIBUTING.md), [release notes](CHANGELOG.md) and [third-party notices](THIRD_PARTY_NOTICES.md). Design review used [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky.

Support the developer by reporting reproducible bugs or contributing a translation. All features are free.
