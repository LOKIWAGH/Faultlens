# FaultLens – Evidence-driven Incident Diagnosis & Verification

FaultLens is a hackathon prototype for **evidence-driven incident diagnosis and verification**. It pairs sample microservices (`order-service` and `payment-service`) with a central `faultlens-engine` and an observability stack to help diagnose incidents using concrete system evidence.

---

## Project Structure

```text
FaultLens/
├── services/
│   ├── order-service/        # FastAPI skeleton for the Order Service
│   └── payment-service/      # FastAPI skeleton for the Payment Service
├── faultlens-engine/         # FastAPI skeleton for the FaultLens Engine
├── frontend/                 # Placeholder for the frontend UI
├── observability/            # Future configs for observability tools
│   ├── prometheus/
│   ├── grafana/
│   ├── loki/
│   └── tempo/
├── docs/                     # Project documentation & notes
├── docker-compose.yml        # PostgreSQL 16 container setup
├── .env.example              # Template for environment variables
├── .gitignore                # Git ignore rules
└── README.md
```

---

## Prerequisites

- **Docker** (with Docker Compose v2, e.g., Docker Desktop on Windows/macOS)
- **Python 3.10+** (for running the FastAPI services locally)

---

## 1. Configure `.env`

Before starting PostgreSQL, create your local `.env` file from the example template:

**PowerShell (Windows):**
```powershell
Copy-Item .env.example .env
```

**macOS / Linux:**
```bash
cp .env.example .env
```

Open `.env` and replace `your_local_password_here` with a password for your local database (and update `DATABASE_URL` to match).

> **Note:** Never commit `.env` to Git. It is already listed in `.gitignore`.

---

## 2. Start PostgreSQL

Start the PostgreSQL 16 container in the background:

```powershell
docker compose up -d
```

This will:
- Pull `postgres:16-alpine` (on first run)
- Create a named Docker volume `postgres_data` so your data persists across restarts
- Expose PostgreSQL on port `5432`

---

## 3. Check Whether the Container Is Running

Check the container status and health:

```powershell
docker compose ps
```

You should see `faultlens-postgres` with status `Up ... (healthy)`.

To view the database logs:

```powershell
docker compose logs -f postgres
```

---

## 4. Stop the Container

Stop the PostgreSQL container while keeping your database data intact:

```powershell
docker compose down
```

If you ever want to **delete all database data** and start fresh:

```powershell
docker compose down -v
```

---

## 5. Connecting Services to PostgreSQL Later

When you and your teammate add database logic to `order-service`, `payment-service`, or `faultlens-engine`:

- **Running services locally on your machine:**
  Use `localhost` and port `5432`:
  ```text
  postgresql://<POSTGRES_USER>:<POSTGRES_PASSWORD>@localhost:5432/<POSTGRES_DB>
  ```
  Or read `DATABASE_URL` directly from `.env` (using `python-dotenv` or `pydantic-settings`).

- **Running services inside Docker Compose later:**
  Services on the same Compose network should use the service name `postgres` instead of `localhost` as the host:
  ```text
  postgresql://<POSTGRES_USER>:<POSTGRES_PASSWORD>@postgres:5432/<POSTGRES_DB>
  ```

---

## Running a Service Skeleton (Optional Quick Test)

Each backend service has a minimal `/health` endpoint. For example, to test `order-service`:

```powershell
cd services/order-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8001
```

Then visit `http://127.0.0.1:8001/health`.
