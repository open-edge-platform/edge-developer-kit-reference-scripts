<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# EduAgent: Automated Student Reporting System

EduAgent automates student progress reporting with four AI assistants that each take a routine job off the teacher's plate: a Class Monitor Assistant, a Report Writing Assistant, an Exam Marking Assistant and a Teacher Q&A Assistant. They act when new data arrives and leave anything important in a review queue for the teacher to approve. Local GGUF models power all inference — no cloud API required.

---

## Architecture

```
┌─────────────────────────────────────────────────┐
│  Frontend  (Next.js* + Payload CMS* :8080)       │  ← dashboard, data entry, My Assistants review queue
│    ├── agent-tasks dispatcher (events → jobs)     │
│    └── scheduler (timed insights, Telegram*)      │
└────────────────┬─────────────────────────────────┘
                 │ HTTP
┌────────────────▼─────────────────────────────────┐
│  Backend  Gateway (FastAPI* :8000)               │
│    ├── Class Monitor Assistant                   │
│    ├── Report Writing Assistant                  │
│    ├── Exam Marking Assistant                    │
│    └── Teacher Q&A Assistant (chat)              │
│          │ toolsets                              │
│          ▼                                       │
│    MCP servers :5774-5780 (7, read-only data)    │
└────────────────┬─────────────────────────────────┘
                 │ OpenAI*-compatible API
┌────────────────▼─────────────────────────────────┐
│  Engine  (llama.cpp*)                            │
│    ├── Gemma* 4 E4B  (text LLM   :8081)          │
│    └── MiniCPM-V* 4.5 (vision    :8082)          │
└─────────────────────────────────────────────────┘
```

All assistants read the same SQLite* database (`frontend/db.sqlite`) via the MCP servers. Writes happen exclusively through Payload CMS.

---

## Prerequisites

| Requirement | Notes |
|---|---|
| `uv` | Installed automatically by `setup_backend.sh`; creates the backend venvs on Python* 3.12 |
| Node.js* LTS | Installed automatically by `setup_frontend.sh` via nvm |
| ~8 GB RAM | Minimum for running both LLM and vision model simultaneously |

---

## Quick Start

Run the three setup scripts once to install dependencies and download models, then start each layer. Each script has a PowerShell* twin (`setup_*.ps1`, `backend/start.ps1`) for Windows*.

### 1. Engine

**Licensing:** Before setting up and starting the application, review the license terms for each model above and ensure your intended use complies with those licenses.

```bash
# Download llama.cpp binaries and GGUF models (one-time)
chmod +x setup_engine.sh
./setup_engine.sh

# Start the text LLM (Gemma 4 E4B)
cd engine
./llama-b10235/llama-server -m gemma-4-E4B-it-Q4_K_M.gguf \
    --host 0.0.0.0 --port 8081 -c 32768 \
    --jinja --reasoning_format deepseek

# Start the vision model (MiniCPM-V 4.5) — separate terminal
./llama-b10235/llama-server -m MiniCPM-V-4_5-Q4_K_M.gguf \
    --mmproj mmproj-model-f16.gguf \
    --host 0.0.0.0 --port 8082 -c 32768 \
    --jinja --reasoning_format deepseek --reasoning off
```

### 2. Backend

```bash
# Install Python dependencies (one-time)
chmod +x setup_backend.sh
./setup_backend.sh

# Configure environment
cp backend/.env.template backend/.env   # edit as needed

# Start the gateway + all seven MCP servers
cd backend
chmod +x start.sh
./start.sh
```

Press `Ctrl+C` to stop all backend processes together.

### 3. Frontend

```bash
# Install npm dependencies (one-time)
chmod +x setup_frontend.sh
./setup_frontend.sh

# Build and start the frontend (production mode)
chmod +x frontend/start.sh
./frontend/start.sh

# Or, for development, run the dev server
cd frontend
npm run dev
```

Open **http://localhost:8080** in your browser and sign in at `/login`. The Payload admin panel is at `/admin` (admin-role users only).

The database tables are created on first start. Use either the dev server or the production build with a given `frontend/db.sqlite`. If you switch from dev to production, Payload asks to confirm a possible data loss. To start fresh, stop the frontend and delete `frontend/db.sqlite*`.

Subjects and curriculum standards offered in the app are defined in [config/subjects.yml](config/subjects.yml).

#### Create your account on first run

The app ships with no user accounts, so the login page rejects every sign-in until you create one. On first run:

1. Open **http://localhost:8080/admin**. With an empty database, Payload redirects you to the **Create First User** form (`/admin/create-first-user`).
2. Enter your **Email**, **Password** and **Name**.
3. Set **Role** to **Admin**. The default is **Teacher**, and teacher accounts cannot open the admin panel.
4. Select **Create**. Payload signs you in to the admin panel.
5. Go to **http://localhost:8080/login** and sign in with the same email and password to open the teacher dashboard. The admin panel sign-in does not sign you in to the dashboard.

To add more accounts, sign in to `/admin` as an admin, open **Users**, and select **Create New**. Use the **Teacher** role for users who only need the dashboard.

#### Sample data

The [frontend/public/](frontend/public/) folder has sample CSV files you can load to try the app. All names, contact details and records in them are fictional. They contain no real student data.

| File | Load it from | Content |
|---|---|---|
| `sample_students.csv` | Students page, **Import CSV** | Student roster |
| `sample_attendance.csv`, `sample_full_attendance.csv` | Data Hub, **Attendance Upload** | Two single-day attendance registers. Pick a date for each upload. |
| `sample_standard_records.csv` | Data Hub, **Mastery Upload** | Mastery status per student and learning standard |
| `sample_curriculum_standards.csv` | Not imported | Reference copy of the standards in [config/subjects.yml](config/subjects.yml) |

The student IDs (`STU-1001` onward) are the same across the files.

#### Browser tests

[Playwright](https://playwright.dev/)* tests in [frontend/e2e/](frontend/e2e/) check the login, the sidebar pages, the sample CSV imports, and the assistants and chat pages. They do not check any assistant answer, so no model is needed.

Start the backend and the frontend first, then run:

```bash
cd frontend
npx playwright install chromium   # one-time
npm run test:e2e
```

The tests create a teacher user (`e2e-teacher@example.com`) and import the sample CSV files into the running app. Run them against a throwaway database, not one that holds real data. Set `EDUAGENT_BASE_URL` to test an app that is not on `http://127.0.0.1:8080`.

---

## Port Reference

| Service | Port | Description |
|---|---|---|
| Frontend (Next.js) | `8080` | Teacher dashboard |
| Backend gateway | `8000` | FastAPI — all queries enter here |
| Students MCP | `5774` | Student roster |
| Attendance MCP | `5775` | Attendance records |
| Behavioral MCP | `5776` | Weekly behavioural ratings |
| Mastery MCP | `5777` | Curriculum mastery (levels/standards) |
| Insights MCP | `5778` | AI-generated stored insights |
| Reports MCP | `5779` | Teacher-approved progress reports |
| Marking MCP | `5780` | AI-graded exam records  |
| Gemma 4 E4B (LLM) | `8081` | Text generation |
| MiniCPM-V 4.5 | `8082` | Vision / multimodal |

---

## Project Structure

```
eduagent/
├── setup_backend.sh/.ps1   # One-time backend setup (uv + venvs)
├── setup_engine.sh/.ps1    # One-time engine setup (llama.cpp + models)
├── setup_frontend.sh/.ps1  # One-time frontend setup (nvm + npm)
├── how_to_bring_up_demo.txt # Terminal-by-terminal demo start-up (Windows)
│
├── config/
│   └── subjects.yml        # Subject list and curriculum standards
│
├── frontend/               # Next.js 16 + Payload CMS (port 8080)
│   ├── src/
│   ├── start.sh/.ps1       # Builds and starts the frontend (production mode)
│   ├── db.sqlite           # SQLite database (created after first run)
│   └── package.json
│
├── backend/                # Python gateway + agents + MCP servers
│   ├── gateway.py          # FastAPI entry point (port 8000)
│   ├── requirements.txt
│   ├── start.sh/.ps1       # Starts gateway + all MCP servers
│   ├── .env.template
│   ├── agents/             # Workflow assistants, toolsets and skills/*/SKILL.md
│   ├── orchestrator/       # Chat routing (OrchestratorAgent + IntentRouter)
│   ├── mcp_servers/        # Seven read-only FastMCP servers
│   └── venvs/              # Created by setup_backend.sh / start.sh
│
└── engine/                 # llama.cpp binaries + GGUF model files
    ├── README.md           # Model start-up commands (Linux/Windows)
    ├── gemma-4-E4B-it-Q4_K_M.gguf
    ├── MiniCPM-V-4_5-Q4_K_M.gguf
    ├── mmproj-model-f16.gguf
    └── llama-b10235/       # llama.cpp build
```

---

## Backend API

**Base URL:** `http://localhost:8000`

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness probe |
| `GET` | `/agents` | Describes the four assistants and their settings |
| `POST` | `/query`, `/query/stream` | Chat — routed to one assistant |
| `POST` | `/workflows/insight` | Class Monitor Assistant (insights, holistic profile, early warning) |
| `POST` | `/workflows/report` | Report Writing Assistant (draft progress report) |
| `POST` | `/workflows/exam-marking` | Exam Marking Assistant (read, grade and flag an answer sheet) |

**Example request:**
```json
POST /query
{
  "query": "How is Maria Santos doing in attendance this month?",
  "student_id": "STU001"
}
```

**Example response:**
```json
{
  "response": "...",
  "agents_used": ["Teacher Q&A Assistant"],
  "metadata": {}
}
```

See [backend/README.md](backend/README.md) for full assistant, MCP server, and environment variable documentation.

---

## Environment Variables

Copy `backend/.env.template` to `backend/.env`. Key variables:

| Variable | Default | Description |
|---|---|---|
| `LLM_BASE_URL` | `http://localhost:8081/v1` | Text LLM endpoint |
| `VISION_LLM_BASE_URL` | `http://localhost:8082/v1` | Vision model (exam marking) |
| `EDUAGENT_DB_PATH` | `../../frontend/db.sqlite` | SQLite database path |
| `GATEWAY_PORT` | `8000` | Gateway listen port |

See [backend/README.md](backend/README.md) for the full list.

The frontend reads these optional variables (e.g. from `frontend/.env`):

| Variable | Default | Description |
|---|---|---|
| `AGENT_GATEWAY_URL` | `http://localhost:8000` | Backend gateway URL (http/https) |
| `PAYLOAD_SECRET` | generated into `frontend/.env.payload-secret` | Payload auth secret |
| `SUBJECTS_CONFIG_PATH` | `config/subjects.yml` | Subjects and standards file |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | unset | Send assistant briefings and reminders to Telegram |

---

\* Other names and brands may be claimed as the property of others.
