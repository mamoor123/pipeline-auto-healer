/**
 * orchestrator.ts — Central Workflow Controller
 *
 * Coordinates the entire auto-healing pipeline:
 *   1. Receive webhook data
 *   2. Fetch and parse failure logs
 *   3. Query Orbit for context
 *   4. Generate AI repair
 *   5. Validate in sandbox
 *   6. Create Merge Request or escalate
 *
 * This is the main entry point that ties all services together.
 */

import { WebhookData } from "./webhook-receiver";
import { fetchAndParseLogs, ParsedError } from "./log-parser";
import { getFileContext, FileContext } from "./orbit-client";
import { generateRepair, applyPatch, RepairPatch, RepairResult } from "./code-repair";
import { Sandbox, SandboxResult } from "./sandbox";
import {
  createBranch,
  commitFile,
  createMergeRequest,
  postPipelineComment,
  getFileContent,
  formatDiagnosticReport,
  MergeRequestResult,
} from "./gitlab-client";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface HealingResult {
  success: boolean;
  pipelineId: number;
  mergeRequest?: MergeRequestResult;
  error?: ParsedError;
  fileContext?: FileContext;
  repairResult?: RepairResult;
  sandboxResult?: SandboxResult;
  message: string;
}

// ─── Orchestrator ────────────────────────────────────────────────────────────

/**
 * Main orchestration function. Processes a pipeline failure end-to-end.
 */
export async function healPipelineFailure(data: WebhookData): Promise<HealingResult> {
  const startTime = Date.now();
  const branchName = `hotfix/pipeline-heal-${data.pipelineId}`;

  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║          🔧 AUTO-HEALER ORCHESTRATOR STARTED             ║");
  console.log("╚══════════════════════════════════════════════════════════╝\n");

  try {
    // ── Step 1: Fetch and parse failure logs ──────────────────────────────
    console.log("\n📋 STEP 1: Fetching failure logs...");
    const failingJob = data.failingJobs[0]; // Process first failing job
    const parsedError = await fetchAndParseLogs(data.projectId, failingJob.id);

    if (!parsedError.failingFile) {
      return {
        success: false,
        pipelineId: data.pipelineId,
        error: parsedError,
        message: "Could not identify failing file from logs. Escalating to team.",
      };
    }

    // ── Step 2: Query Orbit for context ───────────────────────────────────
    console.log("\n🌐 STEP 2: Querying Orbit for context...");
    const fileContext = await getFileContext(
      data.projectPath,
      parsedError.failingFile
    );

    // ── Step 3: Fetch source code ────────────────────────────────────────
    console.log("\n📄 STEP 3: Fetching source code...");
    const sourceCode = await getFileContent(
      data.projectId,
      parsedError.failingFile,
      data.commitSha
    );

    // ── Step 4: Generate AI repair ───────────────────────────────────────
    console.log("\n🤖 STEP 4: Generating AI repair...");
    const repairResult = await generateRepair(parsedError, fileContext, sourceCode);

    if (!repairResult.success || repairResult.patches.length === 0) {
      return {
        success: false,
        pipelineId: data.pipelineId,
        error: parsedError,
        fileContext,
        repairResult,
        message: `AI repair failed: ${repairResult.error || "No patches generated"}. Escalating to team.`,
      };
    }

    // ── Step 5: Validate in sandbox ──────────────────────────────────────
    console.log("\n🧪 STEP 5: Validating fix in sandbox...");
    const patch = repairResult.patches[0]; // Use first patch
    const sandbox = new Sandbox();

    let sandboxResult: SandboxResult;
    try {
      await sandbox.initialize();
      await sandbox.cloneAndCheckout(
        data.projectUrl,
        data.branch,
        data.commitSha
      );
      await sandbox.applyPatch(patch);
      sandboxResult = await sandbox.runTests();
    } finally {
      await sandbox.cleanup();
    }

    // ── Step 6: Create Merge Request or escalate ─────────────────────────
    if (sandboxResult.success) {
      console.log("\n✅ STEP 6: Tests passed! Creating Merge Request...");

      // Create hotfix branch
      await createBranch(data.projectId, branchName, data.commitSha);

      // Commit the fix
      await commitFile(
        data.projectId,
        patch.filePath,
        patch.fixedCode,
        `fix: auto-heal pipeline #${data.pipelineId}\n\n${patch.explanation}`,
        branchName
      );

      // Generate diagnostic report
      const report = formatDiagnosticReport({
        error: parsedError,
        fileContext,
        patches: [patch],
        sandboxResult,
        pipelineId: data.pipelineId,
        commitSha: data.commitSha,
      });

      // Create Merge Request
      const mr = await createMergeRequest(
        data.projectId,
        branchName,
        data.branch,
        `🔧 Auto-Heal: Fix ${parsedError.errorType} in pipeline #${data.pipelineId}`,
        report,
        fileContext.owners.map((o) => o.username) as unknown as number[]
      );

      const duration = Date.now() - startTime;
      console.log(`\n🎉 SUCCESS! Merge Request created in ${duration}ms`);
      console.log(`   URL: ${mr.url}`);

      return {
        success: true,
        pipelineId: data.pipelineId,
        mergeRequest: mr,
        error: parsedError,
        fileContext,
        repairResult,
        sandboxResult,
        message: `Auto-healed successfully! MR !${mr.iid} created.`,
      };
    } else {
      // Tests failed — escalate to team
      console.log("\n❌ STEP 6: Tests failed. Escalating to team...");

      const escalationMessage = [
        `## ⚠️ Auto-Healer: Fix Validation Failed`,
        ``,
        `The AI-generated fix for pipeline #${data.pipelineId} did not pass tests.`,
        ``,
        `**Error:** ${parsedError.errorType}: ${parsedError.errorMessage}`,
        `**File:** ${parsedError.failingFile}`,
        `**Fix Confidence:** ${(repairResult.patches[0]?.confidence || 0) * 100}%`,
        ``,
        `**Test Output:**`,
        `\`\`\``,
        sandboxResult.testOutput.substring(0, 1500),
        `\`\`\``,
        ``,
        `Please investigate and fix manually.`,
      ].join("\n");

      await postPipelineComment(data.projectId, data.pipelineId, escalationMessage);

      return {
        success: false,
        pipelineId: data.pipelineId,
        error: parsedError,
        fileContext,
        repairResult,
        sandboxResult,
        message: "Fix validation failed. Escalated to team via pipeline comment.",
      };
    }
  } catch (error) {
    const duration = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : "Unknown error";

    console.error(`\n💥 ORCHESTRATOR FAILED after ${duration}ms: ${errorMessage}`);

    // Try to escalate the failure
    try {
      await postPipelineComment(
        data.projectId,
        data.pipelineId,
        `## ❌ Auto-Healer Error\n\nThe auto-healing process encountered an unexpected error:\n\n\`\`\`\n${errorMessage}\n\`\`\`\n\nPlease investigate manually.`
      );
    } catch {
      console.error("[orchestrator] Failed to post escalation comment");
    }

    return {
      success: false,
      pipelineId: data.pipelineId,
      message: `Orchestrator error: ${errorMessage}`,
    };
  }
}

// ─── Entry Point for Webhook Integration ─────────────────────────────────────

/**
 * Called by the webhook handler when a pipeline failure is detected.
 * Runs the healing process asynchronously (non-blocking).
 */
export function triggerHealing(data: WebhookData): void {
  console.log(`\n[orchestrator] Triggering auto-heal for pipeline #${data.pipelineId}`);

  // Run asynchronously — don't block the webhook response
  healPipelineFailure(data)
    .then((result) => {
      if (result.success) {
        console.log(`\n✅ [orchestrator] Pipeline #${data.pipelineId} healed successfully!`);
        console.log(`   MR: ${result.mergeRequest?.url}`);
      } else {
        console.log(`\n⚠️ [orchestrator] Pipeline #${data.pipelineId} could not be auto-healed.`);
        console.log(`   Reason: ${result.message}`);
      }
    })
    .catch((error) => {
      console.error(`\n💥 [orchestrator] Unexpected error: ${error}`);
    });
}
