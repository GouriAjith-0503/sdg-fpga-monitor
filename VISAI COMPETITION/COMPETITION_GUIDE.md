# EcoMatrix: SDG Environmental Monitor - Competition Guide

This document contains the project data for the VISAI Competition. Use the sections below to update your PPTs, prepare for the presentation, and record the video voiceover.

## 1. Project Overview
**Title:** EcoMatrix: Hardware-Accelerated Multi-Region SDG Monitor
**Goal:** To provide localized, real-time environmental monitoring aligned with United Nations Sustainable Development Goals (SDGs) using a distributed FPGA-IoT architecture.

---

## 2. PPT Slide Content (Copy to Slides)

### Slide 1: Title
*   **Main Title:** EcoMatrix
*   **Subtitle:** Multi-Region Environmental Monitoring via FPGA & IoT
*   **Team ID:** SCC260083
*   **SDG Focus:** 3, 6, 11, 13

### Slide 2: The Problem
*   Environmental monitoring often lacks localization.
*   Standard thresholds for "danger" (e.g., heatwaves) differ globally (Tropical vs. Arid).
*   Low-latency processing is needed for critical alerts without relying solely on the cloud.

### Slide 3: The Solution
*   **Hardware-First Approach:** Real-time data classification on FPGA.
*   **Region-Aware Intelligence:** Dynamic threshold switching (Tropical, Arid, Temperate, Continental).
*   **Seamless Integration:** From physical sensors to a cloud-based dashboard.

### Slide 4: System Architecture
*   **Sensors:** DHT11 (Temp/Hum), MQ-135 (Air Quality), TDS (Water Quality).
*   **Edge Processing (FPGA):** RTL-based classifier for sub-millisecond status analysis.
*   **Connectivity (ESP32):** Bridges FPGA data to the global web via Wi-Fi.
*   **Cloud (Cloudflare Workers):** Backend for data logging and D1 SQL database.
*   **Frontend:** React/Chart.js Dashboard for visualization.

### Slide 5: Region-Aware Classification
| Region | Temp Profile | Humidity Profile | Primary Use Case |
| :--- | :--- | :--- | :--- |
| **Tropical** | 22°C - 35°C | 50% - 80% | SE Asia, Coastal India |
| **Arid** | 20°C - 45°C | 10% - 40% | Rajasthan, Middle East |
| **Temperate** | 10°C - 25°C | 30°C - 60% | Europe, Australia |
| **Continental**| -5°C - 20°C | 25° - 55% | Russia, Canada |

### Slide 6: SDG Impact
*   **SDG 6 (Clean Water):** Real-time TDS monitoring for safe drinking water.
*   **SDG 11 (Sustainable Cities):** Air quality (MQ-135) monitoring for urban health.
*   **SDG 13 (Climate Action):** Accurate climate data logging for long-term trends.

### Slide 7: Future Enhancements
*   Implementation of Machine Learning on FPGA (TinyML) for predictive alerts.
*   Expansion to more sensors (CO2, PM2.5).
*   Global sensor mesh network.

---

## 3. Competition Notes (For "imp notes.docx")
*   **Key Advantage:** Explain that the FPGA is much faster than a standard Arduino/ESP32 for classification because it processes all sensor data in parallel logic gates rather than sequential code.
*   **Technical Highlight:** Mention the use of UART protocol for reliable board-to-board communication.
*   **Judging Point:** Emphasize that the "Region-Aware" feature makes this project commercially viable for a global market.
*   **Resource Usage:** The FPGA design is optimized for low power and high reliability (look at the `sdg_monitor_top.v` hierarchy).

---

## 4. Video Voiceover Script

**[0:00 - 0:10] Introduction**
"Hello everyone. This is EcoMatrix, our solution for localized environmental monitoring aligned with the UN’s Sustainable Development Goals. In a world of changing climates, one threshold does not fit all."

**[0:10 - 0:25] Hardware Walkthrough**
"Our system starts with the Nexys 4 FPGA. It interfaces with DHT11, MQ-135, and TDS sensors. Unlike traditional systems, the classification happens directly in the hardware using optimized Verilog logic, ensuring instant response times."

**[0:25 - 0:45] Region-Aware Feature**
"What makes EcoMatrix unique is its region-aware intelligence. By simply toggling DIP switches, the system adapts its safety thresholds for Tropical, Arid, or Temperate climates. This allows for precise monitoring whether you’re in a desert or a rainforest."

**[0:45 - 1:05] Software/Cloud Integration**
"Data is passed via UART to an ESP32, which pushes real-time updates to our Cloudflare-powered dashboard. Here, users can track long-term trends and receive instant alerts, helping communities achieve goals for clean water and sustainable living."

**[1:05 - 1:15] Conclusion**
"EcoMatrix is more than a monitor; it's a scalable platform for a sustainable future. Thank you for watching our demonstration."

---

## 5. Detailed Technical FAQ (For Judges)

### Q1: Why use an FPGA instead of a simple microcontroller like an Arduino?
**Answer:** The primary reason is **parallelism**. An Arduino processes code line-by-line (sequentially), which introduces "jitter" or delay as you add more sensors. Our FPGA implementation uses dedicated hardware logic for each sensor. The `threshold_classifier` evaluates all four sensor statuses (Temp, Hum, Air, Water) simultaneously in a single clock cycle. This makes the system more deterministic and suitable for critical industrial safety applications.

### Q2: How does the "Multi-Region" feature work technically?
**Answer:** We implemented a "Region-Aware" profile system in Verilog. There are 2 physical DIP switches on the Nexys board mapped to a `region_sel` signal. Inside the code, a large `case` statement dynamically swaps the comparison thresholds. For example, in 'Arid' mode, the 'Good' temperature limit goes up to 45°C, whereas in 'Continental' mode, it drops to 20°C. This allows the same hardware to be deployed globally without changing the firmware.

### Q3: How is data reliably moved from the FPGA to the Cloud?
**Answer:** We use a **3-tier architecture**:
1.  **Edge Tier (FPGA):** The `data_packager.v` module snapshots sensor data and converts binary values to an ASCII string (Format: `T:xx,H:xx,A:xxxx...`). 
2.  **Bridge Tier (ESP32):** The ESP32 listens via UART at 115200 baud. It parses the custom key-value format and rebuilds it into a JSON object.
3.  **Cloud Tier (Cloudflare):** The JSON is sent via a secure HTTPS POST request to a Cloudflare Worker, which stores it in a D1 SQL database and updates the dashboard.

### Q4: How do you ensure the security of the sensor data?
**Answer:** Even though it's environmental data, we implemented an `x-api-key` security layer. The ESP32 includes a 256-bit hash key in its HTTP headers. The Cloudflare backend verifies this key before allowing any `INSERT` into the database. This prevents "data poisoning" where unauthorized users might try to send fake sensor readings to our dashboard.

### Q5: What was the biggest challenge in the Verilog coding?
**Answer:** Handling the **Binary-to-ASCII conversion** in hardware. Since sensors like MQ-135 provide 12-bit data (0–4095), we had to write custom logic in the `data_packager` to extract thousands, hundreds, tens, and ones digits using combinatorial division and modulo operators, then map them to ASCII values for the UART transmission.

---

## 6. Judges' "Show-Off" Points (Keep these in mind!)
*   **Real-time Logic:** Explain that the status LEDs on the board change *instantly* when thresholds are crossed, even before the dashboard updates. This proves the "Edge Intelligence" of the FPGA.
*   **Cloudflare D1:** Mention that using D1 (SQLite at the edge) ensures the dashboard is fast even for users on the other side of the planet.
*   **Reliability:** Note that the `dht11_controller.v` implements a full timing-based state machine to talk to the sensor, rather than relying on a library. This is "true" hardware design.
*   **Commercial Potential:** Frame the "Region Selector" as a key commercial selling point—one SKU for جهانی (Global) markets.
