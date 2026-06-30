import Papa from "papaparse";

export interface ParsedCSV {
  data: Record<string, string>[];
  columns: string[];
  rowCount: number;
}

export function parseCSV(file: File): Promise<ParsedCSV> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        const data = result.data;
        // Drop columns with no real header name. These come from trailing
        // empty/extra commas in malformed source rows (PapaParse auto-names
        // them "", "_1", "_2"...) and are noise, not real data columns.
        const columns = (result.meta.fields ?? []).filter(
          (f) => f.trim() !== "" && !/^_\d+$/.test(f)
        );
        resolve({ data, columns, rowCount: data.length });
      },
      error: reject,
    });
  });
}

export function rowsToDocuments(
  data: Record<string, string>[],
  columns: string[]
): string[] {
  return data.map((row) =>
    columns.map((col) => `${col}: ${row[col] ?? ""}`).join(" | ")
  );
}
