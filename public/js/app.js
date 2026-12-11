(() => {
  const TOKEN_KEY = 'talenthub_token';

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function setToken(token) {
    localStorage.setItem(TOKEN_KEY, token);
  }

  function clearToken() {
    localStorage.removeItem(TOKEN_KEY);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showAlert(message, type = 'error') {
    const alertBox = document.getElementById('alert-box');
    if (!alertBox) return;
    alertBox.textContent = message;
    alertBox.className = `alert ${type === 'success' ? 'alert-success' : 'alert-error'}`;
  }

  function clearAlert() {
    const alertBox = document.getElementById('alert-box');
    if (!alertBox) return;
    alertBox.textContent = '';
    alertBox.className = 'alert hidden';
  }

  async function apiRequest(url, options = {}) {
    const token = getToken();
    const headers = {
      ...(options.headers || {})
    };

    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      ...options,
      headers
    });

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : null;

    if (!response.ok) {
      const errorMessage = (data && data.error) || `Request failed (${response.status})`;
      const error = new Error(errorMessage);
      error.status = response.status;
      throw error;
    }

    return data;
  }

  function initLoginPage() {
    if (getToken()) {
      window.location.href = '/dashboard.html';
      return;
    }

    const form = document.getElementById('login-form');
    if (!form) return;

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAlert();

      const email = form.email.value.trim();
      const password = form.password.value;

      if (!email || !password) {
        showAlert('Please enter both your email and password.');
        return;
      }

      try {
        const result = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password })
        });
        setToken(result.token);
        window.location.href = '/dashboard.html';
      } catch (err) {
        showAlert(err.message);
      }
    });
  }

  function initRegisterPage() {
    if (getToken()) {
      window.location.href = '/dashboard.html';
      return;
    }

    const form = document.getElementById('register-form');
    if (!form) return;

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAlert();

      const payload = {
        name: form.name.value.trim(),
        email: form.email.value.trim(),
        password: form.password.value,
        branch: form.branch.value.trim(),
        cgpa: form.cgpa.value,
        backlogs: form.backlogs.value,
        phone: form.phone.value.trim()
      };

      if (!payload.name || !payload.email || !payload.branch || !payload.phone) {
        showAlert('Please complete all required fields.');
        return;
      }
      if (payload.password.length < 8) {
        showAlert('Password must be at least 8 characters long.');
        return;
      }

      try {
        const result = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        showAlert(result.message || 'Registration successful! Redirecting to sign in...', 'success');
        form.reset();
        setTimeout(() => {
          window.location.href = '/index.html';
        }, 1200);
      } catch (err) {
        showAlert(err.message);
      }
    });
  }

  function renderJobs(jobs, isStudent) {
    const jobsList = document.getElementById('jobs-list');
    const jobsCount = document.getElementById('jobs-count');
    const select = document.getElementById('eligibility-job-select');

    if (jobsCount) {
      jobsCount.textContent = `${jobs.length} ${jobs.length === 1 ? 'Job' : 'Jobs'}`;
    }

    if (select) {
      const previous = select.value;
      select.innerHTML = '<option value="">Select a job...</option>' +
        jobs
          .map((job) => `<option value="${job.id}">${escapeHtml(job.title)} - ${escapeHtml(job.company)}</option>`)
          .join('');
      if (previous) {
        select.value = previous;
      }
    }

    if (!jobsList) return;
    if (!jobs.length) {
      jobsList.innerHTML = '<p class="muted">No job openings posted yet.</p>';
      return;
    }

    jobsList.innerHTML = jobs
      .map(
        (job) => `
          <div class="job-card">
            <div>
              <div class="job-title">${escapeHtml(job.title)}</div>
              <div class="job-company">${escapeHtml(job.company)}</div>
            </div>
            <div class="job-specs">
              <span class="spec-chip">Min CGPA: ${escapeHtml(job.min_cgpa)}</span>
              <span class="spec-chip">Branch: ${escapeHtml(job.allowed_branch)}</span>
              <span class="spec-chip">Max Backlogs: ${escapeHtml(job.max_backlogs)}</span>
            </div>
            ${
              isStudent
                ? `<button type="button" class="btn btn-outline btn-sm check-job-btn" data-job-id="${job.id}">Check Eligibility</button>`
                : ''
            }
          </div>
        `
      )
      .join('');
  }

  function renderProfile(profile) {
    const container = document.getElementById('profile-details');
    if (!container) return;

    container.innerHTML = `
      <div class="profile-item">
        <span class="profile-label">Name</span>
        <span class="profile-value">${escapeHtml(profile.name)}</span>
      </div>
      <div class="profile-item">
        <span class="profile-label">Branch</span>
        <span class="profile-value">${escapeHtml(profile.branch)}</span>
      </div>
      <div class="profile-item">
        <span class="profile-label">CGPA</span>
        <span class="profile-value">${escapeHtml(profile.cgpa)}</span>
      </div>
      <div class="profile-item">
        <span class="profile-label">Active Backlogs</span>
        <span class="profile-value">${escapeHtml(profile.backlogs)}</span>
      </div>
      <div class="profile-item">
        <span class="profile-label">Phone</span>
        <span class="profile-value">${escapeHtml(profile.phone)}</span>
      </div>
      <div class="profile-item">
        <span class="profile-label">Email</span>
        <span class="profile-value">${escapeHtml(profile.email)}</span>
      </div>
    `;
  }

  function renderEligibility(result) {
    const box = document.getElementById('eligibility-result');
    if (!box) return;

    box.className = `eligibility-box ${result.eligible ? 'eligible' : 'ineligible'}`;
    const statusText = result.eligible
      ? `Eligible for ${result.job.title} at ${result.job.company}`
      : `Not Eligible for ${result.job.title} at ${result.job.company}`;

    box.innerHTML = `
      <div class="eligibility-status">${escapeHtml(statusText)}</div>
      <ul class="eligibility-reasons">
        ${result.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')}
      </ul>
    `;
  }

  function renderOffers(offers) {
    const container = document.getElementById('offers-list');
    const count = document.getElementById('offers-count');
    if (count) {
      count.textContent = `${offers.length} ${offers.length === 1 ? 'Offer' : 'Offers'}`;
    }
    if (!container) return;

    if (!offers.length) {
      container.innerHTML = '<p class="muted">No offer letters issued yet.</p>';
      return;
    }

    container.innerHTML = offers
      .map(
        (offer) => `
          <div class="offer-item">
            <div class="offer-meta">
              <h3>${escapeHtml(offer.job_title)}</h3>
              <p>${escapeHtml(offer.company)} &bull; ${escapeHtml(offer.filename)}</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm download-offer-btn" data-offer-id="${offer.id}" data-filename="${escapeHtml(offer.filename)}">
              Download
            </button>
          </div>
        `
      )
      .join('');
  }

  function renderStudentsTable(students) {
    const tbody = document.getElementById('students-table-body');
    if (!tbody) return;

    if (!students.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">No matching students found.</td></tr>';
      return;
    }

    tbody.innerHTML = students
      .map(
        (student) => `
          <tr>
            <td>${escapeHtml(student.name)}</td>
            <td>${escapeHtml(student.branch)}</td>
            <td>${escapeHtml(student.cgpa)}</td>
            <td>${escapeHtml(student.backlogs)}</td>
            <td>${escapeHtml(student.phone)}</td>
          </tr>
        `
      )
      .join('');
  }

  async function downloadOffer(offerId, fallbackFilename) {
    const token = getToken();
    const response = await fetch(`/api/offers/${offerId}/download`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!response.ok) {
      let message = 'Unable to download offer letter';
      try {
        const errData = await response.json();
        if (errData && errData.error) message = errData.error;
      } catch (_) {
        // Use fallback error message
      }
      throw new Error(message);
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fallbackFilename || `offer-${offerId}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  }

  async function initDashboardPage() {
    if (!getToken()) {
      window.location.href = '/index.html';
      return;
    }

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        clearToken();
        window.location.href = '/index.html';
      });
    }

    let user;
    try {
      const me = await apiRequest('/api/auth/me');
      user = me.user;
    } catch (err) {
      clearToken();
      window.location.href = '/index.html';
      return;
    }

    const userNameEl = document.getElementById('user-name');
    const userRoleEl = document.getElementById('user-role');
    const headingEl = document.getElementById('dashboard-heading');
    const subtitleEl = document.getElementById('dashboard-subtitle');

    if (userNameEl) userNameEl.textContent = user.name;
    if (userRoleEl) userRoleEl.textContent = user.role;

    const isStudent = user.role === 'student';
    const isStaff = user.role === 'recruiter' || user.role === 'admin';

    if (headingEl && subtitleEl) {
      if (isStudent) {
        headingEl.textContent = 'Student Dashboard';
        subtitleEl.textContent = 'View your profile, check job eligibility, and download offer letters.';
      } else if (user.role === 'recruiter') {
        headingEl.textContent = 'Recruiter Dashboard';
        subtitleEl.textContent = 'Post open positions and search candidates by branch.';
      } else {
        headingEl.textContent = 'Admin Dashboard';
        subtitleEl.textContent = 'Oversee job postings and browse student profiles.';
      }
    }

    async function loadJobs() {
      const data = await apiRequest('/api/jobs');
      renderJobs(data.jobs || [], isStudent);
    }

    async function checkJobEligibility(jobId) {
      clearAlert();
      if (!jobId) {
        showAlert('Please select a job first.');
        return;
      }
      try {
        const result = await apiRequest(`/api/jobs/${jobId}/eligibility`);
        renderEligibility(result);
      } catch (err) {
        showAlert(err.message);
      }
    }

    if (isStudent) {
      const studentSection = document.getElementById('student-section');
      if (studentSection) studentSection.classList.remove('hidden');

      try {
        const [profileData, offersData] = await Promise.all([
          apiRequest('/api/students/profile'),
          apiRequest('/api/offers'),
          loadJobs()
        ]);
        renderProfile(profileData.profile);
        renderOffers(offersData.offers || []);
      } catch (err) {
        showAlert(err.message);
      }

      const checkBtn = document.getElementById('check-eligibility-btn');
      const select = document.getElementById('eligibility-job-select');
      if (checkBtn && select) {
        checkBtn.addEventListener('click', () => {
          checkJobEligibility(select.value);
        });
      }

      const jobsList = document.getElementById('jobs-list');
      if (jobsList && select) {
        jobsList.addEventListener('click', (event) => {
          const btn = event.target.closest('.check-job-btn');
          if (!btn) return;
          const jobId = btn.getAttribute('data-job-id');
          select.value = jobId;
          checkJobEligibility(jobId);
        });
      }

      const offersList = document.getElementById('offers-list');
      if (offersList) {
        offersList.addEventListener('click', async (event) => {
          const btn = event.target.closest('.download-offer-btn');
          if (!btn) return;
          clearAlert();
          const offerId = btn.getAttribute('data-offer-id');
          const filename = btn.getAttribute('data-filename');
          try {
            await downloadOffer(offerId, filename);
            showAlert(`Downloaded ${filename}`, 'success');
          } catch (err) {
            showAlert(err.message);
          }
        });
      }
    } else if (isStaff) {
      const staffSection = document.getElementById('staff-section');
      if (staffSection) staffSection.classList.remove('hidden');

      async function loadStudents(branch = '') {
        const query = branch ? `?branch=${encodeURIComponent(branch)}` : '';
        const data = await apiRequest(`/api/students${query}`);
        renderStudentsTable(data.students || []);
      }

      try {
        await Promise.all([loadJobs(), loadStudents()]);
      } catch (err) {
        showAlert(err.message);
      }

      const createJobForm = document.getElementById('create-job-form');
      if (createJobForm) {
        createJobForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          clearAlert();

          const payload = {
            title: createJobForm.title.value.trim(),
            company: createJobForm.company.value.trim(),
            min_cgpa: createJobForm.min_cgpa.value,
            allowed_branch: createJobForm.allowed_branch.value.trim(),
            max_backlogs: createJobForm.max_backlogs.value
          };

          try {
            const res = await apiRequest('/api/jobs', {
              method: 'POST',
              body: JSON.stringify(payload)
            });
            showAlert(res.message || 'Job posted successfully.', 'success');
            createJobForm.reset();
            createJobForm.max_backlogs.value = '0';
            await loadJobs();
          } catch (err) {
            showAlert(err.message);
          }
        });
      }

      const searchForm = document.getElementById('student-search-form');
      const searchInput = document.getElementById('branch-search-input');
      const clearBtn = document.getElementById('clear-search-btn');

      if (searchForm && searchInput) {
        searchForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          clearAlert();
          try {
            await loadStudents(searchInput.value.trim());
          } catch (err) {
            showAlert(err.message);
          }
        });
      }

      if (clearBtn && searchInput) {
        clearBtn.addEventListener('click', async () => {
          clearAlert();
          searchInput.value = '';
          try {
            await loadStudents('');
          } catch (err) {
            showAlert(err.message);
          }
        });
      }
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const page = document.body.getAttribute('data-page');
    if (page === 'login') {
      initLoginPage();
    } else if (page === 'register') {
      initRegisterPage();
    } else if (page === 'dashboard') {
      initDashboardPage();
    }
  });
})();
