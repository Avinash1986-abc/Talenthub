const fs = require('fs');
const path = require('path');
const { initDb } = require('./db');
const { hashPassword } = require('./auth');

const DEFAULT_UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads');

function seedDatabase(db, uploadsDir = DEFAULT_UPLOADS_DIR) {
  fs.mkdirSync(uploadsDir, { recursive: true });

  const seedTransaction = db.transaction(() => {
    db.exec(`
      DELETE FROM offers;
      DELETE FROM jobs;
      DELETE FROM students;
      DELETE FROM users;
    `);

    const insertUser = db.prepare(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)'
    );
    const insertStudent = db.prepare(
      'INSERT INTO students (user_id, branch, cgpa, backlogs, phone) VALUES (?, ?, ?, ?, ?)'
    );
    const insertJob = db.prepare(
      'INSERT INTO jobs (title, company, min_cgpa, allowed_branch, max_backlogs, created_by) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const insertOffer = db.prepare(
      'INSERT INTO offers (student_id, job_id, filename) VALUES (?, ?, ?)'
    );

    const adminResult = insertUser.run(
      'Priya Nair',
      'admin@talenthub.test',
      hashPassword('Admin@123'),
      'admin'
    );

    const recruiterResult = insertUser.run(
      'Rohan Mehta',
      'recruiter@acme.test',
      hashPassword('Recruit@123'),
      'recruiter'
    );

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
      const userRes = insertUser.run(s.name, s.email, hashPassword(s.password), 'student');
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
      'Software Engineer',
      'Acme Corp',
      7.5,
      'CSE',
      0,
      recruiterResult.lastInsertRowid
    );
    const job2 = insertJob.run(
      'Embedded Systems Engineer',
      'Pulse Electronics',
      7.5,
      'ECE',
      1,
      adminResult.lastInsertRowid
    );
    const job3 = insertJob.run(
      'Associate Product Analyst',
      'Vertex Systems',
      7.0,
      'CSE, ECE',
      1,
      recruiterResult.lastInsertRowid
    );

    const offers = [
      {
        studentId: studentIds['asha@student.test'],
        jobId: Number(job1.lastInsertRowid),
        filename: 'offer_asha_acme.txt',
        content: [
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
          'Please confirm your acceptance through the Talent Hub portal.',
          '',
          'Regards,',
          'Acme Corp Hiring Team'
        ].join('\n')
      },
      {
        studentId: studentIds['neha@student.test'],
        jobId: Number(job2.lastInsertRowid),
        filename: 'offer_neha_pulse.txt',
        content: [
          'TALENT HUB - OFFICIAL OFFER LETTER',
          '==================================',
          'Candidate: Neha Kulkarni',
          'Branch: ECE',
          'Company: Pulse Electronics',
          'Role: Embedded Systems Engineer',
          'Compensation: 10,50,000 INR per annum',
          '',
          'Dear Neha Kulkarni,',
          'Congratulations on your selection for the Embedded Systems Engineer role at Pulse Electronics.',
          'Please confirm your acceptance through the Talent Hub portal.',
          '',
          'Regards,',
          'Pulse Electronics Hiring Team'
        ].join('\n')
      }
    ];

    for (const offer of offers) {
      insertOffer.run(offer.studentId, offer.jobId, offer.filename);
      fs.writeFileSync(path.join(uploadsDir, offer.filename), offer.content, 'utf8');
    }

    return {
      jobs: [Number(job1.lastInsertRowid), Number(job2.lastInsertRowid), Number(job3.lastInsertRowid)]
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
