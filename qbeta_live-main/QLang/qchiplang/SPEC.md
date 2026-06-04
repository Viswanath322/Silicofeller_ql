# QChipLang — Application-Specific Superconducting Quantum Chip DSL
## Language Specification v1.0

QChipLang (`.qcl`) is a domain-specific language for designing application-specific
superconducting quantum processors. It compiles to Qiskit Metal Python, generating
complete chip layouts with parametric components, routing, and design-rule checking
for fabrication.

---

## Design Philosophy

1. **Scale-first**: Native support for 50,000+ qubit arrays via tiling primitives
2. **Application-specific**: Chip *topology* is declared per algorithm (QFT, QAOA, VQE, etc.)
3. **Fabrication-aware**: All geometry is expressed in micron-space with material stacks
4. **Hierarchical**: Chips are composed of tiles → planes → chips → wafers
5. **Constraint-driven**: Design-rule checks (DRC) are embedded in the language

---

## Syntax Reference

### 1. Header & Metadata

```qcl
chip MyChip {
    version: "1.0"
    process: "IBM_7nm_SC"          // Superconducting process node
    target_fridge: "BlueFors_XLD"  // Dilution refrigerator target
    qubit_count: 50000
    qubit_type: transmon            // transmon | fluxonium | xmon | gatemon
    frequency_band: [4.5GHz, 5.5GHz]
    anharmonicity: -200MHz
    T1_target: 100us
    T2_target: 150us
}
```

### 2. Qubit Declaration

```qcl
// Named single qubit
qubit q0 {
    type: transmon
    frequency: 5.0GHz
    Ej: 15GHz              // Josephson energy
    Ec: 0.25GHz            // Charging energy
    pad_gap: 30um
    pad_width: 400um
    pad_height: 90um
    position: (0um, 0um)
}

// Qubit array (vectorized)
qubit[8][8] grid_a {
    type: transmon
    frequency: sweep(4.8GHz, 5.2GHz, alternating)  // Frequency spread to avoid crosstalk
    Ej: 15GHz
    Ec: 0.25GHz
    spacing: (1000um, 1000um)
    origin: (500um, 500um)
}
```

### 3. Resonator Declaration

```qcl
resonator r0 {
    type: quarter_wave          // quarter_wave | half_wave | lumped
    frequency: 6.8GHz
    coupling_Q: 10000
    kappa: 1MHz
    length: auto                // auto-calculated from frequency
    couples_to: q0
    coupling_gap: 10um
    meander_width: 10um
    meander_gap: 6um
}
```

### 4. Coupler Declaration

```qcl
coupler c_q0_q1 {
    type: tunable_transmon      // fixed | tunable_transmon | purcell | direct_cap
    connects: [q0, q1]
    coupling_strength: 10MHz
    max_zz: 50kHz
    flux_line: true
}
```

### 5. Connectivity (Topology)

```qcl
// Explicit edges
connect q0 -- q1 { type: capacitive, strength: 10MHz }
connect q0 -- q2 { type: inductive, strength: 8MHz  }

// Topology primitives
topology heavy_hex {
    apply_to: grid_a
    long_range: false
}

topology all_to_all {
    apply_to: qubit[0:7]
    max_degree: 4
}

topology qft_chain {
    apply_to: qubit[0:49999]
    pattern: ring            // ring | linear | 2d_grid | heavy_hex | kagome
}
```

### 6. Tiling (for 50k+ qubit chips)

```qcl
// Define a unit tile
tile TransmonTile {
    qubits: 4
    resonators: 4
    couplers: 4
    dimensions: (2000um, 2000um)
    layout: heavy_hex
    io_pins: [north, south, east, west]
}

// Tile the chip (50k qubits = 12500 tiles of 4 qubits)
tile_array main_array {
    tile: TransmonTile
    count: [125, 100]           // 125 × 100 = 12500 tiles = 50000 qubits
    pitch: (2050um, 2050um)     // tile size + 50um gap
    stitch_edges: true          // auto-connect neighboring tile io_pins
    boundary: (0, 0, 256250um, 205000um)
}
```

### 7. Control & Readout Lines

```qcl
feedline fl_row0 {
    connects: resonators[row=0]
    impedance: 50ohm
    width: 10um
    gap: 6um
    route: horizontal
    cpw_type: coplanar_waveguide
}

flux_line flx0 {
    targets: coupler[type=tunable_transmon]
    width: 4um
    mutual_inductance: 2pH
    shielding: true
}

drive_line drv0 {
    targets: qubit[0:99]
    shared: true                // frequency-multiplexed
    mux_count: 10
    bandwidth: 500MHz
}
```

### 8. Packaging & I/O

```qcl
package {
    type: flip_chip             // flip_chip | wire_bond | coax
    bump_pitch: 100um
    under_bump_metal: Al
    io_count: 512
    edge_launch: true
}

io_port p0 {
    connects: feedline[0]
    type: SMA
    position: edge(north, 0)
}
```

### 9. Process Stack

```qcl
process_stack {
    substrate: sapphire { thickness: 430um, er: 9.4 }
    layer base_metal {
        material: Nb
        thickness: 200nm
        deposition: sputtering
        pattern: subtractive
    }
    layer josephson {
        material: Al_AlOx_Al
        thickness: [30nm, 1.5nm, 30nm]
        junction_type: manhattan
    }
    layer dielectric {
        material: SiO2
        thickness: 300nm
        er: 3.9
    }
    layer top_metal {
        material: Nb
        thickness: 100nm
    }
    layer airbridge {
        material: Au
        height: 2um
        spans: crossings
    }
}
```

### 10. Design Rules (DRC)

```qcl
design_rules {
    min_gap: 4um
    min_trace_width: 4um
    min_junction_area: 0.01um2
    max_junction_area: 0.1um2
    min_pad_gap: 20um
    min_resonator_length: 1000um
    qubit_exclusion_zone: 200um     // no metal within 200um of qubit pad
    ground_plane_holes: true        // perforate ground to reduce trapped flux
    ground_hole_diameter: 10um
    ground_hole_pitch: 30um
    check_crosstalk: true
    check_frequency_collision: true
    collision_threshold: 20MHz
}
```

### 11. Algorithms / Application Templates

```qcl
// Application-specific topology shortcuts
application QFT {
    qubits: 1024
    connectivity: linear_with_all_pairs
    gate_set: [CZ, X, Rz]
    resonator_per_qubit: true
    coupler_type: fixed
}

application QAOA {
    qubits: 50000
    problem_graph: from_file("graph.edgelist")
    connectivity: match_problem_graph
    coupler_type: tunable_transmon
    p_layers: 10
}

application QEC_surface {
    code: surface_17             // surface_17 | surface_49 | heavy_hex_72
    distance: 7
    data_qubits: auto
    ancilla_qubits: auto
    syndrome_extraction: parallel
    fast_feedforward: true
}
```

### 12. Simulation Directives

```qcl
simulate {
    mode: eigenmode             // eigenmode | transient | s_parameter
    solver: HFSS                // HFSS | Sonnet | OpenEMS
    mesh_refinement: adaptive
    frequency_sweep: [4GHz, 8GHz]
    export_q3d: true
}
```

---

## Compilation Targets

| Target | Output |
|--------|--------|
| `qiskit_metal` | Python `.py` using Qiskit Metal API |
| `gds` | GDSII layout via gdspy |
| `netlist` | SPICE/LTSpice netlist |
| `hfss_project` | ANSYS HFSS `.aedt` project |
| `openems` | OpenEMS simulation XML |
| `json_ir` | Intermediate representation (for toolchain integration) |

---

## Type System

- **Frequency**: `Hz`, `kHz`, `MHz`, `GHz`, `THz`
- **Length**: `nm`, `um`, `mm`, `cm`
- **Time**: `ns`, `us`, `ms`
- **Energy**: `GHz` (natural units), `eV`, `meV`
- **Angle**: `deg`, `rad`
- **Impedance**: `ohm`
- **Inductance**: `pH`, `nH`
- **Capacitance**: `fF`, `pF`
- **Resistance**: `ohm`, `kohm`
- **Power**: `dBm`, `mW`, `uW`
