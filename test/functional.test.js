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
        description: 'Quality verification',
        min_cgpa: 7,
        allowed_branch: 'CSE',
        max_backlogs: 0,
        last_date: '2027-08-01'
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

  it('checks job eligibility accurately with rule checks and reasons', async () => {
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
    assert.equal(eligibleRes.data.checks.length, 3);
    assert.ok(eligibleRes.data.checks.every((c) => c.passed === true));

    // Seeded job 3: Embedded Systems Engineer (ECE, min_cgpa 7.5, max_backlogs 1) -> ineligible for Asha (CSE)
    const ineligibleRes = await request(`/api/jobs/${seededJobIds[2]}/eligibility`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(ineligibleRes.status, 200);
    assert.equal(ineligibleRes.data.eligible, false);
    assert.ok(
      ineligibleRes.data.reasons.some((r) => r.includes('not in allowed branches'))
    );
  });

  it('registers a pending company, blocks login while pending, and allows login after placement cell approval', async () => {
    const companyRegRes = await request('/api/auth/register-company', {
      method: 'POST',
      body: JSON.stringify({
        company_name: 'Nova Robotics',
        name: 'Kiran Patel',
        email: 'kiran@novarobotics.test',
        password: 'Company@123',
        website: 'https://novarobotics.test',
        phone: '9800011223'
      })
    });
    assert.equal(companyRegRes.status, 201);
    assert.equal(companyRegRes.data.user.role, 'company');
    assert.equal(companyRegRes.data.user.status, 'pending');
    const newCompanyId = companyRegRes.data.company.id;

    // Pending seeded company and newly registered company cannot log in
    const pendingSeededLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'pending@orbit.test',
        password: 'Company@123'
      })
    });
    assert.equal(pendingSeededLogin.status, 403);
    assert.ok(pendingSeededLogin.data.error.toLowerCase().includes('pending'));

    const pendingNewLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'kiran@novarobotics.test',
        password: 'Company@123'
      })
    });
    assert.equal(pendingNewLogin.status, 403);
    assert.ok(pendingNewLogin.data.error.toLowerCase().includes('pending'));

    // Placement cell approves Nova Robotics
    const placementLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'placement@talenthub.test',
        password: 'Placement@123'
      })
    });
    assert.equal(placementLogin.status, 200);
    const placementToken = placementLogin.data.token;

    const approveRes = await request(`/api/companies/${newCompanyId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${placementToken}` },
      body: JSON.stringify({ status: 'active' })
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.company.status, 'active');

    // Now Nova Robotics can log in
    const approvedLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'kiran@novarobotics.test',
        password: 'Company@123'
      })
    });
    assert.equal(approvedLogin.status, 200);
    assert.ok(approvedLogin.data.token);
    assert.equal(approvedLogin.data.user.role, 'company');
  });

  it('handles company job creation, student applications, status updates, offer issuance, and download', async () => {
    const companyLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'company@acme.test',
        password: 'Company@123'
      })
    });
    assert.equal(companyLogin.status, 200);
    const companyToken = companyLogin.data.token;

    // Company creates a new job (requires CSE, CGPA >= 8.0, backlogs <= 0)
    const createJobRes = await request('/api/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${companyToken}` },
      body: JSON.stringify({
        title: 'Platform Engineer',
        description: 'Build reliable distributed services.',
        min_cgpa: 8.0,
        allowed_branch: 'CSE',
        max_backlogs: 0,
        last_date: '2027-09-30'
      })
    });
    assert.equal(createJobRes.status, 201);
    const newJob = createJobRes.data.job;
    assert.equal(newJob.title, 'Platform Engineer');
    assert.equal(newJob.company, 'Acme Corp');

    // Company sees only its own jobs
    const companyJobsRes = await request('/api/jobs', {
      headers: { Authorization: `Bearer ${companyToken}` }
    });
    assert.equal(companyJobsRes.status, 200);
    assert.ok(companyJobsRes.data.jobs.every((j) => j.company === 'Acme Corp'));

    // Eligible student (Asha: CSE, 8.7 CGPA, 0 backlogs) applies
    const ashaLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'asha@student.test',
        password: 'Student@123'
      })
    });
    const ashaToken = ashaLogin.data.token;

    const applyRes = await request(`/api/jobs/${newJob.id}/apply`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.equal(applyRes.status, 201);
    assert.equal(applyRes.data.application.status, 'Applied');
    const applicationId = applyRes.data.application.id;

    // Duplicate apply rejected
    const duplicateApplyRes = await request(`/api/jobs/${newJob.id}/apply`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.equal(duplicateApplyRes.status, 409);

    // Ineligible student (Karthik: ECE, 6.8 CGPA, 2 backlogs) rejected
    const karthikLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'karthik@student.test',
        password: 'Student@123'
      })
    });
    const ineligibleApplyRes = await request(`/api/jobs/${newJob.id}/apply`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${karthikLogin.data.token}` }
    });
    assert.equal(ineligibleApplyRes.status, 400);

    // Company views applicants for its job
    const applicantsRes = await request(`/api/jobs/${newJob.id}/applications`, {
      headers: { Authorization: `Bearer ${companyToken}` }
    });
    assert.equal(applicantsRes.status, 200);
    assert.equal(applicantsRes.data.applications.length, 1);
    assert.equal(applicantsRes.data.applications[0].student_name, 'Asha Verma');

    // Company changes status to Shortlisted, then Selected
    const shortlistRes = await request(`/api/applications/${applicationId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${companyToken}` },
      body: JSON.stringify({ status: 'Shortlisted' })
    });
    assert.equal(shortlistRes.status, 200);
    assert.equal(shortlistRes.data.application.status, 'Shortlisted');

    const selectRes = await request(`/api/applications/${applicationId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${companyToken}` },
      body: JSON.stringify({ status: 'Selected' })
    });
    assert.equal(selectRes.status, 200);
    assert.equal(selectRes.data.application.status, 'Selected');

    // Company issues an offer letter for Selected application
    const issueOfferRes = await request(`/api/applications/${applicationId}/offer`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${companyToken}` }
    });
    assert.equal(issueOfferRes.status, 201);
    const issuedOffer = issueOfferRes.data.offer;
    assert.ok(issuedOffer.filename.endsWith('.txt'));

    // Student lists and downloads the newly issued offer
    const ashaOffersRes = await request('/api/offers', {
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.equal(ashaOffersRes.status, 200);
    assert.ok(ashaOffersRes.data.offers.some((o) => o.id === issuedOffer.id));

    const downloadRes = await request(`/api/offers/${issuedOffer.id}/download`, {
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.equal(downloadRes.status, 200);
    assert.ok(downloadRes.data.includes('Asha Verma'));
    assert.ok(downloadRes.data.includes('Platform Engineer'));

    // Another student cannot download Asha's offer
    const vikramLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'vikram@student.test',
        password: 'Student@123'
      })
    });
    const deniedDownload = await request(`/api/offers/${issuedOffer.id}/download`, {
      headers: { Authorization: `Bearer ${vikramLogin.data.token}` }
    });
    assert.equal(deniedDownload.status, 403);
  });

  it('supports company and placement cell student search, placement summary, and deactivation', async () => {
    const placementLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'placement@talenthub.test',
        password: 'Placement@123'
      })
    });
    assert.equal(placementLogin.status, 200);
    const placementToken = placementLogin.data.token;

    const summaryRes = await request('/api/placement/summary', {
      headers: { Authorization: `Bearer ${placementToken}` }
    });
    assert.equal(summaryRes.status, 200);
    assert.ok(summaryRes.data.counts.students >= 4);
    assert.ok(summaryRes.data.counts.jobs >= 4);

    const eceSearchRes = await request('/api/students?branch=ECE', {
      headers: { Authorization: `Bearer ${placementToken}` }
    });
    assert.equal(eceSearchRes.status, 200);
    assert.equal(eceSearchRes.data.students.length, 2);
    assert.ok(eceSearchRes.data.students.every((s) => s.branch === 'ECE'));

    // Placement cell can deactivate a job
    const deactivateJobRes = await request(`/api/jobs/${seededJobIds[3]}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${placementToken}` },
      body: JSON.stringify({ status: 'deactivated' })
    });
    assert.equal(deactivateJobRes.status, 200);
    assert.equal(deactivateJobRes.data.job.status, 'deactivated');

    // Students cannot search other students or view placement summary
    const ashaLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'asha@student.test',
        password: 'Student@123'
      })
    });
    const forbiddenSearchRes = await request('/api/students?branch=CSE', {
      headers: { Authorization: `Bearer ${ashaLogin.data.token}` }
    });
    assert.equal(forbiddenSearchRes.status, 403);

    const forbiddenSummaryRes = await request('/api/placement/summary', {
      headers: { Authorization: `Bearer ${ashaLogin.data.token}` }
    });
    assert.equal(forbiddenSummaryRes.status, 403);
  });
});
