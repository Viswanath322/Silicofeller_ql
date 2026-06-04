import { createFileRoute } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Code2,
  Copy,
  Download,
  FileCode2,
  Loader2,
  Play,
  RefreshCw,
  Terminal,
  Zap,
} from "lucide-react";
import {
  qlangCompile,
  fetchQlangExamples,
  fetchQlangStatus,
  type QclCompileResponse,
  type QlangExample,
} from "@/lib/api/backend";

// ---------------------------------------------------------------------------
// Route definition
// ---------------------------------------------------------------------------

export const Route = createFileRoute("/_app/qlang")({
  head: () => ({ meta: [{ title: "QCL IDE — Silicofeller" }] }),
  component: QlangPage,
});

// ---------------------------------------------------------------------------
// QCL default example (4-qubit QAOA)
// ---------------------------------------------------------------------------

const DEFAULT_SOURCE = `// QChipLang — Application-Specific Superconducting Quantum Chip DSL
// Try the example or write your own .qcl source below

chip QAOA_4Q {
    version: "1.0"
    process: "IBM_7nm_SC"
    target_fridge: "BlueFors_XLD"
    qubit_count: 4
    qubit_type: transmon
    frequency_band: [4.5GHz, 5.5GHz]
    anharmonicity: -200MHz
    T1_target: 100us
    T2_target: 150us
}

qubit q0 {
    type: transmon
    frequency: 5.0GHz
    Ej: 15GHz
    Ec: 0.25GHz
    pad_gap: 30um
    pad_width: 400um
    pad_height: 90um
    position: (0um, 0um)
}

qubit q1 {
    type: transmon
    frequency: 5.2GHz
    Ej: 15GHz
    Ec: 0.25GHz
    pad_gap: 30um
    pad_width: 400um
    pad_height: 90um
    position: (1000um, 0um)
}

qubit q2 {
    type: transmon
    frequency: 4.9GHz
    Ej: 15GHz
    Ec: 0.25GHz
    pad_gap: 30um
    pad_width: 400um
    pad_height: 90um
    position: (0um, 1000um)
}

qubit q3 {
    type: transmon
    frequency: 5.1GHz
    Ej: 15GHz
    Ec: 0.25GHz
    pad_gap: 30um
    pad_width: 400um
    pad_height: 90um
    position: (1000um, 1000um)
}

resonator r0 {
    type: quarter_wave
    frequency: 6.8GHz
    coupling_Q: 10000
    kappa: 1MHz
    length: auto
    couples_to: q0
    coupling_gap: 10um
    meander_width: 10um
    meander_gap: 6um
}

coupler c_q0_q1 {
    type: tunable_transmon
    connects: [q0, q1]
    coupling_strength: 10MHz
    max_zz: 50kHz
    flux_line: true
}

coupler c_q1_q3 {
    type: fixed
    connects: [q1, q3]
    coupling_strength: 8MHz
}

coupler c_q0_q2 {
    type: fixed
    connects: [q0, q2]
    coupling_strength: 8MHz
}

coupler c_q2_q3 {
    type: fixed
    connects: [q2, q3]
    coupling_strength: 8MHz
}

feedline fl0 {
    connects: resonators[row=0]
    impedance: 50ohm
    width: 10um
    gap: 6um
    route: horizontal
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

application QAOA {
    qubits: 4
    connectivity: match_problem_graph
    coupler_type: tunable_transmon
    p_layers: 3
}
`;

// ---------------------------------------------------------------------------
// QCL syntax-highlight tokenizer (CSS-class-based, no external deps)
// ---------------------------------------------------------------------------

const QCL_KEYWORDS = new Set([
  "chip","qubit","resonator","coupler","connect","topology",
  "tile","tile_array","feedline","flux_line","drive_line",
  "package","io_port","process_stack","layer","design_rules",
  "application","simulate","sweep","from_file","auto",
  "true","false",
]);

const QCL_TYPES = new Set([
  "transmon","fluxonium","xmon","gatemon",
  "quarter_wave","half_wave","lumped",
  "tunable_transmon","fixed","purcell","direct_cap",
  "flip_chip","wire_bond","coax","SMA",
  "heavy_hex","all_to_all","qft_chain","ring","linear","2d_grid","kagome",
  "horizontal","vertical","sapphire",
  "Nb","Al","Au","Al_AlOx_Al","SiO2",
  "sputtering","subtractive","manhattan",
]);

const QCL_UNITS = new Set([
  "Hz","kHz","MHz","GHz","THz",
  "nm","um","mm","cm",
  "ns","us","ms",
  "eV","meV","deg","rad",
  "ohm","kohm","pH","nH","fF","pF",
  "dBm","mW","uW","um2",
]);

type TokenClass = "keyword" | "type" | "unit" | "string" | "number" | "comment" | "property" | "punct" | "plain";

interface ColorToken { text: string; cls: TokenClass }

function tokenizeLine(line: string): ColorToken[] {
  const tokens: ColorToken[] = [];

  // Full-line comment
  const commentIdx = line.indexOf("//");
  const codepart   = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
  const commentpart = commentIdx >= 0 ? line.slice(commentIdx) : null;

  // Tokenize code part with a simple regex scanner
  const re = /("(?:[^"\\]|\\.)*")|(\b\d+(?:\.\d+)?\b)([a-zA-Z_][a-zA-Z0-9_]*)?|([a-zA-Z_][a-zA-Z0-9_]*)|([-{}[\]():,.]|--)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(codepart)) !== null) {
    if (m.index > lastIdx) {
      tokens.push({ text: codepart.slice(lastIdx, m.index), cls: "plain" });
    }
    if (m[1]) {
      // string literal
      tokens.push({ text: m[1], cls: "string" });
    } else if (m[2] !== undefined) {
      // number + optional unit suffix
      tokens.push({ text: m[2], cls: "number" });
      if (m[3] && QCL_UNITS.has(m[3])) {
        tokens.push({ text: m[3], cls: "unit" });
      } else if (m[3]) {
        tokens.push({ text: m[3], cls: "plain" });
      }
    } else if (m[4]) {
      const word = m[4];
      if (QCL_KEYWORDS.has(word)) tokens.push({ text: word, cls: "keyword" });
      else if (QCL_TYPES.has(word)) tokens.push({ text: word, cls: "type" });
      else tokens.push({ text: word, cls: "property" });
    } else if (m[5]) {
      tokens.push({ text: m[5], cls: "punct" });
    }
    lastIdx = re.lastIndex;
  }
  if (lastIdx < codepart.length) {
    tokens.push({ text: codepart.slice(lastIdx), cls: "plain" });
  }
  if (commentpart) {
    tokens.push({ text: commentpart, cls: "comment" });
  }
  return tokens;
}

const COLOR_MAP: Record<TokenClass, string> = {
  keyword:  "text-[#c792ea]",
  type:     "text-[#82aaff]",
  unit:     "text-[#f78c6c]",
  string:   "text-[#c3e88d]",
  number:   "text-[#f78c6c]",
  comment:  "text-[#546E7A] italic",
  property: "text-[#89ddff]",
  punct:    "text-[#89ddff]",
  plain:    "text-[#eeffff]",
};

function SyntaxHighlightedCode({ source }: { source: string }) {
  const lines = source.split("\n");
  return (
    <code className="font-mono text-[12.5px] leading-relaxed">
      {lines.map((line, li) => (
        <div key={li} className="flex">
          <span className="select-none w-10 shrink-0 text-right pr-4 text-[#37474F] text-[11px] leading-relaxed">
            {li + 1}
          </span>
          <span className="flex-1 whitespace-pre">
            {tokenizeLine(line).map((tok, ti) => (
              <span key={ti} className={COLOR_MAP[tok.cls]}>{tok.text}</span>
            ))}
          </span>
        </div>
      ))}
    </code>
  );
}

// ---------------------------------------------------------------------------
// Target selector
// ---------------------------------------------------------------------------

const TARGETS = [
  { value: "qiskit_metal", label: "Qiskit Metal (.py)", ext: "py" },
  { value: "json_ir",      label: "JSON IR",            ext: "json" },
  { value: "spice",        label: "SPICE Netlist",      ext: "spice" },
] as const;

type QclTarget = (typeof TARGETS)[number]["value"];

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

function QlangPage() {
  const [source,      setSource]      = useState(DEFAULT_SOURCE);
  const [target,      setTarget]      = useState<QclTarget>("qiskit_metal");
  const [result,      setResult]      = useState<QclCompileResponse | null>(null);
  const [loading,     setLoading]     = useState(false);
  const [examples,    setExamples]    = useState<QlangExample[]>([]);
  const [status,      setStatus]      = useState<{ available: boolean; error: string | null } | null>(null);
  const [showExamples, setShowExamples] = useState(false);
  const [editorMode,   setEditorMode]  = useState<"edit" | "highlight">("edit");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);

  // Sync scroll between textarea and highlight overlay
  const syncScroll = useCallback(() => {
    if (highlightRef.current && textareaRef.current) {
      highlightRef.current.scrollTop  = textareaRef.current.scrollTop;
      highlightRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  }, []);

  // Load examples and status on mount
  useEffect(() => {
    fetchQlangStatus().then(setStatus).catch(() => setStatus({ available: false, error: "Backend unreachable" }));
    fetchQlangExamples().then((r) => setExamples(r.examples)).catch(() => {});
  }, []);

  const compile = async () => {
    if (!source.trim() || loading) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await qlangCompile(source, target);
      setResult(res);
    } catch (err: unknown) {
      setResult({
        success: false,
        code: null,
        metrics: null,
        error: err instanceof Error ? err.message : "Compiler request failed",
        target,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Cmd/Ctrl+Enter → compile
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      compile();
      return;
    }
    // Tab → insert 4 spaces
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end   = ta.selectionEnd;
      const next  = source.slice(0, start) + "    " + source.slice(end);
      setSource(next);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 4;
      });
    }
  };

  const copyOutput = () => {
    if (result?.code && navigator?.clipboard) navigator.clipboard.writeText(result.code);
  };

  const downloadOutput = () => {
    if (!result?.code) return;
    const ext = TARGETS.find((t) => t.value === target)?.ext ?? "txt";
    const blob = new Blob([result.code], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `qchip_output.${ext}`;
    a.click();
  };

  const lines = source.split("\n").length;
  const chars = source.length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="flex h-[calc(100vh-3.5rem)] flex-col bg-[#0D0D14]"
    >
      {/* ── Top toolbar ── */}
      <div className="flex items-center justify-between gap-3 border-b border-white/8 bg-[#111118] px-5 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 shadow-lg shadow-violet-500/20">
              <FileCode2 className="h-4 w-4 text-white" />
            </div>
            <div>
              <p className="text-[13px] font-semibold text-white leading-tight">QChipLang IDE</p>
              <p className="text-[10px] text-white/40">Application-Specific Superconducting Quantum Chip DSL</p>
            </div>
          </div>

          {/* Compiler status pill */}
          {status && (
            <Badge
              variant="secondary"
              className={`rounded-full text-[10px] px-2.5 py-0.5 font-medium border ${
                status.available
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : "border-red-500/30 bg-red-500/10 text-red-400"
              }`}
            >
              {status.available ? (
                <><CheckCircle2 className="mr-1 h-2.5 w-2.5" />Compiler ready</>
              ) : (
                <><AlertTriangle className="mr-1 h-2.5 w-2.5" />Compiler offline</>
              )}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Examples dropdown */}
          <div className="relative">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full border-white/10 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white text-xs"
              onClick={() => setShowExamples((v) => !v)}
            >
              <BookOpen className="mr-1.5 h-3.5 w-3.5" />
              Examples
              <ChevronDown className={`ml-1.5 h-3 w-3 transition-transform ${showExamples ? "rotate-180" : ""}`} />
            </Button>
            <AnimatePresence>
              {showExamples && (
                <motion.div
                  key="examples-menu"
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={{ duration: 0.15 }}
                  className="absolute right-0 top-full mt-2 z-50 min-w-[220px] rounded-xl border border-white/10 bg-[#161621] shadow-2xl shadow-black/50 overflow-hidden"
                >
                  <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-widest text-white/30">
                    Built-in examples
                  </div>
                  <button
                    onClick={() => { setSource(DEFAULT_SOURCE); setShowExamples(false); }}
                    className="w-full px-4 py-2.5 text-left text-xs text-white/80 hover:bg-white/8 transition-colors"
                  >
                    <span className="font-medium text-white">qaoa_4q</span>
                    <span className="ml-2 text-white/40">4-qubit QAOA</span>
                  </button>
                  {examples.map((ex) => (
                    <button
                      key={ex.name}
                      onClick={() => { setSource(ex.source); setShowExamples(false); }}
                      className="w-full px-4 py-2.5 text-left text-xs text-white/80 hover:bg-white/8 transition-colors"
                    >
                      <span className="font-medium text-white">{ex.name}</span>
                      <span className="ml-2 text-white/40">{ex.filename}</span>
                    </button>
                  ))}
                  {examples.length === 0 && (
                    <div className="px-4 py-2 text-[11px] text-white/30">Backend examples unavailable</div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Target select */}
          <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5">
            <Terminal className="h-3.5 w-3.5 text-white/40" />
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value as QclTarget)}
              className="bg-transparent text-xs text-white/80 outline-none cursor-pointer appearance-none pr-1"
            >
              {TARGETS.map((t) => (
                <option key={t.value} value={t.value} className="bg-[#161621] text-white">
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          {/* Compile button */}
          <Button
            id="qlang-compile-btn"
            onClick={compile}
            size="sm"
            className="rounded-full px-5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-lg shadow-violet-500/25 border-0"
            disabled={loading || !source.trim()}
          >
            {loading ? (
              <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Compiling…</>
            ) : (
              <><Play className="mr-1.5 h-3.5 w-3.5" />Compile</>
            )}
          </Button>
        </div>
      </div>

      {/* ── Main split pane ── */}
      <div className="flex flex-1 min-h-0 divide-x divide-white/8">

        {/* Left: Editor */}
        <div className="flex flex-1 flex-col min-w-0">
          {/* Editor header */}
          <div className="flex items-center justify-between border-b border-white/8 bg-[#111118] px-4 py-2">
            <div className="flex items-center gap-2">
              <div className="flex gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#FEBC2E]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
              </div>
              <span className="text-[11px] text-white/40 ml-1">chip_design.qcl</span>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-white/30">
              <span>{lines} lines</span>
              <span>·</span>
              <span>{chars} chars</span>
              <span>·</span>
              <span>QChipLang</span>
              {/* Toggle edit/highlight mode */}
              <button
                onClick={() => setEditorMode((m) => m === "edit" ? "highlight" : "edit")}
                className="rounded px-1.5 py-0.5 hover:bg-white/10 text-white/40 hover:text-white/70 transition-colors"
                title="Toggle syntax highlight view"
              >
                {editorMode === "edit" ? "Highlight" : "Edit"}
              </button>
            </div>
          </div>

          {/* Editor body */}
          <div className="relative flex-1 overflow-hidden">
            {editorMode === "edit" ? (
              <textarea
                ref={textareaRef}
                id="qlang-editor"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                onKeyDown={handleKeyDown}
                onScroll={syncScroll}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                className="absolute inset-0 w-full h-full resize-none bg-[#0D0D14] p-4 pl-14 font-mono text-[12.5px] leading-relaxed text-[#eeffff] outline-none caret-violet-400 selection:bg-violet-500/30"
                placeholder="// Write QChipLang here..."
              />
            ) : (
              <div
                ref={highlightRef}
                className="absolute inset-0 w-full h-full overflow-auto bg-[#0D0D14] p-4"
              >
                <SyntaxHighlightedCode source={source} />
              </div>
            )}
          </div>

          {/* Editor footer */}
          <div className="flex items-center justify-between border-t border-white/8 bg-[#111118] px-4 py-1.5">
            <div className="flex items-center gap-2 text-[10px] text-white/30">
              <Zap className="h-3 w-3 text-violet-400" />
              <span>Ctrl+Enter to compile</span>
              <span>·</span>
              <span>Tab → 4 spaces</span>
            </div>
            <button
              onClick={() => { setSource(""); setResult(null); }}
              className="flex items-center gap-1 text-[10px] text-white/30 hover:text-white/60 transition-colors"
            >
              <RefreshCw className="h-3 w-3" />Clear
            </button>
          </div>
        </div>

        {/* Right: Output */}
        <div className="flex flex-1 flex-col min-w-0">
          {/* Output header */}
          <div className="flex items-center justify-between border-b border-white/8 bg-[#111118] px-4 py-2">
            <div className="flex items-center gap-2">
              <Code2 className="h-3.5 w-3.5 text-white/40" />
              <span className="text-[11px] text-white/60 font-medium">Output</span>
              <AnimatePresence mode="wait">
                {result && (
                  <motion.div key={result.success ? "ok" : "err"} initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }} transition={{ duration: 0.15 }}>
                    {result.success ? (
                      <Badge variant="secondary" className="rounded-full text-[10px] px-2 border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                        <CheckCircle2 className="mr-1 h-2.5 w-2.5" />Compiled
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="rounded-full text-[10px] px-2 border border-red-500/30 bg-red-500/10 text-red-400">
                        <AlertTriangle className="mr-1 h-2.5 w-2.5" />Error
                      </Badge>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            {result?.code && (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={copyOutput}
                  className="h-6 rounded-full border-white/10 bg-white/5 px-2.5 text-[10px] text-white/60 hover:bg-white/10 hover:text-white"
                >
                  <Copy className="mr-1 h-3 w-3" />Copy
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={downloadOutput}
                  className="h-6 rounded-full border-white/10 bg-white/5 px-2.5 text-[10px] text-white/60 hover:bg-white/10 hover:text-white"
                >
                  <Download className="mr-1 h-3 w-3" />Download
                </Button>
              </div>
            )}
          </div>

          {/* Output body */}
          <div className="flex-1 overflow-auto bg-[#0A0A10]">
            <AnimatePresence mode="wait">
              {loading ? (
                <motion.div
                  key="loading"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex h-full min-h-[200px] flex-col items-center justify-center gap-3"
                >
                  <div className="relative">
                    <div className="h-10 w-10 rounded-full border-2 border-violet-500/20 border-t-violet-500 animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <FileCode2 className="h-4 w-4 text-violet-400" />
                    </div>
                  </div>
                  <p className="text-sm text-white/40">Compiling QChipLang…</p>
                  <p className="text-[11px] text-white/20">Running lexer → parser → analyzer → codegen</p>
                </motion.div>
              ) : !result ? (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex h-full min-h-[200px] flex-col items-center justify-center gap-4 p-8 text-center"
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/8 bg-white/4">
                    <Play className="h-6 w-6 text-violet-400" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-white/70">Ready to compile</p>
                    <p className="mt-1 max-w-xs text-[12px] text-white/30">
                      Write QChipLang source in the editor, select a target, and click{" "}
                      <span className="text-violet-400">Compile</span>.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 justify-center mt-2">
                    {["qiskit_metal", "json_ir", "spice"].map((t) => (
                      <span key={t} className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] text-white/40">
                        {t}
                      </span>
                    ))}
                  </div>
                </motion.div>
              ) : result.error && !result.code ? (
                <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-5 space-y-3">
                  <Card className="rounded-2xl border-red-500/20 bg-red-500/5 p-4 shadow-none">
                    <p className="flex items-center gap-2 text-sm font-semibold text-red-400">
                      <AlertTriangle className="h-4 w-4" />
                      Compilation failed
                    </p>
                    <pre className="mt-3 text-[12px] text-red-300/80 whitespace-pre-wrap font-mono leading-relaxed border-t border-red-500/20 pt-3">
                      {result.error}
                    </pre>
                  </Card>
                  {result.metrics && (
                    <Card className="rounded-xl border-white/8 bg-white/3 p-4 shadow-none">
                      <p className="text-[11px] font-medium text-white/40 uppercase tracking-wider mb-2">Analysis</p>
                      <pre className="text-[11px] text-white/60 font-mono whitespace-pre-wrap">{result.metrics}</pre>
                    </Card>
                  )}
                </motion.div>
              ) : (
                <motion.div key="success" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col h-full">
                  {/* Metrics bar */}
                  {result.metrics && (
                    <div className="border-b border-white/8 bg-[#111118] px-4 py-2.5">
                      <div className="flex items-center gap-2 mb-1">
                        <Zap className="h-3 w-3 text-emerald-400" />
                        <span className="text-[10px] font-semibold text-emerald-400 uppercase tracking-wider">Design Metrics</span>
                      </div>
                      <pre className="text-[11px] text-white/50 font-mono whitespace-pre-wrap">{result.metrics}</pre>
                    </div>
                  )}
                  {/* Code output */}
                  <pre className="flex-1 overflow-auto p-5 text-[12px] leading-relaxed text-[#eeffff] font-mono">
                    <code>{result.code}</code>
                  </pre>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Output footer */}
          {result?.code && (
            <div className="border-t border-white/8 bg-[#111118] px-4 py-1.5">
              <p className="text-[10px] text-white/30">
                {result.code.split("\n").length} lines · target: <span className="text-violet-400">{result.target}</span>
              </p>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
