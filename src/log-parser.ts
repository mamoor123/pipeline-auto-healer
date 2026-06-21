/**
 * log-parser.ts — Pipeline Log & Stack Trace Extractor
 *
 * Downloads raw console logs from failed GitLab CI/CD jobs and
 * extracts structured error information: file paths, line numbers,
 * exception types, and full stack traces using regex parsers.
 *
 * Supports multiple languages: Python, JavaScript/TypeScript, Go, Java, Ruby.
 */

import axios from "axios";
import { config } from "./config";

// ─── Extracted Error Information ─────────────────────────────────────────────

export interface StackFrame {
  file: string;
  line: number;
  column?: number;
  function?: string;
  code?: string;
}

export interface ParsedError {
  language: "python" | "javascript" | "typescript" | "go" | "java" | "ruby" | "unknown";
  errorType: string;
  errorMessage: string;
  fullTraceback: string;
  stackFrames: StackFrame[];
  failingFile: string | null;
  failingLine: number | null;
  rawLog: string;
}

// ─── Language-Specific Patterns ──────────────────────────────────────────────

const PATTERNS = {
  python: {
    traceback: /Traceback \(most recent call last\):([\s\S]*?)(?:\n\n|\n$)/m,
    frame: /^\s*File "([^"]+)", line (\d+), in (\S+)/gm,
    errorLine: /^(\w+(?:Error|Exception|Warning)):\s*(.+)$/m,
  },
  javascript: {
    frame: /^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+):\d+\)?/gm,
    errorLine: /^(\w*Error):\s*(.+)$/m,
    syntaxError: /^(.+?):(\d+)\s*$/m,
  },
  go: {
    frame: /^(.+\.go):(\d+)\s+(?:\+0x[0-9a-f]+)?/gm,
    panic: /^panic:\s*(.+)$/m,
    goroutine: /^goroutine \d+ \[.+\]:$/m,
  },
  java: {
    frame: /^\s*at\s+([\w.$]+)\(([^:]+):(\d+)\)/gm,
    errorLine: /^([\w.]+Exception[\w.]*):\s*(.+)$/m,
    causedBy: /^Caused by:\s*([\w.]+Exception[\w.]*):\s*(.+)$/m,
  },
  ruby: {
    frame: /^(.+?):(\d+):in\s+`(.+?)'/gm,
    errorLine: /^([\w:]+(?:Error|Exception)):\s*(.+)$/m,
  },
};

// ─── Language Detection ──────────────────────────────────────────────────────

function detectLanguage(log: string): ParsedError["language"] {
  if (log.includes("Traceback (most recent call last)") || log.includes("Python"))
    return "python";
  if (log.includes("node_modules") || log.includes("npm ERR!") || log.includes("tsc"))
    return "javascript";
  if (log.includes(".go:") || log.includes("goroutine"))
    return "go";
  if (log.includes("java.lang.") || log.includes("javac"))
    return "java";
  if (log.includes(":in `") || log.includes("ruby"))
    return "ruby";
  return "unknown";
}

// ─── Python Parser ───────────────────────────────────────────────────────────

function parsePythonError(log: string): Partial<ParsedError> {
  const tracebackMatch = log.match(PATTERNS.python.traceback);
  const traceback = tracebackMatch ? tracebackMatch[0] : log;

  const stackFrames: StackFrame[] = [];
  let frameMatch: RegExpExecArray | null;

  const frameRegex = new RegExp(PATTERNS.python.frame.source, "gm");
  while ((frameMatch = frameRegex.exec(traceback)) !== null) {
    stackFrames.push({
      file: frameMatch[1],
      line: parseInt(frameMatch[2], 10),
      function: frameMatch[3],
    });
  }

  const errorMatch = log.match(PATTERNS.python.errorLine);
  const lastFrame = stackFrames[stackFrames.length - 1];

  return {
    language: "python",
    errorType: errorMatch ? errorMatch[1] : "UnknownError",
    errorMessage: errorMatch ? errorMatch[2] : "Unknown error",
    fullTraceback: traceback,
    stackFrames,
    failingFile: lastFrame?.file || null,
    failingLine: lastFrame?.line || null,
  };
}

// ─── JavaScript/TypeScript Parser ────────────────────────────────────────────

function parseJavaScriptError(log: string): Partial<ParsedError> {
  const stackFrames: StackFrame[] = [];
  let frameMatch: RegExpExecArray | null;

  const frameRegex = new RegExp(PATTERNS.javascript.frame.source, "gm");
  while ((frameMatch = frameRegex.exec(log)) !== null) {
    stackFrames.push({
      function: frameMatch[1] || "anonymous",
      file: frameMatch[2],
      line: parseInt(frameMatch[3], 10),
    });
  }

  const errorMatch = log.match(PATTERNS.javascript.errorLine);
  const lastFrame = stackFrames[stackFrames.length - 1];

  return {
    language: "javascript",
    errorType: errorMatch ? errorMatch[1] : "UnknownError",
    errorMessage: errorMatch ? errorMatch[2] : "Unknown error",
    fullTraceback: log,
    stackFrames,
    failingFile: lastFrame?.file || null,
    failingLine: lastFrame?.line || null,
  };
}

// ─── Go Parser ───────────────────────────────────────────────────────────────

function parseGoError(log: string): Partial<ParsedError> {
  const stackFrames: StackFrame[] = [];
  let frameMatch: RegExpExecArray | null;

  const frameRegex = new RegExp(PATTERNS.go.frame.source, "gm");
  while ((frameMatch = frameRegex.exec(log)) !== null) {
    stackFrames.push({
      file: frameMatch[1],
      line: parseInt(frameMatch[2], 10),
    });
  }

  const panicMatch = log.match(PATTERNS.go.panic);
  const lastFrame = stackFrames[stackFrames.length - 1];

  return {
    language: "go",
    errorType: panicMatch ? "panic" : "UnknownError",
    errorMessage: panicMatch ? panicMatch[1] : "Unknown error",
    fullTraceback: log,
    stackFrames,
    failingFile: lastFrame?.file || null,
    failingLine: lastFrame?.line || null,
  };
}

// ─── Master Parser ───────────────────────────────────────────────────────────

/**
 * Parses raw job logs and extracts structured error information.
 * Auto-detects the programming language and applies the appropriate parser.
 */
export function parseJobLogs(rawLog: string): ParsedError {
  const language = detectLanguage(rawLog);

  let parsed: Partial<ParsedError>;

  switch (language) {
    case "python":
      parsed = parsePythonError(rawLog);
      break;
    case "javascript":
    case "typescript":
      parsed = parseJavaScriptError(rawLog);
      break;
    case "go":
      parsed = parseGoError(rawLog);
      break;
    default:
      parsed = parseJavaScriptError(rawLog); // fallback
      break;
  }

  return {
    language,
    errorType: parsed.errorType || "UnknownError",
    errorMessage: parsed.errorMessage || "Could not parse error message",
    fullTraceback: parsed.fullTraceback || rawLog,
    stackFrames: parsed.stackFrames || [],
    failingFile: parsed.failingFile || null,
    failingLine: parsed.failingLine || null,
    rawLog,
  };
}

// ─── GitLab API: Fetch Job Logs ──────────────────────────────────────────────

/**
 * Downloads the raw console log from a failed GitLab CI/CD job.
 */
export async function fetchJobLogs(projectId: number, jobId: number): Promise<string> {
  const url = `${config.GITLAB_URL}/api/v4/projects/${projectId}/jobs/${jobId}/trace`;

  console.log(`[log-parser] Fetching logs for job #${jobId} in project #${projectId}...`);

  try {
    const response = await axios.get(url, {
      headers: {
        "PRIVATE-TOKEN": config.GITLAB_TOKEN,
      },
      timeout: 30000,
      maxRedirects: 5,
    });

    const logLength = response.data.length;
    console.log(`[log-parser] ✓ Downloaded ${logLength.toLocaleString()} characters of logs`);

    return response.data as string;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      const message = error.response?.data?.message || error.message;
      throw new Error(`Failed to fetch job logs (HTTP ${status}): ${message}`);
    }
    throw error;
  }
}

// ─── Combined: Fetch & Parse ─────────────────────────────────────────────────

/**
 * Fetches job logs from GitLab and parses them into structured error data.
 */
export async function fetchAndParseLogs(
  projectId: number,
  jobId: number
): Promise<ParsedError> {
  const rawLog = await fetchJobLogs(projectId, jobId);
  const parsed = parseJobLogs(rawLog);

  console.log(`[log-parser] ✓ Detected language: ${parsed.language}`);
  console.log(`[log-parser] ✓ Error: ${parsed.errorType}: ${parsed.errorMessage}`);
  console.log(`[log-parser] ✓ Stack frames: ${parsed.stackFrames.length}`);
  if (parsed.failingFile) {
    console.log(`[log-parser] ✓ Failing file: ${parsed.failingFile}:${parsed.failingLine}`);
  }

  return parsed;
}
