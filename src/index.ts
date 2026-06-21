/**
 * index.ts — Pipeline Auto-Healer Entry Point
 *
 * Starts the Express web server and exposes the POST /webhooks/pipeline
 * endpoint to receive GitLab pipeline failure notifications.
 *
 * Usage:
 *   npm run dev    — Development with ts-node
 *   npm start      — Production (compile first with npm run build)
 */

import express from "express";
import { config } from "./config";
import { webhookHandler, WebhookData } from "./webhook-receiver";
import { triggerHealing } from "./orchestrator";

// ─── Initialize Express App ──────────────────────────────────────────────────

const app = express();

// Parse JSON request bodies
app.use(express.json({ limit: "10mb" }));

// Request logging middleware
app.use((req, _res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.path}`);
  next();
});

// ─── Health Check Endpoint ───────────────────────────────────────────────────

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "healthy",
    service: "pipeline-auto-healer",
    version: "1.0.0",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// ─── Webhook Endpoint ────────────────────────────────────────────────────────

app.post("/webhooks/pipeline", (req, res) => {
  webhookHandler(req, res, (data: WebhookData) => {
    console.log("\n╔══════════════════════════════════════════════════════════╗");
    console.log("║          🔧 AUTO-HEALER TRIGGERED                        ║");
    console.log("╚══════════════════════════════════════════════════════════╝\n");
    console.log(`  Project:     ${data.projectPath}`);
    console.log(`  Branch:      ${data.branch}`);
    console.log(`  Commit:      ${data.commitSha.substring(0, 8)}`);
    console.log(`  Author:      ${data.commitAuthor}`);
    console.log(`  Pipeline:    #${data.pipelineId}`);
    console.log(`  Failing:     ${data.failingJobs.map((j) => j.name).join(", ")}`);
    console.log(`  Received:    ${data.receivedAt.toISOString()}`);
    console.log("");

    // Trigger the auto-healing orchestrator
    triggerHealing(data);
  });
});

// ─── 404 Handler ─────────────────────────────────────────────────────────────

app.use((_req, res) => {
  res.status(404).json({
    error: "Not Found",
    message: "The requested endpoint does not exist.",
    availableEndpoints: {
      "GET /health": "Service health check",
      "POST /webhooks/pipeline": "GitLab pipeline webhook receiver",
    },
  });
});

// ─── Error Handler ───────────────────────────────────────────────────────────

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[server] Unhandled error:", err.message);
  res.status(500).json({
    error: "Internal Server Error",
    message: config.NODE_ENV === "development" ? err.message : "Something went wrong",
  });
});

// ─── Start Server ────────────────────────────────────────────────────────────

app.listen(config.PORT, () => {
  console.log("");
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║        🚀 PIPELINE AUTO-HEALER — SERVER STARTED         ║");
  console.log("╚══════════════════════════════════════════════════════════╝");
  console.log("");
  console.log(`  Environment : ${config.NODE_ENV}`);
  console.log(`  Port        : ${config.PORT}`);
  console.log(`  Log Level   : ${config.LOG_LEVEL}`);
  console.log("");
  console.log("  Endpoints:");
  console.log(`    GET  http://localhost:${config.PORT}/health`);
  console.log(`    POST http://localhost:${config.PORT}/webhooks/pipeline`);
  console.log("");
  console.log("  Waiting for pipeline failure webhooks...");
  console.log("");
});

export default app;
