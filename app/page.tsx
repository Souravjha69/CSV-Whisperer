"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { parseCSV, rowsToDocuments, type ParsedCSV } from "@/lib/csvParser";
import { BM25Index } from "@/lib/search";
import { computeColumnStats, statsToContext, summarizeDataset, tryAnswerAggregate, type ColumnStats } from "@/lib/stats";

// ─── Types ──────────────────────────────────────────────────────────────────

interface Message {
  role: "user" | "assistant";
  content: string;
  context?: string[];
}

interface CSVState {
  parsed: ParsedCSV;
  documents: string[];
  index: BM25Index;
  stats: Map<string, ColumnStats>;
}

// ─── Page ───────────────────────────────────────────────────────────────────

export default function Home() {
  const [groqKey, setGroqKey] = useState("");
  const [topK, setTopK] = useState(5);

  const [csvState, setCsvState] = useState<CSVState | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [expandedCtx, setExpandedCtx] = useState<number | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem("groq-api-key");
    if (saved) setGroqKey(saved);
  }, []);

  const handleGroqKey = (key: string) => {
    setGroqKey(key);
    key
      ? localStorage.setItem("groq-api-key", key)
      : localStorage.removeItem("groq-api-key");
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  // ── CSV processing ─────────────────────────────────────────────────────────

  const processFile = useCallback(async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".csv")) {
      alert("Please upload a .csv file.");
      return;
    }

    setCsvState(null);
    setMessages([]);
    setExpandedCtx(null);
    setUploadError(null);
    setIsProcessing(true);

    try {
      const parsed = await parseCSV(file);
      const documents = rowsToDocuments(parsed.data, parsed.columns);
      const index = new BM25Index(documents);
      const stats = computeColumnStats(parsed);
      setCsvState({ parsed, documents, index, stats });
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsProcessing(false);
    }
  }, []);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = "";
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  };

  // ── Chat ──────────────────────────────────────────────────────────────────

  const sendMessage = useCallback(
    async (query: string) => {
      if (!csvState || !query.trim() || isLoading) return;

      setMessages((prev) => [...prev, { role: "user", content: query }]);
      setInput("");
      setIsLoading(true);

      try {
        // Aggregate questions (max/min/average/sum/unique/summary/row count) are
        // answered directly from full-dataset statistics — accurate and instant,
        // since a keyword-retrieved sample of rows can never give a correct total.
        const directAnswer = tryAnswerAggregate(query, csvState.parsed, csvState.stats);
        if (directAnswer !== null) {
          setMessages((prev) => [
            ...prev,
            { role: "assistant", content: directAnswer },
          ]);
          setIsLoading(false);
          return;
        }

        const contextRows = csvState.index.search(query, topK);

        // Send a pre-computed plain-text summary alongside every request.
        // The server uses it as a no-key fallback for descriptive questions
        // ("what is this data about?") instead of dumping raw rows — and the
        // LLM uses the stats block to accurately answer aggregate questions.
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query,
            context: contextRows,
            groqKey: groqKey || undefined,
            columns: csvState.parsed.columns,
            stats: statsToContext(csvState.stats),
            summary: summarizeDataset(csvState.parsed, csvState.stats),
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "API error");

        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.answer, context: contextRows },
        ]);
      } catch (err: unknown) {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `Something went wrong: ${err instanceof Error ? err.message : String(err)}`,
          },
        ]);
      } finally {
        setIsLoading(false);
      }
    },
    [csvState, groqKey, topK, isLoading]
  );

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  // ── Suggestions ───────────────────────────────────────────────────────────

  const suggestions = csvState
    ? [
        csvState.parsed.columns[0]
          ? `What are the unique values in the ${csvState.parsed.columns[0]} column?`
          : "What columns does this dataset have?",
        "Summarise the data for me.",
        "What is the maximum and minimum value in the dataset?",
        "Find any outliers or anomalies.",
      ]
    : [];

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex h-screen overflow-hidden bg-gray-950 text-gray-100">

      {/* ── Sidebar ─────────────────────────────────────────────────── */}
      <aside className="w-72 flex-shrink-0 bg-gray-900 border-r border-gray-800 flex flex-col overflow-y-auto">
        <div className="px-4 py-3 border-b border-gray-800">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Settings
          </span>
        </div>

        <div className="flex-1 p-4 space-y-6">
          {/* Groq key */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1.5">
              Groq API Key{" "}
              <span className="text-gray-500 font-normal">(optional)</span>
            </label>
            <input
              type="password"
              value={groqKey}
              onChange={(e) => handleGroqKey(e.target.value)}
              placeholder="gsk_…"
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">
              Free at{" "}
              <span className="text-indigo-400">console.groq.com</span> — unlocks
              LLM-quality answers. Without it, top matching rows are shown.
            </p>
          </div>

          {/* Upload */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1.5">
              Upload CSV
            </label>
            <div
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
              onClick={() => !isProcessing && fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-5 text-center transition-all duration-150 ${
                isProcessing
                  ? "border-indigo-500 bg-indigo-950/20 cursor-wait"
                  : isDragging
                  ? "border-indigo-500 bg-indigo-950/30 cursor-copy"
                  : "border-gray-700 hover:border-gray-600 bg-gray-800/30 cursor-pointer"
              }`}
            >
              <div className="text-3xl mb-2">
                {isProcessing ? "⏳" : csvState ? "✅" : "📁"}
              </div>
              {isProcessing ? (
                <p className="text-sm text-indigo-300">Processing…</p>
              ) : csvState ? (
                <>
                  <p className="text-sm text-gray-300 font-medium">
                    {csvState.parsed.rowCount} rows indexed
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {csvState.parsed.columns.length} columns · click to replace
                  </p>
                </>
              ) : (
                <p className="text-sm text-gray-500">Drop CSV here or click</p>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={onFileChange}
              className="hidden"
            />
          </div>

          {/* Upload error */}
          {uploadError && (
            <div className="bg-red-950/40 border border-red-800 rounded-lg p-3">
              <p className="text-xs font-semibold text-red-400 mb-1">Error</p>
              <p className="text-xs text-red-300 break-words">{uploadError}</p>
              <button
                onClick={() => setUploadError(null)}
                className="text-xs text-red-500 hover:text-red-400 mt-1.5"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Top-K slider */}
          {csvState && (
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">
                Rows to retrieve:{" "}
                <span className="text-indigo-400 font-bold">{topK}</span>
              </label>
              <input
                type="range"
                min={3}
                max={15}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
              <div className="flex justify-between text-xs text-gray-600 mt-0.5">
                <span>3</span>
                <span>15</span>
              </div>
            </div>
          )}

          {/* Data preview */}
          {csvState && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-300">Data Preview</span>
                <span className="text-xs text-gray-500">
                  {csvState.parsed.rowCount} × {csvState.parsed.columns.length}
                </span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-gray-700 text-xs">
                <table className="w-full">
                  <thead>
                    <tr className="bg-gray-800">
                      {csvState.parsed.columns.slice(0, 3).map((col) => (
                        <th
                          key={col}
                          className="px-2 py-1.5 text-left text-gray-400 font-medium border-b border-gray-700 whitespace-nowrap"
                        >
                          {col.length > 10 ? col.slice(0, 10) + "…" : col}
                        </th>
                      ))}
                      {csvState.parsed.columns.length > 3 && (
                        <th className="px-2 py-1.5 text-gray-600 border-b border-gray-700">
                          +{csvState.parsed.columns.length - 3}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {csvState.parsed.data.slice(0, 6).map((row, i) => (
                      <tr key={i} className="border-b border-gray-800 last:border-0 hover:bg-gray-800/40">
                        {csvState.parsed.columns.slice(0, 3).map((col) => (
                          <td
                            key={col}
                            className="px-2 py-1.5 text-gray-300 max-w-[70px] overflow-hidden text-ellipsis whitespace-nowrap"
                          >
                            {String(row[col] ?? "")}
                          </td>
                        ))}
                        {csvState.parsed.columns.length > 3 && <td />}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-600 mt-1.5">
                Columns: {csvState.parsed.columns.join(", ")}
              </p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-gray-800">
          <p className="text-xs text-gray-600">Powered by BM25 · Groq</p>
          <p className="text-xs text-gray-700 mt-0.5">Your data never leaves the browser.</p>
        </div>
      </aside>

      {/* ── Main area ───────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col min-w-0">
        <div className="px-6 py-4 border-b border-gray-800 flex-shrink-0">
          <h1 className="text-lg font-bold text-white">🤖 CSV Whisperer</h1>
          <p className="text-sm text-gray-500">
            Upload a CSV in the sidebar, then ask anything about your data.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">

          {/* Empty state */}
          {!csvState && !isProcessing && !uploadError && (
            <div className="flex flex-col items-center justify-center h-full text-center select-none">
              <div className="text-6xl mb-4">👈</div>
              <p className="text-lg font-medium text-gray-500">
                Upload a CSV file in the sidebar to get started.
              </p>
              <p className="text-sm mt-2 text-gray-600">
                Your data is processed locally — nothing is uploaded to any server.
              </p>
            </div>
          )}

          {/* Processing */}
          {isProcessing && (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <div className="text-5xl mb-4 animate-spin">⚙️</div>
              <p className="text-gray-400">Parsing and indexing your CSV…</p>
            </div>
          )}

          {/* Error */}
          {uploadError && !csvState && (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <div className="text-5xl mb-4">❌</div>
              <p className="text-red-400 font-medium mb-2">Something went wrong</p>
              <p className="text-sm text-gray-500 max-w-md">{uploadError}</p>
            </div>
          )}

          {/* Suggestions */}
          {csvState && messages.length === 0 && (
            <div>
              <p className="text-sm font-medium text-gray-400 mb-3">💡 Try asking:</p>
              <div className="grid grid-cols-2 gap-2 max-w-2xl">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => sendMessage(s)}
                    disabled={isLoading}
                    className="text-left text-sm px-3 py-2.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 hover:border-gray-600 rounded-xl text-gray-300 transition-colors disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Messages */}
          {messages.map((msg, idx) => (
            <div key={idx} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className="max-w-[75%] space-y-1.5">
                <div className={`flex items-start gap-2.5 ${msg.role === "user" ? "flex-row-reverse" : ""}`}>
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-sm flex-shrink-0 mt-0.5 ${msg.role === "user" ? "bg-indigo-600" : "bg-gray-700"}`}>
                    {msg.role === "user" ? "👤" : "🤖"}
                  </div>
                  <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${msg.role === "user" ? "bg-indigo-600 text-white rounded-tr-sm" : "bg-gray-800 text-gray-100 rounded-tl-sm"}`}>
                    {msg.content}
                  </div>
                </div>

                {msg.role === "assistant" && msg.context && msg.context.length > 0 && (
                  <div className="ml-9">
                    <button
                      onClick={() => setExpandedCtx(expandedCtx === idx ? null : idx)}
                      className="text-xs text-gray-500 hover:text-gray-400 flex items-center gap-1 transition-colors"
                    >
                      <span>{expandedCtx === idx ? "▼" : "▶"}</span>
                      {expandedCtx === idx ? "Hide" : "Show"} {msg.context.length} retrieved rows
                    </button>
                    {expandedCtx === idx && (
                      <div className="mt-2 space-y-1">
                        {msg.context.map((row, i) => (
                          <pre key={i} className="text-xs bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-gray-400 overflow-x-auto whitespace-pre-wrap">
                            {i + 1}. {row}
                          </pre>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Typing indicator */}
          {isLoading && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-gray-700 flex items-center justify-center text-sm">🤖</div>
                <div className="bg-gray-800 rounded-2xl rounded-tl-sm px-4 py-3">
                  <div className="flex gap-1 items-center h-4">
                    {[0, 150, 300].map((delay) => (
                      <div key={delay} className="w-2 h-2 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: `${delay}ms` }} />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="px-6 py-4 border-t border-gray-800 flex-shrink-0">
          <form onSubmit={onSubmit} className="flex gap-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={csvState ? "Ask anything about your data…" : "Upload a CSV file first…"}
              disabled={!csvState || isLoading}
              className="flex-1 bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-sm placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:opacity-40"
            />
            <button
              type="submit"
              disabled={!csvState || isLoading || !input.trim()}
              className="px-5 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-800 disabled:text-gray-600 text-white rounded-xl text-sm font-medium transition-colors"
            >
              Send
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
