import express from "express";
import cors from "cors";

const app = express();
app.use(cors());
app.use(express.json());

// ✅ Health endpoint — point UptimeRobot here
app.get("/", (req, res) => res.json({ status: "ok", service: "URL Summarizer API" }));

app.get("/api/summarize", async (req, res) => {
  const { url, format = "bullets", length = "medium" } = req.query;

  if (!url) return res.status(400).json({ 
    error: "Missing ?url= parameter. Example: ?url=https://example.com&format=bullets&length=short" 
  });

  try {
    const pageRes = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SummarizerBot/1.0)" },
      signal: AbortSignal.timeout(8000)
    });

    if (!pageRes.ok) return res.status(400).json({ error: `Could not fetch URL: ${pageRes.status}` });

    const html = await pageRes.text();
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 6000);

    const lengthGuide = { short: "2-3 sentences", medium: "5-7 points", long: "10+ points" }[length] || "5-7 points";

    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: "llama-3.1-8b-instant",
        messages: [{
          role: "user",
          content: `Summarize this webpage content in ${format === "bullets" ? "bullet points" : "paragraph"} format. Length: ${lengthGuide}. Return ONLY valid JSON, no markdown:
{
  "url": "${url}",
  "format": "${format}",
  "length": "${length}",
  "summary": ${format === "bullets" ? '["point 1", "point 2"]' : '"summary text here"'},
  "title": "page title if found",
  "word_count": 0
}

Content: ${text}`
        }],
        temperature: 0.3,
        max_tokens: 1000
      })
    });

    if (groqRes.status === 429) {
      return res.status(429).json({ 
        error: "Rate limit reached. Please try again in a few minutes.",
        code: "rate_limited"
      });
    }

    const data = await groqRes.json();
    if (!data.choices?.[0]) return res.status(500).json({ error: "Groq error", raw: data });

    const clean = data.choices[0].message.content.replace(/```json|```/g, "").trim();
    const result = JSON.parse(clean);
    res.json(result);

  } catch (err) {
    res.status(500).json({ error: "Failed to summarize URL", details: err.message });
  }
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, () => console.log(`URL Summarizer API running on port ${PORT}`));
