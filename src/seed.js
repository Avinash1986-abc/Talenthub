const fs = require('fs');
const path = require('path');
const { initDb } = require('./db');
const { hashPassword } = require('./auth');

const DEFAULT_UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads');

function seedDatabase(db, uploadsDir = DEFAULT_UPLOADS_DIR) {
  fs.mkdirSync(uploadsDir, { recursive: true });
  for (const file of fs.readdirSync(uploadsDir)) {
    if (file.endsWith('.txt')) {
      fs.unlinkSync(path.join(uploadsDir, file));
    }
  }

  const seedTransaction = db.transaction(() => {
    db.exec(`
      DELETE FROM offers;
      DELETE FROM applications;
      DELETE FROM jobs;
      DELETE FROM companies;
      DELETE FROM students;
      DELETE FROM users;
    `);

    const insertUser = db.prepare(
      'INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?)'
    );
    const insertStudent = db.prepare(
      'INSERT INTO students (user_id, branch, cgpa, backlogs, phone) VALUES (?, ?, ?, ?, ?)'
    );
    const insertCompany = db.prepare(
      'INSERT INTO companies (user_id, company_name, website, phone) VALUES (?, ?, ?, ?)'
    );
    const insertJob = db.prepare(
      `INSERT INTO jobs (company_id, title, description, min_cgpa, allowed_branch, max_backlogs, last_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertApplication = db.prepare(
      'INSERT INTO applications (job_id, student_id, status) VALUES (?, ?, ?)'
    );
    const insertOffer = db.prepare(
      'INSERT INTO offers (application_id, filename) VALUES (?, ?)'
    );

    insertUser.run(
      'Priya Nair',
      'placement@talenthub.test',
      hashPassword('Placement@123'),
      'placement_cell',
      'active'
    );

    const companiesData = [
      {
        companyName: 'Acme Corp',
        contactPerson: 'Rohan Mehta',
        email: 'company@acme.test',
        password: 'Company@123',
        website: 'https://acme.test',
        phone: '9800000001',
        status: 'active'
      },
      {
        companyName: 'Vertex Systems',
        contactPerson: 'Sneha Kapoor',
        email: 'hiring@vertex.test',
        password: 'Company@123',
        website: 'https://vertex.test',
        phone: '9800000002',
        status: 'active'
      },
      {
        companyName: 'Orbit Tech',
        contactPerson: 'Arjun Deshmukh',
        email: 'pending@orbit.test',
        password: 'Company@123',
        website: 'https://orbit.test',
        phone: '9800000003',
        status: 'pending'
      }
    ];

    const companyIds = {};
    for (const comp of companiesData) {
      const userRes = insertUser.run(
        comp.contactPerson,
        comp.email,
        hashPassword(comp.password),
        'company',
        comp.status
      );
      const compRes = insertCompany.run(
        userRes.lastInsertRowid,
        comp.companyName,
        comp.website,
        comp.phone
      );
      companyIds[comp.email] = Number(compRes.lastInsertRowid);
    }

    const studentsData = [
      {
        name: 'Asha Verma',
        email: 'asha@student.test',
        password: 'Student@123',
        branch: 'CSE',
        cgpa: 8.7,
        backlogs: 0,
        phone: '9876543210'
      },
      {
        name: 'Vikram Rao',
        email: 'vikram@student.test',
        password: 'Student@123',
        branch: 'CSE',
        cgpa: 7.4,
        backlogs: 1,
        phone: '9876543211'
      },
      {
        name: 'Neha Kulkarni',
        email: 'neha@student.test',
        password: 'Student@123',
        branch: 'ECE',
        cgpa: 8.3,
        backlogs: 0,
        phone: '9876543212'
      },
      {
        name: 'Karthik Iyer',
        email: 'karthik@student.test',
        password: 'Student@123',
        branch: 'ECE',
        cgpa: 6.8,
        backlogs: 2,
        phone: '9876543213'
      }
    ];

    const studentIds = {};
    for (const s of studentsData) {
      const userRes = insertUser.run(s.name, s.email, hashPassword(s.password), 'student', 'active');
      const studentRes = insertStudent.run(
        userRes.lastInsertRowid,
        s.branch,
        s.cgpa,
        s.backlogs,
        s.phone
      );
      studentIds[s.email] = Number(studentRes.lastInsertRowid);
    }

    const job1 = insertJob.run(
      companyIds['company@acme.test'],
      'Software Engineer',
      'Build scalable backend services and web APIs for enterprise products.',
      7.5,
      'CSE',
      0,
      '2027-06-30',
      'active'
    );
    const job2 = insertJob.run(
      companyIds['company@acme.test'],
      'Cloud Support Engineer',
      'Monitor cloud infrastructure, troubleshoot deployments, and support product teams.',
      7.0,
      'CSE, ECE',
      1,
      '2027-07-15',
      'active'
    );
    const job3 = insertJob.run(
      companyIds['hiring@vertex.test'],
      'Embedded Systems Engineer',
      'Develop firmware and hardware interfaces for connected devices.',
      7.5,
      'ECE',
      1,
      '2027-06-30',
      'active'
    );
    const job4 = insertJob.run(
      companyIds['hiring@vertex.test'],
      'Associate Product Analyst',
      'Analyze product usage metrics and collaborate with engineering teams.',
      7.0,
      'CSE, ECE',
      1,
      '2027-07-31',
      'active'
    );

    const app1 = insertApplication.run(
      Number(job1.lastInsertRowid),
      studentIds['asha@student.test'],
      'Selected'
    );
    const app2 = insertApplication.run(
      Number(job2.lastInsertRowid),
      studentIds['vikram@student.test'],
      'Applied'
    );
    const app3 = insertApplication.run(
      Number(job3.lastInsertRowid),
      studentIds['neha@student.test'],
      'Shortlisted'
    );

    const offerFilename = 'offer_asha_acme.txt';
    const offerContent = [
      'TALENT HUB - OFFICIAL OFFER LETTER',
      '==================================',
      'Candidate: Asha Verma',
      'Branch: CSE',
      'Company: Acme Corp',
      'Role: Software Engineer',
      'Compensation: 12,00,000 INR per annum',
      '',
      'Dear Asha Verma,',
      'Congratulations on your selection for the Software Engineer role at Acme Corp.',
      'Please review and retain this offer letter from the Talent Hub portal.',
      '',
      'Regards,',
      'Acme Corp Hiring Team'
    ].join('\n');

    insertOffer.run(Number(app1.lastInsertRowid), offerFilename);
    fs.writeFileSync(path.join(uploadsDir, offerFilename), offerContent, 'utf8');

    return {
      companies: companyIds,
      jobs: [
        Number(job1.lastInsertRowid),
        Number(job2.lastInsertRowid),
        Number(job3.lastInsertRowid),
        Number(job4.lastInsertRowid)
      ],
      applications: [
        Number(app1.lastInsertRowid),
        Number(app2.lastInsertRowid),
        Number(app3.lastInsertRowid)
      ]
    };
  });

  return seedTransaction();
}

if (require.main === module) {
  const db = initDb();
  try {
    seedDatabase(db);
    console.log('Talent Hub database seeded successfully.');
  } finally {
    db.close();
  }
}

module.exports = { seedDatabase };
