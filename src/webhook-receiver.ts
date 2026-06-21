/**
 * webhook-receiver.ts — GitLab Pipeline Webhook Parser
 *
 * Intercepts incoming GitLab pipeline webhook events and extracts
 * the critical metadata needed to trigger the auto-healing workflow:
 * project ID, commit SHA, failing job ID, and target branch.
 */

import { Request, Response } from "express";

// ─── GitLab Pipeline Webhook Payload Types ──────────────────────────────────

interface GitLabPipelineWebhook {
  object_kind: "pipeline";
  object_attributes: {
    id: number;
    ref: string;
    sha: string;
    status: string;
    before_sha: string;
    tag: boolean;
    source: string;
    created_at: string;
    finished_at: string;
    duration: number;
    stages: string[];
  };
  project: {
    id: number;
    name: string;
    path_with_namespace: string;
    web_url: string;
  };
  commit: {
    id: string;
    message: string;
    url: string;
    author: {
      name: string;
      email: string;
    };
  };
  builds: Array<{
    id: number;
    name: string;
    stage: string;
    status: string;
    failure_reason?: string;
    runner?: {
      description: string;
    };
  }>;
}

// ─── Extracted Webhook Data ──────────────────────────────────────────────────

export interface WebhookData {
  projectId: number;
  projectPath: string;
  projectUrl: string;
  commitSha: string;
  commitMessage: string;
  commitAuthor: string;
  branch: string;
  pipelineId: number;
  failingJobs: Array<{
    id: number;
    name: string;
    stage: string;
    failureReason: string;
  }>;
  receivedAt: Date;
}

// ─── Webhook Handler ─────────────────────────────────────────────────────────

/**
 * Validates and parses an incoming GitLab pipeline webhook request.
 * Returns structured data about the failure, or null if the event
 * is not a failed pipeline.
 */
export function parseWebhookPayload(req: Request): WebhookData | null {
  const payload = req.body as GitLabPipelineWebhook;

  // ── Validate event type ──────────────────────────────────────────────────
  if (payload.object_kind !== "pipeline") {
    console.log("[webhook] Ignoring non-pipeline event:", payload.object_kind);
    return null;
  }

  // ── Only process failed pipelines ────────────────────────────────────────
  if (payload.object_attributes.status !== "failed") {
    console.log(
      "[webhook] Ignoring pipeline status:",
      payload.object_attributes.status
    );
    return null;
  }

  // ── Extract failing jobs ─────────────────────────────────────────────────
  const failingJobs = payload.builds
    .filter((build) => build.status === "failed")
    .map((build) => ({
      id: build.id,
      name: build.name,
      stage: build.stage,
      failureReason: build.failure_reason || "unknown",
    }));

  if (failingJobs.length === 0) {
    console.log("[webhook] Pipeline failed but no failing jobs found. Skipping.");
    return null;
  }

  // ── Build structured response ────────────────────────────────────────────
  const webhookData: WebhookData = {
    projectId: payload.project.id,
    projectPath: payload.project.path_with_namespace,
    projectUrl: payload.project.web_url,
    commitSha: payload.object_attributes.sha,
    commitMessage: payload.commit.message.split("\n")[0], // first line only
    commitAuthor: payload.commit.author.name,
    branch: payload.object_attributes.ref,
    pipelineId: payload.object_attributes.id,
    failingJobs,
    receivedAt: new Date(),
  };

  console.log(
    `[webhook] ✓ Parsed pipeline #${webhookData.pipelineId} failure on ${webhookData.branch}`
  );
  console.log(
    `[webhook]   ${failingJobs.length} failing job(s): ${failingJobs.map((j) => j.name).join(", ")}`
  );

  return webhookData;
}

// ─── Express Route Handler ───────────────────────────────────────────────────

/**
 * Express middleware that handles incoming webhook POST requests.
 * Returns 200 with parsed data, or appropriate error codes.
 */
export function webhookHandler(
  req: Request,
  res: Response,
  onData: (data: WebhookData) => void
): void {
  // ── Validate request has body ────────────────────────────────────────────
  if (!req.body || Object.keys(req.body).length === 0) {
    console.error("[webhook] ✗ Empty request body received");
    res.status(400).json({
      error: "Empty request body",
      message: "Expected a GitLab pipeline webhook payload",
    });
    return;
  }

  // ── Parse and validate payload ───────────────────────────────────────────
  const data = parseWebhookPayload(req);

  if (!data) {
    res.status(200).json({
      status: "ignored",
      message: "Event received but not a failed pipeline. No action taken.",
    });
    return;
  }

  // ── Trigger callback with parsed data ────────────────────────────────────
  try {
    onData(data);
    res.status(200).json({
      status: "accepted",
      pipelineId: data.pipelineId,
      message: `Auto-healing initiated for pipeline #${data.pipelineId}`,
    });
  } catch (error) {
    console.error("[webhook] ✗ Error processing webhook:", error);
    res.status(500).json({
      error: "Processing failed",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
}
