/*
 * Edge-AI Powered Acoustic Anomaly Detection & Environmental Monitoring Node
 * --------------------------------------------------------------------------
 * Target Board : ESP32 NodeMCU (Dual-Core 240 MHz)
 * Audio Sensor : INMP441 MEMS Digital Microphone via Hardware I2S
 * Env Sensor   : DHT11 Temperature & Humidity Sensor on GPIO 4
 * ML Engine    : Edge Impulse INT8-Quantized C++ Library (placeholder included)
 * Transport    : Lightweight sub-100 byte JSON over Wi-Fi + MQTT (PubSubClient)
 */

#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <math.h>

// Automatically support both ESP32 Arduino Core 3.x+ (ESP_I2S.h) and Core 2.x (driver/i2s.h)
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  #include <ESP_I2S.h>
  I2SClass i2s;
#else
  #include <driver/i2s.h>
#endif

// ---------------------------------------------------------------------------
// STEP 1: Plug in your exported Edge Impulse Arduino library header here
// Example: #include <Acoustic_Anomaly_Detection_inferencing.h>
// ---------------------------------------------------------------------------
// #define USE_EDGE_IMPULSE 1  // <-- Uncomment after adding your Edge Impulse .zip library


// ---------------------------------------------------------------------------
// Wi-Fi & MQTT Broker Configuration (UPDATE THESE)
// ---------------------------------------------------------------------------
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// Use your Windows PC's local IPv4 address (find via 'ipconfig' in PowerShell)
const char* MQTT_BROKER   = "192.168.1.100";
const int   MQTT_PORT     = 1883;
const char* MQTT_TOPIC    = "campus/acoustic/node1";
const char* MQTT_CLIENT_ID = "esp32_acoustic_node1";

// ---------------------------------------------------------------------------
// Hardware Pin Definitions
// ---------------------------------------------------------------------------
// INMP441 I2S Digital Microphone Pins
#define I2S_SCK_PIN  26   // Bit Clock (BCLK)
#define I2S_WS_PIN   25   // Word Select (LRCLK)
#define I2S_SD_PIN   33   // Serial Data (DOUT)
#define I2S_PORT     I2S_NUM_0

// DHT11 Sensor Pin
#define DHT_PIN      4
#define DHT_TYPE     DHT11

// ---------------------------------------------------------------------------
// Audio & Timing Constants
// ---------------------------------------------------------------------------
#define SAMPLE_RATE         16000   // 16 kHz standard for Edge Impulse audio models
#define AUDIO_SAMPLE_COUNT  1024    // 1024 samples = 64 ms audio frame
#define PUBLISH_INTERVAL_MS 2000    // Non-blocking 2-second publish & DHT11 interval

// Buffers
static int32_t i2sRawBuffer[AUDIO_SAMPLE_COUNT];
static int16_t audioPcmBuffer[AUDIO_SAMPLE_COUNT];

// Peripherals & Networking Objects
DHT dht(DHT_PIN, DHT_TYPE);
WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

// Non-blocking state tracking
unsigned long lastPublishTime = 0;
unsigned long lastMqttReconnectAttempt = 0;
float lastValidTemp = 25.0f;
float lastValidHumidity = 50.0f;

// Struct to hold Edge Impulse classification output
struct InferenceResult {
  const char* predictedClass;
  float probAmbient;
  float probHorns;
  float probConstruction;
  unsigned long latencyMs;
};


// ---------------------------------------------------------------------------
// 1. Initialize Hardware I2S for INMP441
// ---------------------------------------------------------------------------
bool init_i2s() {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  // ESP32 Arduino Core 3.x+ API (ESP_I2S.h)
  i2s.setPins(I2S_SCK_PIN, I2S_WS_PIN, -1, I2S_SD_PIN);
  if (!i2s.begin(I2S_MODE_STD, SAMPLE_RATE, I2S_DATA_BIT_WIDTH_32BIT,
                 I2S_SLOT_MODE_MONO, I2S_STD_SLOT_LEFT)) {
    return false;
  }
  return true;
#else
  // ESP32 Arduino Core 2.x Legacy API (driver/i2s.h)
  i2s_config_t i2s_config = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
    .sample_rate = SAMPLE_RATE,
    .bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT,
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
    .communication_format = I2S_COMM_FORMAT_STAND_I2S,
    .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
    .dma_buf_count = 4,
    .dma_buf_len = 512,
    .use_apll = false,
    .tx_desc_auto_clear = false,
    .fixed_mclk = 0
  };

  i2s_pin_config_t pin_config = {
    .bck_io_num = I2S_SCK_PIN,
    .ws_io_num = I2S_WS_PIN,
    .data_out_num = I2S_PIN_NO_CHANGE,
    .data_in_num = I2S_SD_PIN
  };

  if (i2s_driver_install(I2S_PORT, &i2s_config, 0, NULL) != ESP_OK) return false;
  if (i2s_set_pin(I2S_PORT, &pin_config) != ESP_OK) return false;
  i2s_zero_dma_buffer(I2S_PORT);
  return true;
#endif
}


// ---------------------------------------------------------------------------
// 2. Capture Audio & Calculate Approximate Decibel (dB SPL) Level
// ---------------------------------------------------------------------------
float capture_audio_and_compute_db() {
  size_t bytesRead = 0;

#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  bytesRead = i2s.readBytes((char*)i2sRawBuffer, sizeof(i2sRawBuffer));
#else
  i2s_read(I2S_PORT, (void*)i2sRawBuffer, sizeof(i2sRawBuffer), &bytesRead, portMAX_DELAY);
#endif

  int samplesRead = bytesRead / sizeof(int32_t);
  if (samplesRead <= 0) {
    return 40.0f;
  }

  // Pass 1: Compute mean to remove INMP441 DC offset
  double sum = 0.0;
  for (int i = 0; i < samplesRead; i++) {
    // INMP441 outputs 24-bit signed audio left-aligned inside a 32-bit frame
    int32_t sample24 = i2sRawBuffer[i] >> 8;
    sum += (double)sample24;
  }
  double mean = sum / samplesRead;

  // Pass 2: Compute RMS energy & fill 16-bit PCM buffer for Edge Impulse
  double sumSquares = 0.0;
  for (int i = 0; i < samplesRead; i++) {
    double centered = (double)(i2sRawBuffer[i] >> 8) - mean;
    sumSquares += centered * centered;

    // Downscale 24-bit centered sample to 16-bit signed PCM for ML model input
    int32_t pcm16 = (int32_t)(centered / 256.0);
    if (pcm16 > 32767) pcm16 = 32767;
    if (pcm16 < -32768) pcm16 = -32768;
    audioPcmBuffer[i] = (int16_t)pcm16;
  }

  double rms = sqrt(sumSquares / samplesRead);
  if (rms < 1.0) rms = 1.0;

  // Convert RMS to dBFS (24-bit max amplitude = 8,388,608)
  float dbfs = 20.0f * log10f((float)rms / 8388608.0f);

  // INMP441 sensitivity is -26 dBFS at 94 dB SPL -> offset is +120 dB
  // Adjust calibration constant slightly against a smartphone SPL meter if needed
  float approxDb = dbfs + 120.0f;

  // Clamp to realistic environmental range
  if (approxDb < 30.0f) approxDb = 30.0f;
  if (approxDb > 120.0f) approxDb = 120.0f;

  return approxDb;
}


// ---------------------------------------------------------------------------
// 3. Edge Impulse INT8 Inference Placeholder
// ---------------------------------------------------------------------------
InferenceResult run_edge_impulse_inference(const int16_t* pcmData, size_t sampleCount, float currentDb) {
  unsigned long startMs = millis();
  InferenceResult result;

#ifdef USE_EDGE_IMPULSE
  /*
   * PLUG IN YOUR EDGE IMPULSE INFERENCE PIPELINE HERE:
   * --------------------------------------------------
   * 1. Wrap 'pcmData' in a signal_t callback:
   *      signal_t signal;
   *      signal.total_length = EI_CLASSIFIER_RAW_SAMPLE_COUNT;
   *      signal.get_data = &microphone_audio_signal_get_data;
   *
   * 2. Run the quantized INT8 classifier:
   *      ei_impulse_result_t ei_result = { 0 };
   *      EI_IMPULSE_ERROR err = run_classifier(&signal, &ei_result, false);
   *
   * 3. Extract highest confidence label & probabilities:
   *      for (size_t ix = 0; ix < EI_CLASSIFIER_LABEL_COUNT; ix++) {
   *          // Read ei_result.classification[ix].label & .value
   *      }
   */
  result.predictedClass = "Ambient";
  result.probAmbient = 0.90f;
  result.probHorns = 0.05f;
  result.probConstruction = 0.05f;

#else
  // Fallback acoustic heuristic until Edge Impulse .zip library is linked
  if (currentDb > 85.0f) {
    result.predictedClass = "Horns";
    result.probAmbient = 0.05f;
    result.probHorns = 0.88f;
    result.probConstruction = 0.07f;
  } else {
    result.predictedClass = "Ambient";
    result.probAmbient = 0.92f;
    result.probHorns = 0.04f;
    result.probConstruction = 0.04f;
  }
#endif

  result.latencyMs = millis() - startMs;
  if (result.latencyMs == 0) {
    result.latencyMs = 1;  // Minimum 1 ms reported
  }
  return result;
}


// ---------------------------------------------------------------------------
// 4. Wi-Fi & Non-Blocking MQTT Connection Helpers
// ---------------------------------------------------------------------------
void connect_wifi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.print("[WiFi] Connecting to ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("[WiFi] Connected! ESP32 IP: ");
  Serial.println(WiFi.localIP());
}

bool reconnect_mqtt_nonblocking() {
  unsigned long now = millis();
  if (now - lastMqttReconnectAttempt < 5000) {
    return false;
  }
  lastMqttReconnectAttempt = now;

  Serial.print("[MQTT] Attempting connection to ");
  Serial.print(MQTT_BROKER);
  Serial.print("...");

  if (mqttClient.connect(MQTT_CLIENT_ID)) {
    Serial.println(" connected!");
    return true;
  } else {
    Serial.print(" failed, rc=");
    Serial.println(mqttClient.state());
    return false;
  }
}


// ---------------------------------------------------------------------------
// Setup & Main Non-Blocking Loop
// ---------------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\n=== Edge-AI Acoustic Anomaly & Environmental Node ===");

  // Initialize DHT11
  dht.begin();
  Serial.println("[DHT11] Initialized on GPIO 4");

  // Initialize INMP441 I2S
  if (init_i2s()) {
    Serial.println("[I2S] INMP441 microphone initialized at 16 kHz");
  } else {
    Serial.println("[I2S] ERROR: Failed to initialize I2S! Check wiring.");
  }

  // Connect Wi-Fi & Configure MQTT
  connect_wifi();
  mqttClient.setServer(MQTT_BROKER, MQTT_PORT);
}

void loop() {
  // Keep Wi-Fi and MQTT alive
  if (WiFi.status() != WL_CONNECTED) {
    connect_wifi();
  }
  if (!mqttClient.connected()) {
    reconnect_mqtt_nonblocking();
  } else {
    mqttClient.loop();
  }

  // Non-blocking 2-second sensing & publish cycle
  unsigned long now = millis();
  if (now - lastPublishTime >= PUBLISH_INTERVAL_MS) {
    lastPublishTime = now;

    // 1. Read DHT11 temperature & humidity (guard against NaN)
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t) && !isnan(h)) {
      lastValidTemp = t;
      lastValidHumidity = h;
    } else {
      Serial.println("[DHT11] Warning: Read failed, using last valid values.");
    }

    // 2. Capture INMP441 audio buffer & calculate dB
    float dbLevel = capture_audio_and_compute_db();

    // 3. Run Edge Impulse INT8 classification
    InferenceResult ai = run_edge_impulse_inference(
      audioPcmBuffer, AUDIO_SAMPLE_COUNT, dbLevel
    );

    // 4. Package lightweight JSON payload (< 100 bytes for Ambient/Horns)
    // Array order for probabilities: [Ambient, Horns, Construction]
    char jsonPayload[128];
    snprintf(
      jsonPayload,
      sizeof(jsonPayload),
      "{\"db\":%.1f,\"class\":\"%s\",\"probabilities\":[%.2f,%.2f,%.2f],"
      "\"temp\":%.1f,\"humidity\":%.0f,\"latency_ms\":%lu}",
      dbLevel,
      ai.predictedClass,
      ai.probAmbient,
      ai.probHorns,
      ai.probConstruction,
      lastValidTemp,
      lastValidHumidity,
      ai.latencyMs
    );

    // 5. Publish over MQTT
    Serial.print("[PAYLOAD ");
    Serial.print(strlen(jsonPayload));
    Serial.print(" bytes] ");
    Serial.println(jsonPayload);

    if (mqttClient.connected()) {
      bool ok = mqttClient.publish(MQTT_TOPIC, jsonPayload);
      if (!ok) {
        Serial.println("[MQTT] Publish failed!");
      }
    }
  }
}