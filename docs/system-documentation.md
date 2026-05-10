# Smart Energy Monitoring System Documentation

## 1. System Architecture

```mermaid
flowchart LR
  DHT[DHT11] --> ESP[ESP32]
  LDR[LDR Photoresistor] --> ESP
  SOUND[Sound Sensor] --> ESP
  ESP --> LCD[LCD1602 I2C]
  ESP --> BUZZER[Active Buzzer]
  ESP --> LEDS[Status LEDs]
  ESP -- Wi-Fi HTTP REST --> Firebase[(Firebase Realtime Database)]
  Firebase --> Web[Responsive Web Dashboard]
  Web --> Firebase
```

The ESP32 samples environmental sensors, evaluates threshold rules, updates the local LCD, triggers the buzzer for alert states, and posts readings to Firebase. The web app reads Firebase in real time and can update threshold settings used by the firmware.

## 2. Hardware Components

| Component | Purpose |
| --- | --- |
| ESP32 dev board | Main controller and Wi-Fi client |
| DHT11 | Temperature and humidity sensor |
| LDR photoresistor | Ambient light intensity sensor |
| Sound sensor module | Occupancy activity and loud sound detection |
| LCD1602 with I2C backpack | On-site offline monitoring |
| Active buzzer | Audible alerts |
| Red LED | Alert indicator |
| Green LED | Wi-Fi/normal indicator |

## 3. Wiring Diagram

```text
ESP32 GPIO4   -> DHT11 data
ESP32 GPIO34  -> LDR analog output
ESP32 GPIO35  -> Sound sensor analog output
ESP32 GPIO27  -> Active buzzer signal
ESP32 GPIO25  -> Red LED
ESP32 GPIO33  -> Green LED
ESP32 GPIO21  -> LCD1602 SDA
ESP32 GPIO22  -> LCD1602 SCL
ESP32 3V3/5V  -> Sensor/LCD power as required by module
ESP32 GND     -> Common ground
```

GPIO34 and GPIO35 are input-only ADC pins, which is appropriate for the LDR and sound sensor analog outputs.

## 4. Firmware Behavior

The firmware is located at `firmware/src/main.cpp`.

Main loop behavior:

1. Maintain Wi-Fi connection.
2. Refresh threshold settings from Firebase every 30 seconds.
3. Read DHT11, LDR, and sound sensor every 2 seconds.
4. Determine room heat, brightness, occupancy, and alert state.
5. Trigger the active buzzer on warning or critical alerts with cooldown.
6. Update LCD1602 local display.
7. Post readings to Firebase with timestamp and device ID.

Alert rules:

| Condition | Default Threshold | Alert |
| --- | ---: | --- |
| Hot room | `temperature_high_c >= 33 C` | Critical |
| Cold room | `temperature_low_c <= 18 C` | Warning |
| High humidity | `humidity_high_pct >= 80%` | Warning |
| Dark room | `light_dark_adc >= 700` | Warning |
| Loud sound | `sound_loud_adc >= 700` | Critical |
| Room vacancy | no sound activity for `300 sec` | Warning |

## 5. Firebase Database Design

Readings are appended under:

```text
readings/esp32_group4/{pushId}
```

Example reading:

```json
{
  "device_id": "esp32_group4",
  "timestamp": "2026-05-10T13:45:00+08:00",
  "temperature": 30.5,
  "humidity": 76.2,
  "light_level": 280,
  "sound_level": 95,
  "room_dark": true,
  "room_occupied": false,
  "occupancy_status": "vacant",
  "silence_duration_sec": 312,
  "heat_condition": "comfortable",
  "light_condition": "dark",
  "buzzer_active": true,
  "alert": "Warning:Occupancy:Room vacant for 312s",
  "alert_severity": "Warning"
}
```

Threshold settings are stored under:

```text
settings/esp32_group4/thresholds
```

Example thresholds:

```json
{
  "temperature_high_c": 33,
  "temperature_low_c": 18,
  "humidity_high_pct": 80,
  "light_dark_adc": 700,
  "light_hysteresis_adc": 30,
  "sound_activity_adc": 100,
  "sound_loud_adc": 700,
  "silence_timeout_sec": 300
}
```

## 6. Web Application

The Vite web app is located in `webapp/`.

Key files:

| File | Purpose |
| --- | --- |
| `webapp/index.html` | Dashboard structure |
| `webapp/src/dashboard.js` | Live readings, room condition cards, system status |
| `webapp/src/charts.js` | Historical charts and readings table |
| `webapp/src/alerts.js` | Real-time alert banners |
| `webapp/src/settings.js` | User-defined threshold settings |
| `webapp/src/firebase.js` | Firebase client setup |
| `webapp/src/style.css` | Responsive dashboard styling |

Dashboard features:

- Live temperature, humidity, light, and sound tiles.
- Heat, light, occupancy, and last-update condition cards.
- User-defined threshold settings saved to Firebase.
- Real-time alert banners.
- Temperature/humidity line chart.
- Light-level bar chart.
- Sound activity line chart.
- Historical readings table.
- Mobile responsive layout.

## 7. Deployment

Netlify uses the root `netlify.toml`:

```toml
[build]
  base = "webapp"
  command = "npm ci && npm run build"
  publish = "dist"
```

Firebase Hosting config also exists in `webapp/firebase.json` for Firebase deploys.

## 8. Screenshot Checklist

Place final screenshots in `docs/screenshots/`:

| Screenshot | Suggested filename |
| --- | --- |
| Desktop dashboard | `desktop-dashboard.png` |
| Mobile dashboard | `mobile-dashboard.png` |
| Active alert banner | `active-alert.png` |
| Threshold settings panel | `threshold-settings.png` |
| Firebase database readings | `firebase-readings.png` |
| LCD1602 physical display | `lcd-display.jpg` |
| Hardware wiring | `hardware-wiring.jpg` |

## 9. Known Calibration Notes

- LDR ADC direction depends on the voltage divider wiring. This firmware is calibrated for `0 = brightest` and `1023 = darkest`; dark-room alerts trigger when the mapped ADC value rises to the configured threshold.
- Sound sensor sensitivity should be tuned with the module potentiometer and `sound_activity_adc`.
- DHT11 sampling is intentionally slow; the firmware reads every 2 seconds.
- The silence timeout default is 5 minutes, matching the proposed system description.
