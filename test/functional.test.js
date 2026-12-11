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
  let placementToken;

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talenthub-uploads-'));
    const uploadsDir = path.join(tempDir, 'uploads');

    db = initDb(':memory:');
    seedDatabase(db);

    const app = createApp({ db, uploadsDir });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });

    const placementLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: process.env.PLACEMENT_EMAIL || 'placement@talenthub.test',
        password: process.env.PLACEMENT_PASSWORD || 'Placement@123'
      })
    });
    assert.equal(placementLogin.status, 200);
    placementToken = placementLogin.data.token;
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

  async function registerAndLoginStudent({ name, email, password = 'Password123', branch, cgpa, backlogs, phone }) {
    const reg = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, branch, cgpa, backlogs, phone })
    });
    assert.equal(reg.status, 201);

    const login = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    assert.equal(login.status, 200);
    return { token: login.data.token, user: login.data.user };
  }

  async function registerAndApproveCompany({ company_name, name, email, password = 'Password123', website, phone }) {
    const reg = await request('/api/auth/register-company', {
      method: 'POST',
      body: JSON.stringify({ company_name, name, email, password, website, phone })
    });
    assert.equal(reg.status, 201);

    const approve = await request(`/api/companies/${reg.data.company.id}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${placementToken}` },
      body: JSON.stringify({ status: 'active' })
    });
    assert.equal(approve.status, 200);

    const login = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    assert.equal(login.status, 200);
    return { token: login.data.token, user: login.data.user, companyId: reg.data.company.id };
  }

  it('rejects unauthenticated access to protected endpoints', async () => {
    const endpoints = [
      '/api/auth/me',
      '/api/jobs',
      '/api/students/profile',
      '/api/jobs/1/eligibility',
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
    const comp = await registerAndApproveCompany({
      company_name: 'Pulse Systems',
      name: 'Maya Sen',
      email: 'maya@pulsesystems.test',
      website: 'https://pulsesystems.test',
      phone: '9811111111'
    });

    const cseJobRes = await request('/api/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${comp.token}` },
      body: JSON.stringify({
        title: 'Software Engineer',
        description: 'Backend API development.',
        min_cgpa: 7.5,
        allowed_branch: 'CSE',
        max_backlogs: 0,
        last_date: '2027-08-31'
      })
    });
    assert.equal(cseJobRes.status, 201);

    const eceJobRes = await request('/api/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${comp.token}` },
      body: JSON.stringify({
        title: 'Embedded Engineer',
        description: 'Firmware design.',
        min_cgpa: 7.5,
        allowed_branch: 'ECE',
        max_backlogs: 1,
        last_date: '2027-08-31'
      })
    });
    assert.equal(eceJobRes.status, 201);

    const student = await registerAndLoginStudent({
      name: 'Asha Verma',
      email: 'asha.elig@student.test',
      branch: 'CSE',
      cgpa: 8.7,
      backlogs: 0,
      phone: '9876543210'
    });

    const eligibleRes = await request(`/api/jobs/${cseJobRes.data.job.id}/eligibility`, {
      headers: { Authorization: `Bearer ${student.token}` }
    });
    assert.equal(eligibleRes.status, 200);
    assert.equal(eligibleRes.data.eligible, true);
    assert.equal(eligibleRes.data.checks.length, 3);
    assert.ok(eligibleRes.data.checks.every((c) => c.passed === true));

    const ineligibleRes = await request(`/api/jobs/${eceJobRes.data.job.id}/eligibility`, {
      headers: { Authorization: `Bearer ${student.token}` }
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

    // Pending company cannot log in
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
    const acme = await registerAndApproveCompany({
      company_name: 'Acme Corp',
      name: 'Rohan Mehta',
      email: 'rohan@acme-corp.test',
      website: 'https://acme-corp.test',
      phone: '9800000001'
    });

    const otherCompany = await registerAndApproveCompany({
      company_name: 'Vertex Systems',
      name: 'Sneha Kapoor',
      email: 'sneha@vertex.test',
      website: 'https://vertex.test',
      phone: '9800000002'
    });

    await request('/api/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${otherCompany.token}` },
      body: JSON.stringify({
        title: 'Other Company Role',
        description: 'Should not appear in Acme job list.',
        min_cgpa: 6.5,
        allowed_branch: 'ALL',
        max_backlogs: 2,
        last_date: '2027-09-30'
      })
    });

    // Company creates a new job (requires CSE, CGPA >= 8.0, backlogs <= 0)
    const createJobRes = await request('/api/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${acme.token}` },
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
      headers: { Authorization: `Bearer ${acme.token}` }
    });
    assert.equal(companyJobsRes.status, 200);
    assert.equal(companyJobsRes.data.jobs.length, 1);
    assert.ok(companyJobsRes.data.jobs.every((j) => j.company === 'Acme Corp'));

    // Eligible student applies
    const asha = await registerAndLoginStudent({
      name: 'Asha Verma',
      email: 'asha.apply@student.test',
      branch: 'CSE',
      cgpa: 8.7,
      backlogs: 0,
      phone: '9876543210'
    });

    const applyRes = await request(`/api/jobs/${newJob.id}/apply`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${asha.token}` }
    });
    assert.equal(applyRes.status, 201);
    assert.equal(applyRes.data.application.status, 'Applied');
    const applicationId = applyRes.data.application.id;

    // Duplicate apply rejected
    const duplicateApplyRes = await request(`/api/jobs/${newJob.id}/apply`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${asha.token}` }
    });
    assert.equal(duplicateApplyRes.status, 409);

    // Ineligible student rejected
    const karthik = await registerAndLoginStudent({
      name: 'Karthik Iyer',
      email: 'karthik.apply@student.test',
      branch: 'ECE',
      cgpa: 6.8,
      backlogs: 2,
      phone: '9876543213'
    });
    const ineligibleApplyRes = await request(`/api/jobs/${newJob.id}/apply`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${karthik.token}` }
    });
    assert.equal(ineligibleApplyRes.status, 400);

    // Company views applicants for its job
    const applicantsRes = await request(`/api/jobs/${newJob.id}/applications`, {
      headers: { Authorization: `Bearer ${acme.token}` }
    });
    assert.equal(applicantsRes.status, 200);
    assert.equal(applicantsRes.data.applications.length, 1);
    assert.equal(applicantsRes.data.applications[0].student_name, 'Asha Verma');

    // Company changes status to Shortlisted, then Selected
    const shortlistRes = await request(`/api/applications/${applicationId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${acme.token}` },
      body: JSON.stringify({ status: 'Shortlisted' })
    });
    assert.equal(shortlistRes.status, 200);
    assert.equal(shortlistRes.data.application.status, 'Shortlisted');

    const selectRes = await request(`/api/applications/${applicationId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${acme.token}` },
      body: JSON.stringify({ status: 'Selected' })
    });
    assert.equal(selectRes.status, 200);
    assert.equal(selectRes.data.application.status, 'Selected');

    // Company issues an offer letter for Selected application
    const issueOfferRes = await request(`/api/applications/${applicationId}/offer`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${acme.token}` }
    });
    assert.equal(issueOfferRes.status, 201);
    const issuedOffer = issueOfferRes.data.offer;
    assert.ok(issuedOffer.filename.endsWith('.txt'));

    // Student lists and downloads the newly issued offer
    const ashaOffersRes = await request('/api/offers', {
      headers: { Authorization: `Bearer ${asha.token}` }
    });
    assert.equal(ashaOffersRes.status, 200);
    assert.ok(ashaOffersRes.data.offers.some((o) => o.id === issuedOffer.id));

    const downloadRes = await request(`/api/offers/${issuedOffer.id}/download`, {
      headers: { Authorization: `Bearer ${asha.token}` }
    });
    assert.equal(downloadRes.status, 200);
    assert.ok(downloadRes.data.includes('Asha Verma'));
    assert.ok(downloadRes.data.includes('Platform Engineer'));

    // Another student cannot download Asha's offer
    const deniedDownload = await request(`/api/offers/${issuedOffer.id}/download`, {
      headers: { Authorization: `Bearer ${karthik.token}` }
    });
    assert.equal(deniedDownload.status, 403);
  });

  it('supports student search, placement summary, job deactivation, and safe idempotent seeding', async () => {
    const eceStudent = await registerAndLoginStudent({
      name: 'Neha Kulkarni',
      email: 'neha.search@student.test',
      branch: 'ECE',
      cgpa: 8.3,
      backlogs: 0,
      phone: '9876543212'
    });

    const summaryRes = await request('/api/placement/summary', {
      headers: { Authorization: `Bearer ${placementToken}` }
    });
    assert.equal(summaryRes.status, 200);
    assert.ok(summaryRes.data.counts.students >= 1);
    assert.ok(summaryRes.data.counts.jobs >= 1);

    const eceSearchRes = await request('/api/students?branch=ECE', {
      headers: { Authorization: `Bearer ${placementToken}` }
    });
    assert.equal(eceSearchRes.status, 200);
    assert.ok(eceSearchRes.data.students.length >= 1);
    assert.ok(eceSearchRes.data.students.every((s) => s.branch === 'ECE'));

    // Placement cell can deactivate an existing job
    const allJobsRes = await request('/api/jobs', {
      headers: { Authorization: `Bearer ${placementToken}` }
    });
    assert.equal(allJobsRes.status, 200);
    const targetJobId = allJobsRes.data.jobs[0].id;

    const deactivateJobRes = await request(`/api/jobs/${targetJobId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${placementToken}` },
      body: JSON.stringify({ status: 'deactivated' })
    });
    assert.equal(deactivateJobRes.status, 200);
    assert.equal(deactivateJobRes.data.job.status, 'deactivated');

    // Students cannot search other students or view placement summary
    const forbiddenSearchRes = await request('/api/students?branch=CSE', {
      headers: { Authorization: `Bearer ${eceStudent.token}` }
    });
    assert.equal(forbiddenSearchRes.status, 403);

    const forbiddenSummaryRes = await request('/api/placement/summary', {
      headers: { Authorization: `Bearer ${eceStudent.token}` }
    });
    assert.equal(forbiddenSummaryRes.status, 403);

    // Re-running seedDatabase does not delete existing users or data
    const userCountBefore = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    const secondSeed = seedDatabase(db);
    assert.equal(secondSeed.created, false);
    const userCountAfter = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    assert.equal(userCountAfter, userCountBefore);
  });
});
