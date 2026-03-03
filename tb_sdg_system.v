`timescale 1ns / 1ps
`define SIMULATION
// =============================================================================
// System Testbench — SDG Monitor (Region-Aware)
//
// Tests the full data path with switchable region profiles:
//   DHT11 stimulus → dht11_controller → threshold_classifier →
//   data_packager → uart_tx → UART decoder → $display output
//
// Tests TWO region profiles:
//   1. Tropical  (SW=00): Temp=28, Hum=45 → both GOOD
//   2. Arid      (SW=01): Temp=28, Hum=45 → Temp GOOD, Hum WARNING (>40)
//
// The SIMULATION define reduces the data_packager interval to 5ms.
// =============================================================================
module tb_sdg_system;

    // ---- Clock & Reset ----
    reg clk = 0;
    reg resetn = 0;  // active-low

    always #5 clk = ~clk; // 100 MHz

    // ---- Region selector switches ----
    reg [1:0] region_sw = 2'b00;  // Default: Tropical

    // ---- DHT11 bidirectional line ----
    wire dht11_data;
    reg  dht11_drive = 1'bz;

    // ---- XADC analog inputs ----
    wire vauxp6, vauxn6, vauxp14, vauxn14;
    assign vauxp6  = 1'b0;
    assign vauxn6  = 1'b0;
    assign vauxp14 = 1'b0;
    assign vauxn14 = 1'b0;

    // ---- UART output ----
    wire uart_tx_line;

    // ---- LEDs ----
    wire [15:0] led;

    // =========================================================================
    // Instantiate DUT
    // =========================================================================
    sdg_monitor_top dut (
        .CLK100MHZ  (clk),
        .CPU_RESETN (resetn),
        .SW         (region_sw),
        .dht11_data (dht11_data),
        .vauxp6     (vauxp6),
        .vauxn6     (vauxn6),
        .vauxp14    (vauxp14),
        .vauxn14    (vauxn14),
        .uart_tx    (uart_tx_line),
        .LED        (led)
    );

    // ---- DHT11 tri-state ----
    assign dht11_data = (dht11_drive === 1'b0) ? 1'b0 : 1'bz;
    pullup(dht11_data);

    // =========================================================================
    // UART Receiver / Decoder (115200 baud)
    // =========================================================================
    localparam BAUD_PERIOD = 1000000000 / 115200; // ~8680 ns

    reg [7:0]  uart_rx_byte;
    reg [7:0]  uart_msg [0:63];
    integer    uart_msg_idx = 0;

    task uart_receive_byte;
        output [7:0] rx_byte;
        integer i;
        begin
            @(negedge uart_tx_line);
            #(BAUD_PERIOD / 2);
            if (uart_tx_line !== 1'b0) begin
                $display("[UART RX] ERROR: Invalid start bit");
                rx_byte = 8'hFF;
            end else begin
                for (i = 0; i < 8; i = i + 1) begin
                    #(BAUD_PERIOD);
                    rx_byte[i] = uart_tx_line;
                end
                #(BAUD_PERIOD);
            end
        end
    endtask

    // Background: continuously receive and display UART bytes
    initial begin
        @(posedge resetn);
        #1000;
        forever begin
            uart_receive_byte(uart_rx_byte);
            if (uart_rx_byte == 8'h0A) begin
                $write("[UART OUTPUT] ");
                begin : print_msg
                    integer j;
                    for (j = 0; j < uart_msg_idx; j = j + 1) begin
                        if (uart_msg[j] != 8'h0D)
                            $write("%c", uart_msg[j]);
                    end
                end
                $display("");
                $display("[STATUS] LED[15](DHT err)=%b  LED[14](DHT ok)=%b  LED[13](XADC ok)=%b  LED[12](UART busy)=%b",
                    led[15], led[14], led[13], led[12]);
                $display("[STATUS] Temp=%d  Hum=%d  Air=%d  Water=%d  Region=%d",
                    led[11:10], led[9:8], led[7:6], led[5:4], led[3:2]);
                $display("");
                uart_msg_idx = 0;
            end else begin
                uart_msg[uart_msg_idx] = uart_rx_byte;
                uart_msg_idx = uart_msg_idx + 1;
            end
        end
    end

    // =========================================================================
    // DHT11 Sensor Simulation Tasks
    // =========================================================================
    task dht11_send_bit_0;
        begin
            dht11_drive = 1'b0;
            #50000;
            dht11_drive = 1'bz;
            #27000;
        end
    endtask

    task dht11_send_bit_1;
        begin
            dht11_drive = 1'b0;
            #50000;
            dht11_drive = 1'bz;
            #70000;
        end
    endtask

    task dht11_send_byte;
        input [7:0] byte_val;
        integer i;
        begin
            for (i = 7; i >= 0; i = i - 1) begin
                if (byte_val[i])
                    dht11_send_bit_1();
                else
                    dht11_send_bit_0();
            end
        end
    endtask

    // Task to send a complete DHT11 40-bit transfer
    task dht11_send_reading;
        input [7:0] hum_int;
        input [7:0] hum_dec;
        input [7:0] temp_int;
        input [7:0] temp_dec;
        begin
            // Wait for controller start signal
            wait (dht11_data === 1'b0);
            $display("[%0t ns] DHT11 start LOW detected", $time);
            wait (dht11_data === 1'b1);
            $display("[%0t ns] DHT11 start released", $time);
            #30000; // 30us sensor delay

            // Response
            $display("[%0t ns] DHT11 responding (Hum=%0d, Temp=%0d)", $time, hum_int, temp_int);
            dht11_drive = 1'b0;
            #80000; // 80us LOW
            dht11_drive = 1'bz;
            #80000; // 80us HIGH

            // 40 bits: hum_int, hum_dec, temp_int, temp_dec, checksum
            dht11_send_byte(hum_int);
            dht11_send_byte(hum_dec);
            dht11_send_byte(temp_int);
            dht11_send_byte(temp_dec);
            dht11_send_byte(hum_int + hum_dec + temp_int + temp_dec); // checksum

            // End pulse
            dht11_drive = 1'b0;
            #50000;
            dht11_drive = 1'bz;
        end
    endtask

    // =========================================================================
    // Main Stimulus
    // =========================================================================
    initial begin
        $display("==============================================");
        $display(" SDG Monitor System Testbench (Region-Aware)");
        $display("==============================================");
        $display(" Test 1: TROPICAL region (SW=00)");
        $display("   DHT11 sim: Temp=28C, Humidity=45%%");
        $display("   Expected:  Temp=GOOD, Hum=GOOD");
        $display(" Test 2: ARID region (SW=01)");
        $display("   Same readings");
        $display("   Expected:  Temp=GOOD, Hum=WARNING (>40)");
        $display("==============================================");
        $display("");

        // =====================================================================
        // TEST 1: Tropical Region (SW=00)
        // =====================================================================
        region_sw = 2'b00;
        resetn = 0;
        dht11_drive = 1'bz;
        #200;
        resetn = 1;
        $display("[%0t ns] Reset released — Region: TROPICAL (SW=00)", $time);

        // Send DHT11 reading: Hum=45%, Temp=28°C
        dht11_send_reading(8'd45, 8'd0, 8'd28, 8'd0);

        $display("[%0t ns] DHT11 data sent. Waiting for UART output...", $time);
        #15_000_000;

        $display("");
        $display("---------- TEST 1 RESULTS (TROPICAL) ----------");
        $display(" Temperature: %0d (expect 28)", dut.temp_val);
        $display(" Humidity:    %0d (expect 45)", dut.hum_val);
        $display(" Temp status: %0d (expect 0=GOOD  [22-35])", led[11:10]);
        $display(" Hum status:  %0d (expect 0=GOOD  [50-80]? → actually WARNING since 45<50)", led[9:8]);
        $display(" Air status:  %0d (expect 0=GOOD)", led[7:6]);
        $display(" Water status:%0d (expect 0=GOOD)", led[5:4]);
        $display(" Region:      %0d (expect 0=Tropical)", led[3:2]);
        $display("------------------------------------------------");
        $display("");

        // =====================================================================
        // TEST 2: Switch to Arid Region (SW=01) — thresholds change
        // =====================================================================
        $display("[%0t ns] Switching to ARID region (SW=01)...", $time);
        region_sw = 2'b01;

        // Allow classifier thresholds to update (1 clock + margin)
        #100;

        $display("");
        $display("---------- TEST 2 RESULTS (ARID) ----------");
        $display(" Temperature: %0d (same 28)", dut.temp_val);
        $display(" Humidity:    %0d (same 45)", dut.hum_val);
        $display(" Temp status: %0d (expect 0=GOOD  [20-45])", led[11:10]);
        $display(" Hum status:  %0d (expect 1=WARN  [5-55] but outside GOOD [10-40])", led[9:8]);
        $display(" Air status:  %0d (expect 0=GOOD)", led[7:6]);
        $display(" Water status:%0d (expect 0=GOOD)", led[5:4]);
        $display(" Region:      %0d (expect 1=Arid)", led[3:2]);
        $display("--------------------------------------------");

        // Wait for another UART packet with region=1
        #15_000_000;

        $display("");
        $display("==============================================");
        $display(" TESTBENCH COMPLETE");
        $display("==============================================");

        #100_000;
        $finish;
    end

    // Timeout
    initial begin
        #80_000_000; // 80ms max
        $display("[TIMEOUT] Simulation ended after 80ms");
        $finish;
    end

endmodule
