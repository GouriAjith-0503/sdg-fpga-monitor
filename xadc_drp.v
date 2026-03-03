`timescale 1ns / 1ps
// =============================================================================
// Standalone XADC DRP Interface — No IP Wizard Required
// Directly instantiates the XADC primitive and reads analog channels
// via the Dynamic Reconfiguration Port (DRP).
//
// Channels read:
//   VAUX6  (address 7'h16) — MQ135 air quality sensor
//   VAUX14 (address 7'h1E) — TDS water quality sensor
//
// The 12-bit ADC data is right-justified (bits [15:4] of the DRP output).
// =============================================================================
module xadc_drp (
    input  wire        clk,          // 100 MHz system clock
    input  wire        rst,
    // Analog inputs — directly to FPGA analog pins
    input  wire        vauxp6,       // MQ135 positive
    input  wire        vauxn6,       // MQ135 negative
    input  wire        vauxp14,      // TDS positive
    input  wire        vauxn14,      // TDS negative
    // Outputs
    output reg  [11:0] mq135_data,   // 12-bit ADC result for MQ135
    output reg  [11:0] tds_data,     // 12-bit ADC result for TDS
    output reg         data_valid    // Pulses high when both readings updated
);

    // -------------------------------------------------------------------------
    // XADC DRP wires
    // -------------------------------------------------------------------------
    wire [15:0] do_out;       // DRP data output
    wire        drdy;         // DRP data ready
    wire        eoc;          // End Of Conversion
    wire        eos;          // End Of Sequence
    wire        busy;         // XADC busy
    wire [4:0]  channel_out;  // Current conversion channel

    reg  [6:0]  daddr = 7'h00;  // DRP address
    reg         den   = 1'b0;   // DRP enable
    wire [15:0] di_in = 16'd0;  // DRP data input (not writing)
    wire        dwe   = 1'b0;   // DRP write enable (read only)

    // -------------------------------------------------------------------------
    // XADC Primitive Instantiation
    // -------------------------------------------------------------------------
    // 16-element analog input buses — tie unused channels to 0.
    wire [15:0] vauxp;
    wire [15:0] vauxn;

    assign vauxp = {1'b0, vauxp14, 7'b0, vauxp6, 6'b0};
    //              [15]  [14]     [13:7] [6]     [5:0]
    assign vauxn = {1'b0, vauxn14, 7'b0, vauxn6, 6'b0};

    XADC #(
        // ---- Init registers for Channel Sequencer mode ----
        // INIT_40: Configuration Register 0
        //   [15:12] = 0 (averaging off for speed)
        //   [11]    = 0 (no external MUX)
        //   [9:8]   = 01 (single-pass sequencer)
        //   [4:0]   = Channel (ignored in sequencer mode; set to 0)
        .INIT_40(16'h0100),

        // INIT_41: Configuration Register 1
        //   [15:12] = SEQ mode bits = 0001 (single-pass)
        //   [3:0]   = 0000 (no calibration)
        .INIT_41(16'h20FF),

        // INIT_42: Configuration Register 2
        //   [15:8]  = DCLK division (set to 0x0A for divide-by-10 → ~10 MHz ADCCLK)
        //   [5:4]   = Power-down bits (00 = normal)
        .INIT_42(16'h0A00),

        // INIT_48: Sequencer channel selection register 0
        //   bit 8 = on-chip temp, bit 9 = VCCINT (optional)
        //   For simplicity, enable temp+vccint: 0x0300
        .INIT_48(16'h0300),

        // INIT_49: Sequencer channel selection register 1 (auxiliary channels)
        //   bit 6  = VAUX6  (MQ135)
        //   bit 14 = VAUX14 (TDS)
        .INIT_49(16'h4040),

        // INIT_4A / 4B: Averaging registers (no averaging)
        .INIT_4A(16'h0000),
        .INIT_4B(16'h0000),

        // INIT_4C / 4D: Bipolar/unipolar (0 = unipolar, which is what we want)
        .INIT_4C(16'h0000),
        .INIT_4D(16'h0000),

        // INIT_4E / 4F: Acquisition time (0 = default 4 ADCCLK settling)
        .INIT_4E(16'h0000),
        .INIT_4F(16'h0000),

        // ---- Alarm Thresholds — disabled (set very wide) ----
        .INIT_50(16'hB5ED),  // Temp upper alarm
        .INIT_51(16'h57E4),  // VCCINT upper
        .INIT_52(16'hA147),  // VCCAUX upper
        .INIT_53(16'hCA33),  // OT alarm
        .INIT_54(16'hA93A),  // Temp lower
        .INIT_55(16'h52C6),  // VCCINT lower
        .INIT_56(16'h9555),  // VCCAUX lower
        .INIT_57(16'hAE4E),  // OT reset
        .INIT_58(16'h5999),  // VBRAM upper
        .INIT_5C(16'h5111),  // VBRAM lower

        .SIM_MONITOR_FILE(""),
        .IS_CONVSTCLK_INVERTED(1'b0),
        .IS_DCLK_INVERTED(1'b0)
    ) xadc_inst (
        // Clock & Reset
        .DCLK(clk),
        .RESET(rst),

        // DRP Interface
        .DADDR(daddr),
        .DEN(den),
        .DI(di_in),
        .DWE(dwe),
        .DO(do_out),
        .DRDY(drdy),

        // Status
        .BUSY(busy),
        .CHANNEL(channel_out),
        .EOC(eoc),
        .EOS(eos),

        // Alarm outputs (active-low; active when threshold violated)
        .ALM(),
        .OT(),

        // JTAG interface (active-low)
        .JTAGBUSY(),
        .JTAGLOCKED(),
        .JTAGMODIFIED(),

        // Conversion triggers (active-low; active when threshold violated)
        .CONVST(1'b0),
        .CONVSTCLK(1'b0),

        // Dedicated analog input
        .VP(1'b0),
        .VN(1'b0),

        // Auxiliary analog inputs
        .VAUXP(vauxp),
        .VAUXN(vauxn),

        .MUXADDR()
    );

    // -------------------------------------------------------------------------
    // DRP Read State Machine
    // -------------------------------------------------------------------------
    // After End-Of-Sequence (EOS), read VAUX6 and VAUX14 status registers.
    //
    // XADC status register addresses:
    //   0x16 = VAUX6 result
    //   0x1E = VAUX14 result

    localparam S_IDLE       = 3'd0;
    localparam S_READ_MQ135 = 3'd1;
    localparam S_WAIT_MQ135 = 3'd2;
    localparam S_READ_TDS   = 3'd3;
    localparam S_WAIT_TDS   = 3'd4;
    localparam S_DONE       = 3'd5;

    reg [2:0] state = S_IDLE;

    always @(posedge clk) begin
        if (rst) begin
            state      <= S_IDLE;
            den        <= 1'b0;
            daddr      <= 7'h00;
            mq135_data <= 12'd0;
            tds_data   <= 12'd0;
            data_valid <= 1'b0;
        end else begin
            // Default: de-assert strobe signals
            den        <= 1'b0;
            data_valid <= 1'b0;

            case (state)
                S_IDLE: begin
                    if (eos) begin
                        // Sequence complete — go read the results
                        state <= S_READ_MQ135;
                    end
                end

                S_READ_MQ135: begin
                    daddr <= 7'h16;       // VAUX6 status register
                    den   <= 1'b1;
                    state <= S_WAIT_MQ135;
                end

                S_WAIT_MQ135: begin
                    if (drdy) begin
                        mq135_data <= do_out[15:4]; // 12-bit result
                        state      <= S_READ_TDS;
                    end
                end

                S_READ_TDS: begin
                    daddr <= 7'h1E;       // VAUX14 status register
                    den   <= 1'b1;
                    state <= S_WAIT_TDS;
                end

                S_WAIT_TDS: begin
                    if (drdy) begin
                        tds_data   <= do_out[15:4];
                        data_valid <= 1'b1;
                        state      <= S_DONE;
                    end
                end

                S_DONE: begin
                    // Wait for next EOS
                    state <= S_IDLE;
                end

                default: state <= S_IDLE;
            endcase
        end
    end

endmodule
