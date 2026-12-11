# Talent Hub

Talent Hub is a campus placement portal built with Node.js, Express, SQLite, and vanilla HTML, CSS, and JavaScript.

## Prerequisites

- Node.js 18 or higher
- npm

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Initialize and populate the database with sample records:

   ```bash
   npm run seed
   ```

3. Start the server:

   ```bash
   npm start
   ```

4. Open `http://localhost:3000` in your browser.

## Seeded Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| Admin | `admin@talenthub.test` | `Admin@123` |
| Recruiter | `recruiter@acme.test` | `Recruit@123` |
| Student | `asha@student.test` | `Student@123` |

## API Reference

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register a new student account and profile |
| `POST` | `/api/auth/login` | Public | Sign in with email and password to obtain a JWT token |
| `GET` | `/api/auth/me` | Authenticated | Return the current user's account details |
| `GET` | `/api/jobs` | Authenticated | List all job postings |
| `POST` | `/api/jobs` | Recruiter, Admin | Create a new job posting |
| `GET` | `/api/students/profile` | Student | Retrieve the logged-in student's profile |
| `GET` | `/api/jobs/:id/eligibility` | Student | Check eligibility and reasons for a specific job |
| `GET` | `/api/students?branch=` | Recruiter, Admin | Search student profiles by branch |
| `GET` | `/api/offers` | Student | List offer letters issued to the logged-in student |
| `GET` | `/api/offers/:id/download` | Student | Download an offer letter text file |
