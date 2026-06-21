/**
 * orbit-client.ts — GitLab Orbit GraphQL Client
 *
 * Connects to GitLab Orbit's code graph API to resolve:
 *   1. Code owners linked to failing files
 *   2. Dependencies and callers (call graph traversal)
 *   3. Related issues and vulnerability reports
 *
 * Provides structured context for the LLM repair prompt.
 */

import axios from "axios";
import { config } from "./config";

// ─── Orbit Response Types ────────────────────────────────────────────────────

export interface CodeOwner {
  username: string;
  name: string;
  email?: string;
  avatarUrl?: string;
}

export interface CodeDependency {
  symbol: string;
  file: string;
  line: number;
  type: "import" | "call" | "inheritance" | "reference";
}

export interface CallerInfo {
  methodName: string;
  className: string;
  filePath: string;
  lineNumber: number;
}

export interface RelatedIssue {
  id: number;
  title: string;
  url: string;
  state: "opened" | "closed";
  labels: string[];
}

export interface FileContext {
  filePath: string;
  language: string;
  owners: CodeOwner[];
  dependencies: CodeDependency[];
  callers: CallerInfo[];
  relatedIssues: RelatedIssue[];
  lastModified: {
    sha: string;
    author: string;
    date: string;
    message: string;
  } | null;
}

// ─── GraphQL Queries ─────────────────────────────────────────────────────────

const QUERIES = {
  FILE_METADATA: `
    query GetFileMetadata($projectPath: ID!, $filePath: String!) {
      project(fullPath: $projectPath) {
        repository {
          blobs(paths: [$filePath]) {
            nodes {
              path
              codeOwners {
                username
                name
              }
            }
          }
        }
      }
    }
  `,

  CALL_GRAPH: `
    query TraceCallGraph($projectPath: ID!, $methodName: String!, $className: String!) {
      project(fullPath: $projectPath) {
        codeGraph {
          class(name: $className) {
            method(name: $methodName) {
              incomingCalls {
                callerMethodName
                callerClassName
                filePath
              }
            }
          }
        }
      }
    }
  `,

  FILE_HISTORY: `
    query GetFileHistory($projectPath: ID!, $filePath: String!) {
      project(fullPath: $projectPath) {
        repository {
          blobs(paths: [$filePath]) {
            nodes {
              lastCommit {
                sha
                author {
                  name
                }
                authoredDate
                message
              }
            }
          }
        }
      }
    }
  `,
};

// ─── GraphQL Client ──────────────────────────────────────────────────────────

/**
 * Executes a GraphQL query against the GitLab Orbit API.
 */
async function executeOrbitQuery<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  try {
    const response = await axios.post(
      config.ORBIT_URL,
      {
        query,
        variables,
      },
      {
        headers: {
          Authorization: `Bearer ${config.ORBIT_TOKEN}`,
          "Content-Type": "application/json",
        },
        timeout: 15000,
      }
    );

    if (response.data.errors) {
      const errorMessages = response.data.errors.map((e: { message: string }) => e.message).join(", ");
      throw new Error(`Orbit GraphQL errors: ${errorMessages}`);
    }

    return response.data.data as T;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      throw new Error(`Orbit API request failed (HTTP ${status}): ${error.message}`);
    }
    throw error;
  }
}

// ─── Fetch File Owners ───────────────────────────────────────────────────────

/**
 * Retrieves the code owners for a specific file from Orbit.
 */
export async function getFileOwners(projectPath: string, filePath: string): Promise<CodeOwner[]> {
  console.log(`[orbit] Fetching owners for ${filePath}...`);

  try {
    const result = await executeOrbitQuery<{
      project: {
        repository: {
          blobs: {
            nodes: Array<{
              codeOwners: Array<{ username: string; name: string }>;
            }>;
          };
        };
      };
    }>(QUERIES.FILE_METADATA, { projectPath, filePath });

    const owners = result.project?.repository?.blobs?.nodes?.[0]?.codeOwners || [];
    console.log(`[orbit] ✓ Found ${owners.length} owner(s)`);
    return owners;
  } catch (error) {
    console.warn(`[orbit] ⚠ Could not fetch owners: ${error instanceof Error ? error.message : error}`);
    return [];
  }
}

// ─── Trace Call Graph ────────────────────────────────────────────────────────

/**
 * Traces incoming calls to a method/class to assess impact radius.
 */
export async function traceCallGraph(
  projectPath: string,
  methodName: string,
  className: string
): Promise<CallerInfo[]> {
  console.log(`[orbit] Tracing callers of ${className}.${methodName}...`);

  try {
    const result = await executeOrbitQuery<{
      project: {
        codeGraph: {
          class: {
            method: {
              incomingCalls: Array<{
                callerMethodName: string;
                callerClassName: string;
                filePath: string;
              }>;
            };
          };
        };
      };
    }>(QUERIES.CALL_GRAPH, { projectPath, methodName, className });

    const callers = result.project?.codeGraph?.class?.method?.incomingCalls || [];
    const mappedCallers: CallerInfo[] = callers.map((c) => ({
      methodName: c.callerMethodName,
      className: c.callerClassName,
      filePath: c.filePath,
      lineNumber: 0, // Orbit doesn't always provide line numbers
    }));

    console.log(`[orbit] ✓ Found ${mappedCallers.length} caller(s)`);
    return mappedCallers;
  } catch (error) {
    console.warn(`[orbit] ⚠ Could not trace call graph: ${error instanceof Error ? error.message : error}`);
    return [];
  }
}

// ─── Fetch File History ──────────────────────────────────────────────────────

/**
 * Retrieves the last commit that modified a specific file.
 */
export async function getFileHistory(
  projectPath: string,
  filePath: string
): Promise<FileContext["lastModified"]> {
  console.log(`[orbit] Fetching history for ${filePath}...`);

  try {
    const result = await executeOrbitQuery<{
      project: {
        repository: {
          blobs: {
            nodes: Array<{
              lastCommit: {
                sha: string;
                author: { name: string };
                authoredDate: string;
                message: string;
              };
            }>;
          };
        };
      };
    }>(QUERIES.FILE_HISTORY, { projectPath, filePath });

    const commit = result.project?.repository?.blobs?.nodes?.[0]?.lastCommit;
    if (!commit) return null;

    return {
      sha: commit.sha,
      author: commit.author.name,
      date: commit.authoredDate,
      message: commit.message.split("\n")[0],
    };
  } catch (error) {
    console.warn(`[orbit] ⚠ Could not fetch file history: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

// ─── Combined: Get Full File Context ─────────────────────────────────────────

/**
 * Fetches complete context for a failing file from Orbit.
 * Combines ownership, call graph, and history in a single call.
 */
export async function getFileContext(
  projectPath: string,
  filePath: string,
  methodName?: string,
  className?: string
): Promise<FileContext> {
  console.log(`\n[orbit] ═══ Fetching full context for ${filePath} ═══`);

  const [owners, callers, lastModified] = await Promise.all([
    getFileOwners(projectPath, filePath),
    methodName && className
      ? traceCallGraph(projectPath, methodName, className)
      : Promise.resolve([]),
    getFileHistory(projectPath, filePath),
  ]);

  const context: FileContext = {
    filePath,
    language: detectLanguageFromPath(filePath),
    owners,
    dependencies: [], // Populated by code analysis if needed
    callers,
    relatedIssues: [], // Populated by issue search if needed
    lastModified,
  };

  console.log(`[orbit] ✓ Context assembled: ${owners.length} owners, ${callers.length} callers`);
  return context;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function detectLanguageFromPath(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  const langMap: Record<string, string> = {
    py: "python",
    js: "javascript",
    ts: "typescript",
    jsx: "javascript",
    tsx: "typescript",
    go: "go",
    java: "java",
    rb: "ruby",
    rs: "rust",
    cpp: "cpp",
    c: "c",
  };
  return langMap[ext] || "unknown";
}
