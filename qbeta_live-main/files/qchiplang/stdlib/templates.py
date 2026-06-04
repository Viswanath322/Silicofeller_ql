"""
QChipLang Standard Library
Pre-built topology macros, tile templates, and full chip archetypes
for common quantum computing applications.

Import in .qcl files via: include "stdlib/topologies.qcl"
(The compiler resolves stdlib/ paths automatically)
"""

# ─── Topology Generators ─────────────────────────────────────────────────────

STDLIB_HEAVY_HEX = """
// Heavy-Hex topology (IBM-style)
// Degree-2/3 mixed graph — reduces ZZ crosstalk vs all-to-all
// For n qubits: n_data = n, n_ancilla = ceil(n/2)
topology heavy_hex {
    apply_to: qubit
    pattern: heavy_hex
    long_range: false
    edge_ratio: 0.5     // data:ancilla ratio
}
"""

STDLIB_SURFACE_CODE_TILE = """
// Surface code unit cell (distance-3)
tile SurfaceCodeTile {
    qubits: 9           // 5 data + 4 ancilla
    resonators: 9
    couplers: 8
    dimensions: (4500um, 4500um)
    layout: surface_17
    io_pins: [north, south, east, west]
    data_qubit_positions: [
        (500, 500), (2250, 500), (4000, 500),
        (500, 2250), (4000, 2250),
        (500, 4000), (2250, 4000), (4000, 4000)
    ]
    ancilla_positions: [
        (1375, 1375), (3125, 1375),
        (1375, 3125), (3125, 3125)
    ]
}
"""

STDLIB_QFT_LINEAR = """
// QFT chain tile — linear nearest-neighbor + all-pairs long-range
// Efficient for Quantum Fourier Transform up to 20 qubits/tile
tile QFTTile {
    qubits: 20
    resonators: 20
    couplers: 20 + 190  // NN + all-pairs
    dimensions: (10000um, 2000um)
    layout: linear_all_pairs
    frequency_spread: alternating
}
"""

STDLIB_QAOA_TILE = """
// QAOA tile — problem-graph-aware connectivity
// Supports dense random graphs up to degree-6
tile QAOATile {
    qubits: 16
    resonators: 16
    couplers: 48         // up to degree-6 per qubit
    dimensions: (4000um, 4000um)
    layout: 2d_grid
    coupler_type: tunable_transmon
    long_range: true
    long_range_max_distance: 2800um
}
"""

STDLIB_VQE_TILE = """
// VQE tile — molecular orbital topology
// Supports up to 10 spatial orbitals (20 qubits with spin)
tile VQETile {
    qubits: 20
    resonators: 20
    couplers: 30         // hardware-efficient ansatz connectivity
    dimensions: (5000um, 4000um)
    layout: brickwork
    coupler_type: fixed
}
"""

# ─── Full Chip Archetypes ────────────────────────────────────────────────────

ARCHETYPE_50K_QAOA = """
// 50,000-qubit QAOA processor
// Architecture: 3,125 QAOATiles of 16 qubits each
// Layout: 50×62.5 tile grid ≈ 200mm × 250mm die
// Recommended: Multi-chiplet (4×4 dies, each ~50mm × 62.5mm)

chip QAOA_50K {
    version: "1.0"
    process: "IBM_7nm_SC"
    target_fridge: "BlueFors_XLD"
    qubit_count: 50000
    qubit_type: transmon
    frequency_band: [4.5GHz, 5.5GHz]
    anharmonicity: -200MHz
    T1_target: 100us
    T2_target: 150us
}

tile QAOATile {
    qubits: 16
    resonators: 16
    couplers: 48
    dimensions: (4000um, 4000um)
    layout: 2d_grid
    coupler_type: tunable_transmon
}

tile_array main_array {
    tile: QAOATile
    count: [56, 57]       // 56×57 = 3192 tiles × 16 = 51072 qubits
    pitch: (4100um, 4100um)
    stitch_edges: true
}
"""

ARCHETYPE_50K_QEC = """
// 50,000-qubit fault-tolerant surface code processor
// 4,444 surface code patches of ~9 physical qubits each
// Logical qubit count: ~2,222 (distance-3, threshold margin)

chip QEC_50K {
    version: "1.0"
    qubit_count: 50000
    qubit_type: transmon
    frequency_band: [4.5GHz, 5.5GHz]
    T1_target: 200us
    T2_target: 300us
}

application QEC_surface {
    code: surface_17
    distance: 7
    data_qubits: auto
    ancilla_qubits: auto
    syndrome_extraction: parallel
    fast_feedforward: true
}

design_rules {
    min_gap: 4um
    min_trace_width: 4um
    min_junction_area: 0.01um2
    max_junction_area: 0.1um2
    qubit_exclusion_zone: 200um
    check_crosstalk: true
    check_frequency_collision: true
    collision_threshold: 20MHz
}
"""

ARCHETYPE_1K_VQE = """
// 1,000-qubit VQE processor — near-term chemistry simulation
// Suitable for single-die: ~14mm × 14mm at 200um qubit pitch

chip VQE_1K {
    version: "1.0"
    process: "Google_Sycamore_SC"
    qubit_count: 1024
    qubit_type: transmon
    frequency_band: [4.8GHz, 5.2GHz]
    T1_target: 80us
    T2_target: 100us
}

qubit[32][32] main_grid {
    type: transmon
    frequency: sweep(4.8GHz, 5.2GHz, alternating)
    Ej: 15GHz
    Ec: 0.25GHz
    spacing: (430um, 430um)
    origin: (215um, 215um)
}

topology heavy_hex {
    apply_to: main_grid
    long_range: false
}
"""


def get_template(name: str) -> str:
    templates = {
        'heavy_hex': STDLIB_HEAVY_HEX,
        'surface_code_tile': STDLIB_SURFACE_CODE_TILE,
        'qft_linear': STDLIB_QFT_LINEAR,
        'qaoa_tile': STDLIB_QAOA_TILE,
        'vqe_tile': STDLIB_VQE_TILE,
        '50k_qaoa': ARCHETYPE_50K_QAOA,
        '50k_qec': ARCHETYPE_50K_QEC,
        '1k_vqe': ARCHETYPE_1K_VQE,
    }
    return templates.get(name, f"// Template '{name}' not found")


def list_templates():
    return [
        'heavy_hex', 'surface_code_tile', 'qft_linear',
        'qaoa_tile', 'vqe_tile', '50k_qaoa', '50k_qec', '1k_vqe'
    ]
