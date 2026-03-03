`timescale 1ns / 1ps

module tb_dht11_controller;

    // Inputs
    reg clk;
    reg rst;
    
    // Bidirectional
    wire dht11_data;

    // Outputs
    wire [7:0] temperature;
    wire [7:0] humidity;
    wire valid;
    wire error;

    // Simulation drive signal
    reg dht11_drive;

    // Instantiate the Unit Under Test (UUT)
    dht11_controller #(
        .CLK_FREQ_HZ(100000000)
    ) uut (
        .clk(clk), 
        .rst(rst), 
        .dht11_data(dht11_data), 
        .temperature(temperature), 
        .humidity(humidity), 
        .valid(valid), 
        .error(error)
    );

    // Tri-state buffer for simulation drive
    assign dht11_data = (dht11_drive === 1'b0) ? 1'b0 : 1'bz;
    // Weak pull-up
    pullup(dht11_data);

    // Clock definition
    always #5 clk = ~clk; // 100MHz clock implies 10ns period -> toggle every 5ns

    // Tasks for sending data
    task send_bit_0;
        begin
            dht11_drive = 0;
            #50000; // 50us low
            dht11_drive = 1'bz;
            #27000; // 27us high (for '0')
        end
    endtask

    task send_bit_1;
        begin
            dht11_drive = 0;
            #50000; // 50us low
            dht11_drive = 1'bz;
            #70000; // 70us high (for '1')
        end
    endtask

    task send_byte;
        input [7:0] byte_val;
        integer i;
        begin
            for (i = 7; i >= 0; i = i - 1) begin
                if (byte_val[i]) 
                    send_bit_1();
                else 
                    send_bit_0();
            end
        end
    endtask

    initial begin
        // Initialize Inputs
        clk = 0;
        rst = 1;
        dht11_drive = 1'bz;

        // Wait 100 ns for global reset to finish
        #100;
        rst = 0;

        // Wait for Start Signal (Low > 18ms)
        wait (dht11_data === 1'b0);
        $display("Start signal detected (Low)");
        
        // Wait for release
        wait (dht11_data === 1'b1);
        $display("Start signal released (High)");

        // Wait 20-40us
        #30000;

        // DHT11 Response: Low 80us
        dht11_drive = 0;
        #80000;
        
        // DHT11 Response: High 80us
        dht11_drive = 1'bz;
        #80000;

        // Send Data: 40 bits
        // Hum Int: 45 (00101101)
        send_byte(8'b00101101);
        
        // Hum Dec: 0
        send_byte(8'b00000000);
        
        // Temp Int: 25 (00011001)
        send_byte(8'b00011001);
        
        // Temp Dec: 0
        send_byte(8'b00000000);
        
        // Checksum: 45 + 0 + 25 + 0 = 70 (01000110)
        send_byte(8'b01000110);
        
        // Release bus
        dht11_drive = 0;
        #50000; // End of transmission low
        dht11_drive = 1'bz;

        #1000000; // Wait 1ms
        
        if (valid && temperature == 8'd25 && humidity == 8'd45)
            $display("Test Passed: valid=%b temp=%d hum=%d", valid, temperature, humidity);
        else
            $display("Test Failed: valid=%b temp=%d hum=%d", valid, temperature, humidity);
            
        $stop;
    end
      
endmodule
