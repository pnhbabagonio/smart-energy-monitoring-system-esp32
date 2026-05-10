# Smart Energy Monitoring System

An ESP32-based IoT prototype that monitors room temperature, humidity, ambient light, and occupancy activity. The device sends readings to Firebase Realtime Database, shows local readings on an LCD1602 module, triggers an active buzzer for threshold alerts, and displays live and historical data in a responsive web dashboard.

## Objective Status

| Objective | Status | Implementation |
| --- | --- | --- |
| DHT11, LDR, and sound sensor integration | Implemented | `firmware/src/main.cpp` reads DHT11, LDR ADC, and sound ADC values. |
| Firebase REST upload with timestamp and device ID | Implemented | ESP32 posts to `/readings/esp32_group4` with `device_id` and ISO timestamp. |
| Responsive live web dashboard | Implemented | `webapp/src/dashboard.js`, `webapp/src/style.css`. |
| Historical line and bar charts | Implemented | `webapp/src/charts.js` renders temperature/humidity line charts and light bar charts. |
| Buzzer and dashboard threshold alerts | Implemented | Firmware creates warning/critical alerts for temperature, humidity, low light, loud sound, and vacant-room silence. |
| LCD1602 local monitoring | Implemented | LCD shows temperature, humidity, light, sound, and occupancy marker even without Wi-Fi. |
| Project documentation | Added | See this README and `docs/system-documentation.md`. Capture final screenshots in `docs/screenshots/`. |

## System Overview

The ESP32 reads:

- DHT11 temperature and humidity.
- LDR photoresistor for ambient light intensity.
- Sound sensor module for occupancy activity and loud sound detection.

The firmware applies configurable thresholds from Firebase:

- Hot or cold room temperature.
- High humidity.
- Low ambient light.
- Loud sound.
- No sound activity for the configured vacancy timeout.

When a threshold is crossed, the ESP32 activates the buzzer, lights the red LED, and posts a warning or critical alert to Firebase. The web dashboard listens to Firebase in real time and updates the tiles, room condition cards, alerts, charts, table, and threshold settings panel.

## Repository Layout

```text
firmware/
  platformio.ini
  src/main.cpp
webapp/
  index.html
  src/
  firebase.json
  database.rules.json
netlify.toml
docs/
  system-documentation.md
```

## Firmware Setup

1. Open `firmware/` in PlatformIO.
2. Check the Wi-Fi and Firebase constants in `firmware/src/main.cpp`.
3. Build:

```bash
pio run
```

4. Upload:

```bash
pio run --target upload
```

## Web App Setup

```bash
cd webapp
npm install
npm run dev
```

Production build:

```bash
npm run build
```

## Netlify Deploy

This repo uses `netlify.toml`, so Netlify should build from `webapp` and publish `webapp/dist`.

```toml
[build]
  base = "webapp"
  command = "npm ci && npm run build"
  publish = "dist"
```

## Firebase Database

Main paths:

```text
readings/esp32_group4/{pushId}
settings/esp32_group4/thresholds
```

Deploy database rules from `webapp/`:

```bash
firebase deploy --only database
```

## Documentation

Detailed architecture, wiring, database design, alert logic, source-code map, and screenshot checklist are in:

```text
docs/system-documentation.md
```
