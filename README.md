# Scan to Play

Play videos from your Windows laptop on your phone by scanning a QR code. The video streams over your own WiFi: nothing is uploaded, and the phone needs no app and almost no storage.

## Install

Download the installer from [Releases](https://github.com/Surajpatel28/scan-to-play/releases/latest) and open it (64-bit Windows). The app is not code-signed, so Windows may warn about an unknown publisher. If Windows Firewall asks, allow access, or your phone cannot connect.

## Use

1. Tick one or more videos.
2. Choose iPhone or Android, then the model.
3. Click **Make QR code** and scan it with the phone's camera, on the same WiFi.

Phone browsers usually block sound on a page that has just opened, so tap **Tap for sound** when the video starts.

**Phone library** (off by default) gives you one lasting code for browsing every listed video from the phone. Anyone on your WiFi with that code can watch everything in the list.

## What it does

- Streams without re-encoding the picture when the phone supports it, and converts it when it does not
- Audio track and text subtitle switching, and resume
- Keeps the laptop awake while a phone is watching

## Limits

- Tested in desktop Edge with a phone-sized screen, not yet on real phones
- You can skip ahead only within the part that is already prepared
- Picture-based subtitles are ignored
- Needs free disk space on the laptop, roughly the size of the videos being played
- Traffic on your WiFi is plain HTTP, protected by a random link

## Build

Needs Node.js, plus `ffmpeg.exe` and `ffprobe.exe` ([gyan.dev builds](https://www.gyan.dev/ffmpeg/builds/)) in a `bin` folder.

```
npm install
npm run dist
```

To run without building, put FFmpeg on your PATH and use `npm start`.

## Built with

[Electron](https://www.electronjs.org), [FFmpeg](https://ffmpeg.org), [hls.js](https://github.com/video-dev/hls.js), [qrcode](https://github.com/soldair/node-qrcode) and [Bricolage Grotesque](https://github.com/ateliertriay/bricolage).

The installer includes unmodified FFmpeg programs from gyan.dev, licensed under GPL v3. The licence is installed beside them in `resources/bin`.
