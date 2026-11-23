# Joineazy — Student, Group & Assignment Management System

A role-based full-stack web application built for the Joineazy Full Stack Intern technical assessment.

## Technology stack
- **Frontend:** React 18, Vite, Tailwind CSS, Lucide icons
- **Backend:** Node.js 20, Express REST API
- **Database:** PostgreSQL 16
- **Authentication:** JWT access tokens and bcrypt password hashing
- **Containerisation:** Docker Compose

## Features

### Student workspace
- Student registration and login.
- Create a group; the creator is automatically added as its first member.
- Group creator can add an already-registered student by email.
- View assignments published for the student's group(s).
- Open the professor-provided external OneDrive submission URL.
- Confirm submission only after externally uploading work; repeated confirmation is prevented by a database unique constraint and the UI reflects the current student's confirmation state.
- View group membership, assignment due dates, and own confirmation status.

### Admin / Professor workspace
- Role-protected admin dashboard and platform analytics.
- View student-created groups and their member counts.
- Publish assignments for selected groups or all existing groups.
- Edit assignment title, description, due date, OneDrive URL, and target groups.
- View group-wise submission progress with completion percentages.
- View student-wise confirmation status (Confirmed / Pending) for each assignment and group.

## Run with Docker Desktop (recommended)
1. Start Docker Desktop and wait until the Docker Engine is running.
2. Open a terminal in the folder containing `docker-compose.yml`.
3. Run:
   ```bash
   docker compose up --build
   ```
4. Open the app at **http://localhost:5173**.
5. API health check: **http://localhost:4000/api/health**.

Keep the terminal running while using the application. Stop the services with `Ctrl+C` in the terminal running `docker compose up`; restart them with the same command.

PostgreSQL creates the database tables from `backend/schema.sql` on the first run. Docker Compose stores database files in a named volume, so ordinary container restarts preserve users, groups, assignments, and confirmations.

## Create an administrator account
Public registration deliberately creates student accounts only. To promote an already-registered account for local assessment testing, run this from the directory containing `docker-compose.yml`:

```bash
docker compose exec db psql -U app -d joineazy -c "UPDATE users SET role='admin' WHERE email='your-admin-email@example.com';"
```

Sign out and sign back in after changing a role so the new JWT contains the updated role. Do not expose database promotion as a public endpoint.

## Run without Docker
### Backend
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```
Create a PostgreSQL database, set `DATABASE_URL` and `JWT_SECRET` in `.env`, and execute `schema.sql` once.

### Frontend
```bash
cd frontend
npm install
npm run dev
```
For a different API host, set `VITE_API_URL` in `frontend/.env.local` (for example, `http://localhost:4000/api`).

## API reference
All endpoints except health, registration, and login require `Authorization: Bearer <JWT>` unless stated otherwise.

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | API health check |
| POST | `/api/auth/register` | Public | Register a student |
| POST | `/api/auth/login` | Public | Login |
| GET | `/api/me` | Authenticated | Current user profile |
| POST | `/api/groups` | Student | Create a group |
| GET | `/api/groups` | Authenticated | List visible groups |
| POST | `/api/groups/:id/members` | Group creator | Add an existing student by email |
| POST | `/api/assignments` | Admin | Publish assignment for selected or all groups |
| PUT | `/api/assignments/:id` | Admin | Edit assignment and target groups |
| GET | `/api/assignments` | Authenticated | List assignments available to the user / all assignments for admin |
| POST | `/api/assignments/:id/confirm` | Student | Record external submission confirmation |
| GET | `/api/admin/analytics` | Admin | Platform totals |
| GET | `/api/admin/progress` | Admin | Group-wise and student-wise progress report |

### Assignment request body
```json
{
  "title": "Database Design Assignment",
  "description": "Design the schema and document the relationships.",
  "dueDate": "2026-11-24T04:30:00.000Z",
  "oneDriveUrl": "https://example.sharepoint.com/...",
  "groupIds": [1],
  "assignToAllGroups": false
}
```
`dueDate` should be sent as an ISO-8601 timestamp. The browser converts the professor's local `datetime-local` input to UTC before sending it; the browser converts the returned timestamp back to local time for display.

## Database entities and relationships
```mermaid
erDiagram
  USERS ||--o{ GROUPS : creates
  USERS ||--o{ GROUP_MEMBERS : joins
  GROUPS ||--o{ GROUP_MEMBERS : contains
  USERS ||--o{ ASSIGNMENTS : creates
  ASSIGNMENTS ||--o{ ASSIGNMENT_GROUPS : assigned_to
  GROUPS ||--o{ ASSIGNMENT_GROUPS : receives
  ASSIGNMENTS ||--o{ SUBMISSION_CONFIRMATIONS : has
  GROUPS ||--o{ SUBMISSION_CONFIRMATIONS : submits
  USERS ||--o{ SUBMISSION_CONFIRMATIONS : confirms
```

## Application architecture
```mermaid
flowchart LR
  A[React + Tailwind UI] -->|JSON requests + JWT| B[Express REST API]
  B --> C[JWT authentication and role middleware]
  C --> D[(PostgreSQL)]
  B --> E[External OneDrive / SharePoint URL]
```

## Manual acceptance test checklist
1. Register two student accounts.
2. Sign in as the first student and create a group.
3. Add the second registered student to that group by email.
4. Promote a separate test account to admin using the SQL command above (or promote the first account for local testing).
5. Sign in as admin and publish an assignment to the group.
6. Sign in as the second student and confirm the assignment is visible.
7. After uploading to the external submission destination, confirm submission.
8. Sign in as admin and verify that group-wise progress and student-wise status update.
9. Edit the assignment and verify its new details and target groups.

## Scope notes and production considerations
- The OneDrive field stores and opens an external submission URL. This prototype does not authenticate with Microsoft Graph or upload files into OneDrive.
- Adding a group member works for an already-registered student by email; email invitation delivery is not configured.
- The confirmation is a student attestation that work was uploaded externally; the application does not independently verify the external file.
- For production deployment, use a strong private JWT secret, HTTPS, restricted CORS origins, rate limiting, server-side validation, automated tests, database backups, and managed secret storage. The compose credentials are development-only.
- The progress report counts individual student confirmations within each assigned group. It does not infer that a group is complete until every member has confirmed.
