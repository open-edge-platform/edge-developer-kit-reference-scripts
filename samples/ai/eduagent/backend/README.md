<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# EduAgent Backend

Python backend for EduAgent. Consists of a FastAPI gateway, four workflow assistants, and read-only MCP servers that expose the SQLite database.

The frontend **never** talks to MCP servers directly — all requests go through the gateway.

Each assistant owns one teacher workflow end-to-end and composes tools from whichever MCP servers it needs (`agents/toolsets.py`):

```
Frontend → Gateway (:8000)
             ├── /workflows/insight       → Class Monitor Assistant   (insights, holistic profile, early warning)
             ├── /workflows/report        → Report Writing Assistant  (gather → evidence → teacher view → parent view)
             ├── /workflows/exam-marking  → Exam Marking Assistant    (read sheet → grade → total/flag)
             └── /query, /query/stream    → OrchestratorAgent → one of the assistants above,
                                            usually the Teacher Q&A Assistant
                     │
                     ▼
             MCP servers :5774-5780 (students, attendance, behavioral, mastery, insights, reports, marking)
```

---

## Quick Start

```bash
# From the backend/ directory
cp .env.template .env        # edit as needed
chmod +x start.sh
./start.sh
```

`start.sh` creates two virtual environments (`venvs/gateway` and `venvs/mcp`), installs dependencies, starts all seven MCP servers in the background, then launches the gateway. Press `Ctrl+C` to shut everything down.

---

## Directory Structure

```
backend/
├── gateway.py          # FastAPI entry point (port 8000)
├── requirements.txt    # Gateway + agent dependencies
├── start.sh            # Starts all servers
├── .env.template       # Environment variable reference
├── agents/             # Workflow assistants
│   ├── base.py               # Shared MCP/LLM plumbing
│   ├── toolsets.py           # MCP tool proxies grouped by data source
│   ├── insight_agent.py      # Class Monitor Assistant
│   ├── report_agent.py       # Report Writing Assistant
│   ├── exam_marking_agent.py # Exam Marking Assistant
│   └── assistant_agent.py    # Teacher Q&A Assistant
├── orchestrator/       # Chat routing
│   ├── agent.py        # OrchestratorAgent (dispatches to one assistant)
│   └── router.py       # IntentRouter (workflow + toolset selection)
├── mcp_servers/        # Read-only MCP servers (one per domain)
│   ├── students.py     # Port 5774
│   ├── attendance.py   # Port 5775
│   ├── behavioral.py   # Port 5776
│   ├── mastery.py      # Port 5777
│   ├── insights.py     # Port 5778
│   ├── reports.py      # Port 5779
│   ├── marking.py      # Port 5780
│   └── requirements.txt
├── logs/               # Per-process log files (created at runtime)
└── venvs/              # Managed virtual environments (created at runtime)
    ├── gateway/        # Used by gateway + agents
    └── mcp/            # Used by all MCP servers
```

---

## Gateway API

**Base URL:** `http://localhost:8000`

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Liveness probe — returns `{"status":"ok"}` |
| `GET` | `/agents` | Title, description, duties, icon and settings of each assistant (settings are defined in the `settings:` block of its `agents/skills/<agent>/*/SKILL.md`; restart the gateway after editing) |
| `POST` | `/query` | Chat — routes a natural-language query to one assistant |
| `POST` | `/query/stream` | Streaming (SSE) version of `/query` |
| `POST` | `/workflows/insight` | Class Monitor Assistant — `{domain, student_id?, context?}`; domain is `attendance`, `behavioral`, `mastery`, `holistic` (needs `student_id`) or `early_warning` (returns `flags`) |
| `POST` | `/workflows/report` | Report Writing Assistant — `{student_id, observations?}`; returns `evidence` (citable data snapshot + rule-based risk flag), `draft` (teacher and parent views, each statement citing evidence IDs), `response` (plain-text teacher view), `metrics` and `model` |
| `POST` | `/workflows/exam-marking` | Exam Marking Assistant — `{image, ocr_prompt, grading_prompt, entries[]}` |

### `POST /query`

**Request:**
```json
{
  "query": "How is Maria Santos doing in attendance this month?",
  "student_id": "STU001"   // optional
}
```

**Response:**
```json
{
  "response": "...",
  "agents_used": ["Teacher Q&A Assistant"],
  "metadata": {"workflow": "assistant", "toolsets": ["attendance", "students"]}
}
```

---

## Orchestrator

`orchestrator/router.py` — `IntentRouter` picks one workflow (`assistant`, `insight` or `report`) with a single LLM call, falling back to keywords. For the Teacher Q&A Assistant it also picks up to three toolsets so the ReAct prompt fits the local model.

`orchestrator/agent.py` — `OrchestratorAgent` runs the chosen assistant; `agents_used` contains its title.

---

## Assistants

| Assistant | Class | Workflow | Toolsets |
|-----------|-------|----------|----------|
| Class Monitor Assistant | `InsightAgent` | Fixed data gathering → one LLM call; early warning flags students with rules and only words the reasons with the LLM | students, attendance, behavioral, mastery, marking |
| Report Writing Assistant | `ReportAgent` | llama_index `Workflow`: gather → deterministic evidence snapshot (no LLM) → teacher view JSON → parent view JSON; falls back to a template if the reply cannot be parsed | all of the above |
| Exam Marking Assistant | `ExamMarkingAgent` | Vision model reads the sheet → grades each question → totals and review flags | — |
| Teacher Q&A Assistant | `AssistantAgent` | ReAct over router-selected toolsets | any |

All assistants extend `agents/base.py`. The frontend records their work in the `agent-tasks` collection and shows it in **My Assistants**.

---

## MCP Servers

Seven read-only [FastMCP](https://github.com/jlowin/fastmcp) servers that expose the EduAgent SQLite database to agents. Each server handles one domain and runs on its own port. All servers query `frontend/db.sqlite`.

Point them at a different database with the `EDUAGENT_DB_PATH` environment variable.

All servers open the database in **read-only mode** (`file:path?mode=ro`). No server writes to the database — writes happen exclusively through the Payload CMS frontend.

---

### `students.py` — Port 5774

Queries the `students` table.

| Tool | Description |
|------|-------------|
| `query_all_students()` | Full student roster — every student's ID and full name, sorted alphabetically. |
| `query_student_attributes(identifier, attributes?)` | Fetch any combination of student fields by ID or partial name. |
| `execute_custom_query(sql)` | Raw SELECT against `students`. |

**Available attributes:** `studentId`, `fullName`, `gender`, `dob`, `grade`, `classSection`, `enrollmentDate`, `guardianName`, `contactNumber`, `contactEmail`

---

### `attendance.py` — Port 5775

Queries the `attendance` table.

**Statuses:** `Present` · `Late` · `Late With Excuse` · `Absence With Excuse` · `Absent`  
**Attended:** Present, Late, and Late With Excuse count toward the attendance rate.

| Tool | Description |
|------|-------------|
| `list_recorded_dates()` | All dates with attendance data, chronological. |
| `get_attendance_for_date(date_str)` | All student records for one date (`YYYY-MM-DD`). |
| `get_student_attendance_summary(student_id)` | Overall rate, day counts, status breakdown, absent/excused date lists. |
| `get_student_attendance_by_month(student_id)` | Month-by-month breakdown with rate per month. |
| `get_class_attendance_summary()` | Every student's rate and standing; class average; distribution. Sorted lowest-first to surface at-risk students. |
| `get_date_range_attendance(start_date, end_date)` | Aggregate attendance for all students within a date range. |
| `get_absences_on_date(date_str)` | List of absent/excused students on a specific date. |
| `execute_custom_query(sql)` | Raw SELECT against `attendance`. |

---

### `behavioral.py` — Port 5776

Queries the `behavioral` table. Ratings are on a 1–4 scale per category per week.

**Rating labels:** 1 = Needs Support · 2 = Developing · 3 = Consistent · 4 = Exemplary  
**Categories:** `participation` · `collaboration` · `discipline` · `responsibility`  
**Week keys:** ISO format `YYYY-Www` (e.g. `2026-W03`)

| Tool | Description |
|------|-------------|
| `list_available_weeks()` | All weeks with behavioral data, chronological. |
| `get_week_behavioral(week_key)` | All students' ratings for a specific week. |
| `get_student_behavioral_summary(student_id)` | Per-category averages and overall label across all recorded weeks. |
| `get_student_weekly_trend(student_id)` | Week-by-week breakdown with weekly average and label. |
| `compare_students_behavior(student_ids)` | Side-by-side summary for a list of student IDs. |
| `get_class_behavioral_summary()` | Every student's overall average; class average; label distribution. |
| `execute_custom_query(sql)` | Raw SELECT against `behavioral`. |

---

### `mastery.py` — Port 5777

Queries `mastery_assessments`, `standard_records`, and `curriculum_standards`.

**Levels (L1–L6):** L1 = basic recall → L6 = creative/non-routine  
**Standard mastery statuses:** `Mastered` · `Next Target` · `Not Yet Achieved`

`mastery_assessments` stores the teacher's holistic level per student × subject × term.  
`standard_records` stores per-standard explicit achievement status (`Achieved` / `Not Achieved`).  
`curriculum_standards` is the curriculum reference table mapping standard codes to levels.

| Tool | Description |
|------|-------------|
| `get_curriculum_standards()` | Full curriculum standards reference — standard codes, descriptions, levels, ladder positions. |
| `list_available_subjects()` | All subjects with assessment data. |
| `get_student_mastery(identifier)` | Full standard-level mastery for a student (ID or name), computed from holistic level + standards ladder. |
| `get_student_standard_records(identifier)` | Raw per-standard records from `standard_records` for a student. |
| `get_class_mastery_summary()` | Every student's achieved level, mastery rate, and next target. Class average and level distribution. |
| `get_students_by_level(level)` | All students who have achieved a specific level (e.g. `L4`). |
| `get_subject_mastery_summary(subject)` | All students' mastery results for one subject. |
| `get_next_targets_for_class()` | Each student's immediate next standard target — useful for planning instruction. |
| `get_standard_mastery_breakdown(standard_code)` | How many students have Achieved / Not Achieved a specific standard. |
| `execute_custom_query(sql)` | Raw SELECT against `mastery_assessments`, `standard_records`, or `curriculum_standards`. |

---

### `insights.py` — Port 5778

Queries `attendance_insights`, `behavioral_insights`, and `mastery_insights` — tables that store AI-generated text insights produced by the frontend. **This server never generates insights.**

| Tool | Description |
|------|-------------|
| `get_domain_insight(student_id?)` | Returns the latest stored insights from all three domains at once. Omit `student_id` for class-level; pass a student ID for student-level. |
| `execute_custom_query(sql)` | Raw SELECT against the three insight tables. |

**Insight table schema (all three tables share the same structure):**

| Column | Values |
|--------|--------|
| `type` | `"class"` \| `"student"` |
| `student_id` | Empty string for class-level; student ID for student-level |
| `insight` | AI-generated text |
| `generated_at` | ISO timestamp |

---

### `reports.py` — Port 5779

Queries the `reports` table — stores teacher-approved progress reports generated by the frontend.

| Tool | Description |
|------|-------------|
| `list_all_reports()` | All reports, most recent first. |
| `get_student_reports(identifier)` | Reports for a student matched by ID or partial name. |
| `get_reports_by_status(status)` | Filter by `"pending"` (awaiting review) or `"approved"`. |
| `execute_custom_query(sql)` | Raw SELECT against `reports`. |

**Report fields:** `studentId`, `studentName`, `grade`, `classSection`, `generatedAt`, `approvedAt`, `approvedBy`, `status`, `summaryText`, `teacherNotes`, `attendanceRate`, `behaviorAvg`, `masteryLevel`, `periodFrom`, `periodTo`, `approvedWithIssues`, `evidenceHash`, `approvalHash`, `language`, `model` (the JSON `evidence`, `content` and `aiDraft` columns are available through `execute_custom_query`)

---

### `marking.py` — Port 5780

Queries the `exam-records` table — AI-graded exam sheets saved by the frontend's Exam Marker.

| Tool | Description |
|------|-------------|
| `list_exam_records()` | All exam records with summary scores. |
| `get_student_exam_records(identifier)` | Exam records for a student matched by ID or partial name. |
| `get_exam_record_detail(record_id)` | Full per-question marks and feedback for one record. |
| `get_class_exam_summary()` | Class-level score summary. |
| `get_question_analysis()` | Per-question performance across the class. |
| `execute_custom_query(sql)` | Raw SELECT against the exam records table. |

---

## Environment Variables

Copy `.env.template` to `.env` and adjust as needed.

| Variable | Default | Description |
|----------|---------|-------------|
| `GATEWAY_PORT` | `8000` | Gateway listen port |
| `LLM_BASE_URL` | `http://localhost:8081/v1` | OpenAI-compatible LLM API base URL |
| `VISION_LLM_BASE_URL` | `http://localhost:8082/v1` | Vision model used by the Exam Marking Assistant |
| `LLM_MODEL` | `dummy` | Model name passed to the LLM client |
| `OPENAI_API_KEY` | `dummy` | API key; set to your real key for hosted models |
| `STUDENT_MCP_URL` | `http://localhost:5774/mcp` | Students MCP endpoint |
| `ATTENDANCE_MCP_URL` | `http://localhost:5775/mcp` | Attendance MCP endpoint |
| `BEHAVIORAL_MCP_URL` | `http://localhost:5776/mcp` | Behavioral MCP endpoint |
| `MASTERY_MCP_URL` | `http://localhost:5777/mcp` | Mastery MCP endpoint |
| `INSIGHTS_MCP_URL` | `http://localhost:5778/mcp` | Insights MCP endpoint |
| `REPORTS_MCP_URL` | `http://localhost:5779/mcp` | Reports MCP endpoint |
| `MARKING_MCP_URL` | `http://localhost:5780/mcp` | Marking MCP endpoint |
| `EDUAGENT_DB_PATH` | `../../frontend/db.sqlite` | Path to the SQLite database |
| `HOST` | `0.0.0.0` | MCP server bind host |

---

## Dependencies

**Gateway + agents** (`requirements.txt`):
```
mcp[cli]
httpx
fastapi
uvicorn[standard]
pydantic
pyyaml
llama-index-core
llama-index-llms-openai-like
```

**MCP servers** (`mcp_servers/requirements.txt`):
```
fastmcp
```

Both virtual environments are created and installed automatically by `start.sh`.
