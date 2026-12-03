# PeakTalk

Control a **Puffco Peak Pro** over Bluetooth, share remote control via QR code or link, and run hands-free **Voice & Dab Sommelier** commands from your browser or Meta glasses.

**Web App:** https://peaktalkweb.netlify.app/

- **Android, Mac, Windows, Linux:** open the link in Chrome, Edge, or Brave for direct Bluetooth.
- **iPhone (Direct Bluetooth):** open the link in [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055), Path Browser, or LabLink.
- **iPhone (Remote Control in Safari):** friends can scan a PeakTalk Host QR code with their normal Camera app to open the web app in Safari and auto-connect—no app install or Web Bluetooth required.
- Close the official Puffco app first; the Peak Pro accepts one Bluetooth connection at a time.

Try it without hardware: https://peaktalkweb.netlify.app/?mock&demo

## What's here

| Folder | What |
| --- | --- |
| `web/` | PeakTalk web app (Vite, React, TypeScript, Tailwind) + Netlify Functions (`netlify/functions/`) for Twilio Voice & SMS. |
| `web/src/rigkit/` | Puffco Lorax handshake, device driver, simulator, and tests. |
| `RigKit/` | Swift package protocol layer and tests. |
| `Rigs/` | PeakTalk iOS app (SwiftUI) built with XcodeGen from `project.yml`. |
| `PeakTalkWidgets/` | Home Screen widgets, Live Activities, and Control Center controls. |

## Develop

```bash
cd web
npm install
npm test
npm run dev        # http://localhost:5173/?mock&demo for simulated Peak Pro
```

## Credits & License

Built on top of the MIT-licensed [rigs](https://github.com/ijoshi129/rigs) protocol layer and [puffco-py](https://github.com/SoyMilkIsOk/puffco-py), [home-assistant-puffco](https://github.com/SRVR-JOE/home-assistant-puffco), and [Fr0st3h's writeup](https://github.com/Fr0st3h/Puffco-Reverse-Engineering-Writeup).

Not affiliated with Puffco. Firmware updates can change the protocol. Use at your own risk.

MIT License — see [LICENSE](LICENSE).
