const express = require('express');
const fs = require('fs');
const path = require('path');
const { initDb } = require('./db');
const {
  hashPassword,
  comparePassword,
  generateToken,
  authenticateToken,
  requireRole
} = require('./auth');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads');

function createApp({ db, uploadsDir = DEFAULT_UPLOADS_DIR } = {}) {
  const database = db || initDb();
  const app = express();

  fs.mkdirSync(uploadsDir, { recursive: true });

  app.use(express.json());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.post('/api/auth/register', (req, res) => {
    const { name, email, password, branch, cgpa, backlogs, phone } = req.body || {};

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanBranch = typeof branch === 'string' ? branch.trim().toUpperCase() : '';
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    const parsedCgpa = Number(cgpa);
    const parsedBacklogs = Number(backlogs);

    if (!cleanName) {
      return res.status(400).json({ error: 'Name is required' });
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long' });
    }
    if (!cleanBranch) {
      return res.status(400).json({ error: 'Branch is required' });
    }
    if (cgpa === '' || cgpa === null || cgpa === undefined || !Number.isFinite(parsedCgpa) || parsedCgpa < 0 || parsedCgpa > 10) {
      return res.status(400).json({ error: 'CGPA must be a number between 0 and 10' });
    }
    if (backlogs === '' || backlogs === null || backlogs === undefined || !Number.isInteger(parsedBacklogs) || parsedBacklogs < 0) {
      return res.status(400).json({ error: 'Backlogs must be a non-negative whole number' });
    }
    if (!cleanPhone) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    const existing = database
      .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
      .get(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const passwordHash = hashPassword(password);

    const registerTransaction = database.transaction(() => {
      const userResult = database
        .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
        .run(cleanName, cleanEmail, passwordHash, 'student');

      const userId = userResult.lastInsertRowid;

      database
        .prepare('INSERT INTO students (user_id, branch, cgpa, backlogs, phone) VALUES (?, ?, ?, ?, ?)')
        .run(userId, cleanBranch, parsedCgpa, parsedBacklogs, cleanPhone);

      return {
        id: Number(userId),
        name: cleanName,
        email: cleanEmail,
        role: 'student'
      };
    });

    const user = registerTransaction();
    return res.status(201).json({
      message: 'Registration successful. You can now sign in.',
      user
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!cleanEmail || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = database
      .prepare('SELECT id, name, email, password_hash, role FROM users WHERE LOWER(email) = ?')
      .get(cleanEmail);

    if (!user || !comparePassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = generateToken(user);
    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });
  });

  app.get('/api/auth/me', authenticateToken, (req, res) => {
    return res.json({
      user: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role
      }
    });
  });

  app.get('/api/jobs', authenticateToken, (req, res) => {
    const jobs = database
      .prepare(
        `SELECT j.id, j.title, j.company, j.min_cgpa, j.allowed_branch, j.max_backlogs, j.created_by, j.created_at,
                u.name AS created_by_name
         FROM jobs j
         LEFT JOIN users u ON j.created_by = u.id
         ORDER BY j.id DESC`
      )
      .all();

    return res.json({ jobs });
  });

  app.post('/api/jobs', authenticateToken, requireRole('recruiter', 'admin'), (req, res) => {
    const { title, company, min_cgpa, allowed_branch, max_backlogs } = req.body || {};

    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanCompany = typeof company === 'string' ? company.trim() : '';
    const cleanBranch = typeof allowed_branch === 'string' ? allowed_branch.trim().toUpperCase() : '';
    const parsedCgpa = Number(min_cgpa);
    const parsedBacklogs = Number(max_backlogs);

    if (!cleanTitle) {
      return res.status(400).json({ error: 'Job title is required' });
    }
    if (!cleanCompany) {
      return res.status(400).json({ error: 'Company name is required' });
    }
    if (min_cgpa === '' || min_cgpa === null || min_cgpa === undefined || !Number.isFinite(parsedCgpa) || parsedCgpa < 0 || parsedCgpa > 10) {
      return res.status(400).json({ error: 'Minimum CGPA must be between 0 and 10' });
    }
    if (!cleanBranch) {
      return res.status(400).json({ error: 'Allowed branch is required' });
    }
    if (max_backlogs === '' || max_backlogs === null || max_backlogs === undefined || !Number.isInteger(parsedBacklogs) || parsedBacklogs < 0) {
      return res.status(400).json({ error: 'Maximum backlogs must be a non-negative whole number' });
    }

    const result = database
      .prepare(
        `INSERT INTO jobs (title, company, min_cgpa, allowed_branch, max_backlogs, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(cleanTitle, cleanCompany, parsedCgpa, cleanBranch, parsedBacklogs, req.user.id);

    const job = database
      .prepare('SELECT id, title, company, min_cgpa, allowed_branch, max_backlogs, created_by, created_at FROM jobs WHERE id = ?')
      .get(result.lastInsertRowid);

    return res.status(201).json({
      message: 'Job posted successfully',
      job
    });
  });

  app.get('/api/students/profile', authenticateToken, requireRole('student'), (req, res) => {
    const profile = database
      .prepare(
        `SELECT s.id, s.user_id, u.name, u.email, s.branch, s.cgpa, s.backlogs, s.phone
         FROM students s
         JOIN users u ON s.user_id = u.id
         WHERE s.user_id = ?`
      )
      .get(req.user.id);

    if (!profile) {
      return res.status(404).json({ error: 'Student profile not found' });
    }

    return res.json({ profile });
  });

  app.get('/api/jobs/:id/eligibility', authenticateToken, requireRole('student'), (req, res) => {
    const jobId = Number(req.params.id);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return res.status(400).json({ error: 'Invalid job ID' });
    }

    const job = database
      .prepare('SELECT id, title, company, min_cgpa, allowed_branch, max_backlogs FROM jobs WHERE id = ?')
      .get(jobId);

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const student = database
      .prepare('SELECT id, branch, cgpa, backlogs FROM students WHERE user_id = ?')
      .get(req.user.id);

    if (!student) {
      return res.status(404).json({ error: 'Student profile not found' });
    }

    const cgpaPassed = student.cgpa >= job.min_cgpa;
    const allowedBranches = job.allowed_branch
      .split(',')
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);
    const studentBranch = student.branch.trim().toUpperCase();
    const branchPassed = allowedBranches.includes('ALL') || allowedBranches.includes(studentBranch);
    const backlogsPassed = student.backlogs <= job.max_backlogs;

    const reasons = [];
    if (cgpaPassed) {
      reasons.push(`CGPA ${student.cgpa} meets the minimum requirement of ${job.min_cgpa}`);
    } else {
      reasons.push(`CGPA ${student.cgpa} is below the minimum requirement of ${job.min_cgpa}`);
    }

    if (branchPassed) {
      reasons.push(`Branch ${studentBranch} is eligible (${job.allowed_branch})`);
    } else {
      reasons.push(`Branch ${studentBranch} is not in allowed branches (${job.allowed_branch})`);
    }

    if (backlogsPassed) {
      reasons.push(`Backlogs (${student.backlogs}) are within the maximum limit of ${job.max_backlogs}`);
    } else {
      reasons.push(`Backlogs (${student.backlogs}) exceed the maximum limit of ${job.max_backlogs}`);
    }

    const eligible = cgpaPassed && branchPassed && backlogsPassed;

    return res.json({
      eligible,
      job,
      reasons,
      checks: {
        cgpa: cgpaPassed,
        branch: branchPassed,
        backlogs: backlogsPassed
      }
    });
  });

  app.get('/api/students', authenticateToken, requireRole('recruiter', 'admin'), (req, res) => {
    const branchQuery = typeof req.query.branch === 'string' ? req.query.branch.trim() : '';

    let students;
    if (branchQuery && branchQuery.toUpperCase() !== 'ALL') {
      students = database
        .prepare(
          `SELECT s.id, s.user_id, u.name, u.email, s.branch, s.cgpa, s.backlogs, s.phone
           FROM students s
           JOIN users u ON s.user_id = u.id
           WHERE LOWER(s.branch) LIKE LOWER(?)
           ORDER BY s.cgpa DESC, u.name ASC`
        )
        .all(`%${branchQuery}%`);
    } else {
      students = database
        .prepare(
          `SELECT s.id, s.user_id, u.name, u.email, s.branch, s.cgpa, s.backlogs, s.phone
           FROM students s
           JOIN users u ON s.user_id = u.id
           ORDER BY s.cgpa DESC, u.name ASC`
        )
        .all();
    }

    return res.json({ students });
  });

  app.get('/api/offers', authenticateToken, requireRole('student'), (req, res) => {
    const student = database
      .prepare('SELECT id FROM students WHERE user_id = ?')
      .get(req.user.id);

    if (!student) {
      return res.status(404).json({ error: 'Student profile not found' });
    }

    const offers = database
      .prepare(
        `SELECT o.id, o.job_id, o.filename, o.issued_at, j.title AS job_title, j.company
         FROM offers o
         JOIN jobs j ON o.job_id = j.id
         WHERE o.student_id = ?
         ORDER BY o.id DESC`
      )
      .all(student.id);

    return res.json({ offers });
  });

  app.get('/api/offers/:id/download', authenticateToken, requireRole('student'), (req, res) => {
    const offerId = Number(req.params.id);
    if (!Number.isInteger(offerId) || offerId <= 0) {
      return res.status(400).json({ error: 'Invalid offer ID' });
    }

    const offer = database
      .prepare(
        `SELECT o.id, o.filename, s.user_id
         FROM offers o
         JOIN students s ON o.student_id = s.id
         WHERE o.id = ?`
      )
      .get(offerId);

    if (!offer) {
      return res.status(404).json({ error: 'Offer letter not found' });
    }

    if (offer.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied for this offer letter' });
    }

    const safeFilename = path.basename(offer.filename);
    const filePath = path.join(uploadsDir, safeFilename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Offer letter file is missing' });
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    return res.sendFile(path.resolve(filePath));
  });

  return app;
}

module.exports = { createApp };
