# PolitikApp

A civic information app for browsing Philippine politicians, legislative records, and reviewed government news.

[Watch the PolitikApp pitch and demo](https://drive.google.com/file/d/17k16VUmEAZV4jV16hokoMHTJ8kRoAVgq/view?usp=sharing)

## Core modules

1. **Politician Information and Accountability Dashboard.** To enhance political transparency and civic accessibility by centralizing verified politician profiles, legislative records, government projects, and accountability-related information into a unified, searchable digital platform.
2. **AI-Powered Government News Aggregator.** To improve access to credible and relevant government information by automating the retrieval, classification, and AI-assisted summarization of news and announcements from authorized government sources while maintaining source traceability and factual accuracy.
3. **Administrative Content Management and Verification.** To ensure the reliability, accuracy, and integrity of published political information through administrator-controlled verification, content review, approval, and publication processes.

## Tech stack

- **Frontend** — React 19, Vite, and Tailwind CSS.
- **Backend** — Java 17 and Spring Boot, built with Maven.
- **Database** — Supabase PostgreSQL, with Spring Data JPA for persistence and Flyway for schema migrations.
- **Deployment** — Docker Compose with Nginx, or a Vercel frontend with a separately hosted API.

## Local setup

Install Git, JDK 17, and Node.js 24 with npm.

1. For a new checkout, copy [the backend environment template](backend/.env.example) to `backend/.env`. Fill in the team's JDBC URL, database credentials, and JWT signing secret (at least 32 bytes). Keep `FLYWAY_ENABLED=false` and `JPA_DDL_AUTO=validate`. Verify the database schema before startup, including [V32](backend/src/main/resources/db/migration/V32__add_admin_mutation_receipts.sql).
2. From `backend`, run `.\mvnw.cmd spring-boot:run` on Windows or `sh ./mvnw spring-boot:run` on macOS or Linux. Check [API health](http://localhost:8080/actuator/health).
3. From `frontend`, run `npm ci` and `npm run dev`, then open <http://localhost:5173>. The API defaults to `http://localhost:8080`. Set `VITE_API_BASE_URL` in `frontend/.env.local` if it runs elsewhere.

## Deployment

- **Docker Compose.** Configure `backend/.env`, keep the backend on port `8080`, and run `docker compose up --build -d` from the repository root. Open <http://localhost>. Nginx proxies API requests on the same origin.
- **Vercel with a separate API.** Deploy the [backend image](backend/Dockerfile) behind HTTPS with credentials in the host's secret store. Set Vercel's root to `frontend`, use the Vite preset with Node.js 24, and set `VITE_API_BASE_URL` to the HTTPS API origin before building. Add the deployed frontend origin to the backend's `CORS_ALLOWED_ORIGINS`.

See [Admin operations](docs/ADMIN_OPERATIONS.md) for Open Congress imports and government news retrieval.
