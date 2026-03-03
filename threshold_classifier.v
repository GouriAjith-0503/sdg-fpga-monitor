`timescale 1ns / 1ps
// =============================================================================
// Threshold Classifier — Region-Aware Sensor Classification
//
// Classifies sensor readings as Good / Warning / Critical based on the
// selected REGION profile.  Region is driven by 2 DIP switches (4 profiles).
//
// Status Codes:  2'b00 = GOOD   (0)
//                2'b01 = WARNING(1)
//                2'b10 = CRITICAL(2)
//
// Region Profiles (region_sel):
//   00 = TROPICAL       (hot & humid:  India coastal, SE Asia, Central Africa)
//   01 = ARID / DESERT  (hot & dry:    Rajasthan, Sahara, Middle East)
//   10 = TEMPERATE      (mild:         Europe, N-America, S-Australia)
//   11 = CONTINENTAL    (cold winters: Russia, Canada, N-China)
//
// ---- Threshold Summary ----
//
//  Sensor         | Tropical       | Arid           | Temperate      | Continental
// ----------------+----------------+----------------+----------------+----------------
//  Temp Good (°C) | 22 – 35        | 20 – 45        | 10 – 25        | -5 – 20
//  Temp Warn (°C) | 18 – 40        | 15 – 50        |  5 – 32        |-15 – 28
//  Hum  Good (%)  | 50 – 80        | 10 – 40        | 30 – 60        | 25 – 55
//  Hum  Warn (%)  | 40 – 90        |  5 – 55        | 20 – 75        | 15 – 70
//  Air  Good      |  0 – 350       |  0 – 400       |  0 – 300       |  0 – 350
//  Air  Warn      |  0 – 700       |  0 – 800       |  0 – 600       |  0 – 700
//  TDS  Good      |  0 – 300       |  0 – 500       |  0 – 250       |  0 – 300
//  TDS  Warn      |  0 – 600       |  0 – 900       |  0 – 500       |  0 – 600
// =============================================================================

module threshold_classifier (
    input  wire        clk,
    input  wire        rst,

    // Region selector — typically from 2 DIP switches
    input  wire [1:0]  region_sel,

    // Sensor inputs
    input  wire [7:0]  temperature,   // °C from DHT11 (unsigned 0–99)
    input  wire [7:0]  humidity,      // %  from DHT11 (unsigned 0–99)
    input  wire [11:0] mq135_data,    // 12-bit ADC (0–4095)
    input  wire [11:0] tds_data,      // 12-bit ADC (0–4095)

    // Classification outputs  (0 = Good, 1 = Warning, 2 = Critical)
    output reg  [1:0]  temp_status,
    output reg  [1:0]  hum_status,
    output reg  [1:0]  air_status,
    output reg  [1:0]  water_status
);

    // Status constants
    localparam GOOD     = 2'd0;
    localparam WARNING  = 2'd1;
    localparam CRITICAL = 2'd2;

    // Region codes
    localparam REGION_TROPICAL    = 2'd0;
    localparam REGION_ARID        = 2'd1;
    localparam REGION_TEMPERATE   = 2'd2;
    localparam REGION_CONTINENTAL = 2'd3;

    // =========================================================================
    // Classification Logic (Combinatorial)
    // =========================================================================
    always @(*) begin
        case (region_sel)
            REGION_TROPICAL: begin
                // Temperature (22-35 Good, 18-40 Warn)
                if (temperature >= 22 && temperature <= 35) temp_status = GOOD;
                else if (temperature >= 18 && temperature <= 40) temp_status = WARNING;
                else temp_status = CRITICAL;

                // Humidity (50-80 Good, 40-90 Warn)
                if (humidity >= 50 && humidity <= 80) hum_status = GOOD;
                else if (humidity >= 40 && humidity <= 90) hum_status = WARNING;
                else hum_status = CRITICAL;

                // Air Quality (350 Good, 700 Warn)
                if (mq135_data <= 350) air_status = GOOD;
                else if (mq135_data <= 700) air_status = WARNING;
                else air_status = CRITICAL;

                // Water TDS (300 Good, 600 Warn)
                if (tds_data <= 300) water_status = GOOD;
                else if (tds_data <= 600) water_status = WARNING;
                else water_status = CRITICAL;
            end

            REGION_ARID: begin
                // Temperature (20-45 Good, 15-50 Warn)
                if (temperature >= 20 && temperature <= 45) temp_status = GOOD;
                else if (temperature >= 15 && temperature <= 50) temp_status = WARNING;
                else temp_status = CRITICAL;

                // Humidity (10-40 Good, 5-55 Warn)
                if (humidity >= 10 && humidity <= 40) hum_status = GOOD;
                else if (humidity >= 5 && humidity <= 55) hum_status = WARNING;
                else hum_status = CRITICAL;

                // Air Quality (400 Good, 800 Warn)
                if (mq135_data <= 400) air_status = GOOD;
                else if (mq135_data <= 800) air_status = WARNING;
                else air_status = CRITICAL;

                // Water TDS (500 Good, 900 Warn)
                if (tds_data <= 500) water_status = GOOD;
                else if (tds_data <= 900) water_status = WARNING;
                else water_status = CRITICAL;
            end

            REGION_TEMPERATE: begin
                // Temperature (10-25 Good, 5-32 Warn)
                if (temperature >= 10 && temperature <= 25) temp_status = GOOD;
                else if (temperature >= 5 && temperature <= 32) temp_status = WARNING;
                else temp_status = CRITICAL;

                // Humidity (30-60 Good, 20-75 Warn)
                if (humidity >= 30 && humidity <= 60) hum_status = GOOD;
                else if (humidity >= 20 && humidity <= 75) hum_status = WARNING;
                else hum_status = CRITICAL;

                // Air Quality (300 Good, 600 Warn)
                if (mq135_data <= 300) air_status = GOOD;
                else if (mq135_data <= 600) air_status = WARNING;
                else air_status = CRITICAL;

                // Water TDS (250 Good, 500 Warn)
                if (tds_data <= 250) water_status = GOOD;
                else if (tds_data <= 500) water_status = WARNING;
                else water_status = CRITICAL;
            end

            REGION_CONTINENTAL: begin
                // Temperature (0-20 Good, 0-28 Warn)
                if (temperature >= 0 && temperature <= 20) temp_status = GOOD;
                else if (temperature >= 0 && temperature <= 28) temp_status = WARNING;
                else temp_status = CRITICAL;

                // Humidity (25-55 Good, 15-70 Warn)
                if (humidity >= 25 && humidity <= 55) hum_status = GOOD;
                else if (humidity >= 15 && humidity <= 70) hum_status = WARNING;
                else hum_status = CRITICAL;

                // Air Quality (350 Good, 700 Warn)
                if (mq135_data <= 350) air_status = GOOD;
                else if (mq135_data <= 700) air_status = WARNING;
                else air_status = CRITICAL;

                // Water TDS (300 Good, 600 Warn)
                if (tds_data <= 300) water_status = GOOD;
                else if (tds_data <= 600) water_status = WARNING;
                else water_status = CRITICAL;
            end

            default: begin
                // Fallback = Tropical
                if (temperature >= 22 && temperature <= 35) temp_status = GOOD;
                else if (temperature >= 18 && temperature <= 40) temp_status = WARNING;
                else temp_status = CRITICAL;
                if (humidity >= 50 && humidity <= 80) hum_status = GOOD;
                else if (humidity >= 40 && humidity <= 90) hum_status = WARNING;
                else hum_status = CRITICAL;
                if (mq135_data <= 350) air_status = GOOD;
                else if (mq135_data <= 700) air_status = WARNING;
                else air_status = CRITICAL;
                if (tds_data <= 300) water_status = GOOD;
                else if (tds_data <= 600) water_status = WARNING;
                else water_status = CRITICAL;
            end
        endcase
    end

endmodule

