/*
 * Smart Energy Monitoring and Automation System
 * Firmware: ESP32 (esp32dev)
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <DHT.h>
#include <LiquidCrystal_I2C.h>
#include <ArduinoJson.h>
#include <time.h>

// ─────────────────────────────────────────────
// CONFIGURATION CONSTANTS
// ─────────────────────────────────────────────
#define WIFI_SSID            "_"
#define WIFI_PASSWORD        "PhilipNeel"
#define FIREBASE_HOST        "smart-energy-monitoring-5d3f5-default-rtdb.asia-southeast1.firebasedatabase.app"
#define FIREBASE_AUTH        "R0brK32NYAHuu2rUCN7zYoPossUpq7IR9wzAWLDU"

#define DEVICE_ID            "esp32_group4"

// Thresholds
#define TEMP_THRESHOLD            33.0f
#define HUMIDITY_WARN_THRESHOLD   80.0f
#define LDR_DARKNESS_THRESHOLD    300
#define LDR_HYSTERESIS            30
#define SOUND_ALERT_THRESHOLD     700

// Timing
#define SILENCE_TIMEOUT_MS        300000UL
#define BUZZER_DURATION_MS        3000UL
#define READ_INTERVAL_MS          2000UL
#define WIFI_RETRY_INTERVAL_MS    10000UL

// Pin Assignments
#define DHT_PIN          4
#define LDR_PIN          34
#define SOUND_PIN        35
#define BUZZER_PIN       27
#define LED_RED_PIN      25
#define LED_GREEN_PIN    33
#define LCD_ADDRESS      0x27
#define DHT_TYPE         DHT11

// NTP
#define NTP_SERVER       "pool.ntp.org"
#define GMT_OFFSET_SEC   28800
#define DST_OFFSET_SEC   0

// ─────────────────────────────────────────────
// GLOBALS
// ─────────────────────────────────────────────
DHT dht(DHT_PIN, DHT_TYPE);
LiquidCrystal_I2C lcd(LCD_ADDRESS, 16, 2);

float gTemperature = 0.0f;
float gHumidity = 0.0f;
int gLightLevel = 0;
int gSoundLevel = 0;

bool gLightStatus = false;
bool gWifiConnected = false;

unsigned long gLastReadMs = 0;
unsigned long gLastSoundMs = 0;
unsigned long gSilenceStartMs = 0;
unsigned long gBuzzerOffMs = 0;
unsigned long gLastWifiRetryMs = 0;

bool gBuzzerActive = false;
bool gSilenceTracking = false;

String gAlertMsg = "null";

// ─────────────────────────────────────────────
// FORWARD DECLARATIONS
// ─────────────────────────────────────────────
void connectWiFi();
void syncNTP();
String getISO8601Timestamp();
void readSensors();
void runAutomation();
void postToFirebase();
void updateLCD();
void updateLEDs(bool alert);

// ─────────────────────────────────────────────
// SETUP
// ─────────────────────────────────────────────
void setup() {
    Serial.begin(115200);
    Serial.println("\n=== Smart Energy Monitor — Group 4 ===");

    pinMode(BUZZER_PIN, OUTPUT);
    pinMode(LED_RED_PIN, OUTPUT);
    pinMode(LED_GREEN_PIN, OUTPUT);

    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(LED_RED_PIN, LOW);
    digitalWrite(LED_GREEN_PIN, LOW);

    dht.begin();
    delay(2000);

    Wire.begin();
    lcd.init();
    lcd.backlight();
    lcd.setCursor(0, 0);
    lcd.print("Initializing...");

    connectWiFi();
    if (gWifiConnected) syncNTP();

    gSilenceStartMs = millis();
    Serial.println("Setup complete.");
}

// ─────────────────────────────────────────────
// LOOP
// ─────────────────────────────────────────────
void loop() {
    unsigned long now = millis();

    if (!WiFi.isConnected()) {
        if (gWifiConnected) {
            gWifiConnected = false;
            Serial.println("[WiFi] Disconnected.");
        }

        if (now - gLastWifiRetryMs >= WIFI_RETRY_INTERVAL_MS) {
            gLastWifiRetryMs = now;
            connectWiFi();
            if (gWifiConnected) syncNTP();
        }
    } else {
        gWifiConnected = true;
    }

    if (gBuzzerActive && now >= gBuzzerOffMs) {
        digitalWrite(BUZZER_PIN, LOW);
        gBuzzerActive = false;
    }

    if (now - gLastReadMs >= READ_INTERVAL_MS) {
        gLastReadMs = now;

        readSensors();
        runAutomation();
        updateLCD();

        if (gWifiConnected) {
            postToFirebase();
        }
    }
}

// ─────────────────────────────────────────────
// WIFI
// ─────────────────────────────────────────────
void connectWiFi() {
    Serial.printf("[WiFi] Connecting to %s ...\n", WIFI_SSID);

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Connecting WiFi");

    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    unsigned long start = millis();

    while (!WiFi.isConnected() && millis() - start < 15000UL) {
        delay(500);
        Serial.print(".");
    }

    Serial.println();

    if (WiFi.isConnected()) {
        gWifiConnected = true;
        Serial.printf("[WiFi] Connected. IP: %s\n", WiFi.localIP().toString().c_str());
    } else {
        gWifiConnected = false;
        Serial.println("[WiFi] Connection failed.");
    }
}

// ─────────────────────────────────────────────
// NTP TIME SYNC
// ─────────────────────────────────────────────
void syncNTP() {
    configTime(GMT_OFFSET_SEC, DST_OFFSET_SEC, NTP_SERVER);

    Serial.print("[NTP] Syncing...");

    struct tm ti;
    int attempts = 0;

    while (!getLocalTime(&ti) && attempts < 10) {
        delay(500);
        Serial.print(".");
        attempts++;
    }

    Serial.println(getLocalTime(&ti) ? " OK" : " FAILED");
}

String getISO8601Timestamp() {
    struct tm ti;

    if (!getLocalTime(&ti)) {
        return "1970-01-01T00:00:00+08:00";
    }

    char buf[30];
    strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%S+08:00", &ti);

    return String(buf);
}

// ─────────────────────────────────────────────
// SENSOR READING
// ─────────────────────────────────────────────
void readSensors() {
    float h = dht.readHumidity();
    delay(100);
    float t = dht.readTemperature();

    if (isnan(t) || isnan(h)) {
        Serial.println("[DHT] Read failed — retrying...");
        delay(2000);

        h = dht.readHumidity();
        delay(100);
        t = dht.readTemperature();
    }

    if (!isnan(t)) {
        gTemperature = t;
    }

    if (!isnan(h)) {
        gHumidity = h;
    }

    int raw = analogRead(LDR_PIN);
    gLightLevel = map(raw, 0, 4095, 0, 1023);

    gSoundLevel = analogRead(SOUND_PIN);

    unsigned long now = millis();

    if (gSoundLevel > 100) {
        gLastSoundMs = now;
        gSilenceStartMs = now;
        gSilenceTracking = true;
    }

    Serial.printf("[Sensors] Temp=%.1f°C  Hum=%.1f%%  Light=%d  Sound=%d\n",
                  gTemperature,
                  gHumidity,
                  gLightLevel,
                  gSoundLevel);
}

// ─────────────────────────────────────────────
// AUTOMATION LOGIC
// ─────────────────────────────────────────────
void runAutomation() {
    unsigned long now = millis();

    bool alert = false;
    gAlertMsg = "null";

    // Temperature alert only
    if (gTemperature > TEMP_THRESHOLD) {
        alert = true;
        gAlertMsg = "Critical:Temperature:" + String(gTemperature, 1) + "C";
        Serial.println("[AUT-01] TEMP HIGH → Alert only");
    } else {
        Serial.println("[AUT-01] TEMP NORMAL");
    }

    // LDR status only
    if (!gLightStatus && gLightLevel < LDR_DARKNESS_THRESHOLD) {
        gLightStatus = true;
        Serial.println("[AUT-02] DARK detected");
    } else if (gLightStatus && gLightLevel > LDR_DARKNESS_THRESHOLD + LDR_HYSTERESIS) {
        gLightStatus = false;
        Serial.println("[AUT-02] BRIGHT detected");
    }

    // Silence timeout
    if (gSilenceTracking && (now - gSilenceStartMs) > SILENCE_TIMEOUT_MS) {
        gLightStatus = false;
        gSilenceTracking = false;

        Serial.println("[AUT-03] Silence timeout");
    }

    // Humidity warning
    if (gHumidity > HUMIDITY_WARN_THRESHOLD && gAlertMsg == "null") {
        gAlertMsg = "Warning:Humidity:" + String(gHumidity, 1) + "%";
    }

    // Sound alert
    if (gSoundLevel > SOUND_ALERT_THRESHOLD) {
        alert = true;

        if (gAlertMsg == "null") {
            gAlertMsg = "Critical:Sound:" + String(gSoundLevel);
        }
    }

    // Buzzer on critical alert
    if (alert && !gBuzzerActive) {
        digitalWrite(BUZZER_PIN, HIGH);
        gBuzzerActive = true;
        gBuzzerOffMs = millis() + BUZZER_DURATION_MS;

        Serial.println("[AUT-04] Buzzer ON");
    }

    updateLEDs(alert);
}

// ─────────────────────────────────────────────
// LED INDICATORS
// ─────────────────────────────────────────────
void updateLEDs(bool alert) {
    if (alert) {
        digitalWrite(LED_GREEN_PIN, LOW);
        digitalWrite(LED_RED_PIN, HIGH);
    } else {
        digitalWrite(LED_RED_PIN, LOW);
        digitalWrite(LED_GREEN_PIN, gWifiConnected ? HIGH : LOW);
    }
}

// ─────────────────────────────────────────────
// FIREBASE REST POST
// ─────────────────────────────────────────────
void postToFirebase() {
    JsonDocument doc;

    doc["device_id"] = DEVICE_ID;
    doc["timestamp"] = getISO8601Timestamp();
    doc["temperature"] = serialized(String(gTemperature, 2));
    doc["humidity"] = serialized(String(gHumidity, 2));
    doc["light_level"] = gLightLevel;
    doc["sound_level"] = gSoundLevel;
    doc["light_status"] = gLightStatus;
    doc["alert"] = gAlertMsg;

    String payload;
    serializeJson(doc, payload);

    String url = "https://" + String(FIREBASE_HOST) +
                 "/readings/" + String(DEVICE_ID) + ".json" +
                 "?auth=" + String(FIREBASE_AUTH);

    HTTPClient http;
    http.begin(url);
    http.addHeader("Content-Type", "application/json");

    int code = http.POST(payload);

    if (code > 0) {
        Serial.printf("[HTTP] POST %d — %s\n", code, payload.c_str());
    } else {
        Serial.printf("[HTTP] Error: %s\n", http.errorToString(code).c_str());
    }

    http.end();
}

// ─────────────────────────────────────────────
// LCD DISPLAY
// ─────────────────────────────────────────────
void updateLCD() {
    lcd.clear();

    bool occupied = gSilenceTracking &&
                    ((millis() - gLastSoundMs) < SILENCE_TIMEOUT_MS);

    lcd.setCursor(0, 0);

    char line0[17];
    snprintf(line0, sizeof(line0), "T:%.1fC H:%.0f%%", gTemperature, gHumidity);
    lcd.print(line0);

    lcd.setCursor(0, 1);

    if (!gWifiConnected) {
        lcd.print("No Network      ");
    } else {
        char line1[17];
        snprintf(line1, sizeof(line1), "L:%d S:%d %s",
                 gLightLevel,
                 gSoundLevel,
                 occupied ? "OC" : "EM");

        lcd.print(line1);
    }
}