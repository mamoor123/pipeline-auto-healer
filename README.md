<div align="center">

# 🔧 Pipeline Auto-Healer

### Your CI/CD Pipelines Fix Themselves

<br>

[![GitLab](https://img.shields.io/badge/GitLab-FC6D26?style=for-the-badge&logo=gitlab&logoColor=white)](https://gitlab.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![Google AI](https://img.shields.io/badge/Google%20Gemini-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)

<br>

**An AI agent that automatically fixes broken CI/CD pipelines — no human needed.**

When your pipeline fails, this agent detects it, finds the bug, writes a fix, tests it, and opens a Merge Request. All in seconds.

</div>

---

## 🎯 The Problem

Every developer knows this pain:

```
❌ Pipeline fails
😤 Context switch to debug
⏰ 30+ minutes wasted
🔧 Fix a simple typo or missing import
🔄 Push and wait again
```

**Developers waste 23% of their time** debugging CI/CD failures.

## ✨ The Solution

```
❌ Pipeline fails
🤖 Auto-Healer detects it instantly
🔍 AI analyzes the error
🔧 AI writes a targeted fix
🧪 Fix tested in sandbox
📬 Merge Request created automatically
✅ You review and merge
```

**Zero manual debugging. Zero context switching. Zero wasted time.**

---

## 🚀 How It Works

```
┌─────────────────────────────────────────────────────────────────┐
│                                                                  │
│   GitLab Pipeline Fails                                         │
│         │                                                        │
│         ▼                                                        │
│   ┌──────────┐                                                  │
│   │ Webhook  │ ─── Instant notification                         │
│   └────┬─────┘                                                  │
│        │                                                         │
│        ▼                                                         │
│   ┌──────────┐    ┌──────────────┐                              │
│   │   Log    │    │    Orbit     │                              │
│   │  Parser  │    │   Context    │                              │
│   └────┬─────┘    └──────┬───────┘                              │
│        │                 │                                       │
│        └────────┬────────┘                                       │
│                 │                                                 │
│                 ▼                                                 │
│          ┌──────────┐                                           │
│          │  Gemini  │ ─── AI generates fix                      │
│          │    AI    │                                           │
│          └────┬─────┘                                           │
│               │                                                  │
│               ▼                                                  │
│          ┌──────────┐                                           │
│          │ Sandbox  │ ─── Fix tested safely                     │
│          └────┬─────┘                                           │
│               │                                                  │
│        ┌──────┴──────┐                                          │
│        │             │                                           │
│        ▼             ▼                                           │
│   ✅ Pass       ❌ Fail                                          │
│   Create MR     Escalate to team                                │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## 📦 What's Inside

```
pipeline-auto-healer/
├── src/
│   ├── index.ts               # 🚀 Server entry point
│   ├── config.ts              # ⚙️  Configuration loader
│   ├── webhook-receiver.ts    # 📡 GitLab webhook parser
│   ├── log-parser.ts          # 📋 Error log analyzer
│   ├── orbit-client.ts        # 🌐 GitLab Orbit integration
│   ├── code-repair.ts         # 🤖 AI repair engine
│   ├── sandbox.ts             # 🧪 Safe test runner
│   ├── gitlab-client.ts       # 🔀 GitLab API client
│   └── orchestrator.ts        # 🎯 Workflow controller
├── package.json
├── tsconfig.json
├── .env.example
└── README.md
```

---

## ⚡ Quick Start

### 1. Clone & Install

```bash
git clone https://github.com/mamoor123/pipeline-auto-healer.git
cd pipeline-auto-healer
npm install
```

### 2. Configure

```bash
cp .env.example .env
```

Edit `.env` with your credentials:

```env
GITLAB_URL=https://gitlab.com
GITLAB_TOKEN=glpat-your-token
ORBIT_URL=https://orbit.gitlab.com/graphql
ORBIT_TOKEN=orbit-your-token
GEMINI_API_KEY=your-gemini-key
```

### 3. Run

```bash
# Development mode
npm run dev

# Production mode
npm run build
npm start
```

### 4. Connect to GitLab

1. Go to your GitLab project → Settings → Webhooks
2. Add webhook URL: `https://your-server.com/webhooks/pipeline`
3. Select "Pipeline events"
4. Save

**That's it!** Your pipelines now fix themselves. 🎉

---

## 🔌 API Endpoints

### Health Check
```http
GET /health
```
Returns server status and uptime.

### Pipeline Webhook
```http
POST /webhooks/pipeline
```
Receives GitLab pipeline failure events and triggers auto-healing.

---

## 🛠️ Tech Stack

| Technology | Purpose |
|------------|---------|
| **TypeScript** | Type-safe, maintainable code |
| **Express** | Fast, minimal web server |
| **Google Gemini** | AI-powered code repair |
| **GitLab Orbit** | Code graph & ownership data |
| **simple-git** | Git operations |
| **Winston** | Structured logging |
| **Jest** | Unit testing |

---

## 🧪 Testing

```bash
# Run all tests
npm test

# Run with coverage
npm run test:coverage

# Watch mode
npm run test:watch
```

---

## 📊 Features

✅ **Real-time Detection** — Instant webhook notifications  
✅ **AI-Powered Repair** — Google Gemini generates precise fixes  
✅ **Code Graph Context** — Orbit provides ownership & dependencies  
✅ **Sandboxed Validation** — Fixes tested before submission  
✅ **Rich MR Reports** — Beautiful diagnostic summaries  
✅ **Smart Escalation** — Failed fixes notify the team  
✅ **Multi-Language** — Python, JS, TypeScript, Go, Java, Ruby  

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a Merge Request

---

## 📄 License

MIT License - see [LICENSE](LICENSE) for details.

---

<div align="center">

**Built for the GitLab Transcend Hackathon**

*Automating DevOps, one pipeline at a time.*

<br>

[Report Bug](https://github.com/mamoor123/pipeline-auto-healer/issues) · [Request Feature](https://github.com/mamoor123/pipeline-auto-healer/issues)

</div>
