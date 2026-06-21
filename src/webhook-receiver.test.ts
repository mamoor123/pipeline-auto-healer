/**
 * webhook-receiver.test.ts — Unit Tests for Webhook Parser
 */

import { Request } from "express";
import { parseWebhookPayload, WebhookData } from "./webhook-receiver";

// ─── Mock Request Helper ─────────────────────────────────────────────────────

function createMockRequest(body: unknown): Request {
  return { body } as unknown as Request;
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("webhook-receiver", () => {
  describe("parseWebhookPayload", () => {
    it("should parse a valid failed pipeline webhook", () => {
      const req = createMockRequest({
        object_kind: "pipeline",
        object_attributes: {
          id: 12345,
          ref: "main",
          sha: "abc123def456",
          status: "failed",
          before_sha: "old123",
          tag: false,
          source: "push",
          created_at: "2025-01-15T10:00:00Z",
          finished_at: "2025-01-15T10:05:00Z",
          duration: 300,
          stages: ["test", "deploy"],
        },
        project: {
          id: 67890,
          name: "my-project",
          path_with_namespace: "group/my-project",
          web_url: "https://gitlab.com/group/my-project",
        },
        commit: {
          id: "abc123def456",
          message: "Fix login bug\n\nDetailed description",
          url: "https://gitlab.com/group/my-project/-/commit/abc123",
          author: {
            name: "John Doe",
            email: "john@example.com",
          },
        },
        builds: [
          {
            id: 111,
            name: "test",
            stage: "test",
            status: "failed",
            failure_reason: "script_failure",
          },
          {
            id: 112,
            name: "lint",
            stage: "test",
            status: "success",
          },
        ],
      });

      const result = parseWebhookPayload(req);

      expect(result).not.toBeNull();
      expect(result!.projectId).toBe(67890);
      expect(result!.projectPath).toBe("group/my-project");
      expect(result!.commitSha).toBe("abc123def456");
      expect(result!.commitAuthor).toBe("John Doe");
      expect(result!.branch).toBe("main");
      expect(result!.pipelineId).toBe(12345);
      expect(result!.failingJobs).toHaveLength(1);
      expect(result!.failingJobs[0].id).toBe(111);
      expect(result!.failingJobs[0].name).toBe("test");
      expect(result!.failingJobs[0].failureReason).toBe("script_failure");
    });

    it("should return null for non-pipeline events", () => {
      const req = createMockRequest({ object_kind: "push" });
      const result = parseWebhookPayload(req);
      expect(result).toBeNull();
    });

    it("should return null for successful pipelines", () => {
      const req = createMockRequest({
        object_kind: "pipeline",
        object_attributes: { status: "success" },
      });
      const result = parseWebhookPayload(req);
      expect(result).toBeNull();
    });

    it("should return null when no failing jobs found", () => {
      const req = createMockRequest({
        object_kind: "pipeline",
        object_attributes: { status: "failed", ref: "main", sha: "abc" },
        project: { id: 1, path_with_namespace: "g/p", web_url: "http://..." },
        commit: { id: "abc", message: "test", author: { name: "Test" } },
        builds: [{ id: 1, name: "test", stage: "test", status: "success" }],
      });
      const result = parseWebhookPayload(req);
      expect(result).toBeNull();
    });

    it("should extract commit message first line only", () => {
      const req = createMockRequest({
        object_kind: "pipeline",
        object_attributes: { id: 1, ref: "main", sha: "abc", status: "failed" },
        project: { id: 1, path_with_namespace: "g/p", web_url: "http://..." },
        commit: { id: "abc", message: "First line\n\nSecond line\nThird line", author: { name: "Test" } },
        builds: [{ id: 1, name: "test", stage: "test", status: "failed" }],
      });

      const result = parseWebhookPayload(req);
      expect(result!.commitMessage).toBe("First line");
    });
  });
});
