// The solver on cases people have measured: [test, lab, here]. Rerun tests/accuracy
// after any change to the solver and put the new numbers in. README.md has the same table.
export const CHECKS = [
  ['Drag of a cube', '1.05', '1.03'],
  ['Drag of a flat square plate', '1.17', '1.02'],
  ['Drag of a 1 m ball at 60 mph', '0.07 to 0.5, depending on speed and roughness', '0.21'],
  ['Drag of a smooth car-like body (Ahmed body, 25° back)', '0.29', '0.54 (reads high)'],
  ['Air 1.5 m above a 1 kW heater', '0.86 m/s and 10.3°C warmer', '0.73 m/s and 10.3°C warmer'],
  ['Jet of air, 12 widths from its nozzle', '2.5 to 3.7 m/s', '2.4 m/s'],
  ['Air trading places through an open door, 20°C apart', '0.35 to 0.42 m³/s', '0.41 to 0.46 m³/s'],
  ['40 cm pedestal fan on high, 1.2 m away', '2.1 to 3.3 m/s (fan labels)', '2.9 m/s'],
  ['Heat a 12,000 BTU/h window AC takes out of a closed room in 16 s', '39.1 kJ (what was set)', '38.8 kJ'],
];
