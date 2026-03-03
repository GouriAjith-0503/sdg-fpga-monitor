`timescale 1ns / 1ps
// =============================================================================
// SDG Monitor — Top-Level Module (Region-Aware)
//
// Integrates:
//   1. DHT11 Controller       → temperature & humidity
//   2. XADC DRP (standalone)  → MQ135 (VAUX6) & TDS (VAUX14)
//   3. Threshold Classifier   → Region-aware Good/Warning/Critical
//   4. Data Packager           → ASCII formatting with status + region
//   5. UART TX                 → Serial output to ESP32
//
// UART Output Format:
//   "T:25,H:60,A:0120,W:0350,ST:0,SH:0,SA:1,SW:2,R:0\r\n"
//   Status: 0=Good, 1=Warning, 2=Critical
//   R:     0=Tropical, 1=Arid, 2=Temperate, 3=Continental
//
// Region Selection via DIP switches SW[1:0]:
//   00 = Tropical      01 = Arid
//   10 = Temperate     11 = Continental
//
// Target Board: Digilent Nexys 4 DDR (Artix-7 xc7a100tcsg324-1)
// =============================================================================
module sdg_monitor_top (
    input  wire        CLK100MHZ,    // 100 MHz board oscillator
    input  wire        CPU_RESETN,   // Active-LOW reset button

    // Region Selector — DIP switches
    input  wire [1:0]  SW,           // SW[1:0] for region selection

    // DHT11 — PMOD JA pin 1
    inout  wire        dht11_data,

    // XADC analog inputs (dedicated analog pins)
    input  wire        vauxp6,       // MQ135 +
    input  wire        vauxn6,       // MQ135 –
    input  wire        vauxp14,      // TDS +
    input  wire        vauxn14,      // TDS –

    // UART TX to ESP32 — PMOD JB pin 1
    output wire        uart_tx,

    // Debug LEDs
    output wire [15:0] LED
);

    // =========================================================================
    // Reset Conditioning (active-low → active-high)
    // =========================================================================
    wire sys_rst;
    assign sys_rst = ~CPU_RESETN;

    // Region selector (directly from DIP switches)
    wire [1:0] region_sel;
    assign region_sel = SW[1:0];

    // =========================================================================
    // 1. DHT11 Controller
    // =========================================================================
    wire [7:0] temp_val;
    wire [7:0] hum_val;
    wire       dht_valid;
    wire       dht_error;

    dht11_controller #(
        .CLK_FREQ_HZ(100000000)
    ) inst_dht11 (
        .clk          (CLK100MHZ),
        .rst          (sys_rst),
        .dht11_data   (dht11_data),
        .temperature  (temp_val),
        .humidity     (hum_val),
        .valid        (dht_valid),
        .error        (dht_error)
    );

    // =========================================================================
    // 2. XADC DRP (Standalone — no IP Wizard)
    // =========================================================================
    wire [11:0] mq135_raw;
    wire [11:0] tds_raw;
    wire        xadc_valid;

    xadc_drp inst_xadc (
        .clk         (CLK100MHZ),
        .rst         (sys_rst),
        .vauxp6      (vauxp6),
        .vauxn6      (vauxn6),
        .vauxp14     (vauxp14),
        .vauxn14     (vauxn14),
        .mq135_data  (mq135_raw),
        .tds_data    (tds_raw),
        .data_valid  (xadc_valid)
    );

    // =========================================================================
    // 3. Threshold Classifier (Region-Aware)
    // =========================================================================
    wire [1:0] status_temp;
    wire [1:0] status_hum;
    wire [1:0] status_air;
    wire [1:0] status_water;

    threshold_classifier inst_classifier (
        .clk          (CLK100MHZ),
        .rst          (sys_rst),
        .region_sel   (region_sel),
        .temperature  (temp_val),
        .humidity     (hum_val),
        .mq135_data   (mq135_raw),
        .tds_data     (tds_raw),
        .temp_status  (status_temp),
        .hum_status   (status_hum),
        .air_status   (status_air),
        .water_status (status_water)
    );

    // =========================================================================
    // 4. UART Transmitter
    // =========================================================================
    wire       uart_start;
    wire [7:0] uart_byte;
    wire       uart_busy;

    uart_tx #(
        .CLK_FREQ_HZ(100000000),
        .BAUD_RATE  (115200)
    ) inst_uart (
        .clk      (CLK100MHZ),
        .rst      (sys_rst),
        .tx_start (uart_start),
        .tx_data  (uart_byte),
        .tx_out   (uart_tx),
        .tx_busy  (uart_busy)
    );

    // =========================================================================
    // 5. Data Packager (Sensor + Status + Region → ASCII → UART)
    // =========================================================================
    data_packager #(
        .CLK_FREQ_HZ(100000000)
    ) inst_packager (
        .clk          (CLK100MHZ),
        .rst          (sys_rst),
        .temperature  (temp_val),
        .humidity     (hum_val),
        .mq135_data   (mq135_raw),
        .tds_data     (tds_raw),
        .temp_status  (status_temp),
        .hum_status   (status_hum),
        .air_status   (status_air),
        .water_status (status_water),
        .region_sel   (region_sel),
        .uart_start   (uart_start),
        .uart_data    (uart_byte),
        .uart_busy    (uart_busy)
    );

    // =========================================================================
    // Debug LEDs
    //   [15]    = DHT11 error
    //   [14]    = DHT11 valid (sticky)
    //   [13]    = XADC valid (sticky)
    //   [12]    = UART busy
    //   [11:10] = Temperature status  (00=Good, 01=Warn, 10=Crit)
    //   [9:8]   = Humidity status
    //   [7:6]   = Air quality status
    //   [5:4]   = Water quality status
    //   [3:2]   = Region selector (mirror of SW[1:0])
    //   [1:0]   = Temperature lower 2 bits
    // =========================================================================
    reg led_dht_valid  = 1'b0;
    reg led_xadc_valid = 1'b0;

    always @(posedge CLK100MHZ) begin
        if (sys_rst) begin
            led_dht_valid  <= 1'b0;
            led_xadc_valid <= 1'b0;
        end else begin
            if (dht_valid)  led_dht_valid  <= 1'b1;
            if (xadc_valid) led_xadc_valid <= 1'b1;
        end
    end

    assign LED[15]   = dht_error;
    assign LED[14]   = led_dht_valid;
    assign LED[13]   = led_xadc_valid;
    assign LED[12]   = uart_busy;
    assign LED[11:10] = status_temp;
    assign LED[9:8]   = status_hum;
    assign LED[7:6]   = status_air;
    assign LED[5:4]   = status_water;
    assign LED[3:2]   = region_sel;
    assign LED[1:0]   = temp_val[1:0];

endmodule
