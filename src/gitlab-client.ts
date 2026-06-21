/**
 * gitlab-client.ts — GitLab API Client
 *
 * Handles all GitLab API interactions:
 *   - Create branches
 *   - Commit file changes
 *   - Open Merge Requests
 *   - Post comments
 *   - Format diagnostic reports
 */

import axios from "axios";
import { config } from "./config";
import { RepairPatch } from "./code-repair";
import { SandboxResult } from "./sandbox";
import { FileContext } from "./orbit-client";
import { ParsedError } from "./log-parser";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface MergeRequestResult {
  id: number;
  iid: number;
  title: string;
  url: string;
  state: string;
}

export interface DiagnosticReport {
  error: ParsedError;
  fileContext: FileContext;
  patches: RepairPatch[];
  sandboxResult: SandboxResult;
  pipelineId: number;
  commitSha: string;
}

// ─── GitLab API Client ───────────────────────────────────────────────────────

const gitlabApi = axios.create({
  baseURL: `${config.GITLAB_URL}/api/v4`,
  headers: {
    "PRIVATE-TOKEN": config.GITLAB_TOKEN,
    "Content-Type": "application/json",
  },
  timeout: 30000,
});

// ─── Create Branch ───────────────────────────────────────────────────────────

/**
 * Creates a new branch from a specific commit.
 */
export async function createBranch(
  projectId: number,
  branchName: string,
  ref: string
): Promise<void> {
  console.log(`[gitlab] Creating branch ${branchName} from ${ref.substring(0, 8)}...`);

  try {
    await gitlabApi.post(`/projects/${projectId}/repository/branches`, {
      branch: branchName,
      ref,
    });
    console.log(`[gitlab] ✓ Branch created: ${branchName}`);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 400) {
      console.log(`[gitlab] Branch ${branchName} already exists, continuing...`);
    } else {
      throw new Error(`Failed to create branch: ${error instanceof Error ? error.message : error}`);
    }
  }
}

// ─── Commit File Changes ─────────────────────────────────────────────────────

/**
 * Commits changes to a file on a specific branch.
 */
export async function commitFile(
  projectId: number,
  filePath: string,
  content: string,
  commitMessage: string,
  branch: string
): Promise<void> {
  console.log(`[gitlab] Committing changes to ${filePath}...`);

  try {
    // First, try to update the file
    await gitlabApi.put(
      `/projects/${encodeURIComponent(projectId)}/repository/files/${encodeURIComponent(filePath)}`,
      {
        branch,
        content,
        commit_message: commitMessage,
        encoding: "text",
      }
    );
    console.log(`[gitlab] ✓ File updated: ${filePath}`);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      // File doesn't exist, create it
      await gitlabApi.post(
        `/projects/${encodeURIComponent(projectId)}/repository/files/${encodeURIComponent(filePath)}`,
        {
          branch,
          content,
          commit_message: commitMessage,
          encoding: "text",
        }
      );
      console.log(`[gitlab] ✓ File created: ${filePath}`);
    } else {
      throw new Error(`Failed to commit file: ${error instanceof Error ? error.message : error}`);
    }
  }
}

// ─── Format Diagnostic Report ────────────────────────────────────────────────

/**
 * Generates a beautiful Markdown report for the Merge Request description.
 */
export function formatDiagnosticReport(report: DiagnosticReport): string {
  const { error, fileContext, patches, sandboxResult, pipelineId, commitSha } = report;

  const ownersList = fileContext.owners.length > 0
    ? fileContext.owners.map((o) => `@${o.username}`).join(", ")
    : "None identified";

  const callerList = fileContext.callers.length > 0
    ? fileContext.callers.map((c) => `- \`${c.className}.${c.methodName}\` in \`${c.filePath}\``).join("\n")
    : "No callers found";

  const patchesList = patches.map((p) => {
    return `### \`${p.filePath}\`

**Original:**
\`\`\`${error.language}
${p.originalCode}
\`\`\`

**Fixed:**
\`\`\`${error.language}
${p.fixedCode}
\`\`\`

**Explanation:** ${p.explanation}
`;
  }).join("\n---\n\n");

  const testStatus = sandboxResult.success ? "✅ PASSED" : "❌ FAILED";
  const testOutput = sandboxResult.testOutput.length > 2000
    ? sandboxResult.testOutput.substring(0, 2000) + "\n... (truncated)"
    : sandboxResult.testOutput;

  return `## 🔧 Auto-Healer: Pipeline Fix

> **Pipeline #${pipelineId}** failed on commit \`${commitSha.substring(0, 8)}\`
> This Merge Request was generated automatically by the Pipeline Auto-Healer agent.

---

### ❌ Root Cause Analysis

| Field | Value |
|-------|-------|
| **Error Type** | \`${error.errorType}\` |
| **Error Message** | ${error.errorMessage} |
| **Language** | ${error.language} |
| **Failing File** | \`${error.failingFile || "unknown"}\` |
| **Failing Line** | ${error.failingLine || "unknown"} |

<details>
<summary>📋 Full Stack Trace</summary>

\`\`\`
${error.fullTraceback}
\`\`\`
</details>

---

### 🎯 Impact Analysis

**Code Owners:** ${ownersList}

**Callers (affected by this change):**
${callerList}

---

### 🔧 Applied Fix

${patchesList}

---

### 🧪 Test Verification

| Metric | Value |
|--------|-------|
| **Status** | ${testStatus} |
| **Duration** | ${sandboxResult.duration}ms |
| **Exit Code** | ${sandboxResult.exitCode} |

<details>
<summary>📋 Test Output</summary>

\`\`\`
${testOutput}
\`\`\`
</details>

---

### 📝 Notes

- This fix was generated by an AI agent and validated in an isolated sandbox
- Please review the changes carefully before merging
- If the fix is incorrect, please close this MR and fix manually

---

<sub>🔧 Generated by [Pipeline Auto-Healer](https://gitlab.com/pipeline-auto-healer) | Pipeline #${pipelineId}</sub>
`;
}

// ─── Create Merge Request ────────────────────────────────────────────────────

/**
 * Opens a Merge Request with the diagnostic report.
 */
export async function createMergeRequest(
  projectId: number,
  sourceBranch: string,
  targetBranch: string,
  title: string,
  description: string,
  assigneeIds?: number[]
): Promise<MergeRequestResult> {
  console.log(`[gitlab] Creating Merge Request: ${title}`);

  try {
    const response = await gitlabApi.post(`/projects/${projectId}/merge_requests`, {
      source_branch: sourceBranch,
      target_branch: targetBranch,
      title,
      description,
      assignee_ids: assigneeIds,
      remove_source_branch: true,
    });

    const mr = response.data;
    console.log(`[gitlab] ✓ Merge Request created: !${mr.iid}`);
    console.log(`[gitlab] ✓ URL: ${mr.web_url}`);

    return {
      id: mr.id,
      iid: mr.iid,
      title: mr.title,
      url: mr.web_url,
      state: mr.state,
    };
  } catch (error) {
    throw new Error(`Failed to create Merge Request: ${error instanceof Error ? error.message : error}`);
  }
}

// ─── Post Pipeline Comment ───────────────────────────────────────────────────

/**
 * Posts a comment on the failed pipeline (for escalation).
 */
export async function postPipelineComment(
  projectId: number,
  pipelineId: number,
  message: string
): Promise<void> {
  console.log(`[gitlab] Posting comment on pipeline #${pipelineId}...`);

  try {
    await gitlabApi.post(`/projects/${projectId}/pipelines/${pipelineId}/notes`, {
      body: message,
    });
    console.log(`[gitlab] ✓ Comment posted`);
  } catch (error) {
    console.warn(`[gitlab] ⚠ Failed to post comment: ${error}`);
  }
}

// ─── Fetch File Content ──────────────────────────────────────────────────────

/**
 * Fetches the content of a file from the repository.
 */
export async function getFileContent(
  projectId: number,
  filePath: string,
  ref: string
): Promise<string> {
  console.log(`[gitlab] Fetching ${filePath} at ${ref.substring(0, 8)}...`);

  try {
    const response = await gitlabApi.get(
      `/projects/${projectId}/repository/files/${encodeURIComponent(filePath)}/raw`,
      { params: { ref } }
    );
    return response.data;
  } catch (error) {
    throw new Error(`Failed to fetch file content: ${error instanceof Error ? error.message : error}`);
  }
}
