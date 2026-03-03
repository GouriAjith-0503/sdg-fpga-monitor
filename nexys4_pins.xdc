## =============================================================================
## Nexys 4 DDR Pin Constraints — SDG Monitor Project
## Target: xc7a100tcsg324-1
##
## IMPORTANT: Verify all PMOD pin assignments against the Nexys 4 DDR
##            Reference Manual / Schematic before programming!
## =============================================================================

## -----------------------------------------------------------------------------
## Clock — 100 MHz oscillator
## -----------------------------------------------------------------------------
set_property PACKAGE_PIN E3 [get_ports CLK100MHZ]
set_property IOSTANDARD LVCMOS33 [get_ports CLK100MHZ]
create_clock -period 10.000 -name sys_clk_pin -waveform {0.000 5.000} [get_ports CLK100MHZ]

## -----------------------------------------------------------------------------
## Reset — CPU_RESETN (active-low push button)
## -----------------------------------------------------------------------------
set_property PACKAGE_PIN C12 [get_ports CPU_RESETN]
set_property IOSTANDARD LVCMOS33 [get_ports CPU_RESETN]

## -----------------------------------------------------------------------------
## Region Selector — DIP Switches SW[1:0]
## 00 = Tropical, 01 = Arid, 10 = Temperate, 11 = Continental
## (Nexys 4 DDR: SW0 = J15, SW1 = L16)
## -----------------------------------------------------------------------------
set_property PACKAGE_PIN J15 [get_ports {SW[0]}]
set_property IOSTANDARD LVCMOS33 [get_ports {SW[0]}]

set_property PACKAGE_PIN L16 [get_ports {SW[1]}]
set_property IOSTANDARD LVCMOS33 [get_ports {SW[1]}]

## -----------------------------------------------------------------------------
## DHT11 Data — PMOD JA Pin 1
## (Directly from Nexys 4 DDR schematic: JA[1] = C17)
## Requires external 4.7kΩ pull-up resistor to 3.3V on the data line!
## -----------------------------------------------------------------------------
set_property PACKAGE_PIN C17 [get_ports dht11_data]
set_property IOSTANDARD LVCMOS33 [get_ports dht11_data]
set_property PULLUP true [get_ports dht11_data]

## -----------------------------------------------------------------------------
## UART TX to ESP32 — PMOD JB Pin 1
## (Nexys 4 DDR schematic: JB[1] = D14)
## Connect this pin to ESP32 RX. Share a common GND.
## -----------------------------------------------------------------------------
set_property PACKAGE_PIN D14 [get_ports uart_tx]
set_property IOSTANDARD LVCMOS33 [get_ports uart_tx]

## -----------------------------------------------------------------------------
## XADC Analog Inputs — Dedicated Analog Pins (no IOSTANDARD needed)
##
## VAUX6  (MQ135 Air Quality Sensor)
##   VAUXP[6] = Pin J3    VAUXN[6] = Pin K3
##
## VAUX14 (TDS Water Quality Sensor)
##   VAUXP[14] = Pin B1   VAUXN[14] = Pin A1
##
## NOTE: These are dedicated analog input pins on the Nexys 4 DDR.
##       They accept 0–1V differential input. Use a voltage divider
##       if your sensor outputs 0–3.3V or 0–5V.
## -----------------------------------------------------------------------------
set_property PACKAGE_PIN J3 [get_ports vauxp6]
set_property PACKAGE_PIN K3 [get_ports vauxn6]
set_property PACKAGE_PIN B1 [get_ports vauxp14]
set_property PACKAGE_PIN A1 [get_ports vauxn14]

## -----------------------------------------------------------------------------
## LEDs [15:0] — for debug output
## -----------------------------------------------------------------------------
set_property PACKAGE_PIN H17 [get_ports {LED[0]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[0]}]

set_property PACKAGE_PIN K15 [get_ports {LED[1]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[1]}]

set_property PACKAGE_PIN J13 [get_ports {LED[2]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[2]}]

set_property PACKAGE_PIN N14 [get_ports {LED[3]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[3]}]

set_property PACKAGE_PIN R18 [get_ports {LED[4]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[4]}]

set_property PACKAGE_PIN V17 [get_ports {LED[5]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[5]}]

set_property PACKAGE_PIN U17 [get_ports {LED[6]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[6]}]

set_property PACKAGE_PIN U16 [get_ports {LED[7]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[7]}]

set_property PACKAGE_PIN V16 [get_ports {LED[8]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[8]}]

set_property PACKAGE_PIN T15 [get_ports {LED[9]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[9]}]

set_property PACKAGE_PIN U14 [get_ports {LED[10]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[10]}]

set_property PACKAGE_PIN T16 [get_ports {LED[11]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[11]}]

set_property PACKAGE_PIN V15 [get_ports {LED[12]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[12]}]

set_property PACKAGE_PIN V14 [get_ports {LED[13]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[13]}]

set_property PACKAGE_PIN V12 [get_ports {LED[14]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[14]}]

set_property PACKAGE_PIN V11 [get_ports {LED[15]}]
set_property IOSTANDARD LVCMOS33 [get_ports {LED[15]}]

## =============================================================================
## End of constraints
## =============================================================================
