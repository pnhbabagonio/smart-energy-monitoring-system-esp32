/*
 * Smart Energy Monitoring System
 * Firmware target: ESP32 dev board
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <DHT.h>
#include <LiquidCrystal_I2C.h>
#include <ArduinoJson.h>
#include <time.h>

// Network and Firebase configuration
#define WIFI_SSID "_"
#define WIFI_PASSWORD "PhilipNeel"
#define FIREBASE_HOST "smart-energy-monitoring-5d3f5-default-rtdb.asia-southeast1.firebasedatabase.app"
#define FIREBASE_AUTH "R0brK32NYAHuu2rUCN7zYoPossUpq7IR9wzAWLDU"
#define DEVICE_ID "esp32_group4"

// Pin assignments
#define DHT_PIN 4
#define LDR_PIN 34
#define SOUND_PIN 35
#define BUZZER_PIN 27
#define LED_RED_PIN 25
#define LED_GREEN_PIN 33
#define LCD_ADDRESS 0x27
#define DHT_TYPE DHT11

// Time and scheduling
#define NTP_SERVER "pool.ntp.org"
#define GMT_OFFSET_SEC 28800
#define DST_OFFSET_SEC 0
#define READ_INTERVAL_MS 2000UL
#define WIFI_RETRY_INTERVAL_MS 10000UL
#define SETTINGS_REFRESH_MS 30000UL
#define BUZZER_DURATION_MS 3000UL
#define BUZZER_COOLDOWN_MS 15000UL

struct ThresholdConfig {
    float temperatureHighC = 33.0f;
    float temperatureLowC = 18.0f;
    float humidityHighPct = 80.0f;
    int lightDarkAdc = 300;
    int lightHysteresisAdc = 30;
    int soundActivityAdc = 100;
    int soundLoudAdc = 700;
    unsigned long silenceTimeoutSec = 300UL;
};

DHT dht(DHT_PIN, DHT_TYPE);
LiquidCrystal_I2C lcd(LCD_ADDRESS, 16, 2);
ThresholdConfig gThresholds;

float gTemperature = 0.0f;
float gHumidity = 0.0f;
int gLightLevel = 0;
int gSoundLevel = 0;
unsigned long gSilenceDurationSec = 0;

bool gWifiConnected = false;
bool gBuzzerActive = false;
bool gRoomDark = false;
bool gRoomOccupied = true;

unsigned long gLastReadMs = 0;
unsigned long gLastSoundMs = 0;
unsigned long gBuzzerOffMs = 0;
unsigned long gLastBuzzerMs = 0;
unsigned long gLastWifiRetryMs = 0;
unsigned long gLastSettingsFetchMs = 0;

String gAlertMsg = "null";
String gAlertSeverity = "None";
String gHeatCondition = "comfortable";
String gLightCondition = "bright";
String gOccupancyStatus = "occupied";

void connectWiFi();
void syncNTP();
String getISO8601Timestamp();
String firebaseReadingsUrl();
String firebaseThresholdsUrl();
void loadThresholdSettings();
void seedDefaultThresholdSettings();
void readSensors();
void runAutomation();
void postToFirebase();
void updateLCD();
void updateLEDs(bool alert);
void triggerBuzzer();

void setup() {
    Serial.begin(115200);
    Serial.println();
    Serial.println("=== Smart Energy Monitor - Group 4 ===");

    pinMode(BUZZER_PIN, OUTPUT);
    pinMode(LED_RED_PIN, OUTPUT);
    pinMode(LED_GREEN_PIN, OUTPUT);

    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(LED_RED_PIN, LOW);
    digitalWrite(LED_GREEN_PIN, LOW);

    Wire.begin();
    lcd.init();
    lcd.backlight();
    lcd.setCursor(0, 0);
    lcd.print("Smart Energy");
    lcd.setCursor(0, 1);
    lcd.print("Starting...");

    dht.begin();
    delay(2000);

    gLastSoundMs = millis();

    connectWiFi();
    if (gWifiConnected) {
        syncNTP();
        loadThresholdSettings();
    }

    Serial.println("Setup complete.");
}

void loop() {
    const unsigned long now = millis();

    if (!WiFi.isConnected()) {
        if (gWifiConnected) {
            gWifiConnected = false;
            Serial.println("[WiFi] Disconnected.");
        }

        if (now - gLastWifiRetryMs >= WIFI_RETRY_INTERVAL_MS) {
            gLastWifiRetryMs = now;
            connectWiFi();
            if (gWifiConnected) {
                syncNTP();
                loadThresholdSettings();
            }
        }
    } else {
        gWifiConnected = true;
    }

    if (gBuzzerActive && now >= gBuzzerOffMs) {
        digitalWrite(BUZZER_PIN, LOW);
        gBuzzerActive = false;
    }

    if (gWifiConnected && now - gLastSettingsFetchMs >= SETTINGS_REFRESH_MS) {
        gLastSettingsFetchMs = now;
        loadThresholdSettings();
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

void connectWiFi() {
    Serial.printf("[WiFi] Connecting to %s...\n", WIFI_SSID);

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Connecting WiFi");

    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    const unsigned long start = millis();
    while (!WiFi.isConnected() && millis() - start < 15000UL) {
        delay(500);
        Serial.print(".");
    }
    Serial.println();

    gWifiConnected = WiFi.isConnected();
    if (gWifiConnected) {
        Serial.printf("[WiFi] Connected. IP: %s\n", WiFi.localIP().toString().c_str());
    } else {
        Serial.println("[WiFi] Connection failed. Continuing offline.");
    }
}

void syncNTP() {
    configTime(GMT_OFFSET_SEC, DST_OFFSET_SEC, NTP_SERVER);

    Serial.print("[NTP] Syncing");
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

String firebaseReadingsUrl() {
    return "https://" + String(FIREBASE_HOST) +
           "/readings/" + String(DEVICE_ID) + ".json" +
           "?auth=" + String(FIREBASE_AUTH);
}

String firebaseThresholdsUrl() {
    return "https://" + String(FIREBASE_HOST) +
           "/settings/" + String(DEVICE_ID) + "/thresholds.json" +
           "?auth=" + String(FIREBASE_AUTH);
}

void writeThresholdsToJson(JsonObject target) {
    target["temperature_high_c"] = gThresholds.temperatureHighC;
    target["temperature_low_c"] = gThresholds.temperatureLowC;
    target["humidity_high_pct"] = gThresholds.humidityHighPct;
    target["light_dark_adc"] = gThresholds.lightDarkAdc;
    target["light_hysteresis_adc"] = gThresholds.lightHysteresisAdc;
    target["sound_activity_adc"] = gThresholds.soundActivityAdc;
    target["sound_loud_adc"] = gThresholds.soundLoudAdc;
    target["silence_timeout_sec"] = gThresholds.silenceTimeoutSec;
}

void applyThresholdsFromJson(JsonVariantConst source) {
    if (!source["temperature_high_c"].isNull()) {
        gThresholds.temperatureHighC = source["temperature_high_c"].as<float>();
    }
    if (!source["temperature_low_c"].isNull()) {
        gThresholds.temperatureLowC = source["temperature_low_c"].as<float>();
    }
    if (!source["humidity_high_pct"].isNull()) {
        gThresholds.humidityHighPct = source["humidity_high_pct"].as<float>();
    }
    if (!source["light_dark_adc"].isNull()) {
        gThresholds.lightDarkAdc = source["light_dark_adc"].as<int>();
    }
    if (!source["light_hysteresis_adc"].isNull()) {
        gThresholds.lightHysteresisAdc = source["light_hysteresis_adc"].as<int>();
    }
    if (!source["sound_activity_adc"].isNull()) {
        gThresholds.soundActivityAdc = source["sound_activity_adc"].as<int>();
    }
    if (!source["sound_loud_adc"].isNull()) {
        gThresholds.soundLoudAdc = source["sound_loud_adc"].as<int>();
    }
    if (!source["silence_timeout_sec"].isNull()) {
        gThresholds.silenceTimeoutSec = source["silence_timeout_sec"].as<unsigned long>();
    }

    gThresholds.lightDarkAdc = constrain(gThresholds.lightDarkAdc, 0, 1023);
    gThresholds.lightHysteresisAdc = constrain(gThresholds.lightHysteresisAdc, 0, 300);
    gThresholds.soundActivityAdc = constrain(gThresholds.soundActivityAdc, 0, 4095);
    gThresholds.soundLoudAdc = constrain(gThresholds.soundLoudAdc, 0, 4095);
    if (gThresholds.silenceTimeoutSec < 10UL) {
        gThresholds.silenceTimeoutSec = 10UL;
    }
}

void seedDefaultThresholdSettings() {
    JsonDocument doc;
    JsonObject root = doc.to<JsonObject>();
    writeThresholdsToJson(root);

    String payload;
    serializeJson(doc, payload);

    HTTPClient http;
    http.begin(firebaseThresholdsUrl());
    http.addHeader("Content-Type", "application/json");
    const int code = http.PUT(payload);
    Serial.printf("[Settings] Seed defaults HTTP %d\n", code);
    http.end();
}

void loadThresholdSettings() {
    HTTPClient http;
    http.begin(firebaseThresholdsUrl());
    const int code = http.GET();

    if (code == HTTP_CODE_OK) {
        String body = http.getString();
        body.trim();

        if (body.length() == 0 || body == "null") {
            http.end();
            seedDefaultThresholdSettings();
            return;
        }

        JsonDocument doc;
        const DeserializationError error = deserializeJson(doc, body);
        if (error) {
            Serial.printf("[Settings] JSON parse failed: %s\n", error.c_str());
        } else {
            applyThresholdsFromJson(doc.as<JsonVariantConst>());
            Serial.println("[Settings] Thresholds updated from Firebase.");
        }
    } else {
        Serial.printf("[Settings] GET failed HTTP %d\n", code);
    }

    http.end();
}

void readSensors() {
    float humidity = dht.readHumidity();
    delay(100);
    float temperature = dht.readTemperature();

    if (isnan(temperature) || isnan(humidity)) {
        Serial.println("[DHT] Read failed. Retrying...");
        delay(2000);
        humidity = dht.readHumidity();
        delay(100);
        temperature = dht.readTemperature();
    }

    if (!isnan(temperature)) {
        gTemperature = temperature;
    }
    if (!isnan(humidity)) {
        gHumidity = humidity;
    }

    const int rawLight = analogRead(LDR_PIN);
    gLightLevel = map(rawLight, 0, 4095, 0, 1023);
    gSoundLevel = analogRead(SOUND_PIN);

    const unsigned long now = millis();
    if (gSoundLevel >= gThresholds.soundActivityAdc) {
        gLastSoundMs = now;
    }

    gSilenceDurationSec = (now - gLastSoundMs) / 1000UL;
    gRoomOccupied = gSilenceDurationSec < gThresholds.silenceTimeoutSec;
    gOccupancyStatus = gRoomOccupied ? "occupied" : "vacant";

    Serial.printf("[Sensors] T=%.1fC H=%.1f%% L=%d S=%d Silence=%lus\n",
                  gTemperature,
                  gHumidity,
                  gLightLevel,
                  gSoundLevel,
                  gSilenceDurationSec);
}

void chooseAlert(int priority, const String &severity, const String &parameter, const String &value, int &activePriority) {
    if (priority <= activePriority) {
        return;
    }

    activePriority = priority;
    gAlertSeverity = severity;
    gAlertMsg = severity + ":" + parameter + ":" + value;
}

void triggerBuzzer() {
    const unsigned long now = millis();
    if (gBuzzerActive || now - gLastBuzzerMs < BUZZER_COOLDOWN_MS) {
        return;
    }

    digitalWrite(BUZZER_PIN, HIGH);
    gBuzzerActive = true;
    gBuzzerOffMs = now + BUZZER_DURATION_MS;
    gLastBuzzerMs = now;
    Serial.println("[Alert] Buzzer ON");
}

void runAutomation() {
    int alertPriority = 0;
    gAlertMsg = "null";
    gAlertSeverity = "None";

    if (gTemperature >= gThresholds.temperatureHighC) {
        gHeatCondition = "hot";
        chooseAlert(2, "Critical", "Temperature", String(gTemperature, 1) + "C", alertPriority);
    } else if (gTemperature <= gThresholds.temperatureLowC) {
        gHeatCondition = "cold";
        chooseAlert(1, "Warning", "Temperature", String(gTemperature, 1) + "C", alertPriority);
    } else {
        gHeatCondition = "comfortable";
    }

    if (!gRoomDark && gLightLevel <= gThresholds.lightDarkAdc) {
        gRoomDark = true;
    } else if (gRoomDark && gLightLevel >= gThresholds.lightDarkAdc + gThresholds.lightHysteresisAdc) {
        gRoomDark = false;
    }

    if (gRoomDark) {
        gLightCondition = "dark";
        chooseAlert(1, "Warning", "Light", String(gLightLevel) + " ADC low light", alertPriority);
    } else {
        gLightCondition = "bright";
    }

    if (gHumidity >= gThresholds.humidityHighPct) {
        chooseAlert(1, "Warning", "Humidity", String(gHumidity, 1) + "%", alertPriority);
    }

    if (gSoundLevel >= gThresholds.soundLoudAdc) {
        chooseAlert(2, "Critical", "Sound", String(gSoundLevel) + " ADC", alertPriority);
    }

    if (!gRoomOccupied) {
        chooseAlert(1, "Warning", "Occupancy", "Room vacant for " + String(gSilenceDurationSec) + "s", alertPriority);
    }

    const bool alertActive = alertPriority > 0;
    if (alertActive) {
        triggerBuzzer();
        Serial.printf("[Alert] %s\n", gAlertMsg.c_str());
    }

    updateLEDs(alertActive);
}

void updateLEDs(bool alert) {
    if (alert) {
        digitalWrite(LED_GREEN_PIN, LOW);
        digitalWrite(LED_RED_PIN, HIGH);
    } else {
        digitalWrite(LED_RED_PIN, LOW);
        digitalWrite(LED_GREEN_PIN, gWifiConnected ? HIGH : LOW);
    }
}

void postToFirebase() {
    JsonDocument doc;

    doc["device_id"] = DEVICE_ID;
    doc["timestamp"] = getISO8601Timestamp();
    doc["temperature"] = gTemperature;
    doc["humidity"] = gHumidity;
    doc["light_level"] = gLightLevel;
    doc["sound_level"] = gSoundLevel;
    doc["room_dark"] = gRoomDark;
    doc["room_occupied"] = gRoomOccupied;
    doc["occupancy_status"] = gOccupancyStatus;
    doc["silence_duration_sec"] = gSilenceDurationSec;
    doc["heat_condition"] = gHeatCondition;
    doc["light_condition"] = gLightCondition;
    doc["buzzer_active"] = gBuzzerActive;
    doc["alert"] = gAlertMsg;
    doc["alert_severity"] = gAlertSeverity;

    JsonObject thresholds = doc["thresholds"].to<JsonObject>();
    writeThresholdsToJson(thresholds);

    String payload;
    serializeJson(doc, payload);

    HTTPClient http;
    http.begin(firebaseReadingsUrl());
    http.addHeader("Content-Type", "application/json");

    const int code = http.POST(payload);
    if (code > 0) {
        Serial.printf("[HTTP] POST %d - %s\n", code, payload.c_str());
    } else {
        Serial.printf("[HTTP] Error: %s\n", http.errorToString(code).c_str());
    }

    http.end();
}

void printLCDLine(uint8_t row, const String &text) {
    String padded = text.substring(0, 16);
    while (padded.length() < 16) {
        padded += " ";
    }

    lcd.setCursor(0, row);
    lcd.print(padded);
}

void updateLCD() {
    char line0[24];
    char line1[24];

    snprintf(line0, sizeof(line0), "T:%.1fC H:%.0f%%", gTemperature, gHumidity);
    snprintf(line1, sizeof(line1), "L:%4d S:%4d %c",
             gLightLevel,
             gSoundLevel,
             gRoomOccupied ? 'O' : 'V');

    printLCDLine(0, line0);
    printLCDLine(1, line1);
}
