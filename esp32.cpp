
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

// WiFi Credentials
const char* ssid = "Esha";
const char* password = "esha@123";

// Cloudflare Worker URL — must point to /api/sensor endpoint
const char* serverURL = "https://sdg-dashboard.ecomatrix.workers.dev/api/sensor";

// API Key for security (must match AUTH_KEY in wrangler.jsonc)
const char* apiKey = "6058dabfc622a1a4e9765bffd30fc973304ee7f4cb3facf486a366812615a46d";

// UART Configuration
#define RXD2 16
#define TXD2 17
HardwareSerial fpgaSerial(2);

// Data buffer
String receivedData = "";
unsigned long lastByteTime = 0;
const unsigned long UART_TIMEOUT_MS = 3000;

// Forward declarations
void sendToCloudflare(String json);
void connectWiFi();
String buildJSON(String raw);
bool parseKV(String raw, float &temp, float &humidity, float &tds, float &airQuality,
             int &tempStatus, int &humStatus, int &airStatus, int &waterStatus, int &region);

void setup() {
  Serial.begin(115200);
  fpgaSerial.begin(115200, SERIAL_8N1, RXD2, TXD2);
  pinMode(2, OUTPUT); // Onboard LED for status
  connectWiFi();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi lost, reconnecting...");
    connectWiFi();
  }

  if (fpgaSerial.available()) {
    char c = fpgaSerial.read();
    lastByteTime = millis();

    if (c == '\n') {
      // Strip trailing \r if present
      if (receivedData.length() > 0 && receivedData.charAt(receivedData.length() - 1) == '\r') {
        receivedData.remove(receivedData.length() - 1);
      }

      if (receivedData.length() > 0) {
        Serial.println("Received from FPGA: " + receivedData);

        String json = buildJSON(receivedData);
        if (json.length() > 0) {
          sendToCloudflare(json);
        } else {
          Serial.println("Invalid data format -- skipping send");
        }

        receivedData = "";
      }
    } else {
      receivedData += c;
    }
  }

  // Flush stale partial data if FPGA stalled mid-transmission
  if (receivedData.length() > 0 && (millis() - lastByteTime > UART_TIMEOUT_MS)) {
    Serial.println("UART timeout -- discarding partial data: " + receivedData);
    receivedData = "";
  }
}

// =============================================================================
// UART Key-Value Parser
// =============================================================================
// Expected UART format from FPGA data_packager.v:
//   "T:25,H:60,A:0120,W:0350,ST:0,SH:0,SA:1,SW:2,R:0"
//
//   T  = Temperature (0-99 deg C)
//   H  = Humidity    (0-99 %)
//   A  = Air quality / MQ135 ADC (0-4095)
//   W  = Water TDS   ADC        (0-4095)
//   ST = Temperature status  (0=Good, 1=Warning, 2=Critical)
//   SH = Humidity status
//   SA = Air quality status
//   SW = Water quality status
//   R  = Region code (0=Tropical, 1=Arid, 2=Temperate, 3=Continental)
// =============================================================================
bool parseKV(String raw, float &temp, float &humidity, float &tds, float &airQuality,
             int &tempStatus, int &humStatus, int &airStatus, int &waterStatus, int &region) {
  // Initialize to invalid defaults
  temp = -1; humidity = -1; tds = -1; airQuality = -1;
  tempStatus = -1; humStatus = -1; airStatus = -1; waterStatus = -1; region = -1;

  int start = 0;
  while (start < (int)raw.length()) {
    int comma = raw.indexOf(',', start);
    String token;
    if (comma == -1) {
      token = raw.substring(start);
      start = raw.length();
    } else {
      token = raw.substring(start, comma);
      start = comma + 1;
    }

    int colon = token.indexOf(':');
    if (colon == -1) continue;

    String key = token.substring(0, colon);
    String val = token.substring(colon + 1);

    if      (key == "T")  temp        = val.toFloat();
    else if (key == "H")  humidity    = val.toFloat();
    else if (key == "A")  airQuality  = val.toFloat();
    else if (key == "W")  tds         = val.toFloat();
    else if (key == "ST") tempStatus  = val.toInt();
    else if (key == "SH") humStatus   = val.toInt();
    else if (key == "SA") airStatus   = val.toInt();
    else if (key == "SW") waterStatus = val.toInt();
    else if (key == "R")  region      = val.toInt();
  }

  // At minimum, temperature and humidity must be present
  return (temp >= 0 && humidity >= 0);
}

// =============================================================================
// JSON Builder — Constructs JSON payload for Cloudflare Worker
// =============================================================================
String buildJSON(String raw) {
  float temp, humidity, tds, airQuality;
  int tempStatus, humStatus, airStatus, waterStatus, region;

  if (!parseKV(raw, temp, humidity, tds, airQuality,
               tempStatus, humStatus, airStatus, waterStatus, region)) {
    return "";  // Parsing failed
  }

  String json = "{";
  json += "\"temperature\":" + String(temp, 1) + ",";
  json += "\"humidity\":"    + String(humidity, 1) + ",";

  if (airQuality >= 0)  json += "\"air_quality\":"  + String((int)airQuality) + ",";
  if (tds >= 0)         json += "\"tds\":"          + String((int)tds) + ",";
  if (tempStatus >= 0)  json += "\"temp_status\":"  + String(tempStatus) + ",";
  if (humStatus >= 0)   json += "\"hum_status\":"   + String(humStatus) + ",";
  if (airStatus >= 0)   json += "\"air_status\":"   + String(airStatus) + ",";
  if (waterStatus >= 0) json += "\"water_status\":" + String(waterStatus) + ",";
  if (region >= 0)      json += "\"region\":"       + String(region) + ",";

  json += "\"timestamp\":" + String(millis());
  json += "}";

  Serial.println("Built JSON: " + json);
  return json;
}

// =============================================================================
// WiFi Connection
// =============================================================================
void connectWiFi() {
  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    Serial.print(".");
    digitalWrite(2, !digitalRead(2)); // Toggle LED while connecting
    attempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connected: " + WiFi.localIP().toString());
  } else {
    Serial.println("\nWiFi connection failed -- will retry in loop");
  }
}

// =============================================================================
// HTTP POST to Cloudflare Worker
// =============================================================================
void sendToCloudflare(String json) {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();  // Replace with CA cert in production

  HTTPClient http;
  bool begun = http.begin(client, serverURL);
  if (!begun) {
    Serial.println("HTTP begin failed");
    return;
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", apiKey);

  int httpCode = http.POST(json);

  if (httpCode == 200) {
    String response = http.getString();
    Serial.printf("SUCCESS: Cloudflare response [%d]: %s\n", httpCode, response.c_str());
    // Success: Long Blink (500ms)
    digitalWrite(2, HIGH); delay(500); digitalWrite(2, LOW);
  } else {
    Serial.printf("HTTP POST failed, error: %s\n", http.errorToString(httpCode).c_str());
    // Failure: Rapid Blink (5x)
    for(int i=0; i<5; i++) { digitalWrite(2, HIGH); delay(50); digitalWrite(2, LOW); delay(50); }
  }

  http.end();
}