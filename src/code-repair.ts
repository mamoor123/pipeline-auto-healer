/**
 * code-repair.ts — LLM-Powered Code Repair Engine
 *
 * Combines error logs, source code, and Orbit context into a
 * structured prompt for Google Gemini. Parses the LLM response
 * to extract clean, applicable code diffs.
 */

import { GoogleGenAI } from "@google/genai";
import { config } from "./config";
import { ParsedError } from "./log-parser";
import { FileContext } from "./orbit-client";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface RepairPatch {
  filePath: string;
  originalCode: string;
  fixedCode: string;
  diff: string;
  explanation: string;
  confidence: number;
}

export interface RepairResult {
  success: boolean;
  patches: RepairPatch[];
  rawResponse: string;
  tokensUsed: number;
  model: string;
  error?: string;
}

// ─── Gemini Client ───────────────────────────────────────────────────────────

const ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });

// ─── Prompt Template ─────────────────────────────────────────────────────────

function buildRepairPrompt(
  parsedError: ParsedError,
  fileContext: FileContext,
  sourceCode: string
): string {
  const ownerList = fileContext.owners.length > 0
    ? fileContext.owners.map((o) => `@${o.username} (${o.name})`).join(", ")
    : "No owners found";

  const callerList = fileContext.callers.length > 0
    ? fileContext.callers.map((c) => `  - ${c.className}.${c.methodName} in ${c.filePath}`).join("\n")
    : "No callers found";

  return `You are an expert software engineer specializing in automated bug fixes.
Your task is to analyze a CI/CD pipeline failure and generate a precise, minimal code fix.

═══════════════════════════════════════════════════════════
CONTEXT
═══════════════════════════════════════════════════════════

Language: ${parsedError.language}
Failing File: ${parsedError.failingFile || "unknown"}
Failing Line: ${parsedError.failingLine || "unknown"}

Code Owners: ${ownerList}

Callers (impact radius):
${callerList}

═══════════════════════════════════════════════════════════
ERROR DETAILS
═══════════════════════════════════════════════════════════

Error Type: ${parsedError.errorType}
Error Message: ${parsedError.errorMessage}

Stack Trace:
${parsedError.fullTraceback}

═══════════════════════════════════════════════════════════
SOURCE CODE
═══════════════════════════════════════════════════════════

File: ${fileContext.filePath}
\`\`\`${parsedError.language}
${sourceCode}
\`\`\`

═══════════════════════════════════════════════════════════
CONSTRAINTS
═══════════════════════════════════════════════════════════

1. DO NOT modify unrelated code. Only change what is necessary to fix the error.
2. Preserve existing code style, formatting, and conventions.
3. Return ONLY a valid JSON object (no markdown, no explanation outside JSON).
4. The fix must be minimal and targeted.
5. If the error cannot be fixed with code changes alone, set "fixable": false.

═══════════════════════════════════════════════════════════
RESPONSE FORMAT
═══════════════════════════════════════════════════════════

Return a JSON object with this exact structure:
{
  "fixable": true,
  "explanation": "Brief explanation of the root cause and the fix",
  "confidence": 0.85,
  "patches": [
    {
      "file": "${fileContext.filePath}",
      "original": "the exact code block to replace (must match source exactly)",
      "fixed": "the replacement code block",
      "diff": "unified diff format of the change"
    }
  ]
}

Return ONLY the JSON. No other text.`;
}

// ─── Parse LLM Response ──────────────────────────────────────────────────────

function parseRepairResponse(rawResponse: string): {
  success: boolean;
  patches: RepairPatch[];
  explanation: string;
  confidence: number;
  error?: string;
} {
  try {
    // Extract JSON from response (handle markdown code blocks)
    let jsonStr = rawResponse.trim();

    // Remove markdown code block wrapper if present
    const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) {
      jsonStr = codeBlockMatch[1].trim();
    }

    // Try to find JSON object in the response
    const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        success: false,
        patches: [],
        explanation: "",
        confidence: 0,
        error: "No JSON object found in LLM response",
      };
    }

    const parsed = JSON.parse(jsonMatch[0]);

    if (!parsed.fixable) {
      return {
        success: false,
        patches: [],
        explanation: parsed.explanation || "Error is not fixable with code changes",
        confidence: parsed.confidence || 0,
        error: "LLM determined the error is not fixable",
      };
    }

    const patches: RepairPatch[] = (parsed.patches || []).map(
      (p: { file: string; original: string; fixed: string; diff: string }) => ({
        filePath: p.file,
        originalCode: p.original,
        fixedCode: p.fixed,
        diff: p.diff,
        explanation: parsed.explanation,
        confidence: parsed.confidence || 0.5,
      })
    );

    return {
      success: true,
      patches,
      explanation: parsed.explanation,
      confidence: parsed.confidence || 0.5,
    };
  } catch (error) {
    return {
      success: false,
      patches: [],
      explanation: "",
      confidence: 0,
      error: `Failed to parse LLM response: ${error instanceof Error ? error.message : "Unknown error"}`,
    };
  }
}

// ─── Generate Repair ─────────────────────────────────────────────────────────

/**
 * Sends the error context to Google Gemini and generates a code fix.
 */
export async function generateRepair(
  parsedError: ParsedError,
  fileContext: FileContext,
  sourceCode: string
): Promise<RepairResult> {
  console.log("\n[repair] ═══ Generating AI Code Repair ═══");
  console.log(`[repair] Model: gemini-2.0-flash`);
  console.log(`[repair] Error: ${parsedError.errorType}`);
  console.log(`[repair] File: ${fileContext.filePath}`);

  const prompt = buildRepairPrompt(parsedError, fileContext, sourceCode);

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: prompt,
    });

    const rawText = response.text || "";
    const usageMetadata = response.usageMetadata;

    console.log(`[repair] ✓ Received response (${rawText.length} chars)`);
    if (usageMetadata) {
      console.log(`[repair] ✓ Tokens used: ${usageMetadata.totalTokenCount || "unknown"}`);
    }

    const parsed = parseRepairResponse(rawText);

    if (parsed.success) {
      console.log(`[repair] ✓ Generated ${parsed.patches.length} patch(es)`);
      console.log(`[repair] ✓ Confidence: ${(parsed.confidence * 100).toFixed(0)}%`);
      console.log(`[repair] ✓ Explanation: ${parsed.explanation.substring(0, 100)}...`);
    } else {
      console.log(`[repair] ✗ Repair failed: ${parsed.error}`);
    }

    return {
      success: parsed.success,
      patches: parsed.patches,
      rawResponse: rawText,
      tokensUsed: usageMetadata?.totalTokenCount || 0,
      model: "gemini-2.0-flash",
      error: parsed.error,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    console.error(`[repair] ✗ LLM API error: ${errorMessage}`);

    return {
      success: false,
      patches: [],
      rawResponse: "",
      tokensUsed: 0,
      model: "gemini-2.0-flash",
      error: errorMessage,
    };
  }
}

// ─── Utility: Apply Patch to Source ──────────────────────────────────────────

/**
 * Applies a RepairPatch to the source code string.
 * Returns the patched code or throws if the original doesn't match.
 */
export function applyPatch(sourceCode: string, patch: RepairPatch): string {
  if (!sourceCode.includes(patch.originalCode)) {
    throw new Error(
      `Patch cannot be applied: original code not found in source.\n` +
      `Expected to find:\n${patch.originalCode.substring(0, 200)}...`
    );
  }

  const patched = sourceCode.replace(patch.originalCode, patch.fixedCode);
  console.log(`[repair] ✓ Patch applied to ${patch.filePath}`);
  return patched;
}
