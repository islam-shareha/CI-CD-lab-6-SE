# Lab 6 Starter Kit — Talabat-Inspired Cancellation Probe

This repository contains the prepared container, application, and CI/CD workflow for **Lab 6: Containers, CI/CD, and Observability**.

> **Note:** The supplied Talabat-inspired service is a cancellation probe. It has no real orders, accounts, or database. Its results do not prove that your own SaaS works.

## Local Setup

1. Ensure Docker Desktop (with Docker Compose) is running.
2. Run:
   ```bash
   docker compose up --build -d
   docker compose ps
   docker compose images
   ```
3. Open `http://localhost:8080` in your browser.
4. View container logs:
   ```bash
   docker compose logs --tail 100 demo
   ```
5. Stop and remove containers when finished:
   ```bash
   docker compose down
   ```

## CI/CD Workflow

Go to **Actions** → **Lab 6 CI and deployment** → **Run workflow**, and choose `healthy` or `broken`.

## Lab 6 records and supplemental check

- `docs/Lab6_Report_Arabic_English.docx` is the bilingual execution report. It records what the lab requested, what was completed, the evidence links, and the local Docker blocker.
- `docs/Lab-6-Containers-CI-CD-and-Observability.pdf` is the assignment handout.
- `booking-service-replica/` is a separate, minimal Node.js replica created to exercise the proposed booking checks. It is not the original SaaS project and does not use MySQL. Its tests do not change the original project's Linear checks from `Not run`.

The original starter-kit files and prepared workflow remain at the repository root and in `.github/workflows/` and `app/`.
