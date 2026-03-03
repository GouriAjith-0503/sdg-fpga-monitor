`timescale 1ns / 1ps
// =============================================================================
// Data Packager — Collects sensor data + status + region, converts to ASCII,
// sends via UART.
//
// Output format (every ~2 seconds):
//   "T:xx,H:xx,A:xxxx,W:xxxx,ST:s,SH:s,SA:s,SW:s,R:r\r\n"
//
//   T  = Temperature (0–99)
//   H  = Humidity    (0–99)
//   A  = Air quality MQ135 (0–4095, zero-padded 4 digits)
//   W  = Water TDS         (0–4095, zero-padded 4 digits)
//   ST = Temperature status  (0=Good, 1=Warning, 2=Critical)
//   SH = Humidity status
//   SA = Air quality status
//   SW = Water quality status
//   R  = Region code (0=Tropical, 1=Arid, 2=Temperate, 3=Continental)
// =============================================================================
module data_packager #(
    parameter CLK_FREQ_HZ = 100000000
)(
    input  wire        clk,
    input  wire        rst,
    // Sensor values
    input  wire [7:0]  temperature,
    input  wire [7:0]  humidity,
    input  wire [11:0] mq135_data,
    input  wire [11:0] tds_data,
    // Status codes from threshold classifier (2-bit each: 0/1/2)
    input  wire [1:0]  temp_status,
    input  wire [1:0]  hum_status,
    input  wire [1:0]  air_status,
    input  wire [1:0]  water_status,
    // Region selector
    input  wire [1:0]  region_sel,
    // UART interface
    output reg         uart_start,
    output reg  [7:0]  uart_data,
    input  wire        uart_busy
);

    // -------------------------------------------------------------------------
    // Transmit interval — ~2 seconds
    // -------------------------------------------------------------------------
    `ifdef SIMULATION
        localparam TX_INTERVAL = CLK_FREQ_HZ / 200;  // 5ms for fast simulation
    `else
        localparam TX_INTERVAL = CLK_FREQ_HZ * 2;    // 2 seconds for hardware
    `endif

    reg [31:0] interval_cnt = 32'd0;
    reg        send_trigger = 1'b0;

    always @(posedge clk) begin
        if (rst) begin
            interval_cnt <= 32'd0;
            send_trigger <= 1'b0;
        end else if (interval_cnt >= TX_INTERVAL - 1) begin
            interval_cnt <= 32'd0;
            send_trigger <= 1'b1;
        end else begin
            interval_cnt <= interval_cnt + 1;
            send_trigger <= 1'b0;
        end
    end

    // -------------------------------------------------------------------------
    // Message buffer
    // "T:xx,H:xx,A:xxxx,W:xxxx,ST:s,SH:s,SA:s,SW:s,R:r\r\n"
    //  Max length = 52 chars (with \r\n)
    // -------------------------------------------------------------------------
    localparam MSG_LEN = 52;

    reg [7:0] msg_buf [0:MSG_LEN-1];
    reg [5:0] msg_len = 6'd0;  // actual message length for this packet

    // -------------------------------------------------------------------------
    // Binary-to-ASCII helpers
    // -------------------------------------------------------------------------
    function [7:0] digit;
        input [7:0] val;
        begin
            digit = 8'd48 + val;  // ASCII '0' = 48
        end
    endfunction

    // -------------------------------------------------------------------------
    // Send state machine
    // -------------------------------------------------------------------------
    localparam S_IDLE    = 2'd0;
    localparam S_LOAD    = 2'd1;
    localparam S_SEND    = 2'd2;
    localparam S_WAIT    = 2'd3;

    reg [1:0] state    = S_IDLE;
    reg [5:0] char_idx = 6'd0;

    // Snapshot of sensor + status + region values at trigger time
    reg [7:0]  snap_temp;
    reg [7:0]  snap_hum;
    reg [11:0] snap_mq;
    reg [11:0] snap_tds;
    reg [1:0]  snap_st, snap_sh, snap_sa, snap_sw;
    reg [1:0]  snap_region;

    always @(posedge clk) begin
        if (rst) begin
            state      <= S_IDLE;
            uart_start <= 1'b0;
            uart_data  <= 8'd0;
            char_idx   <= 6'd0;
            msg_len    <= 6'd0;
        end else begin
            uart_start <= 1'b0;

            case (state)
                S_IDLE: begin
                    if (send_trigger) begin
                        snap_temp   <= temperature;
                        snap_hum    <= humidity;
                        snap_mq     <= mq135_data;
                        snap_tds    <= tds_data;
                        snap_st     <= temp_status;
                        snap_sh     <= hum_status;
                        snap_sa     <= air_status;
                        snap_sw     <= water_status;
                        snap_region <= region_sel;
                        state       <= S_LOAD;
                    end
                end

                S_LOAD: begin
                    // "T:xx,H:xx,A:xxxx,W:xxxx,ST:s,SH:s,SA:s,SW:s,R:r\r\n"
                    //  Positions:
                    //  0  T
                    //  1  :
                    //  2  tens(temp)
                    //  3  ones(temp)
                    //  4  ,
                    //  5  H
                    //  6  :
                    //  7  tens(hum)
                    //  8  ones(hum)
                    //  9  ,
                    // 10  A
                    // 11  :
                    // 12  thou(mq)
                    // 13  hund(mq)
                    // 14  tens(mq)
                    // 15  ones(mq)
                    // 16  ,
                    // 17  W
                    // 18  :
                    // 19  thou(tds)
                    // 20  hund(tds)
                    // 21  tens(tds)
                    // 22  ones(tds)
                    // 23  ,
                    // 24  S
                    // 25  T
                    // 26  :
                    // 27  status_temp
                    // 28  ,
                    // 29  S
                    // 30  H
                    // 31  :
                    // 32  status_hum
                    // 33  ,
                    // 34  S
                    // 35  A
                    // 36  :
                    // 37  status_air
                    // 38  ,
                    // 39  S
                    // 40  W
                    // 41  :
                    // 42  status_water
                    // 43  ,
                    // 44  R
                    // 45  :
                    // 46  region_code
                    // 47  \r
                    // 48  \n

                    msg_buf[0]  <= 8'h54;  // 'T'
                    msg_buf[1]  <= 8'h3A;  // ':'
                    msg_buf[2]  <= digit(snap_temp / 10);
                    msg_buf[3]  <= digit(snap_temp % 10);
                    msg_buf[4]  <= 8'h2C;  // ','

                    msg_buf[5]  <= 8'h48;  // 'H'
                    msg_buf[6]  <= 8'h3A;  // ':'
                    msg_buf[7]  <= digit(snap_hum / 10);
                    msg_buf[8]  <= digit(snap_hum % 10);
                    msg_buf[9]  <= 8'h2C;  // ','

                    msg_buf[10] <= 8'h41;  // 'A'
                    msg_buf[11] <= 8'h3A;  // ':'
                    msg_buf[12] <= digit(snap_mq / 1000);
                    msg_buf[13] <= digit((snap_mq / 100) % 10);
                    msg_buf[14] <= digit((snap_mq / 10) % 10);
                    msg_buf[15] <= digit(snap_mq % 10);
                    msg_buf[16] <= 8'h2C;  // ','

                    msg_buf[17] <= 8'h57;  // 'W'
                    msg_buf[18] <= 8'h3A;  // ':'
                    msg_buf[19] <= digit(snap_tds / 1000);
                    msg_buf[20] <= digit((snap_tds / 100) % 10);
                    msg_buf[21] <= digit((snap_tds / 10) % 10);
                    msg_buf[22] <= digit(snap_tds % 10);
                    msg_buf[23] <= 8'h2C;  // ','

                    // ST:s (temperature status)
                    msg_buf[24] <= 8'h53;  // 'S'
                    msg_buf[25] <= 8'h54;  // 'T'
                    msg_buf[26] <= 8'h3A;  // ':'
                    msg_buf[27] <= digit({6'd0, snap_st});
                    msg_buf[28] <= 8'h2C;  // ','

                    // SH:s (humidity status)
                    msg_buf[29] <= 8'h53;  // 'S'
                    msg_buf[30] <= 8'h48;  // 'H'
                    msg_buf[31] <= 8'h3A;  // ':'
                    msg_buf[32] <= digit({6'd0, snap_sh});
                    msg_buf[33] <= 8'h2C;  // ','

                    // SA:s (air status)
                    msg_buf[34] <= 8'h53;  // 'S'
                    msg_buf[35] <= 8'h41;  // 'A'
                    msg_buf[36] <= 8'h3A;  // ':'
                    msg_buf[37] <= digit({6'd0, snap_sa});
                    msg_buf[38] <= 8'h2C;  // ','

                    // SW:s (water status)
                    msg_buf[39] <= 8'h53;  // 'S'
                    msg_buf[40] <= 8'h57;  // 'W'
                    msg_buf[41] <= 8'h3A;  // ':'
                    msg_buf[42] <= digit({6'd0, snap_sw});
                    msg_buf[43] <= 8'h2C;  // ','

                    // R:r (region code)
                    msg_buf[44] <= 8'h52;  // 'R'
                    msg_buf[45] <= 8'h3A;  // ':'
                    msg_buf[46] <= digit({6'd0, snap_region});

                    msg_buf[47] <= 8'h0D;  // '\r'
                    msg_buf[48] <= 8'h0A;  // '\n'

                    msg_len  <= 6'd49;
                    char_idx <= 6'd0;
                    state    <= S_SEND;
                end

                S_SEND: begin
                    if (!uart_busy) begin
                        uart_data  <= msg_buf[char_idx];
                        uart_start <= 1'b1;
                        state      <= S_WAIT;
                    end
                end

                S_WAIT: begin
                    if (!uart_busy) begin
                        if (char_idx == msg_len - 1) begin
                            state <= S_IDLE;
                        end else begin
                            char_idx <= char_idx + 1;
                            state    <= S_SEND;
                        end
                    end
                end

                default: state <= S_IDLE;
            endcase
        end
    end

endmodule
