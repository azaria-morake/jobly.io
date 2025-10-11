/**
 * Jobly.io Cloud Function: optimizeResume
 *
 * Description:
 *  Accepts a resume + job description, sends them through an adversarial
 *  Generator-Discriminator loop using Gemini API, and stores results in Firestore.
 *  Additionally, outputs the final optimized resume in Markdown format.
 */

require("dotenv").config();
const functions = require("firebase-functions");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

// ───────────────────────────────
//  Firebase Initialization
// ───────────────────────────────
initializeApp();
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

// ───────────────────────────────
//  Gemini API Configuration
// ───────────────────────────────
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || functions.config().gemini?.key;
const GEMINI_MODEL = "gemini-2.5-flash-preview-05-20";
const MAX_ITERATIONS = 3;

if (!GEMINI_API_KEY) {
  console.warn("⚠️ GEMINI_API_KEY not set. Using fallback mode (mock optimization).");
}

// ───────────────────────────────
//  Helper: Fetch with Timeout
// ───────────────────────────────
async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return response;
  } catch (err) {
    clearTimeout(id);
    if (err.name === "AbortError") throw new Error(`Request timed out after ${timeoutMs}ms`);
    throw err;
  }
}

// ───────────────────────────────
//  Markdown Cleanup Utility
// ───────────────────────────────
function cleanMarkdownOutput(text) {
  if (!text) return "";

  // Remove Gemini intros like "Here's your optimized resume..." and up to the first '---'
  text = text.replace(/^.*?---\s*\n/, "");

  // Replace literal '\n' sequences with actual line breaks
  text = text.replace(/\\n/g, "\n");

  // Normalize excessive spacing (3+ newlines → 2)
  text = text.replace(/\n{3,}/g, "\n\n");

  // Trim leading/trailing whitespace
  return text.trim();
}

// ───────────────────────────────
//  System Prompts
// ───────────────────────────────
const GENERATOR_SYSTEM_INSTRUCTION = `
You are a world-class resume optimizer.
Optimize the resume so it perfectly fits the job description.

Return your answer in **Markdown format** with the following structure:
## Summary
## Key Skills
## Experience
## Education
## Recommendations
`;

const DISCRIMINATOR_SYSTEM_INSTRUCTION = (jobDescription) =>
  `You are an ATS evaluator. Compare the resume to this job description: '${jobDescription}'. Output ONLY a JSON object.`;

// Schema for discriminator response
const DISCRIMINATOR_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["PASS", "FAIL"] },
    reasons: { type: "array", items: { type: "string" } },
    suggested_rewrite: { type: "string" },
  },
  required: ["status", "reasons", "suggested_rewrite"],
};

// ───────────────────────────────
//  Gemini API Wrapper
// ───────────────────────────────
async function callGeminiApi(systemInstruction, userQuery, structureSchema = null) {
  if (!GEMINI_API_KEY) throw new Error("Gemini API Key not configured.");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

  const payload = {
    contents: [{ parts: [{ text: userQuery }] }],
    systemInstruction: { parts: [{ text: systemInstruction }] },
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: 1500,
    },
  };

  if (structureSchema) {
    payload.generationConfig.responseMimeType = "application/json";
    payload.generationConfig.responseSchema = structureSchema;
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      console.log(`> Calling Gemini (attempt ${attempt})`);
      const response = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        20000
      );

      if (response.ok) {
        const result = await response.json();
        const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text;
        console.error("Unexpected Gemini response shape:", JSON.stringify(result).slice(0, 1000));
        throw new Error("Unexpected Gemini response structure.");
      } else if (response.status === 429 && attempt < 3) {
        const delay = Math.pow(2, attempt) * 1000;
        console.warn(`Rate-limited. Retrying in ${delay}ms...`);
        await new Promise((r) => setTimeout(r, delay));
      } else {
        const errBody = await response.text();
        throw new Error(`API returned ${response.status}: ${errBody}`);
      }
    } catch (err) {
      console.error(`> Gemini call attempt ${attempt} failed: ${err.message}`);
      if (attempt === 3) throw err;
    }
  }

  throw new Error("Gemini API call failed after retries.");
}

// ───────────────────────────────
//  Optimization Loop (Adversarial)
// ───────────────────────────────
async function runAdversarialOptimization(resumeText, jobDescription) {
  if (!GEMINI_API_KEY) {
    const mockMarkdown = `
## Summary
Experienced developer ready to contribute to projects involving React, Node.js, and Firebase.

## Key Skills
- React, Node.js, Firebase
- API integration, Cloud Functions, AI tools

## Experience
- Built multiple full-stack apps integrating Firebase and AI services.

## Education
- BSc in Computer Science or equivalent.

## Recommendations
Tailor the summary for impact. Highlight achievements relevant to backend logic and AI integration.
`;
    return {
      success: true,
      finalResume: mockMarkdown,
      feedbackHistory: [{ iteration: 0, status: "MOCK", message: "Gemini API key not set — fallback used." }],
      finalStatus: "MOCKED",
    };
  }

  let currentResume = resumeText;
  const feedbackHistory = [];
  let status = "FAIL";

  try {
    currentResume = await callGeminiApi(
      GENERATOR_SYSTEM_INSTRUCTION,
      `USER RESUME:\n${resumeText}\n\nJOB DESCRIPTION:\n${jobDescription}`
    );
  } catch (err) {
    return { success: false, error: err.message, finalResume: currentResume };
  }

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    let critiqueRaw;
    try {
      critiqueRaw = await callGeminiApi(
        DISCRIMINATOR_SYSTEM_INSTRUCTION(jobDescription),
        `CURRENT RESUME:\n${currentResume}`,
        DISCRIMINATOR_SCHEMA
      );
    } catch (err) {
      feedbackHistory.push({ iteration: i + 1, status: "ERROR", message: err.message });
      break;
    }

    let critique;
    try {
      critique = JSON.parse(critiqueRaw);
    } catch {
      feedbackHistory.push({ iteration: i + 1, status: "ERROR", message: "Invalid JSON critique" });
      break;
    }

    status = critique.status || "FAIL";
    feedbackHistory.push({ iteration: i + 1, status, critique });

    if (status === "PASS") break;

    const revisionQuery = `Previous Resume:\n${currentResume}\n\nCritique:\n${critique.suggested_rewrite}`;
    try {
      currentResume = await callGeminiApi(GENERATOR_SYSTEM_INSTRUCTION, revisionQuery);
    } catch (err) {
      feedbackHistory.push({ iteration: i + 1, status: "ERROR", message: err.message });
      break;
    }
  }

  return { success: true, finalResume: currentResume, feedbackHistory, finalStatus: status };
}

// ───────────────────────────────
//  Firebase HTTPS Function
// ───────────────────────────────
exports.optimizeResume = functions.https.onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") {
    res.set("Access-Control-Allow-Methods", "POST");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    res.set("Access-Control-Max-Age", "3600");
    return res.status(204).send("");
  }

  if (req.method !== "POST")
    return res.status(405).json({ error: "Method Not Allowed. Use POST." });

  const { uid, resume, job_description } = req.body;
  if (!uid || !resume || !job_description)
    return res.status(400).json({ error: "Missing required fields: uid, resume, job_description." });

  try {
    const result = await runAdversarialOptimization(resume, job_description);

    // 🧹 Clean Gemini markdown output before saving
    const cleanedMarkdown = cleanMarkdownOutput(result.finalResume);

    const appRef = db.collection("users").doc(uid).collection("applications").doc();
    await appRef.set({
      jobDescription: job_description,
      originalResume: resume,
      finalResume: cleanedMarkdown,
      feedbackHistory: result.feedbackHistory,
      finalStatus: result.finalStatus || "UNKNOWN",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    res.status(200).json({
      success: true,
      applicationId: appRef.id,
      finalStatus: result.finalStatus,
      markdown_output: cleanedMarkdown,
      feedbackHistory: result.feedbackHistory,
    });
  } catch (err) {
    console.error("Internal Server Error:", err);
    res.status(500).json({
      error: "An internal error occurred during optimization.",
      details: err.message,
    });
  }
});
