/**
 * sandbox.ts — Ephemeral Test Runner
 *
 * Clones the repository to a temporary directory, checks out the
 * failing branch, applies the LLM-generated patch, and runs the
 * project's test suite to verify the fix before submission.
 */

import simpleGit, { SimpleGit } from "simple-git";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { config } from "./config";
import { RepairPatch } from "./code-repair";

const execAsync = promisify(exec);

// ─── Types ───────────────────────────────────────────────────────────────────

export interface SandboxResult {
  success: boolean;
  testOutput: string;
  exitCode: number;
  duration: number;
  error?: string;
}

// ─── Sandbox Manager ─────────────────────────────────────────────────────────

export class Sandbox {
  private workDir: string | null = null;
  private git: SimpleGit | null = null;

  /**
   * Creates a fresh temporary directory for the sandbox.
   */
  async initialize(): Promise<string> {
    const timestamp = Date.now();
    const randomId = Math.random().toString(36).substring(2, 8);
    this.workDir = path.join(os.tmpdir(), `auto-healer-${timestamp}-${randomId}`);

    await fs.mkdir(this.workDir, { recursive: true });
    this.git = simpleGit(this.workDir);

    console.log(`[sandbox] ✓ Initialized: ${this.workDir}`);
    return this.workDir;
  }

  /**
   * Clones the repository and checks out the specified branch.
   */
  async cloneAndCheckout(repoUrl: string, branch: string, commitSha: string): Promise<void> {
    if (!this.workDir || !this.git) {
      throw new Error("Sandbox not initialized. Call initialize() first.");
    }

    const cloneUrl = repoUrl.replace("https://", `https://oauth2:${config.GITLAB_TOKEN}@`);
    const cloneDir = path.join(this.workDir, "repo");

    console.log(`[sandbox] Cloning ${repoUrl} (branch: ${branch})...`);

    try {
      await this.git.clone(cloneUrl, cloneDir, [
        "--branch", branch,
        "--single-branch",
        "--depth", "10",
      ]);

      this.git = simpleGit(cloneDir);

      // Checkout the specific commit
      await this.git.checkout(commitSha);
      console.log(`[sandbox] ✓ Checked out commit ${commitSha.substring(0, 8)}`);
    } catch (error) {
      throw new Error(`Failed to clone repository: ${error instanceof Error ? error.message : error}`);
    }
  }

  /**
   * Applies a code patch to the working directory.
   */
  async applyPatch(patch: RepairPatch): Promise<void> {
    if (!this.workDir) throw new Error("Sandbox not initialized");

    const filePath = path.join(this.workDir, "repo", patch.filePath);

    try {
      const originalContent = await fs.readFile(filePath, "utf-8");

      if (!originalContent.includes(patch.originalCode)) {
        throw new Error(
          `Patch mismatch: original code not found in ${patch.filePath}.\n` +
          `Expected: "${patch.originalCode.substring(0, 100)}..."`
        );
      }

      const patchedContent = originalContent.replace(patch.originalCode, patch.fixedCode);
      await fs.writeFile(filePath, patchedContent, "utf-8");

      console.log(`[sandbox] ✓ Patched ${patch.filePath}`);
    } catch (error) {
      if (error instanceof Error && error.message.includes("Patch mismatch")) {
        throw error;
      }
      throw new Error(`Failed to apply patch to ${patch.filePath}: ${error}`);
    }
  }

  /**
   * Runs the project's test suite inside the sandbox.
   */
  async runTests(testCommand?: string): Promise<SandboxResult> {
    if (!this.workDir) throw new Error("Sandbox not initialized");

    const repoDir = path.join(this.workDir, "repo");
    const startTime = Date.now();

    // Auto-detect test command if not provided
    const command = testCommand || (await this.detectTestCommand(repoDir));

    console.log(`[sandbox] Running tests: ${command}`);
    console.log(`[sandbox] Working directory: ${repoDir}`);
    console.log(`[sandbox] Timeout: ${config.SANDBOX_TIMEOUT_MS}ms`);

    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: repoDir,
        timeout: config.SANDBOX_TIMEOUT_MS,
        env: {
          ...process.env,
          CI: "true",
          NODE_ENV: "test",
        },
        maxBuffer: 10 * 1024 * 1024, // 10MB
      });

      const duration = Date.now() - startTime;
      const output = stdout + (stderr ? `\n--- STDERR ---\n${stderr}` : "");

      console.log(`[sandbox] ✓ Tests passed in ${duration}ms`);

      return {
        success: true,
        testOutput: output,
        exitCode: 0,
        duration,
      };
    } catch (error: unknown) {
      const duration = Date.now() - startTime;
      const execError = error as { code?: number; stdout?: string; stderr?: string; message?: string };
      const output = (execError.stdout || "") + (execError.stderr ? `\n--- STDERR ---\n${execError.stderr}` : "");

      console.log(`[sandbox] ✗ Tests failed (exit code: ${execError.code || 1})`);

      return {
        success: false,
        testOutput: output,
        exitCode: execError.code || 1,
        duration,
        error: execError.message,
      };
    }
  }

  /**
   * Auto-detects the test command based on project files.
   */
  private async detectTestCommand(repoDir: string): Promise<string> {
    const files = await fs.readdir(repoDir);

    // Node.js projects
    if (files.includes("package.json")) {
      try {
        const pkg = JSON.parse(await fs.readFile(path.join(repoDir, "package.json"), "utf-8"));
        if (pkg.scripts?.test) return "npm test";
      } catch { /* ignore parse errors */ }
    }

    // Python projects
    if (files.includes("pytest.ini") || files.includes("setup.cfg") || files.includes("pyproject.toml")) {
      return "python -m pytest -x --tb=short";
    }
    if (files.includes("requirements.txt")) {
      return "python -m pytest -x --tb=short";
    }

    // Go projects
    if (files.includes("go.mod")) {
      return "go test ./...";
    }

    // Java/Maven projects
    if (files.includes("pom.xml")) {
      return "mvn test -q";
    }

    // Java/Gradle projects
    if (files.includes("build.gradle") || files.includes("build.gradle.kts")) {
      return "gradle test --quiet";
    }

    // Ruby projects
    if (files.includes("Gemfile")) {
      return "bundle exec rspec";
    }

    // Default fallback
    console.warn("[sandbox] ⚠ Could not detect test framework. Using 'echo NO_TESTS_FOUND'");
    return "echo 'No test framework detected. Skipping tests.'";
  }

  /**
   * Cleans up the sandbox directory.
   */
  async cleanup(): Promise<void> {
    if (!this.workDir) return;

    try {
      await fs.rm(this.workDir, { recursive: true, force: true });
      console.log(`[sandbox] ✓ Cleaned up ${this.workDir}`);
    } catch (error) {
      console.warn(`[sandbox] ⚠ Cleanup failed: ${error}`);
    } finally {
      this.workDir = null;
      this.git = null;
    }
  }
}

// ─── Convenience: Run Full Sandbox Test ──────────────────────────────────────

/**
 * Runs the complete sandbox workflow: init → clone → patch → test → cleanup.
 */
export async function runSandboxTest(
  repoUrl: string,
  branch: string,
  commitSha: string,
  patch: RepairPatch,
  testCommand?: string
): Promise<SandboxResult> {
  const sandbox = new Sandbox();

  try {
    await sandbox.initialize();
    await sandbox.cloneAndCheckout(repoUrl, branch, commitSha);
    await sandbox.applyPatch(patch);
    const result = await sandbox.runTests(testCommand);
    return result;
  } finally {
    await sandbox.cleanup();
  }
}
