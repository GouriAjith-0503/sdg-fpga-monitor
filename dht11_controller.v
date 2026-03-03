`timescale 1ns / 1ps
module dht11_controller #(
    parameter CLK_FREQ_HZ = 100000000 // Default 100 MHz
)(
    input wire clk,
    input wire rst,
    inout wire dht11_data,
    output reg [7:0] temperature, // Integer part
    output reg [7:0] humidity,    // Integer part
    output reg valid,             // Data valid pulse
    output reg error              // Error flag
);

    // State Machine
    localparam IDLE = 4'd0;
    localparam SEND_START = 4'd1;
    localparam RELEASE_WAIT = 4'd2;
    localparam WAIT_RESPONSE_LOW = 4'd3;
    localparam WAIT_RESPONSE_HIGH = 4'd4;
    localparam READ_BIT_START = 4'd5;
    localparam READ_BIT_HIGH = 4'd6;
    localparam CHECK_DATA = 4'd7;
    localparam WAIT_DELAY = 4'd8;

    reg [3:0] state = IDLE;

    // Timing constants
    // Assuming 100MHz clock: 1us = 100 cycles
    localparam US_CYCLES = CLK_FREQ_HZ / 1000000;
    
    // 18ms start signal > 18000us
    localparam START_DELAY_CYCLES = 20000 * US_CYCLES; // 20ms safe
    
    // 2 seconds delay between reads
    localparam READ_INTERVAL_CYCLES = 2000000 * US_CYCLES;

    integer timer = 0;
    
    reg [39:0] data_buffer = 40'd0;
    integer bit_index = 0;
    
    reg dht11_drive_low = 1'b0;

    // Tri-state buffer
    assign dht11_data = (dht11_drive_low) ? 1'b0 : 1'bz;

    always @(posedge clk) begin
        if (rst) begin
            state <= IDLE;
            timer <= 0;
            dht11_drive_low <= 1'b0;
            valid <= 1'b0;
            error <= 1'b0;
            bit_index <= 0;
            temperature <= 8'd0;
            humidity <= 8'd0;
            data_buffer <= 40'd0;
        end else begin
            // Default strobes
            valid <= 1'b0;
            // Error flag is sticky for the cycle or state? Let's make it pulse or hold until next read.
            // In VHDL it was '0' by default but set in error states. 
            // Better to keep it low unless set.
            // Actually, let's keep it simple: valid/error pulse or hold state.
            // For now, mirroring VHDL simple logic.

            case (state)
                IDLE: begin
                    timer <= 0;
                    state <= SEND_START;
                    error <= 1'b0;
                end

                SEND_START: begin
                    dht11_drive_low <= 1'b1;
                    if (timer >= START_DELAY_CYCLES) begin
                        dht11_drive_low <= 1'b0;
                        timer <= 0;
                        state <= RELEASE_WAIT;
                    end else begin
                        timer <= timer + 1;
                    end
                end

                RELEASE_WAIT: begin
                    // Wait for DHT11 to pull low
                    if (dht11_data == 1'b0) begin
                        timer <= 0;
                        state <= WAIT_RESPONSE_LOW;
                    end else if (timer > 100 * US_CYCLES) begin
                        state <= WAIT_DELAY;
                        error <= 1'b1;
                    end else begin
                        timer <= timer + 1;
                    end
                end

                WAIT_RESPONSE_LOW: begin
                    // Wait for DHT11 to release low
                    if (dht11_data == 1'b1) begin
                        timer <= 0;
                        state <= WAIT_RESPONSE_HIGH;
                    end else if (timer > 100 * US_CYCLES) begin
                        state <= WAIT_DELAY;
                        error <= 1'b1;
                    end else begin
                        timer <= timer + 1;
                    end
                end

                WAIT_RESPONSE_HIGH: begin
                    // Wait for DHT11 to pull low to start data
                    if (dht11_data == 1'b0) begin
                        timer <= 0;
                        bit_index <= 0;
                        state <= READ_BIT_START;
                    end else if (timer > 100 * US_CYCLES) begin
                        state <= WAIT_DELAY;
                        error <= 1'b1;
                    end else begin
                        timer <= timer + 1;
                    end
                end

                READ_BIT_START: begin
                    // Wait for 50us low to end
                    if (dht11_data == 1'b1) begin
                        timer <= 0;
                        state <= READ_BIT_HIGH;
                    end else if (timer > 80 * US_CYCLES) begin
                        state <= WAIT_DELAY;
                        error <= 1'b1;
                    end else begin
                        timer <= timer + 1;
                    end
                end

                READ_BIT_HIGH: begin
                    // Measure high pulse width
                    if (dht11_data == 1'b0) begin
                        // End of bit pulse
                        if (timer > 40 * US_CYCLES) begin
                            data_buffer[39 - bit_index] <= 1'b1;
                        end else begin
                            data_buffer[39 - bit_index] <= 1'b0;
                        end

                        if (bit_index == 39) begin
                            state <= CHECK_DATA;
                        end else begin
                            bit_index <= bit_index + 1;
                            state <= READ_BIT_START;
                        end
                        timer <= 0;
                    end else begin
                        timer <= timer + 1;
                        if (timer > 100 * US_CYCLES) begin
                            state <= WAIT_DELAY;
                            error <= 1'b1;
                        end
                    end
                end

                CHECK_DATA: begin
                    // Checksum verification
                    if ((data_buffer[39:32] + data_buffer[31:24] + data_buffer[23:16] + data_buffer[15:8]) == data_buffer[7:0]) begin
                        humidity <= data_buffer[39:32];
                        temperature <= data_buffer[23:16];
                        valid <= 1'b1;
                        error <= 1'b0;
                    end else begin
                        error <= 1'b1;
                    end
                    timer <= 0;
                    state <= WAIT_DELAY;
                end

                WAIT_DELAY: begin
                    if (timer >= READ_INTERVAL_CYCLES) begin
                        state <= IDLE;
                        timer <= 0;
                    end else begin
                        timer <= timer + 1;
                    end
                end

                default: state <= IDLE;
            endcase
        end
    end

endmodule
