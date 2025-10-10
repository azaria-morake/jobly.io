/**
 * Jobly.io Resume Optimization API
 * Standalone Express version (runs locally or on Vercel)
 */

import express from "express";
import fetch from "node-fetch";
import dotenv from "dotenv";
import admin from "firebase-admin";
import { readFile } from "fs/promises";

dotenv.config();

const app = express();
app.use(express.json({ limit: "2mb" }));

// ───────────────────────────────
// Firebase Admin Initialization
// ───────────────────────────────
if (!admin.apps.length) {
  try {
    const serviceAccountPath = process.env.FIREBASE_CREDENTIALS_PATH;
    if (!serviceAccountPath) {
      throw new Error("FIREBASE_CREDENTIALS_PATH environment variable is required");
    }

    // Read service account JSON from file
    const serviceAccount = JSON.parse(await readFile(serviceAccountPath, "utf8"));

    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    console.log("✅ Firebase Admin initialized successfully");
  } catch (err) {
    console.error("❌ Failed to initialize Firebase Admin:", err.message);
    process.exit(1);
  }
}

const db = admin.firestore();
db.settings({ ignoreUndefinedProperties: true });

// ───────────────────────────────
// Gemini Configuration
// ───────────────────────────────
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = "gemini-2.0-flash";
const MAX_ITERATIONS = 3;

if (!GEMINI_API_KEY) {
  console.error("⚠️ Missing GEMINI_API_KEY. Set it in your .env file.");
}

// ───────────────────────────────
// Helper: Fetch with Timeout
// ───────────────────────────────
async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return res;
  } catch (err) {
    clearTimeout(id);
    throw new Error(`Request failed or timed out: ${err.message}`);
  }
}

// ───────────────────────────────
// Gemini API Wrapper
// ───────────────────────────────
async function callGeminiApi(systemInstruction, userQuery, structureSchema = null) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

  const payload = {
    contents: [{ parts: [{ text: userQuery }] }],
    systemInstruction: { parts: [{ text: systemInstruction }] },
  };

  if (structureSchema) {
    payload.generationConfig = {
      responseMimeType: "application/json",
      responseSchema: structureSchema,
    };
  }

  const response = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${text}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Unexpected Gemini response format.");
  return text;
}

// ───────────────────────────────
//  System Prompts
// ───────────────────────────────
const GENERATOR_SYSTEM_INSTRUCTION =
  "You are a world-class resume writer. Produce the best possible resume for the given job description. Return only the resume text.";

const DISCRIMINATOR_SYSTEM_INSTRUCTION = (jobDescription) =>
  `Act as a strict ATS system evaluating resumes for the following job: "${jobDescription}". Return JSON with keys: status (PASS/FAIL), reasons (array), suggested_rewrite (string).`;

const DISCRIMINATOR_SCHEMA = {
  type: "OBJECT",
  properties: {
    status: { type: "STRING" },
    reasons: { type: "ARRAY", items: { type: "STRING" } },
    suggested_rewrite: { type: "STRING" },
  },
  required: ["status", "reasons", "suggested_rewrite"],
};

const GENERATOR_REVISION_INSTRUCTION =
  "You are the Generator. Revise the resume by applying the feedback and suggested rewrite provided by the ATS.";

// ───────────────────────────────
//  Optimization Loop
// ───────────────────────────────
async function runAdversarialOptimization(resume, jobDescription) {
  let current = resume;
  const history = [];
  let status = "FAIL";

  // Step 1: Generate initial optimized version
  current = await callGeminiApi(
    GENERATOR_SYSTEM_INSTRUCTION,
    `Resume:\n${resume}\nJob:\n${jobDescription}`
  );

  // Step 2: Iterate through feedback/improvements
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const critiqueText = await callGeminiApi(
      DISCRIMINATOR_SYSTEM_INSTRUCTION(jobDescription),
      `Resume:\n${current}`,
      DISCRIMINATOR_SCHEMA
    );

    const critique = JSON.parse(critiqueText);
    status = critique.status?.toUpperCase() || "FAIL";
    history.push(critique);

    if (status === "PASS") break;

    const revisionPrompt = `Resume:\n${current}\nFeedback:\n${JSON.stringify(critique)}`;
    current = await callGeminiApi(GENERATOR_REVISION_INSTRUCTION, revisionPrompt);
  }

  return { finalResume: current, feedbackHistory: history, finalStatus: status };
}

// ───────────────────────────────
//  API Route: /api/optimizeResume
// ───────────────────────────────
app.post("/api/optimizeResume", async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");

  const { uid, resume, job_description } = req.body;
  if (!uid || !resume || !job_description) {
    return res
      .status(400)
      .json({ error: "Missing uid, resume, or job_description" });
  }

  try {
    const result = await runAdversarialOptimization(resume, job_description);

    const ref = db.collection("users").doc(uid).collection("applications").doc();
    await ref.set({
      jobDescription: job_description,
      originalResume: resume,
      finalResume: result.finalResume,
      feedbackHistory: result.feedbackHistory,
      finalStatus: result.finalStatus,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    res.json({
      success: true,
      applicationId: ref.id,
      ...result,
    });
  } catch (err) {
    console.error("❌ Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ───────────────────────────────
//  Start Server (local only)
// ───────────────────────────────
if (process.env.NODE_ENV !== "production") {
  const port = process.env.PORT || 5001;
  app.listen(port, () => {
    console.log(`🚀 Server running locally at http://localhost:${port}`);
    console.log("✅ Endpoint available: POST /api/optimizeResume");
  });
}

export default app;
