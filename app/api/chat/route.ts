import { NextRequest, NextResponse } from "next/server";
import Groq from "groq-sdk";
import { isDescriptiveQuery } from "@/lib/stats";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { query, context, groqKey, columns, stats, summary } = await req.json();

    if (!query || !Array.isArray(context)) {
      return NextResponse.json(
        { error: "Missing query or context" },
        { status: 400 }
      );
    }

    const apiKey: string | undefined = groqKey || process.env.GROQ_API_KEY;

    // No LLM key — build the best answer we can from local data alone.
    if (!apiKey) {
      // Descriptive questions ("what is this data about?", "summarise") get
      // the pre-computed dataset summary instead of a raw row dump.
      if (isDescriptiveQuery(query) && typeof summary === "string" && summary.trim()) {
        return NextResponse.json({ answer: summary });
      }

      const formatRow = (doc: string) =>
        doc
          .split(" | ")
          .map((pair) => `    ${pair}`)
          .join("\n");

      const answer =
        context.length > 0
          ? `I found ${context.length} matching row${context.length === 1 ? "" : "s"}:\n\n${context
              .map((r: string, i: number) => `Match ${i + 1}\n${formatRow(r)}`)
              .join("\n\n")}\n\nAdd a free Groq API key in the sidebar (console.groq.com) for direct written answers.`
          : "No matching rows found for that question. Try rephrasing it, or add a Groq API key for smarter answers.";
      return NextResponse.json({ answer });
    }

    const client = new Groq({ apiKey, maxRetries: 2, timeout: 30_000 });

    const contextText = context.map((r: string) => `  - ${r}`).join("\n");
    const colHint = Array.isArray(columns) && columns.length
      ? `Columns: ${(columns as string[]).join(", ")}\n`
      : "";
    const statsBlock =
      typeof stats === "string" && stats.trim()
        ? `\nColumn statistics computed over the ENTIRE dataset (use these for any question about totals, averages, min/max, counts, or unique values — they are exact, unlike the sample rows below):\n${stats}\n`
        : "";

    const prompt = `You are a professional data analyst. Answer the user's question about their CSV dataset clearly and accurately.

CRITICAL FORMAT RULE — read the question carefully and match its requested format exactly:
- If the user asks for a "paragraph", "in words", "explain", or "describe": write 2-3 flowing prose sentences, NO bullet points, NO numbers unless asked.
- If the user asks for a "number", "how many", "what is the value of": give just the number/value, nothing else.
- If the user asks for a "list" or "all values": give a plain numbered or comma-separated list.
- If no format is specified: answer in 1-2 short, plain sentences.
- Never use markdown symbols (no **, no ##, no backticks). Plain text only.
- If the data does not contain the answer, say: "I don't have that information in this dataset."

DATA ACCURACY RULE:
- Use the Column statistics (computed over the ENTIRE dataset) for any aggregate question — they are exact. Never estimate from the sample rows.
- For descriptive questions, describe what the data represents based on the column names and top values.

${colHint}${statsBlock}
Sample matching rows:
${contextText}

Question: ${query}

Answer:`.trim();

    // Occasional transient network blips ("Premature close", connection
    // resets) surface as fetch errors even with the SDK's own retries — one
    // manual retry here smooths those over instead of showing a raw error.
    let completion;
    try {
      completion = await client.chat.completions.create({
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: prompt }],
        max_tokens: 512,
      });
    } catch {
      completion = await client.chat.completions.create({
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: prompt }],
        max_tokens: 512,
      });
    }

    const answer =
      completion.choices[0].message.content?.trim() ?? "No answer generated.";
    return NextResponse.json({ answer });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal server error";
    console.error("[/api/chat]", message);
    const friendly = /premature close|fetch failed|network|ECONNRESET/i.test(message)
      ? "Network hiccup talking to Groq — please try sending that again."
      : message;
    return NextResponse.json({ error: friendly }, { status: 500 });
  }
}
