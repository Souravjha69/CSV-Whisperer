# CSV Whisperer

Chat with any CSV file using AI. Upload a spreadsheet, ask questions in plain English, and get instant accurate answers — no coding required.

## Features

- **Upload any CSV** — drag and drop or click to upload
- **Ask anything** — "What is this data about?", "What's the max value?", "Show me rows where country is Japan"
- **Accurate answers** — statistics (min, max, average, sum, unique values) are computed over the **entire dataset**, not guessed from a sample
- **Format-aware replies** — ask for a paragraph and get a paragraph; ask for a number and get just the number
- **No model downloads** — uses BM25 keyword search (pure JavaScript), so CSV upload is instant with no waiting
- **Works without an API key** — shows matching rows as a fallback; add a free Groq key for full AI-quality answers
- **Your data stays private** — CSV parsing and search happen entirely in your browser; rows are only sent to Groq when you ask a question

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router) |
| Language | TypeScript |
| Styling | Tailwind CSS |
| CSV Parsing | PapaParse |
| Search | BM25 (pure JavaScript, no dependencies) |
| LLM | Groq API — `llama-3.1-8b-instant` |
| Deployment | Vercel |

## Getting Started

### 1. Clone and install

```bash
git clone https://github.com/your-username/csv-whisperer.git
cd csv-whisperer
npm install
```

### 2. Add your Groq API key (optional but recommended)

Get a free key at [console.groq.com](https://console.groq.com), then create a `.env.local` file:

```bash
cp .env.example .env.local
```

Open `.env.local` and replace the placeholder with your real key:

```
GROQ_API_KEY=gsk_your_actual_key_here
```

You can also paste the key directly in the sidebar inside the app — it's stored locally in your browser and never sent anywhere except your own API route.

### 3. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Deploying to Vercel

1. Push this repo to GitHub
2. Go to [vercel.com](https://vercel.com) → **Add New Project** → import your repo
3. In **Environment Variables**, add `GROQ_API_KEY` with your Groq key
4. Click **Deploy**

That's it — Vercel handles the build automatically.

## Project Structure

```
csv-whisperer/
├── app/
│   ├── api/chat/route.ts   # Server-side Groq API call
│   ├── layout.tsx          # Root layout
│   └── page.tsx            # Main chat UI
├── lib/
│   ├── csvParser.ts        # CSV parsing with PapaParse
│   ├── search.ts           # BM25 keyword search index
│   └── stats.ts            # Full-dataset statistics engine
├── .env.example            # Template for environment variables
└── next.config.ts          # Next.js configuration
```

## How It Works

1. **Upload** — PapaParse reads your CSV in the browser and extracts columns and rows
2. **Index** — A BM25 index is built from all rows (instant, no model download)
3. **Stats** — Min, max, average, sum, and unique values are computed over the full dataset once at upload time
4. **Search** — When you ask a question, BM25 finds the most relevant rows
5. **Answer** — For aggregate questions (max, min, average, etc.), the exact pre-computed answer is returned immediately. For everything else, the relevant rows plus full column statistics are sent to Groq's LLM, which writes a clear answer in whatever format you asked for

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `GROQ_API_KEY` | Optional | Groq API key for AI-generated answers. Without it the app shows matching rows as a fallback. |
