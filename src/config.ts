/**
 * config.ts — Configuration Loader & Validator
 *
 * Loads environment variables from .env and validates that all required
 * secrets are present before the application starts. Fails fast with
 * clear error messages if any critical configuration is missing.
 */

import dotenv from "dotenv";
import path from "path";

// Load .env from project root
dotenv.config({ path: path.resolve(__dirname, "../.env") });

// ─── Required Environment Variables ──────────────────────────────────────────

interface RequiredEnvVars {
  GITLAB_URL: string;
  GITLAB_TOKEN: string;
  ORBIT_URL: string;
  ORBIT_TOKEN: string;
  GEMINI_API_KEY: string;
}

// ─── Optional Environment Variables (with defaults) ─────────────────────────

interface OptionalEnvVars {
  PORT: number;
  NODE_ENV: string;
  LOG_LEVEL: string;
  SANDBOX_TIMEOUT_MS: number;
  SANDBOX_MAX_RETRIES: number;
}

// ─── Validation ──────────────────────────────────────────────────────────────

const REQUIRED_VARS: (keyof RequiredEnvVars)[] = [
  "GITLAB_URL",
  "GITLAB_TOKEN",
  "ORBIT_URL",
  "ORBIT_TOKEN",
  "GEMINI_API_KEY",
];

function validateEnv(): RequiredEnvVars {
  const missing: string[] = [];

  for (const varName of REQUIRED_VARS) {
    if (!process.env[varName] || process.env[varName]?.trim() === "") {
      missing.push(varName);
    }
  }

  if (missing.length > 0) {
    console.error("\n╔══════════════════════════════════════════════════════════╗");
    console.error("║           ⚠️  MISSING ENVIRONMENT VARIABLES              ║");
    console.error("╚══════════════════════════════════════════════════════════╝\n");
    console.error("The following required variables are not set:\n");
    missing.forEach((v) => console.error(`   ✗  ${v}`));
    console.error("\nPlease create a .env file in the project root with these values.");
    console.error("See .env.example for reference.\n");
    process.exit(1);
  }

  return {
    GITLAB_URL: process.env.GITLAB_URL!.trim(),
    GITLAB_TOKEN: process.env.GITLAB_TOKEN!.trim(),
    ORBIT_URL: process.env.ORBIT_URL!.trim(),
    ORBIT_TOKEN: process.env.ORBIT_TOKEN!.trim(),
    GEMINI_API_KEY: process.env.GEMINI_API_KEY!.trim(),
  };
}

// ─── Load & Export ───────────────────────────────────────────────────────────

const requiredEnv = validateEnv();

export const config: RequiredEnvVars & OptionalEnvVars = {
  ...requiredEnv,
  PORT: parseInt(process.env.PORT || "3000", 10),
  NODE_ENV: process.env.NODE_ENV || "development",
  LOG_LEVEL: process.env.LOG_LEVEL || "info",
  SANDBOX_TIMEOUT_MS: parseInt(process.env.SANDBOX_TIMEOUT_MS || "120000", 10),
  SANDBOX_MAX_RETRIES: parseInt(process.env.SANDBOX_MAX_RETRIES || "2", 10),
};

export default config;
