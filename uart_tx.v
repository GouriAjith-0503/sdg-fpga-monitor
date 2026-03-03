`timescale 1ns / 1ps
// =============================================================================
// UART Transmitter — 8-N-1, No AXI
// Parameterized baud rate. Default: 115200 @ 100 MHz
// =============================================================================
module uart_tx #(
    parameter CLK_FREQ_HZ = 100000000,
    parameter BAUD_RATE   = 115200
)(
    input  wire       clk,
    input  wire       rst,
    input  wire       tx_start,   // Pulse high for one clock to begin
    input  wire [7:0] tx_data,    // Byte to transmit (latched on tx_start)
    output reg        tx_out,     // Serial output line (idle HIGH)
    output reg        tx_busy     // HIGH while transmitting
);

    localparam CLKS_PER_BIT = CLK_FREQ_HZ / BAUD_RATE;

    // States
    localparam IDLE  = 2'd0;
    localparam START = 2'd1;
    localparam DATA  = 2'd2;
    localparam STOP  = 2'd3;

    reg [1:0]  state     = IDLE;
    reg [15:0] clk_count = 16'd0;
    reg [2:0]  bit_index = 3'd0;
    reg [7:0]  tx_shift  = 8'd0;

    always @(posedge clk) begin
        if (rst) begin
            state     <= IDLE;
            tx_out    <= 1'b1;
            tx_busy   <= 1'b0;
            clk_count <= 16'd0;
            bit_index <= 3'd0;
            tx_shift  <= 8'd0;
        end else begin
            case (state)
                // ----------------------------------------------------------
                IDLE: begin
                    tx_out  <= 1'b1;
                    tx_busy <= 1'b0;
                    if (tx_start) begin
                        tx_shift  <= tx_data;
                        tx_busy   <= 1'b1;
                        clk_count <= 16'd0;
                        state     <= START;
                    end
                end

                // ----------------------------------------------------------
                START: begin
                    tx_out <= 1'b0;           // Start bit = LOW
                    if (clk_count < CLKS_PER_BIT - 1) begin
                        clk_count <= clk_count + 1;
                    end else begin
                        clk_count <= 16'd0;
                        bit_index <= 3'd0;
                        state     <= DATA;
                    end
                end

                // ----------------------------------------------------------
                DATA: begin
                    tx_out <= tx_shift[bit_index]; // LSB first
                    if (clk_count < CLKS_PER_BIT - 1) begin
                        clk_count <= clk_count + 1;
                    end else begin
                        clk_count <= 16'd0;
                        if (bit_index == 3'd7) begin
                            state <= STOP;
                        end else begin
                            bit_index <= bit_index + 1;
                        end
                    end
                end

                // ----------------------------------------------------------
                STOP: begin
                    tx_out <= 1'b1;           // Stop bit = HIGH
                    if (clk_count < CLKS_PER_BIT - 1) begin
                        clk_count <= clk_count + 1;
                    end else begin
                        clk_count <= 16'd0;
                        tx_busy   <= 1'b0;
                        state     <= IDLE;
                    end
                end

                default: state <= IDLE;
            endcase
        end
    end

endmodule
