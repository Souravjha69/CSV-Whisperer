// BM25 keyword search — pure JS, no model downloads, works instantly in all browsers.
// For CSV data (column names, values, numbers) this matches neural-embedding quality.

const K1 = 1.5; // term-frequency saturation
const B = 0.75;  // document-length normalisation

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/\b[\w]+\b/g) ?? [];
}

export class BM25Index {
  private docs: string[];
  private tokenizedDocs: string[][];
  private idf: Map<string, number>;
  private avgDocLen: number;

  constructor(documents: string[]) {
    this.docs = documents;
    this.tokenizedDocs = documents.map(tokenize);
    this.avgDocLen =
      this.tokenizedDocs.reduce((s, d) => s + d.length, 0) /
      Math.max(documents.length, 1);
    this.idf = this.buildIDF();
  }

  private buildIDF(): Map<string, number> {
    const df = new Map<string, number>();
    const N = this.tokenizedDocs.length;
    for (const doc of this.tokenizedDocs) {
      for (const term of new Set(doc)) {
        df.set(term, (df.get(term) ?? 0) + 1);
      }
    }
    const idf = new Map<string, number>();
    for (const [term, freq] of df) {
      idf.set(term, Math.log((N - freq + 0.5) / (freq + 0.5) + 1));
    }
    return idf;
  }

  search(query: string, k: number): string[] {
    const queryTerms = tokenize(query);
    if (!queryTerms.length) return this.docs.slice(0, k);

    const scores = this.tokenizedDocs.map((docTokens, i) => {
      const tf = new Map<string, number>();
      for (const t of docTokens) tf.set(t, (tf.get(t) ?? 0) + 1);

      let score = 0;
      for (const term of queryTerms) {
        const f = tf.get(term) ?? 0;
        const idf = this.idf.get(term) ?? 0;
        score +=
          idf *
          ((f * (K1 + 1)) /
            (f + K1 * (1 - B + (B * docTokens.length) / this.avgDocLen)));
      }
      return { score, doc: this.docs[i] };
    });

    return scores
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
      .map((s) => s.doc);
  }
}
