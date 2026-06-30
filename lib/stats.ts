// Computes real statistics over the ENTIRE dataset (not just retrieved sample
// rows) so aggregate questions like "max/min/average" can be answered
// accurately and instantly, without relying on an LLM to guess from a sample.

import type { ParsedCSV } from "./csvParser";

export interface NumericStats {
  type: "numeric";
  count: number;
  missing: number;
  min: number;
  max: number;
  avg: number;
  sum: number;
}

export interface CategoricalStats {
  type: "categorical";
  count: number;
  missing: number;
  uniqueCount: number;
  topValues: { value: string; count: number }[];
}

export type ColumnStats = NumericStats | CategoricalStats;

function parseNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).replace(/[,$%\s]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function fmtNum(n: number): string {
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function computeColumnStats(parsed: ParsedCSV): Map<string, ColumnStats> {
  const stats = new Map<string, ColumnStats>();

  for (const col of parsed.columns) {
    const rawValues = parsed.data.map((row) => row[col]);
    const numbers = rawValues.map(parseNumber);
    const nonEmptyCount = rawValues.filter(
      (v) => v !== undefined && v !== null && v !== ""
    ).length;
    const numericCount = numbers.filter((n) => n !== null).length;

    if (nonEmptyCount > 0 && numericCount / nonEmptyCount >= 0.9) {
      const valid = numbers.filter((n): n is number => n !== null);
      const sum = valid.reduce((a, b) => a + b, 0);
      stats.set(col, {
        type: "numeric",
        count: valid.length,
        missing: parsed.rowCount - valid.length,
        min: Math.min(...valid),
        max: Math.max(...valid),
        avg: valid.length ? sum / valid.length : 0,
        sum,
      });
    } else {
      const counts = new Map<string, number>();
      for (const v of rawValues) {
        const key = v === undefined || v === null ? "" : String(v).trim();
        if (!key) continue;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const topValues = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([value, count]) => ({ value, count }));
      stats.set(col, {
        type: "categorical",
        count: nonEmptyCount,
        missing: parsed.rowCount - nonEmptyCount,
        uniqueCount: counts.size,
        topValues,
      });
    }
  }

  return stats;
}

// Compact one-line-per-column summary, sent to the LLM as ground truth so it
// never has to guess aggregate values from a small sample of rows.
export function statsToContext(stats: Map<string, ColumnStats>): string {
  const lines: string[] = [];
  for (const [col, s] of stats) {
    if (s.type === "numeric") {
      lines.push(
        `${col}: numeric | count=${s.count} missing=${s.missing} min=${fmtNum(s.min)} max=${fmtNum(s.max)} avg=${fmtNum(s.avg)} sum=${fmtNum(s.sum)}`
      );
    } else {
      const top = s.topValues.map((t) => `${t.value}(${t.count})`).join(", ");
      lines.push(
        `${col}: categorical | unique=${s.uniqueCount} missing=${s.missing} top=[${top}]`
      );
    }
  }
  return lines.join("\n");
}

function findColumn(query: string, columns: string[]): string | null {
  const q = query.toLowerCase();
  const matches = columns
    .filter((c) => {
      const norm = c.toLowerCase();
      return q.includes(norm) || q.includes(norm.replace(/_/g, " "));
    })
    .sort((a, b) => b.length - a.length);
  return matches[0] ?? null;
}

// Tries to answer common aggregate/analytical questions directly and
// deterministically from the full-dataset stats. Returns null if the
// question doesn't match a known pattern, so the caller can fall back to
// retrieval + LLM generation.
export function tryAnswerAggregate(
  query: string,
  parsed: ParsedCSV,
  stats: Map<string, ColumnStats>
): string | null {
  const q = query.toLowerCase();

  if (/\b(how many rows|row count|number of rows|count of rows|how many records)\b/.test(q)) {
    return `This dataset has ${parsed.rowCount.toLocaleString()} rows and ${parsed.columns.length} columns.`;
  }

  const wantsMaxMin = /\b(max(imum)?|min(imum)?|highest|lowest|largest|smallest|range)\b/.test(q);
  const wantsAvg = /\b(average|mean)\b/.test(q);
  const wantsSum = /\b(sum|total)\b/.test(q);
  const wantsUnique = /\b(unique|distinct)\b/.test(q);

  const targetCol = findColumn(query, parsed.columns);

  if (wantsUnique) {
    const cols = targetCol ? [targetCol] : parsed.columns;
    const lines = cols
      .map((col) => {
        const s = stats.get(col);
        if (!s || s.type !== "categorical") return null;
        const list = s.topValues.map((t) => `${t.value} (${t.count})`).join(", ");
        const more =
          s.uniqueCount > s.topValues.length
            ? `, and ${s.uniqueCount - s.topValues.length} more`
            : "";
        return `${col}: ${s.uniqueCount} unique values. Most common: ${list}${more}.`;
      })
      .filter((l): l is string => l !== null);
    if (lines.length) return lines.join("\n");
  }

  if (wantsMaxMin || wantsAvg || wantsSum) {
    const numericCols = (targetCol ? [targetCol] : parsed.columns).filter(
      (c) => stats.get(c)?.type === "numeric"
    );
    if (!numericCols.length) return null;

    const lines = numericCols.map((col) => {
      const s = stats.get(col) as NumericStats;
      const parts: string[] = [];
      if (wantsMaxMin) parts.push(`min = ${fmtNum(s.min)}, max = ${fmtNum(s.max)}`);
      if (wantsAvg) parts.push(`average = ${fmtNum(s.avg)}`);
      if (wantsSum) parts.push(`sum = ${fmtNum(s.sum)}`);
      return `${col}: ${parts.join(", ")}`;
    });

    return lines.join("\n");
  }

  return null;
}

const DESCRIPTIVE_PATTERN =
  /\b(summar(y|ise|ize)|overview|describe (this |the )?(data|dataset|csv)|what (is|does) this (data|dataset|csv)( set)?( about)?|tell me about (this|the) (data|dataset|csv)|explain (this|the) (data|dataset|csv)|what kind of data)\b/;

export function isDescriptiveQuery(query: string): boolean {
  return DESCRIPTIVE_PATTERN.test(query.toLowerCase());
}

// Bullet-point dataset description built purely from stats — used as the
// fallback ONLY when no LLM key is available anywhere (checked server-side,
// since only the server knows whether an env-var key exists). When a key is
// available, descriptive questions are routed to the LLM instead, which can
// turn this same stats data into a natural-sounding paragraph.
export function summarizeDataset(parsed: ParsedCSV, stats: Map<string, ColumnStats>): string {
  const lines = [
    `Dataset overview: ${parsed.rowCount.toLocaleString()} rows x ${parsed.columns.length} columns`,
    "",
  ];
  for (const col of parsed.columns) {
    const s = stats.get(col);
    if (!s) continue;
    if (s.type === "numeric") {
      lines.push(`- ${col} (numeric): min ${fmtNum(s.min)}, max ${fmtNum(s.max)}, avg ${fmtNum(s.avg)}`);
    } else {
      const top = s.topValues[0];
      lines.push(
        `- ${col} (categorical): ${s.uniqueCount} unique values${top ? `, most common "${top.value}" (${top.count}x)` : ""}`
      );
    }
  }
  return lines.join("\n");
}
