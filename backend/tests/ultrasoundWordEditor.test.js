import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import argon2 from 'argon2';

import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import { parseHtmlToPdfBlocks, sanitizeReportHtml } from '../src/utils/sanitizeReportHtml.js';

let replset;
let opdToken;
let opdUser;
let patient;
let visit;

describe('Option B — Word-Style Ultrasound Report Backend Persistence, Sanitization & A4 PDF', () => {
  beforeAll(async () => {
    replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDatabase(replset.getUri());
    await getOrCreateGlobalSettings();

    const passwordHash = await argon2.hash('TestPass123!');
    opdUser = await User.create({
      username: 'doctor_us_word',
      usernameNormalized: 'doctor_us_word',
      displayName: 'Dr. Dawit Bekele',
      passwordHash,
      role: 'OPD_DOCTOR',
      isActive: true,
      mustChangePassword: false,
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'doctor_us_word', password: 'TestPass123!' });
    opdToken = loginRes.body.data.accessToken;

    patient = await Patient.create({
      patientCode: 'BMC-900101',
      fullName: 'Selamawit Girma',
      sex: 'FEMALE',
      ageYears: 31,
      phone: '0911998877',
      address: 'Addis Ababa, Bole',
      qrPayloadHash: 'hash-bmc-900101-test',
      isActive: true,
      registeredBy: opdUser._id,
    });

    visit = await PatientVisit.create({
      visitNumber: 'VIS-20261226-0001',
      visitDateBucket: '2026-12-26',
      patientId: patient._id,
      visitType: 'NEW',
      status: 'IN_CONSULTATION',
      tokenNumber: 1,
      assignedDoctorId: opdUser._id,
      registeredBy: opdUser._id,
    });
  }, 60000);

  afterAll(async () => {
    await disconnectDatabase();
    if (replset) await replset.stop();
  });

  it('sanitizes MS Word StartFragment HTML and unwraps nested divs cleanly into A4 PDF blocks', () => {
    const wordHtml = `
      <html><head><style>.MsoNormal{}</style></head>
      <body><!--StartFragment-->
        <div>
          <h2>ABDOMINAL ULTRASOUND</h2>
          <p onclick="bad()"><strong>LIVER:</strong> Normal size and parenchymal echotexture.</p>
          <ul><li>No gallstones</li><li>Normal CBD</li></ul>
        </div>
        <script>alert(1)</script>
      <!--EndFragment--></body></html>
    `;
    const clean = sanitizeReportHtml(wordHtml);
    expect(clean).toContain('ABDOMINAL ULTRASOUND');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onclick');

    const blocks = parseHtmlToPdfBlocks(clean);
    expect(blocks.some((b) => b.type === 'heading' && b.text.includes('ABDOMINAL ULTRASOUND'))).toBe(true);
    expect(blocks.some((b) => b.text.includes('Normal size and parenchymal echotexture'))).toBe(true);
    expect(blocks.some((b) => b.type === 'bullet' && b.text.includes('No gallstones'))).toBe(true);
  });

  it('saves Option B draft, updates edited Word HTML refreshing plain findings, finalizes, amends, and exports A4 PDF', async () => {
    // 1. Create Draft in Option B
    const createRes = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        patientId: patient._id.toString(),
        visitId: visit._id.toString(),
        reportMode: 'WORD_EDITOR',
        reportTitle: 'ABDOMINAL ULTRASOUND REPORT',
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'Right upper quadrant pain',
        technique: '3.5 MHz curvilinear probe',
        richReportHtml: '<h3>FINDINGS</h3><p>Initial pasted finding from Microsoft Word.</p><script>evil()</script>',
        impression: 'Initial draft impression',
        recommendations: 'Correlate clinically',
        reportStatus: 'DRAFT',
      });

    expect(createRes.status).toBe(201);
    const draft = createRes.body.data.report;
    expect(draft.reportMode).toBe('WORD_EDITOR');
    expect(draft.richReportHtml).toContain('Initial pasted finding from Microsoft Word.');
    expect(draft.richReportHtml).not.toContain('<script');
    expect(draft.findings).toContain('Initial pasted finding from Microsoft Word.');

    // 2. Reopen Draft & Update with new edited Word HTML -> verifies findings updates (NOT stale!)
    const updateRes = await request(app)
      .patch(`/api/v1/opd/ultrasound/${draft._id}`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        reportMode: 'WORD_EDITOR',
        richReportHtml: '<h3>FINDINGS</h3><p>Updated edited ultrasound report text after review.</p>',
        impression: 'Normal hepatobiliary ultrasound.',
        reportStatus: 'FINALIZED',
      });

    expect(updateRes.status).toBe(200);
    const finalized = updateRes.body.data.report;
    expect(finalized.reportStatus).toBe('FINALIZED');
    expect(finalized.richReportHtml).toContain('Updated edited ultrasound report text after review.');
    expect(finalized.findings).toContain('Updated edited ultrasound report text after review.');
    expect(finalized.findings).not.toContain('Initial pasted finding');

    // 3. Export A4 PDF of finalized Word-editor report
    const pdfRes = await request(app)
      .get(`/api/v1/opd/ultrasound/${draft._id}/pdf`)
      .set('Authorization', `Bearer ${opdToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 4).toString('utf8')).toBe('%PDF');
    expect(pdfRes.body.length).toBeGreaterThan(2000);
  });
});
