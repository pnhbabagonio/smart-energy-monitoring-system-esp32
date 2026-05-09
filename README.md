# Smart Energy Monitoring and Automation System

An IoT prototype that monitors temperature, humidity, ambient light, and room occupancy using an ESP32, applies threshold‑based automation, streams data to Firebase, and visualizes real‑time and historical data on a web dashboard. Developed as a partial requirement for CS18a: Internet of Things at the University of Southern Mindanao.

## Prerequisites
- **Node.js** v22.14.0 LTS (Iron) or later
- **npm** v11.x (bundled with Node.js 22)
- **PlatformIO CLI** v6.1.16 (`pip install platformio`)
- **Firebase CLI** v13.29.1 (`npm install -g firebase-tools`)
- A Firebase project with **Realtime Database** and **Hosting** enabled

## Firmware Setup (ESP32)
1. Clone this repository.
2. Open the `firmware/` directory in PlatformIO (VS Code or CLI).
3. Edit `src/main.cpp` and replace the placeholders:
   - `YOUR_WIFI_SSID` / `YOUR_WIFI_PASSWORD`
   - `YOUR_FIREBASE_HOST` (e.g., `your-project-default-rtdb.firebaseio.com`)
   - `YOUR_FIREBASE_AUTH` (Database secret from Project Settings → Service accounts)
4. Build and upload:
   ```bash
   pio run --target upload