const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { initDb } = require('../src/db');
const { createApp } = require('../src/app');
const { seedDatabase } = require('../src/seed');

describe('Talent Hub functional tests', () => {
  let tempDir;
  let db;
  let server;
  let baseUrl;
  let seededJobIds;

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talenthub-test-'));
    const dbPath = path.join(tempDir, 'talenthub.db');
    const uploadsDir = path.join(tempDir, 'uploads');

    db = initDb(dbPath);
    const seedResult = seedDatabase(db, uploadsDir);
    seededJobIds = seedResult.jobs;

    const app = createApp({ db, uploadsDir });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (db) {
      db.close();
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  async function request(endpoint, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      headers
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, headers: res.headers, data };
  }

  it('rejects unauthenticated access to protected endpoints', async () => {
    const endpoints = [
      '/api/auth/me',
      '/api/jobs',
      '/api/students/profile',
      `/api/jobs/${seededJobIds[0]}/eligibility`,
      '/api/students?branch=CSE',
      '/api/offers',
      '/api/offers/1/download'
    ];

    for (const endpoint of endpoints) {
      const res = await request(endpoint);
      assert.equal(res.status, 401, `Expected 401 for ${endpoint}`);
    }

    const createRes = await request('/api/jobs', {
      method: 'POST',
      body: JSON.stringify({
        title: 'QA Engineer',
        company: 'Acme Corp',
        min_cgpa: 7,
        allowed_branch: 'CSE',
        max_backlogs: 0
      })
    });
    assert.equal(createRes.status, 401);
  });

  it('validates registration input, registers a new student, and logs in', async () => {
    const badEmailRes = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Meera Nair',
        email: 'not-an-email',
        password: 'Password123',
        branch: 'CSE',
        cgpa: 8.2,
        backlogs: 0,
        phone: '9876500001'
      })
    });
    assert.equal(badEmailRes.status, 400);

    const shortPwRes = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Meera Nair',
        email: 'meera@student.test',
        password: 'short',
        branch: 'CSE',
        cgpa: 8.2,
        backlogs: 0,
        phone: '9876500001'
      })
    });
    assert.equal(shortPwRes.status, 400);

    const registerRes = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Meera Nair',
        email: 'meera@student.test',
        password: 'Password123',
        branch: 'CSE',
        cgpa: 8.4,
        backlogs: 0,
        phone: '9876500001'
      })
    });
    assert.equal(registerRes.status, 201);
    assert.equal(registerRes.data.user.role, 'student');

    const duplicateRes = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Meera Duplicate',
        email: 'meera@student.test',
        password: 'Password123',
        branch: 'CSE',
        cgpa: 8.4,
        backlogs: 0,
        phone: '9876500002'
      })
    });
    assert.equal(duplicateRes.status, 409);

    const loginRes = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'meera@student.test',
        password: 'Password123'
      })
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.data.token);
    assert.equal(loginRes.data.user.role, 'student');

    const profileRes = await request('/api/students/profile', {
      headers: { Authorization: `Bearer ${loginRes.data.token}` }
    });
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.data.profile.name, 'Meera Nair');
    assert.equal(profileRes.data.profile.branch, 'CSE');
    assert.equal(profileRes.data.profile.cgpa, 8.4);
    assert.equal(profileRes.data.profile.backlogs, 0);
    assert.equal(profileRes.data.profile.phone, '9876500001');
  });

  it('checks job eligibility accurately with reasons', async () => {
    const loginRes = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'asha@student.test',
        password: 'Student@123'
      })
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.data.token;

    // Seeded job 1: Software Engineer (CSE, min_cgpa 7.5, max_backlogs 0) -> eligible for Asha
    const eligibleRes = await request(`/api/jobs/${seededJobIds[0]}/eligibility`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(eligibleRes.status, 200);
    assert.equal(eligibleRes.data.eligible, true);
    assert.ok(Array.isArray(eligibleRes.data.reasons));
    assert.equal(eligibleRes.data.reasons.length, 3);

    // Seeded job 2: Embedded Systems Engineer (ECE, min_cgpa 7.5, max_backlogs 1) -> ineligible for Asha (CSE)
    const ineligibleRes = await request(`/api/jobs/${seededJobIds[1]}/eligibility`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(ineligibleRes.status, 200);
    assert.equal(ineligibleRes.data.eligible, false);
    assert.ok(
      ineligibleRes.data.reasons.some((r) => r.includes('not in allowed branches'))
    );
  });

  it('allows recruiters and admins to create jobs and search students by branch', async () => {
    const recruiterLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'recruiter@acme.test',
        password: 'Recruit@123'
      })
    });
    assert.equal(recruiterLogin.status, 200);
    const recruiterToken = recruiterLogin.data.token;

    const createJobRes = await request('/api/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${recruiterToken}` },
      body: JSON.stringify({
        title: 'Backend Developer',
        company: 'Nimbus Cloud',
        min_cgpa: 7.0,
        allowed_branch: 'CSE, IT',
        max_backlogs: 1
      })
    });
    assert.equal(createJobRes.status, 201);
    assert.equal(createJobRes.data.job.title, 'Backend Developer');
    assert.equal(createJobRes.data.job.company, 'Nimbus Cloud');

    const jobsRes = await request('/api/jobs', {
      headers: { Authorization: `Bearer ${recruiterToken}` }
    });
    assert.equal(jobsRes.status, 200);
    assert.ok(jobsRes.data.jobs.some((j) => j.title === 'Backend Developer'));

    const cseSearchRes = await request('/api/students?branch=CSE', {
      headers: { Authorization: `Bearer ${recruiterToken}` }
    });
    assert.equal(cseSearchRes.status, 200);
    assert.ok(cseSearchRes.data.students.length >= 2);
    assert.ok(cseSearchRes.data.students.every((s) => s.branch === 'CSE'));

    const adminLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'admin@talenthub.test',
        password: 'Admin@123'
      })
    });
    assert.equal(adminLogin.status, 200);
    const eceSearchRes = await request('/api/students?branch=ECE', {
      headers: { Authorization: `Bearer ${adminLogin.data.token}` }
    });
    assert.equal(eceSearchRes.status, 200);
    assert.equal(eceSearchRes.data.students.length, 2);
    assert.ok(eceSearchRes.data.students.every((s) => s.branch === 'ECE'));

    // Students cannot create jobs or search other students
    const studentLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'asha@student.test',
        password: 'Student@123'
      })
    });
    const forbiddenJobRes = await request('/api/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentLogin.data.token}` },
      body: JSON.stringify({
        title: 'Unauthorized Job',
        company: 'Nowhere',
        min_cgpa: 5,
        allowed_branch: 'ALL',
        max_backlogs: 5
      })
    });
    assert.equal(forbiddenJobRes.status, 403);

    const forbiddenSearchRes = await request('/api/students?branch=CSE', {
      headers: { Authorization: `Bearer ${studentLogin.data.token}` }
    });
    assert.equal(forbiddenSearchRes.status, 403);
  });

  it('lists and downloads offer letters for the owning student only', async () => {
    const ashaLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'asha@student.test',
        password: 'Student@123'
      })
    });
    const ashaToken = ashaLogin.data.token;

    const offersRes = await request('/api/offers', {
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.equal(offersRes.status, 200);
    assert.equal(offersRes.data.offers.length, 1);
    const offer = offersRes.data.offers[0];
    assert.equal(offer.company, 'Acme Corp');

    const downloadRes = await request(`/api/offers/${offer.id}/download`, {
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.equal(downloadRes.status, 200);
    assert.ok(downloadRes.data.includes('Asha Verma'));
    assert.ok(downloadRes.data.includes('Acme Corp'));

    // Another student cannot download Asha's offer letter
    const vikramLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'vikram@student.test',
        password: 'Student@123'
      })
    });
    const deniedDownload = await request(`/api/offers/${offer.id}/download`, {
      headers: { Authorization: `Bearer ${vikramLogin.data.token}` }
    });
    assert.equal(deniedDownload.status, 403);
  });
});
