import { mkdirSync, readFileSync } from 'node:fs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { join, extname } from 'node:path';
import multer from 'multer';
import { Prisma } from '@prisma/client';
import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole, requireTutorApplicationAccess, type AuthRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import { auditLog } from '../services/audit.js';
import { sendSms } from '../services/sms.js';
import { sendEmail } from '../emails/email.js';
import PDFDocument from 'pdfkit';
import { putPrivateObject, getPrivateObject } from '../services/storage.js';
import { getMissingTutorTerms, REQUIRED_TUTOR_TERM_TYPES } from '../services/tutor-application.js';

const router = Router();

function routeParam(request: { params: Record<string, string | string[]> }, name: string) {
  const value = request.params[name];
  if (typeof value !== 'string') throw new HttpError(400, `Invalid ${name}`);
  return value;
}

function pagination(request: AuthRequest) {
  const page = Math.max(1, Number(request.query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(request.query.pageSize ?? 20)));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

function requireEditableApplication(request: AuthRequest, status: string) {
  if (request.auth?.applicationOnly && !['DRAFT', 'ADDITIONAL_INFORMATION_REQUIRED', 'REJECTED'].includes(status)) {
    throw new HttpError(403, 'This tutor application is already under review and cannot be changed');
  }
}

function requireEditableTutorApplication(request: AuthRequest, response: Response, next: NextFunction) {
  if (!request.auth?.applicationOnly) return next();
  prisma.tutor.findUnique({
    where: { userId: request.auth.userId },
    select: { applicationStatus: true },
  }).then((tutor) => {
    if (!tutor) throw new HttpError(404, 'Tutor profile not found');
    requireEditableApplication(request, tutor.applicationStatus);
    next();
  }).catch(next);
}

function localDateParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, Number(part.value)]));
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

function localDateTimeToUtc(parts: ReturnType<typeof localDateParts>, timezone: string) {
  const wallTime = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  let timestamp = wallTime;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = localDateParts(new Date(timestamp), timezone);
    const representedTime = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    const offset = wallTime - representedTime;
    if (offset === 0) return new Date(timestamp);
    timestamp += offset;
  }
  throw new HttpError(400, 'A recurring lesson falls at a nonexistent local time due to a timezone transition');
}

function recurrenceOccurrences(start: Date, end: Date, rule: string, timezone: string) {
  const entries = new Map<string, string>();
  for (const part of rule.split(';')) {
    const [key, value] = part.split('=');
    if (!key || !value || entries.has(key)) throw new HttpError(400, 'Invalid recurrence rule');
    entries.set(key, value);
  }
  const frequency = entries.get('FREQ');
  const interval = Number(entries.get('INTERVAL') ?? 1);
  const count = Number(entries.get('COUNT'));
  if (!['DAILY', 'WEEKLY'].includes(frequency ?? '') || !Number.isInteger(interval) || interval < 1 || interval > 4
    || !Number.isInteger(count) || count < 1 || count > 52
    || [...entries.keys()].some((key) => !['FREQ', 'INTERVAL', 'COUNT'].includes(key))) {
    throw new HttpError(400, 'Use a recurrence rule with FREQ=DAILY or WEEKLY, optional INTERVAL=1-4, and COUNT=1-52');
  }
  if (end <= start) throw new HttpError(400, 'The first lesson must end after it starts');
  const localStart = localDateParts(start, timezone);
  const dayStep = interval * (frequency === 'WEEKLY' ? 7 : 1);
  const duration = end.getTime() - start.getTime();
  return Array.from({ length: count }, (_, index) => {
    const targetDay = new Date(Date.UTC(localStart.year, localStart.month - 1, localStart.day + index * dayStep, localStart.hour, localStart.minute, localStart.second));
    const scheduledStart = localDateTimeToUtc({
      year: targetDay.getUTCFullYear(),
      month: targetDay.getUTCMonth() + 1,
      day: targetDay.getUTCDate(),
      hour: targetDay.getUTCHours(),
      minute: targetDay.getUTCMinutes(),
      second: targetDay.getUTCSeconds(),
    }, timezone);
    return { scheduledStart, scheduledEnd: new Date(scheduledStart.getTime() + duration) };
  });
}

function verifyChapaSignature(request: { body: unknown; header(name: string): string | undefined }) {
  const secret = env.CHAPA_WEBHOOK_SECRET ?? env.CHAPA_SECRET_KEY;
  if (!secret) return false;
  const expected = createHmac('sha256', secret).update(JSON.stringify(request.body)).digest('hex');
  const signatures = [
    request.header('x-chapa-signature'),
    request.header('chapa-signature'),
  ].filter((value): value is string => Boolean(value));
  return signatures.some((signature) => {
    try {
      const supplied = Buffer.from(signature, 'hex');
      const calculated = Buffer.from(expected, 'hex');
      return supplied.length === calculated.length && timingSafeEqual(supplied, calculated);
    } catch {
      return false;
    }
  });
}

const documentUpload = multer({
  storage: multer.diskStorage({
    destination: (_request, _file, callback) => {
      const destination = join(process.cwd(), 'private', 'tutor-documents');
      mkdirSync(destination, { recursive: true });
      callback(null, destination);
    },
    filename: (_request, file, callback) => {
      callback(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${extname(file.originalname).toLowerCase()}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_request, file, callback) => callback(null, ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype)),
});

router.get('/subjects', async (_request, response, next) => {
  try {
    const subjects = await prisma.subject.findMany({ where: { active: true }, orderBy: { name: 'asc' } });
    response.json({ success: true, message: 'Subjects retrieved', data: subjects });
  } catch (error) { next(error); }
});

router.get('/grade-levels', async (_request, response, next) => {
  try {
    const levels = await prisma.gradeLevel.findMany({ orderBy: { name: 'asc' } });
    response.json({ success: true, message: 'Grade levels retrieved', data: levels });
  } catch (error) { next(error); }
});

router.get('/public/stats', async (_request, response, next) => {
  try {
    const [approvedTutors, families, students, lessons] = await Promise.all([
      prisma.tutor.count({ where: { applicationStatus: 'APPROVED', user: { status: 'ACTIVE' } } }),
      prisma.family.count(),
      prisma.student.count(),
      prisma.lesson.count({ where: { status: 'COMPLETED' } }),
    ]);
    response.json({
      success: true,
      message: 'Public statistics retrieved',
      data: { approvedTutors, families, students, completedLessons: lessons },
    });
  } catch (error) { next(error); }
});

router.get('/tutors', async (request: AuthRequest, response, next) => {
  try {
    const p = pagination(request);
    const search = typeof request.query.search === 'string' ? request.query.search : '';
    const city = typeof request.query.city === 'string' ? request.query.city : '';
    const where: any = {
      applicationStatus: 'APPROVED',
      user: { status: 'ACTIVE' },
      ...(city ? { city: { contains: city, mode: 'insensitive' } } : {}),
      ...(search ? { OR: [
        { biography: { contains: search, mode: 'insensitive' } },
        { user: { fullName: { contains: search, mode: 'insensitive' } } },
        { subjects: { some: { subject: { name: { contains: search, mode: 'insensitive' } } } } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.tutor.findMany({ where, skip: p.skip, take: p.pageSize, include: { user: { select: { fullName: true } }, subjects: { include: { subject: true } } } }),
      prisma.tutor.count({ where }),
    ]);
    response.json({ success: true, message: 'Tutors retrieved', data: { items, pagination: { page: p.page, pageSize: p.pageSize, total } } });
  } catch (error) { next(error); }
});

router.get('/tutors/:id', async (request, response, next) => {
  try {
    const tutor = await prisma.tutor.findFirst({
      where: { id: routeParam(request, 'id'), applicationStatus: 'APPROVED', user: { status: 'ACTIVE' } },
      include: {
        user: { select: { fullName: true, emailVerifiedAt: true } },
        qualifications: true,
        subjects: { include: { subject: true } },
        availability: true,
        reviews: {
          where: { approved: true },
          select: { id: true, overall: true, teachingQuality: true, punctuality: true, communication: true, improvement: true, feedback: true, createdAt: true },
        },
      },
    });
    if (!tutor) throw new HttpError(404, 'Approved tutor not found');
    response.json({ success: true, message: 'Tutor retrieved', data: tutor });
  } catch (error) { next(error); }
});

router.post('/payments/chapa/webhook', async (request, response, next) => {
  try {
    if (!env.CHAPA_SECRET_KEY) throw new HttpError(503, 'Chapa payment is not configured');
    if (!verifyChapaSignature(request)) throw new HttpError(401, 'Invalid or missing webhook signature');
    const txRef = typeof request.body?.tx_ref === 'string'
      ? request.body.tx_ref
      : typeof request.body?.trx_ref === 'string' ? request.body.trx_ref : '';
    if (!txRef) throw new HttpError(400, 'Missing transaction reference');
    const verifyResponse = await fetch(`${env.CHAPA_BASE_URL}/transaction/verify/${encodeURIComponent(txRef)}`, {
      headers: { Authorization: `Bearer ${env.CHAPA_SECRET_KEY}` },
    });
    const verified = await verifyResponse.json() as {
      status?: string;
      data?: { status?: string; amount?: string; currency?: string; tx_ref?: string; mode?: string };
    };
    if (!verifyResponse.ok || verified.status !== 'success' || verified.data?.status !== 'success') {
      return response.status(200).json({ success: true, message: 'Webhook acknowledged; transaction not successful', data: null });
    }
    const verifiedData = verified.data;
    if (!verifiedData || !verifiedData.tx_ref || !verifiedData.currency || !verifiedData.amount) {
      throw new HttpError(502, 'Payment verification response is missing amount, currency, or transaction reference');
    }
    const verifiedTxRef = verifiedData.tx_ref;
    const verifiedCurrency = verifiedData.currency;
    const verifiedAmount = verifiedData.amount;
    await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({ where: { chapaReference: txRef }, include: { engagement: true } });
      if (!payment) throw new HttpError(404, 'Payment not found');
      if (payment.status === 'PAID') return;
      if (verifiedTxRef !== payment.chapaReference) throw new HttpError(400, 'Transaction reference mismatch');
      if (verifiedCurrency !== payment.currency) throw new HttpError(400, 'Transaction currency mismatch');
      if (new Prisma.Decimal(verifiedAmount).cmp(payment.amount) !== 0) throw new HttpError(400, 'Transaction amount mismatch');
      const markedPaid = await tx.payment.updateMany({ where: { id: payment.id, status: { not: 'PAID' } }, data: { status: 'PAID', paidAt: new Date() } });
      if (!markedPaid.count) return;
      const setting = await tx.systemSetting.findUnique({ where: { key: 'platform.commissionRate' } });
      const rate = new Prisma.Decimal(setting?.value ?? '15');
      const commissionAmount = payment.amount.mul(rate).div(100);
      await tx.platformCommission.create({ data: { paymentId: payment.id, amount: commissionAmount, rate } });
      await tx.invoice.upsert({
        where: { paymentId: payment.id },
        update: {},
        create: { paymentId: payment.id, number: `INV-${payment.id.slice(-10).toUpperCase()}` },
      });
      if (payment.engagement) {
        await tx.tutorEarning.create({
          data: {
            paymentId: payment.id,
            tutorId: payment.engagement.tutorId,
            engagementId: payment.engagement.id,
            amount: payment.amount.sub(commissionAmount),
            currency: payment.currency,
          },
        });
      }
    });
    response.status(200).json({ success: true, message: 'Webhook processed', data: null });
  } catch (error) { next(error); }
});

router.get('/payments/chapa/callback', async (request, response, next) => {
  try {
    const txRef = typeof request.query.tx_ref === 'string' ? request.query.tx_ref : '';
    if (!txRef) throw new HttpError(400, 'Missing transaction reference');
    if (!env.CHAPA_SECRET_KEY) throw new HttpError(503, 'Chapa payment is not configured');
    const payment = await prisma.payment.findUnique({ where: { chapaReference: txRef }, include: { engagement: true } });
    if (!payment) throw new HttpError(404, 'Payment not found');
    if (payment.status === 'PAID') return response.json({ success: true, message: 'Payment already verified', data: { status: 'PAID' } });
    const verifyResponse = await fetch(`${env.CHAPA_BASE_URL}/transaction/verify/${encodeURIComponent(txRef)}`, {
      headers: { Authorization: `Bearer ${env.CHAPA_SECRET_KEY}` },
    });
    const result = await verifyResponse.json() as { status?: string; data?: { status?: string; amount?: string; currency?: string; tx_ref?: string } };
    if (!verifyResponse.ok || result.status !== 'success' || result.data?.status !== 'success') {
      await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
      throw new HttpError(400, 'Payment could not be verified');
    }
    if (!result.data.tx_ref || !result.data.currency || !result.data.amount) {
      throw new HttpError(502, 'Payment verification response is missing amount, currency, or transaction reference');
    }
    if (result.data?.tx_ref !== payment.chapaReference) throw new HttpError(400, 'Transaction reference mismatch');
    if (result.data?.currency !== payment.currency) throw new HttpError(400, 'Transaction currency mismatch');
    if (new Prisma.Decimal(result.data.amount).cmp(payment.amount) !== 0) throw new HttpError(400, 'Transaction amount mismatch');
    await prisma.$transaction(async (tx) => {
      const current = await tx.payment.findUnique({ where: { id: payment.id }, include: { engagement: true } });
      if (!current || current.status === 'PAID') return;
      const markedPaid = await tx.payment.updateMany({ where: { id: current.id, status: { not: 'PAID' } }, data: { status: 'PAID', paidAt: new Date() } });
      if (!markedPaid.count) return;
      const setting = await tx.systemSetting.findUnique({ where: { key: 'platform.commissionRate' } });
      const rate = new Prisma.Decimal(setting?.value ?? '15');
      const commissionAmount = current.amount.mul(rate).div(100);
      await tx.platformCommission.create({ data: { paymentId: current.id, amount: commissionAmount, rate } });
      await tx.invoice.upsert({
        where: { paymentId: current.id },
        update: {},
        create: { paymentId: current.id, number: `INV-${current.id.slice(-10).toUpperCase()}` },
      });
      if (current.engagement) {
        await tx.tutorEarning.upsert({
          where: { paymentId: current.id },
          update: {},
          create: {
            paymentId: current.id,
            tutorId: current.engagement.tutorId,
            engagementId: current.engagement.id,
            amount: current.amount.sub(commissionAmount),
            currency: current.currency,
          },
        });
      }
    });
    response.json({ success: true, message: 'Payment verified', data: { status: 'PAID' } });
  } catch (error) { next(error); }
});

router.use(requireAuth);

router.use(async (request: AuthRequest, _response, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: request.auth!.userId },
      select: { status: true, emailVerifiedAt: true, role: true, tutor: { select: { applicationStatus: true } } },
    });
    if (!user || user.status !== 'ACTIVE') throw new HttpError(403, 'Account is not active');
    if (user.role !== 'SYSTEM_ADMIN' && !user.emailVerifiedAt) {
      throw new HttpError(403, 'Verify your email address before accessing your account');
    }

    if (user.role === 'TUTOR' && user.tutor?.applicationStatus !== 'APPROVED') {
      const path = request.path;
      const isTutorOnboarding =
        ((request.method === 'GET' || request.method === 'PUT') && path === '/tutor/profile')
        || (request.method === 'POST' && (path === '/tutor/documents' || path === '/tutor/application/submit'))
        || /^\/tutor\/qualifications(?:\/[^/]+)?$/.test(path)
        || (request.method === 'GET' && path === '/terms/current')
        || (request.method === 'POST' && path === '/terms/accept')
        || (request.method === 'GET' && /^\/tutor\/documents\/[^/]+\/download$/.test(path));
      if (!isTutorOnboarding) throw new HttpError(403, 'Tutor access is pending administrator approval');
    }

    next();
  } catch (error) {
    next(error);
  }
});

router.get('/family/dashboard', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const now = new Date();
    const [students, requests, upcomingLessons, pendingPayments, progressReports, unreadNotifications] = await Promise.all([
      prisma.student.count({ where: { familyId: family.id } }),
      prisma.tutoringRequest.count({ where: { familyId: family.id } }),
      prisma.lesson.count({
        where: {
          engagement: { request: { familyId: family.id } },
          scheduledStart: { gte: now },
          status: { notIn: ['CANCELLED', 'COMPLETED'] },
        },
      }),
      prisma.payment.count({ where: { familyId: family.id, status: 'PENDING' } }),
      prisma.progressReport.count({ where: { student: { familyId: family.id } } }),
      prisma.notification.count({ where: { userId: request.auth!.userId, readAt: null } }),
    ]);
    response.json({
      success: true,
      message: 'Family dashboard retrieved',
      data: { students, requests, upcomingLessons, pendingPayments, progressReports, unreadNotifications },
    });
  } catch (error) { next(error); }
});

router.get('/tutor/dashboard', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const now = new Date();
    const [pendingAssignments, activeStudents, upcomingLessons, earnings, unreadNotifications] = await Promise.all([
      prisma.tutorAssignment.count({ where: { tutorId: tutor.id, status: 'PROPOSED' } }),
      prisma.tutoringEngagement.count({ where: { tutorId: tutor.id, status: 'ACTIVE' } }),
      prisma.lesson.count({
        where: {
          engagement: { tutorId: tutor.id },
          scheduledStart: { gte: now },
          status: { notIn: ['CANCELLED', 'COMPLETED'] },
        },
      }),
      prisma.tutorEarning.aggregate({ where: { tutorId: tutor.id }, _sum: { amount: true } }),
      prisma.notification.count({ where: { userId: request.auth!.userId, readAt: null } }),
    ]);
    response.json({
      success: true,
      message: 'Tutor dashboard retrieved',
      data: { pendingAssignments, activeStudents, upcomingLessons, totalEarnings: earnings._sum.amount?.toString() ?? '0', unreadNotifications },
    });
  } catch (error) { next(error); }
});

router.get('/family/profile', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUnique({ where: { userId: request.auth!.userId }, include: {
      user: { select: { id: true, email: true, fullName: true, phone: true, role: true, status: true, emailVerifiedAt: true } },
      students: { include: { subjects: { include: { subject: true } }, gradeLevel: true } },
    } });
    response.json({ success: true, message: 'Family profile retrieved', data: family });
  } catch (error) { next(error); }
});

router.get('/family/tutors', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const engagements = await prisma.tutoringEngagement.findMany({
      where: { request: { familyId: family.id } },
      include: {
        tutor: {
          include: {
            user: { select: { fullName: true, email: true } },
            subjects: { include: { subject: true } },
            reviews: {
              where: { approved: true },
              select: { id: true, overall: true, teachingQuality: true, punctuality: true, communication: true, improvement: true, feedback: true, createdAt: true },
            },
          },
        },
        student: true,
      },
    });
    const tutors = engagements.map((engagement) => ({
      engagementId: engagement.id,
      status: engagement.status,
      student: engagement.student,
      tutor: engagement.tutor,
    }));
    response.json({ success: true, message: 'Assigned tutors retrieved', data: tutors });
  } catch (error) { next(error); }
});

router.get('/family/reviews', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const reviews = await prisma.review.findMany({ where: { familyId: family.id }, include: {
      tutor: { include: { user: { select: { fullName: true } } } }, engagement: true,
    }, orderBy: { createdAt: 'desc' } });
    response.json({ success: true, message: 'Family reviews retrieved', data: reviews });
  } catch (error) { next(error); }
});

router.put('/family/profile', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ fullName: z.string().min(2).optional(), phone: z.string().optional(), address: z.string().optional(), city: z.string().optional(), subCity: z.string().optional() }).parse(request.body);
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    await prisma.$transaction([
      ...(input.fullName || input.phone ? [prisma.user.update({ where: { id: request.auth!.userId }, data: { fullName: input.fullName, phone: input.phone } })] : []),
      prisma.family.update({ where: { id: family.id }, data: { address: input.address, city: input.city, subCity: input.subCity } }),
    ]);
    response.json({ success: true, message: 'Family profile updated', data: null });
  } catch (error) { next(error); }
});

router.get('/family/students', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const students = await prisma.student.findMany({ where: { familyId: family.id }, include: { gradeLevel: true, subjects: { include: { subject: true } } } });
    response.json({ success: true, message: 'Students retrieved', data: students });
  } catch (error) { next(error); }
});

router.post('/family/students', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      fullName: z.string().min(2), dateOfBirth: z.string().datetime().optional(), gradeLevelId: z.string().optional(),
      schoolName: z.string().optional(), gender: z.string().optional(), learningGoals: z.string().optional(),
      academicChallenges: z.string().optional(), subjectIds: z.array(z.string()).default([]),
    }).parse(request.body);
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const student = await prisma.student.create({
      data: {
        familyId: family.id, fullName: input.fullName, dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : undefined,
        gradeLevelId: input.gradeLevelId, schoolName: input.schoolName, gender: input.gender,
        learningGoals: input.learningGoals, academicChallenges: input.academicChallenges,
        subjects: { create: input.subjectIds.map((subjectId) => ({ subjectId })) },
      },
    });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_STUDENT', entity: 'Student', entityId: student.id, metadata: { familyId: family.id }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Student created', data: student });
  } catch (error) { next(error); }
});

router.get('/family/students/:id', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const student = await prisma.student.findFirst({ where: { id: routeParam(request, 'id'), familyId: family.id }, include: { gradeLevel: true, subjects: { include: { subject: true } }, progressReports: true } });
    if (!student) throw new HttpError(404, 'Student not found');
    response.json({ success: true, message: 'Student retrieved', data: student });
  } catch (error) { next(error); }
});

router.put('/family/students/:id', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ fullName: z.string().min(2).optional(), gradeLevelId: z.string().nullable().optional(), schoolName: z.string().optional(), learningGoals: z.string().optional(), academicChallenges: z.string().optional() }).parse(request.body);
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const current = await prisma.student.findFirst({ where: { id: routeParam(request, 'id'), familyId: family.id } });
    if (!current) throw new HttpError(404, 'Student not found');
    const student = await prisma.student.update({ where: { id: current.id }, data: input });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_STUDENT', entity: 'Student', entityId: student.id, ipAddress: request.ip });
    response.json({ success: true, message: 'Student updated', data: student });
  } catch (error) { next(error); }
});

router.delete('/family/students/:id', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const current = await prisma.student.findFirst({ where: { id: routeParam(request, 'id'), familyId: family.id } });
    if (!current) throw new HttpError(404, 'Student not found');
    await prisma.student.delete({ where: { id: current.id } });
    await auditLog({ userId: request.auth!.userId, action: 'DELETE_STUDENT', entity: 'Student', entityId: current.id, ipAddress: request.ip });
    response.json({ success: true, message: 'Student deleted', data: null });
  } catch (error) { next(error); }
});

router.get('/tutor/profile', requireTutorApplicationAccess('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUnique({ where: { userId: request.auth!.userId }, include: {
      user: { select: { id: true, email: true, fullName: true, phone: true, role: true, status: true, emailVerifiedAt: true } },
      qualifications: true, documents: true, subjects: { include: { subject: true } }, availability: true,
    } });
    response.json({ success: true, message: 'Tutor profile retrieved', data: tutor });
  } catch (error) { next(error); }
});

router.get('/tutor/students', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const engagements = await prisma.tutoringEngagement.findMany({
      where: { tutorId: tutor.id, status: 'ACTIVE' },
      include: { student: { include: { gradeLevel: true, subjects: { include: { subject: true } } } }, request: { include: { subject: true } } },
    });
    const students = engagements.map((engagement) => ({
      engagementId: engagement.id,
      ...engagement.student,
      subject: engagement.request.subject,
    }));
    response.json({ success: true, message: 'Assigned students retrieved', data: students });
  } catch (error) { next(error); }
});

router.get('/tutor/lessons', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const lessons = await prisma.lesson.findMany({
      where: { engagement: { tutorId: tutor.id } },
      include: {
        engagement: { include: { student: true, request: { include: { subject: true } } } },
        attendance: true,
        note: true,
      },
      orderBy: { scheduledStart: 'asc' },
    });
    response.json({ success: true, message: 'Tutor lessons retrieved', data: lessons });
  } catch (error) { next(error); }
});

router.get('/family/lessons', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const lessons = await prisma.lesson.findMany({
      where: { engagement: { request: { familyId: family.id } } },
      include: {
        engagement: {
          include: {
            student: true,
            tutor: { include: { user: { select: { id: true, fullName: true } } } },
            request: { include: { subject: true } },
          },
        },
        attendance: true,
      },
      orderBy: { scheduledStart: 'asc' },
    });
    response.json({ success: true, message: 'Family lessons retrieved', data: lessons });
  } catch (error) { next(error); }
});

router.put('/tutor/profile', requireTutorApplicationAccess('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      fullName: z.string().optional(), phone: z.string().optional(), dateOfBirth: z.string().datetime().optional(),
      address: z.string().optional(), city: z.string().optional(), subCity: z.string().optional(), biography: z.string().optional(),
      teachingMethodology: z.string().optional(), experienceYears: z.number().int().min(0).optional(),
      hourlyRate: z.number().positive().optional(), preferredLocation: z.string().optional(), subjectIds: z.array(z.string()).optional(),
      teachingLanguages: z.array(z.string().trim().min(1)).optional(), gradeLevels: z.array(z.string().trim().min(1)).optional(),
    }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    requireEditableApplication(request, tutor.applicationStatus);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: request.auth!.userId }, data: { fullName: input.fullName, phone: input.phone } });
      await tx.tutor.update({
        where: { id: tutor.id },
        data: {
          dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : undefined, address: input.address, city: input.city, subCity: input.subCity,
          biography: input.biography, teachingMethodology: input.teachingMethodology, experienceYears: input.experienceYears,
          hourlyRate: input.hourlyRate, preferredLocation: input.preferredLocation,
          teachingLanguages: input.teachingLanguages, gradeLevels: input.gradeLevels,
        },
      });
      if (input.subjectIds) {
        await tx.tutorSubject.deleteMany({ where: { tutorId: tutor.id } });
        await tx.tutorSubject.createMany({ data: input.subjectIds.map((subjectId) => ({ tutorId: tutor.id, subjectId })) });
      }
    });
    response.json({ success: true, message: 'Tutor profile updated', data: null });
  } catch (error) { next(error); }
});

router.post('/tutor/qualifications', requireTutorApplicationAccess('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      institution: z.string().trim().min(2),
      degree: z.string().trim().min(2),
      fieldOfStudy: z.string().trim().optional(),
      graduationYear: z.number().int().min(1900).max(new Date().getFullYear() + 10).optional(),
      additionalInfo: z.string().trim().optional(),
    }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    requireEditableApplication(request, tutor.applicationStatus);
    const qualification = await prisma.tutorQualification.create({ data: { tutorId: tutor.id, ...input } });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_TUTOR_QUALIFICATION', entity: 'TutorQualification', entityId: qualification.id, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Qualification saved', data: qualification });
  } catch (error) { next(error); }
});

router.put('/tutor/qualifications/:id', requireTutorApplicationAccess('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      institution: z.string().trim().min(2).optional(),
      degree: z.string().trim().min(2).optional(),
      fieldOfStudy: z.string().trim().optional(),
      graduationYear: z.number().int().min(1900).max(new Date().getFullYear() + 10).nullable().optional(),
      additionalInfo: z.string().trim().optional(),
    }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    requireEditableApplication(request, tutor.applicationStatus);
    const current = await prisma.tutorQualification.findFirst({ where: { id: routeParam(request, 'id'), tutorId: tutor.id } });
    if (!current) throw new HttpError(404, 'Qualification not found');
    const qualification = await prisma.tutorQualification.update({ where: { id: current.id }, data: input });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_TUTOR_QUALIFICATION', entity: 'TutorQualification', entityId: qualification.id, ipAddress: request.ip });
    response.json({ success: true, message: 'Qualification updated', data: qualification });
  } catch (error) { next(error); }
});

router.delete('/tutor/qualifications/:id', requireTutorApplicationAccess('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    requireEditableApplication(request, tutor.applicationStatus);
    const current = await prisma.tutorQualification.findFirst({ where: { id: routeParam(request, 'id'), tutorId: tutor.id } });
    if (!current) throw new HttpError(404, 'Qualification not found');
    await prisma.tutorQualification.delete({ where: { id: current.id } });
    await auditLog({ userId: request.auth!.userId, action: 'DELETE_TUTOR_QUALIFICATION', entity: 'TutorQualification', entityId: current.id, ipAddress: request.ip });
    response.json({ success: true, message: 'Qualification deleted', data: null });
  } catch (error) { next(error); }
});

router.post('/tutor/application/submit', requireTutorApplicationAccess('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    if (!['DRAFT', 'ADDITIONAL_INFORMATION_REQUIRED', 'REJECTED'].includes(tutor.applicationStatus)) {
      throw new HttpError(409, 'This tutor application has already been submitted for review');
    }
    const [qualificationCount, documentCount, subjectCount] = await Promise.all([
      prisma.tutorQualification.count({ where: { tutorId: tutor.id } }),
      prisma.tutorDocument.count({ where: { tutorId: tutor.id } }),
      prisma.tutorSubject.count({ where: { tutorId: tutor.id } }),
    ]);
    if (!tutor.city || !tutor.address || !tutor.biography || !tutor.teachingMethodology
      || tutor.experienceYears === null || tutor.hourlyRate === null || subjectCount === 0
      || qualificationCount === 0 || documentCount === 0) {
      throw new HttpError(400, 'Complete your profile, choose at least one subject, add a qualification, and upload a verification document before submitting');
    }
    const requiredTerms = await prisma.termsDocument.findMany({
      where: { type: { in: [...REQUIRED_TUTOR_TERM_TYPES] }, publishedAt: { not: null } },
      orderBy: [{ type: 'asc' }, { publishedAt: 'desc' }],
      distinct: ['type'],
      include: { acceptances: { where: { userId: request.auth!.userId }, select: { id: true } } },
    });
    const missingTerms = getMissingTutorTerms(requiredTerms.map((document) => ({
      type: document.type,
      accepted: document.acceptances.length > 0,
    })));
    if (missingTerms.length > 0) {
      throw new HttpError(400, `Accept the current published tutor policies before submitting: ${missingTerms.join(', ')}`);
    }
    await prisma.$transaction([
      prisma.tutor.update({ where: { id: tutor.id }, data: { applicationStatus: 'SUBMITTED' } }),
      prisma.tutorApplication.create({ data: { tutorId: tutor.id, status: 'SUBMITTED', submittedAt: new Date() } }),
    ]);
    response.json({ success: true, message: 'Tutor application submitted', data: null });
  } catch (error) { next(error); }
});

router.post('/tutor/documents', requireTutorApplicationAccess('TUTOR'), requireEditableTutorApplication, documentUpload.single('document'), async (request: AuthRequest, response, next) => {
  try {
    const type = z.enum(['CERTIFICATE', 'TRANSCRIPT', 'IDENTITY', 'CV', 'OTHER']).parse(request.body.type);
    if (!request.file) throw new HttpError(400, 'A PDF or image document is required');
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    requireEditableApplication(request, tutor.applicationStatus);
    const document = await prisma.tutorDocument.create({
      data: { tutorId: tutor.id, type, fileName: request.file.originalname, storageKey: request.file.filename, mimeType: request.file.mimetype, fileSize: request.file.size },
    });
    await putPrivateObject(request.file.filename, readFileSync(request.file.path), request.file.mimetype);
    response.status(201).json({ success: true, message: 'Document uploaded', data: document });
  } catch (error) { next(error); }
});

router.get('/tutor/documents/:id/download', requireTutorApplicationAccess('TUTOR', 'SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const document = await prisma.tutorDocument.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!document) throw new HttpError(404, 'Document not found');
    if (request.auth!.role === 'TUTOR') {
      const tutor = await prisma.tutor.findUnique({ where: { userId: request.auth!.userId } });
      if (tutor?.id !== document.tutorId) throw new HttpError(403, 'Access denied');
    }
    const stored = await getPrivateObject(document.storageKey);
    const file = stored ?? readFileSync(join(process.cwd(), 'private', 'tutor-documents', document.storageKey));
    response.setHeader('Content-Type', document.mimeType);
    response.setHeader('Content-Disposition', `inline; filename="${document.fileName}"`);
    response.send(file);
  } catch (error) { next(error); }
});

router.get('/admin/subjects', requireRole('SYSTEM_ADMIN'), async (_request, response, next) => {
  try {
    const subjects = await prisma.subject.findMany({ orderBy: { name: 'asc' } });
    response.json({ success: true, message: 'All subjects retrieved', data: subjects });
  } catch (error) { next(error); }
});

router.post('/admin/subjects', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ name: z.string().min(2), category: z.string().optional(), description: z.string().optional(), active: z.boolean().optional() }).parse(request.body);
    const subject = await prisma.subject.create({ data: input });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_SUBJECT', entity: 'Subject', entityId: subject.id, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Subject created', data: subject });
  } catch (error) { next(error); }
});

router.put('/admin/subjects/:id', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ name: z.string().min(2).optional(), category: z.string().optional(), description: z.string().optional(), active: z.boolean().optional() }).parse(request.body);
    const subject = await prisma.subject.update({ where: { id: routeParam(request, 'id') }, data: input });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_SUBJECT', entity: 'Subject', entityId: subject.id, ipAddress: request.ip });
    response.json({ success: true, message: 'Subject updated', data: subject });
  } catch (error) { next(error); }
});

router.delete('/admin/subjects/:id', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const subjectId = routeParam(request, 'id');
    const [requests, tutors, students] = await Promise.all([
      prisma.tutoringRequest.count({ where: { subjectId } }),
      prisma.tutorSubject.count({ where: { subjectId } }),
      prisma.studentSubject.count({ where: { subjectId } }),
    ]);
    if (requests + tutors + students > 0) {
      await prisma.subject.update({ where: { id: subjectId }, data: { active: false } });
      await auditLog({ userId: request.auth!.userId, action: 'DEACTIVATE_SUBJECT', entity: 'Subject', entityId: subjectId, ipAddress: request.ip });
      return response.json({ success: true, message: 'Subject deactivated because it is in use', data: null });
    }
    await prisma.subject.delete({ where: { id: subjectId } });
    await auditLog({ userId: request.auth!.userId, action: 'DELETE_SUBJECT', entity: 'Subject', entityId: subjectId, ipAddress: request.ip });
    response.json({ success: true, message: 'Subject deleted', data: null });
  } catch (error) { next(error); }
});

router.post('/admin/grade-levels', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ name: z.string().min(2) }).parse(request.body);
    const gradeLevel = await prisma.gradeLevel.create({ data: input });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_GRADE_LEVEL', entity: 'GradeLevel', entityId: gradeLevel.id, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Grade level created', data: gradeLevel });
  } catch (error) { next(error); }
});

router.put('/admin/grade-levels/:id', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ name: z.string().min(2) }).parse(request.body);
    const gradeLevel = await prisma.gradeLevel.update({ where: { id: routeParam(request, 'id') }, data: input });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_GRADE_LEVEL', entity: 'GradeLevel', entityId: gradeLevel.id, ipAddress: request.ip });
    response.json({ success: true, message: 'Grade level updated', data: gradeLevel });
  } catch (error) { next(error); }
});

router.put('/admin/tutor-applications/:id/status', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ status: z.enum(['UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'APPROVED', 'REJECTED', 'SUSPENDED']), reason: z.string().optional() }).parse(request.body);
    const application = await prisma.tutorApplication.findUnique({
      where: { id: routeParam(request, 'id') },
      include: { tutor: { include: { user: { select: { id: true, email: true, fullName: true } } } } },
    });
    if (!application) throw new HttpError(404, 'Application not found');
    await prisma.$transaction([
      prisma.tutorApplication.update({ where: { id: application.id }, data: { status: input.status, reviewReason: input.reason, reviewedAt: new Date() } }),
      prisma.tutor.update({ where: { id: application.tutorId }, data: { applicationStatus: input.status } }),
      prisma.tutorApplicationHistory.create({ data: { applicationId: application.id, status: input.status, reason: input.reason, changedById: request.auth!.userId } }),
      prisma.notification.create({
        data: {
          userId: application.tutor.user.id,
          type: 'IN_APP',
          title: 'Tutor application status updated',
          body: `Your application status is now ${input.status.replaceAll('_', ' ')}.${input.reason ? ` Review note: ${input.reason}` : ''}`,
        },
      }),
    ]);
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_APPLICATION_STATUS', entity: 'TutorApplication', entityId: application.id, metadata: { status: input.status }, ipAddress: request.ip });
    let emailSent = true;
    try {
      await sendEmail(
        application.tutor.user.email,
        'Melihik Tutor application update',
        `Hello ${application.tutor.user.fullName},\n\nYour tutor application status is now ${input.status.replaceAll('_', ' ')}.${input.reason ? `\n\nReview note: ${input.reason}` : ''}\n\n${input.status === 'APPROVED' ? `Sign in to access your tutor dashboard: ${env.FRONTEND_ORIGIN}/login` : 'Sign in to review your application status.'}`,
      );
    } catch (error) {
      emailSent = false;
      console.error('Tutor application status email was not delivered', error);
    }
    response.json({
      success: true,
      message: emailSent ? 'Tutor application status updated and email sent' : 'Tutor application status updated; email could not be delivered. Check SMTP configuration.',
      data: { emailSent },
    });
  } catch (error) { next(error); }
});

router.get('/admin/tutor-applications', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const p = pagination(request);
    const status = z.enum(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'APPROVED', 'REJECTED', 'SUSPENDED']).optional().safeParse(request.query.status);
    if (!status.success) throw new HttpError(400, 'Invalid application status filter');
    const where: Prisma.TutorApplicationWhereInput = status.data ? { status: status.data } : {};
    const [items, total] = await Promise.all([
      prisma.tutorApplication.findMany({ where, skip: p.skip, take: p.pageSize, include: { tutor: {
        include: {
          user: { select: { id: true, email: true, fullName: true, phone: true, status: true } },
          qualifications: true,
          documents: true,
          subjects: { include: { subject: true } },
        },
      } }, orderBy: { createdAt: 'desc' } }),
      prisma.tutorApplication.count({ where }),
    ]);
    response.json({ success: true, message: 'Applications retrieved', data: { items, pagination: { page: p.page, pageSize: p.pageSize, total } } });
  } catch (error) { next(error); }
});

router.get('/admin/families', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const p = pagination(request);
    const search = typeof request.query.search === 'string' ? request.query.search : '';
    const where: Prisma.FamilyWhereInput = search
      ? {
        OR: [
          { user: { fullName: { contains: search, mode: 'insensitive' } } },
          { user: { email: { contains: search, mode: 'insensitive' } } },
          { city: { contains: search, mode: 'insensitive' } },
        ],
      }
      : {};
    const [items, total] = await Promise.all([
      prisma.family.findMany({
        where,
        skip: p.skip,
        take: p.pageSize,
        include: { user: { select: { id: true, fullName: true, email: true, phone: true, status: true } }, students: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.family.count({ where }),
    ]);
    response.json({ success: true, message: 'Families retrieved', data: { items, pagination: { page: p.page, pageSize: p.pageSize, total } } });
  } catch (error) { next(error); }
});

router.get('/admin/dashboard', requireRole('SYSTEM_ADMIN'), async (_request, response, next) => {
  try {
    const [
      families, students, tutors, approvedTutors, pendingApplications, suspendedTutors,
      requests, pendingRequests, unassignedRequests, activeEngagements, completedEngagements,
      lessons, pendingPayments, successfulPayments, collected,
    ] = await Promise.all([
      prisma.family.count(),
      prisma.student.count(),
      prisma.tutor.count(),
      prisma.tutor.count({ where: { applicationStatus: 'APPROVED', user: { status: 'ACTIVE' } } }),
      prisma.tutorApplication.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED'] } } }),
      prisma.tutor.count({ where: { applicationStatus: 'SUSPENDED' } }),
      prisma.tutoringRequest.count(),
      prisma.tutoringRequest.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_TUTOR_ASSIGNMENT'] } } }),
      prisma.tutoringRequest.count({ where: { assignments: { none: {} } } }),
      prisma.tutoringEngagement.count({ where: { status: 'ACTIVE' } }),
      prisma.tutoringEngagement.count({ where: { status: 'COMPLETED' } }),
      prisma.lesson.count(),
      prisma.payment.count({ where: { status: 'PENDING' } }),
      prisma.payment.count({ where: { status: 'PAID' } }),
      prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'PAID' } }),
    ]);
    response.json({
      success: true,
      message: 'Dashboard retrieved',
      data: {
        families, students, tutors, approvedTutors, pendingApplications, suspendedTutors,
        tutoringRequests: requests, pendingRequests, unassignedRequests, activeEngagements,
        completedEngagements, lessons, pendingPayments, successfulPayments,
        collectedAmount: collected._sum.amount?.toString() ?? '0',
      },
    });
  } catch (error) { next(error); }
});

router.post('/requests', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      studentId: z.string(), subjectId: z.string(), gradeLevelId: z.string().optional(),
      preferredTutorId: z.string().optional(),
      type: z.enum(['REGULAR', 'INTENSIVE', 'EXAM_PREPARATION', 'HOMEWORK_SUPPORT']),
      goals: z.string().optional(), preferredLocation: z.string().optional(), preferredStart: z.string().datetime().optional(),
      preferredDays: z.array(z.string()).default([]),
      preferredTime: z.string().optional(),
      sessionsPerWeek: z.number().int().positive().max(7).optional(),
      lessonDuration: z.number().int().positive().max(480).optional(),
      additionalRequirements: z.string().optional(),
    }).parse(request.body);
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const student = await prisma.student.findFirst({ where: { id: input.studentId, familyId: family.id } });
    if (!student) throw new HttpError(404, 'Student not found');
    if (input.preferredTutorId) {
      const preferredTutor = await prisma.tutor.findFirst({
        where: { id: input.preferredTutorId, applicationStatus: 'APPROVED', user: { status: 'ACTIVE' } },
      });
      if (!preferredTutor) throw new HttpError(400, 'Preferred tutor is not approved');
    }
    const created = await prisma.tutoringRequest.create({
      data: {
        familyId: family.id, studentId: input.studentId, subjectId: input.subjectId, gradeLevelId: input.gradeLevelId,
        preferredTutorId: input.preferredTutorId, type: input.type, status: 'SUBMITTED', goals: input.goals,
        preferredLocation: input.preferredLocation, preferredStart: input.preferredStart ? new Date(input.preferredStart) : null,
        preferredDays: input.preferredDays, preferredTime: input.preferredTime,
        sessionsPerWeek: input.sessionsPerWeek, lessonDuration: input.lessonDuration,
        additionalRequirements: input.additionalRequirements, createdById: request.auth!.userId,
      },
    });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_TUTORING_REQUEST', entity: 'TutoringRequest', entityId: created.id, metadata: { subjectId: input.subjectId, studentId: input.studentId }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Tutoring request submitted', data: created });
  } catch (error) { next(error); }
});

router.get('/requests', async (request: AuthRequest, response, next) => {
  try {
    let where: any = {};
    if (request.auth!.role === 'FAMILY') {
      const family = await prisma.family.findUnique({ where: { userId: request.auth!.userId } });
      where = { familyId: family?.id };
    } else if (request.auth!.role === 'TUTOR') {
      const tutor = await prisma.tutor.findUnique({ where: { userId: request.auth!.userId } });
      where = { assignments: { some: { tutorId: tutor?.id } } };
    }
    const p = pagination(request);
    const [items, total] = await Promise.all([
      prisma.tutoringRequest.findMany({
        where,
        skip: p.skip,
        take: p.pageSize,
        include: {
          student: true,
          subject: true,
          gradeLevel: true,
          assignments: { include: { tutor: { include: { user: { select: { id: true, fullName: true } } } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.tutoringRequest.count({ where }),
    ]);
    response.json({ success: true, message: 'Requests retrieved', data: { items, pagination: { page: p.page, pageSize: p.pageSize, total } } });
  } catch (error) { next(error); }
});

router.post('/admin/requests/:id/assign', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ tutorId: z.string() }).parse(request.body);
    const tutor = await prisma.tutor.findFirst({ where: { id: input.tutorId, applicationStatus: 'APPROVED', user: { status: 'ACTIVE' } } });
    if (!tutor) throw new HttpError(400, 'Tutor is not approved');
    const requestRecord = await prisma.tutoringRequest.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!requestRecord) throw new HttpError(404, 'Request not found');
    if (!['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_TUTOR_ASSIGNMENT', 'TUTOR_PROPOSED'].includes(requestRecord.status)) {
      throw new HttpError(409, 'This request is not available for tutor assignment');
    }
    const assignment = await prisma.$transaction(async (tx) => {
      await tx.tutorAssignment.updateMany({
        where: { requestId: requestRecord.id, status: { in: ['PROPOSED', 'ACTIVE'] } },
        data: { status: 'DECLINED', respondedAt: new Date() },
      });
      const created = await tx.tutorAssignment.create({ data: { requestId: requestRecord.id, tutorId: tutor.id, status: 'PROPOSED' } });
      await tx.tutoringRequest.update({ where: { id: requestRecord.id }, data: { status: 'TUTOR_PROPOSED' } });
      return created;
    });
    await auditLog({ userId: request.auth!.userId, action: 'ASSIGN_TUTOR', entity: 'TutorAssignment', entityId: assignment.id, metadata: { requestId: requestRecord.id, tutorId: tutor.id }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Tutor assignment created', data: assignment });
  } catch (error) { next(error); }
});

router.put('/assignments/:id/status', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ status: z.enum(['ACCEPTED', 'DECLINED']) }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const assignment = await prisma.tutorAssignment.findFirst({ where: { id: routeParam(request, 'id'), tutorId: tutor.id } });
    if (!assignment) throw new HttpError(404, 'Assignment not found');
    if (assignment.status !== 'PROPOSED') throw new HttpError(409, 'This assignment has already been answered');
    await prisma.$transaction(async (tx) => {
      await tx.tutorAssignment.update({ where: { id: assignment.id }, data: { status: input.status === 'ACCEPTED' ? 'ACTIVE' : 'DECLINED', respondedAt: new Date() } });
      await tx.tutoringRequest.update({
        where: { id: assignment.requestId },
        data: { status: input.status === 'ACCEPTED' ? 'AWAITING_FAMILY_CONFIRMATION' : 'AWAITING_TUTOR_ASSIGNMENT' },
      });
    });
    await auditLog({ userId: request.auth!.userId, action: 'RESPOND_TO_ASSIGNMENT', entity: 'TutorAssignment', entityId: assignment.id, metadata: { status: input.status }, ipAddress: request.ip });
    response.json({ success: true, message: 'Assignment status updated', data: null });
  } catch (error) { next(error); }
});

router.put('/requests/:id/family-confirmation', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ confirmed: z.boolean() }).parse(request.body);
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const tutoringRequest = await prisma.tutoringRequest.findFirst({ where: { id: routeParam(request, 'id'), familyId: family.id } });
    if (!tutoringRequest) throw new HttpError(404, 'Request not found');
    if (tutoringRequest.status !== 'AWAITING_FAMILY_CONFIRMATION') throw new HttpError(409, 'This request is not awaiting family confirmation');
    const acceptedAssignment = await prisma.tutorAssignment.findFirst({ where: { requestId: tutoringRequest.id, status: 'ACTIVE' } });
    if (input.confirmed && !acceptedAssignment) throw new HttpError(409, 'The tutor must accept the assignment before family confirmation');
    const status = input.confirmed ? 'APPROVED' : 'AWAITING_TUTOR_ASSIGNMENT';
    await prisma.tutoringRequest.update({ where: { id: tutoringRequest.id }, data: { status } });
    if (!input.confirmed && acceptedAssignment) {
      await prisma.tutorAssignment.update({ where: { id: acceptedAssignment.id }, data: { status: 'DECLINED', respondedAt: new Date() } });
    }
    await auditLog({ userId: request.auth!.userId, action: 'FAMILY_ASSIGNMENT_CONFIRMATION', entity: 'TutoringRequest', entityId: tutoringRequest.id, metadata: { confirmed: input.confirmed }, ipAddress: request.ip });
    response.json({ success: true, message: input.confirmed ? 'Assignment confirmed' : 'Assignment declined', data: null });
  } catch (error) { next(error); }
});

router.put('/admin/requests/:id/status', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      status: z.enum(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'AWAITING_TUTOR_ASSIGNMENT', 'TUTOR_PROPOSED', 'AWAITING_FAMILY_CONFIRMATION', 'APPROVED', 'PAYMENT_PENDING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED']),
      internalNotes: z.string().optional(),
    }).parse(request.body);
    const tutoringRequest = await prisma.tutoringRequest.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!tutoringRequest) throw new HttpError(404, 'Request not found');
    await prisma.tutoringRequest.update({ where: { id: tutoringRequest.id }, data: { status: input.status, internalNotes: input.internalNotes } });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_REQUEST_STATUS', entity: 'TutoringRequest', entityId: tutoringRequest.id, metadata: { status: input.status }, ipAddress: request.ip });
    response.json({ success: true, message: 'Request status updated', data: null });
  } catch (error) { next(error); }
});

router.post('/admin/assignments/:id/activate', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const assignment = await prisma.tutorAssignment.findUnique({ where: { id: routeParam(request, 'id') }, include: { request: true } });
    if (!assignment || assignment.status !== 'ACTIVE') throw new HttpError(400, 'Assignment must be accepted by the tutor');
    if (!['APPROVED', 'CONFIRMED', 'PAYMENT_PENDING'].includes(assignment.request.status)) {
      throw new HttpError(400, 'Assignment requires family confirmation');
    }
    const engagement = await prisma.$transaction(async (tx) => {
      const existing = await tx.tutoringEngagement.findUnique({ where: { requestId: assignment.requestId } });
      if (existing) return existing;
      const created = await tx.tutoringEngagement.create({ data: { requestId: assignment.requestId, assignmentId: assignment.id, tutorId: assignment.tutorId, studentId: assignment.request.studentId, status: 'ACTIVE' } });
      await tx.tutoringRequest.update({ where: { id: assignment.requestId }, data: { status: 'ASSIGNED' } });
      await tx.auditLog.create({
        data: { userId: request.auth!.userId, action: 'ACTIVATE_ENGAGEMENT', entity: 'TutoringEngagement', entityId: created.id, metadata: JSON.stringify({ assignmentId: assignment.id }) },
      });
      return created;
    });
    response.status(201).json({ success: true, message: 'Engagement activated', data: engagement });
  } catch (error) { next(error); }
});

router.post('/engagements/:id/lessons', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ scheduledStart: z.string().datetime(), scheduledEnd: z.string().datetime(), location: z.string().optional() }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const engagement = await prisma.tutoringEngagement.findFirst({ where: { id: routeParam(request, 'id'), tutorId: tutor.id } });
    if (!engagement) throw new HttpError(404, 'Engagement not found');
    const start = new Date(input.scheduledStart);
    const end = new Date(input.scheduledEnd);
    if (end <= start) throw new HttpError(400, 'Lesson end must be after its start');
    const lesson = await prisma.$transaction(async (tx) => {
      const conflict = await tx.lesson.findFirst({
        where: { status: { not: 'CANCELLED' }, scheduledStart: { lt: end }, scheduledEnd: { gt: start }, engagement: { tutorId: tutor.id } },
      });
      if (conflict) throw new HttpError(409, 'Tutor already has an overlapping lesson');
      return tx.lesson.create({ data: { engagementId: engagement.id, scheduledStart: start, scheduledEnd: end, location: input.location } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await auditLog({ userId: request.auth!.userId, action: 'SCHEDULE_LESSON', entity: 'Lesson', entityId: lesson.id, metadata: { engagementId: engagement.id, start, end }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Lesson scheduled', data: lesson });
  } catch (error) { next(error); }
});

router.get('/engagements/:id/lessons', async (request: AuthRequest, response, next) => {
  try {
    const engagement = await prisma.tutoringEngagement.findUnique({ where: { id: routeParam(request, 'id') }, include: { request: true } });
    if (!engagement) throw new HttpError(404, 'Engagement not found');
    if (request.auth!.role === 'TUTOR') {
      const tutor = await prisma.tutor.findUnique({ where: { userId: request.auth!.userId } });
      if (tutor?.id !== engagement.tutorId) throw new HttpError(403, 'Access denied');
    } else if (request.auth!.role === 'FAMILY') {
      const family = await prisma.family.findUnique({ where: { userId: request.auth!.userId } });
      if (family?.id !== engagement.request.familyId) throw new HttpError(403, 'Access denied');
    }
    const lessons = await prisma.lesson.findMany({
      where: { engagementId: engagement.id },
      include: { attendance: true, ...(request.auth!.role === 'FAMILY' ? {} : { note: true }), homework: true },
      orderBy: { scheduledStart: 'asc' },
    });
    response.json({ success: true, message: 'Lessons retrieved', data: lessons });
  } catch (error) { next(error); }
});

router.put('/lessons/:id/attendance', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']), note: z.string().optional() }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const lesson = await prisma.lesson.findFirst({ where: { id: routeParam(request, 'id'), engagement: { tutorId: tutor.id } } });
    if (!lesson) throw new HttpError(404, 'Lesson not found');
    const attendance = await prisma.attendance.upsert({ where: { lessonId: lesson.id }, update: { status: input.status, note: input.note }, create: { lessonId: lesson.id, status: input.status, note: input.note } });
    await prisma.lesson.update({ where: { id: lesson.id }, data: { status: 'COMPLETED' } });
    await auditLog({ userId: request.auth!.userId, action: 'RECORD_ATTENDANCE', entity: 'Attendance', entityId: attendance.id, metadata: { lessonId: lesson.id, status: input.status }, ipAddress: request.ip });
    response.json({ success: true, message: 'Attendance recorded', data: attendance });
  } catch (error) { next(error); }
});

router.put('/lessons/:id/status', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      status: z.enum(['CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'MISSED', 'RESCHEDULED']),
      topicsCovered: z.string().optional(),
      performance: z.string().optional(),
      rescheduleReason: z.string().optional(),
    }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const lesson = await prisma.lesson.findFirst({ where: { id: routeParam(request, 'id'), engagement: { tutorId: tutor.id } } });
    if (!lesson) throw new HttpError(404, 'Lesson not found');
    const updated = await prisma.lesson.update({
      where: { id: lesson.id },
      data: { status: input.status, topicsCovered: input.topicsCovered, performance: input.performance, rescheduleReason: input.rescheduleReason },
    });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_LESSON_STATUS', entity: 'Lesson', entityId: lesson.id, metadata: { status: input.status }, ipAddress: request.ip });
    response.json({ success: true, message: 'Lesson status updated', data: updated });
  } catch (error) { next(error); }
});

router.put('/lessons/:id/reschedule', requireRole('TUTOR', 'FAMILY', 'SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ scheduledStart: z.string().datetime(), scheduledEnd: z.string().datetime(), reason: z.string().min(2) }).parse(request.body);
    const start = new Date(input.scheduledStart);
    const end = new Date(input.scheduledEnd);
    if (end <= start) throw new HttpError(400, 'Lesson end must be after start');
    const lesson = await prisma.lesson.findUnique({ where: { id: routeParam(request, 'id') }, include: { engagement: true } });
    if (!lesson) throw new HttpError(404, 'Lesson not found');
    if (request.auth!.role === 'TUTOR') {
      const tutor = await prisma.tutor.findUnique({ where: { userId: request.auth!.userId } });
      if (!tutor || tutor.id !== lesson.engagement.tutorId) throw new HttpError(403, 'Access denied');
    } else if (request.auth!.role === 'FAMILY') {
      const family = await prisma.family.findUnique({ where: { userId: request.auth!.userId } });
      const requestRecord = await prisma.tutoringRequest.findUnique({ where: { id: lesson.engagement.requestId } });
      if (!family || !requestRecord || requestRecord.familyId !== family.id) throw new HttpError(403, 'Access denied');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const conflict = await tx.lesson.findFirst({
        where: { id: { not: lesson.id }, status: { not: 'CANCELLED' }, scheduledStart: { lt: end }, scheduledEnd: { gt: start }, engagement: { tutorId: lesson.engagement.tutorId } },
      });
      if (conflict) throw new HttpError(409, 'Tutor has an overlapping lesson');
      return tx.lesson.update({ where: { id: lesson.id }, data: { scheduledStart: start, scheduledEnd: end, status: 'RESCHEDULED', rescheduleReason: input.reason } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await auditLog({ userId: request.auth!.userId, action: 'RESCHEDULE_LESSON', entity: 'Lesson', entityId: lesson.id, metadata: { start, end, reason: input.reason }, ipAddress: request.ip });
    response.json({ success: true, message: 'Lesson rescheduled', data: updated });
  } catch (error) { next(error); }
});

router.put('/lessons/:id/note', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ content: z.string().min(1) }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const lesson = await prisma.lesson.findFirst({ where: { id: routeParam(request, 'id'), engagement: { tutorId: tutor.id } } });
    if (!lesson) throw new HttpError(404, 'Lesson not found');
    const note = await prisma.lessonNote.upsert({ where: { lessonId: lesson.id }, update: { content: input.content }, create: { lessonId: lesson.id, content: input.content } });
    response.json({ success: true, message: 'Lesson note saved', data: note });
  } catch (error) { next(error); }
});

router.post('/engagements/:id/progress', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      title: z.string().min(2), summary: z.string().min(2), strengths: z.string().optional(), improvements: z.string().optional(),
      reportingPeriod: z.string().optional(), topicsCovered: z.string().optional(), homeworkCompletion: z.string().optional(),
      attendanceSummary: z.string().optional(), performanceAssessment: z.string().optional(), recommendations: z.string().optional(),
      nextObjectives: z.string().optional(),
    }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const engagement = await prisma.tutoringEngagement.findFirst({ where: { id: routeParam(request, 'id'), tutorId: tutor.id } });
    if (!engagement) throw new HttpError(404, 'Engagement not found');
    const report = await prisma.progressReport.create({
      data: {
        studentId: engagement.studentId, tutorId: tutor.id, title: input.title, summary: input.summary,
        strengths: input.strengths, improvements: input.improvements, reportingPeriod: input.reportingPeriod,
        topicsCovered: input.topicsCovered, homeworkCompletion: input.homeworkCompletion,
        attendanceSummary: input.attendanceSummary, performanceAssessment: input.performanceAssessment,
        recommendations: input.recommendations, nextObjectives: input.nextObjectives,
      },
    });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_PROGRESS_REPORT', entity: 'ProgressReport', entityId: report.id, metadata: { studentId: engagement.studentId }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Progress report created', data: report });
  } catch (error) { next(error); }
});

router.get('/notifications', async (request: AuthRequest, response, next) => {
  try {
    const p = pagination(request);
    const [items, total] = await Promise.all([
      prisma.notification.findMany({ where: { userId: request.auth!.userId }, skip: p.skip, take: p.pageSize, orderBy: { createdAt: 'desc' } }),
      prisma.notification.count({ where: { userId: request.auth!.userId } }),
    ]);
    response.json({ success: true, message: 'Notifications retrieved', data: { items, pagination: { page: p.page, pageSize: p.pageSize, total } } });
  } catch (error) { next(error); }
});

router.put('/notifications/read-all', async (request: AuthRequest, response, next) => {
  try {
    await prisma.notification.updateMany({ where: { userId: request.auth!.userId, readAt: null }, data: { readAt: new Date() } });
    response.json({ success: true, message: 'Notifications marked read', data: null });
  } catch (error) { next(error); }
});

router.put('/notifications/:id/read', async (request: AuthRequest, response, next) => {
  try {
    const notification = await prisma.notification.findFirst({ where: { id: routeParam(request, 'id'), userId: request.auth!.userId } });
    if (!notification) throw new HttpError(404, 'Notification not found');
    await prisma.notification.update({ where: { id: notification.id }, data: { readAt: new Date() } });
    response.json({ success: true, message: 'Notification marked read', data: null });
  } catch (error) { next(error); }
});

router.post('/support/tickets', async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ category: z.enum(['PAYMENT_PROBLEM', 'TUTOR_COMPLAINT', 'FAMILY_COMPLAINT', 'SCHEDULE_ISSUE', 'TECHNICAL_ISSUE', 'OTHER']), subject: z.string().min(2), description: z.string().min(10) }).parse(request.body);
    const family = request.auth!.role === 'FAMILY' ? await prisma.family.findUnique({ where: { userId: request.auth!.userId } }) : null;
    const ticket = await prisma.supportTicket.create({ data: { createdById: request.auth!.userId, familyId: family?.id, category: input.category, subject: input.subject, description: input.description } });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_SUPPORT_TICKET', entity: 'SupportTicket', entityId: ticket.id, metadata: { category: input.category }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Support ticket created', data: ticket });
  } catch (error) { next(error); }
});

router.get('/support/tickets', async (request: AuthRequest, response, next) => {
  try {
    const where = request.auth!.role === 'SYSTEM_ADMIN' ? {} : { createdById: request.auth!.userId };
    const tickets = await prisma.supportTicket.findMany({ where, include: { messages: true }, orderBy: { createdAt: 'desc' } });
    response.json({ success: true, message: 'Support tickets retrieved', data: tickets });
  } catch (error) { next(error); }
});

router.post('/reviews', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ engagementId: z.string(), tutorId: z.string(), overall: z.number().int().min(1).max(5), teachingQuality: z.number().int().min(1).max(5), punctuality: z.number().int().min(1).max(5), communication: z.number().int().min(1).max(5), improvement: z.number().int().min(1).max(5), feedback: z.string().optional() }).parse(request.body);
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const engagement = await prisma.tutoringEngagement.findFirst({ where: { id: input.engagementId, tutorId: input.tutorId, status: 'COMPLETED', request: { familyId: family.id } } });
    if (!engagement) throw new HttpError(400, 'Review requires a completed engagement');
    const review = await prisma.review.create({ data: { familyId: family.id, tutorId: input.tutorId, engagementId: engagement.id, overall: input.overall, teachingQuality: input.teachingQuality, punctuality: input.punctuality, communication: input.communication, improvement: input.improvement, feedback: input.feedback } });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_REVIEW', entity: 'Review', entityId: review.id, metadata: { engagementId: engagement.id }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Review submitted', data: review });
  } catch (error) { next(error); }
});

router.post('/payments/initialize', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ amount: z.number().positive(), currency: z.literal('ETB').default('ETB'), engagementId: z.string().optional(), email: z.string().email().optional(), firstName: z.string().optional(), lastName: z.string().optional() }).parse(request.body);
    if (!env.CHAPA_SECRET_KEY) throw new HttpError(503, 'Chapa payment is not configured');
    const family = await prisma.family.findUnique({ where: { userId: request.auth!.userId }, include: { user: true } });
    if (!family) throw new HttpError(404, 'Family not found');
    if (input.engagementId) {
      const engagement = await prisma.tutoringEngagement.findFirst({ where: { id: input.engagementId, request: { familyId: family.id } } });
      if (!engagement) throw new HttpError(403, 'Engagement not found');
    }
    const txRef = `melihik-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const payment = await prisma.payment.create({ data: { familyId: family.id, engagementId: input.engagementId, amount: input.amount, currency: input.currency, method: 'CHAPA', status: 'PENDING', chapaReference: txRef } });
    const resultResponse = await fetch(`${env.CHAPA_BASE_URL}/transaction/initialize`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CHAPA_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: input.amount.toFixed(2), currency: input.currency, tx_ref: txRef,
        email: input.email ?? family.user.email,
        first_name: input.firstName ?? family.user.fullName.split(' ')[0],
        last_name: input.lastName ?? (family.user.fullName.split(' ').slice(1).join(' ') || 'Family'),
        callback_url: `${process.env.BACKEND_URL ?? 'http://localhost:3000'}/api/v1/payments/chapa/callback`,
        return_url: `${env.FRONTEND_ORIGIN}/family/payments`,
      }),
    });
    const result = await resultResponse.json() as { status?: string; data?: { checkout_url?: string } };
    if (!resultResponse.ok || result.status !== 'success' || !result.data?.checkout_url) {
      await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
      throw new HttpError(502, 'Payment gateway initialization failed');
    }
    await auditLog({ userId: request.auth!.userId, action: 'INITIALIZE_PAYMENT', entity: 'Payment', entityId: payment.id, metadata: { amount: input.amount, currency: input.currency }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Payment initialized', data: { paymentId: payment.id, checkoutUrl: result.data.checkout_url } });
  } catch (error) { next(error); }
});

router.get('/family/payments', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const payments = await prisma.payment.findMany({ where: { familyId: family.id }, include: { invoice: true, commission: true }, orderBy: { createdAt: 'desc' } });
    response.json({ success: true, message: 'Payments retrieved', data: payments });
  } catch (error) { next(error); }
});

router.get('/admin/payments', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const p = pagination(request);
    const status = z.enum(['PENDING', 'PAID', 'FAILED', 'REFUNDED']).optional().safeParse(request.query.status);
    if (!status.success) throw new HttpError(400, 'Invalid payment status filter');
    const where: Prisma.PaymentWhereInput = status.data ? { status: status.data } : {};
    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        skip: p.skip,
        take: p.pageSize,
        include: {
          family: { include: { user: { select: { fullName: true, email: true } } } },
          engagement: { include: { tutor: { include: { user: { select: { fullName: true } } } }, student: true } },
          invoice: true,
          commission: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.payment.count({ where }),
    ]);
    response.json({ success: true, message: 'Payments retrieved', data: { items, pagination: { page: p.page, pageSize: p.pageSize, total } } });
  } catch (error) { next(error); }
});

router.post('/lessons/:id/homework', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ title: z.string().min(2), description: z.string().optional(), dueAt: z.string().datetime().optional() }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const lesson = await prisma.lesson.findFirst({ where: { id: routeParam(request, 'id'), engagement: { tutorId: tutor.id } } });
    if (!lesson) throw new HttpError(404, 'Lesson not found');
    const homework = await prisma.homework.create({ data: { lessonId: lesson.id, title: input.title, description: input.description, dueAt: input.dueAt ? new Date(input.dueAt) : null } });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_HOMEWORK', entity: 'Homework', entityId: homework.id, metadata: { lessonId: lesson.id }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Homework created', data: homework });
  } catch (error) { next(error); }
});

router.get('/tutor/homework', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const homework = await prisma.homework.findMany({
      where: { lesson: { engagement: { tutorId: tutor.id } } },
      include: { lesson: { include: { engagement: { include: { student: true } } } }, submissions: true },
      orderBy: { dueAt: 'asc' },
    });
    response.json({ success: true, message: 'Tutor homework retrieved', data: homework });
  } catch (error) { next(error); }
});

router.get('/family/homework', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const homework = await prisma.homework.findMany({
      where: { lesson: { engagement: { request: { familyId: family.id } } } },
      include: { lesson: { include: { engagement: { include: { student: true } } } }, submissions: true },
      orderBy: { dueAt: 'asc' },
    });
    response.json({ success: true, message: 'Family homework retrieved', data: homework });
  } catch (error) { next(error); }
});

router.get('/contacts', async (request: AuthRequest, response, next) => {
  try {
    let contacts: Array<{ id: string; fullName: string; role: string }> = [];
    if (request.auth!.role === 'FAMILY') {
      const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
      const engagements = await prisma.tutoringEngagement.findMany({
        where: { request: { familyId: family.id }, status: { in: ['ACTIVE', 'COMPLETED'] } },
        include: { tutor: { include: { user: { select: { id: true, fullName: true, role: true } } } } },
      });
      contacts = engagements.map(({ tutor }) => tutor.user);
    } else if (request.auth!.role === 'TUTOR') {
      const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
      const engagements = await prisma.tutoringEngagement.findMany({
        where: { tutorId: tutor.id, status: { in: ['ACTIVE', 'COMPLETED'] } },
        include: {
          request: {
            include: {
              family: { include: { user: { select: { id: true, fullName: true, role: true } } } },
            },
          },
        },
      });
      contacts = engagements.map(({ request: tutoringRequest }) => tutoringRequest.family.user);
    } else {
      contacts = await prisma.user.findMany({
        where: { id: { not: request.auth!.userId }, status: 'ACTIVE' },
        select: { id: true, fullName: true, role: true },
        orderBy: { fullName: 'asc' },
      });
    }
    const uniqueContacts = [...new Map(contacts.filter((contact) => contact.id !== request.auth!.userId).map((contact) => [contact.id, contact])).values()];
    response.json({ success: true, message: 'Contacts retrieved', data: uniqueContacts });
  } catch (error) { next(error); }
});

router.post('/conversations', async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ participantId: z.string() }).parse(request.body);
    if (input.participantId === request.auth!.userId) throw new HttpError(400, 'You cannot start a conversation with yourself');
    const participant = await prisma.user.findUnique({ where: { id: input.participantId } });
    if (!participant) throw new HttpError(404, 'Participant not found');
    if (request.auth!.role !== 'SYSTEM_ADMIN') {
      const contactAllowed = request.auth!.role === 'FAMILY'
        ? await prisma.tutoringEngagement.count({ where: { status: { in: ['ACTIVE', 'COMPLETED'] }, request: { family: { userId: request.auth!.userId } }, tutor: { userId: participant.id } } })
        : await prisma.tutoringEngagement.count({ where: { status: { in: ['ACTIVE', 'COMPLETED'] }, tutor: { userId: request.auth!.userId }, request: { family: { userId: participant.id } } } });
      if (!contactAllowed) throw new HttpError(403, 'You can only message a tutor or family connected to an engagement');
    }
    const existing = await prisma.conversation.findFirst({
      where: {
        AND: [
          { participants: { every: { userId: { in: [request.auth!.userId, participant.id] } } } },
          { participants: { some: { userId: request.auth!.userId } } },
          { participants: { some: { userId: participant.id } } },
        ],
      },
      include: { participants: true },
    });
    const conversation = existing ?? await prisma.conversation.create({
      data: { participants: { create: [{ userId: request.auth!.userId }, { userId: participant.id }] } },
    });
    response.status(existing ? 200 : 201).json({ success: true, message: 'Conversation ready', data: conversation });
  } catch (error) { next(error); }
});

router.get('/conversations', async (request: AuthRequest, response, next) => {
  try {
    const conversations = await prisma.conversation.findMany({
      where: { participants: { some: { userId: request.auth!.userId } } },
      include: { participants: { include: { user: { select: { id: true, fullName: true, role: true } } } }, messages: { orderBy: { sentAt: 'desc' }, take: 1 } },
      orderBy: { createdAt: 'desc' },
    });
    response.json({ success: true, message: 'Conversations retrieved', data: conversations });
  } catch (error) { next(error); }
});

router.post('/conversations/:id/messages', async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ content: z.string().trim().min(1).max(5000) }).parse(request.body);
    const conversationId = routeParam(request, 'id');
    const participant = await prisma.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId: request.auth!.userId } } });
    if (!participant) throw new HttpError(403, 'Access denied');
    const message = await prisma.message.create({ data: { conversationId, senderId: request.auth!.userId, content: input.content } });
    response.status(201).json({ success: true, message: 'Message sent', data: message });
  } catch (error) { next(error); }
});

router.get('/conversations/:id/messages', async (request: AuthRequest, response, next) => {
  try {
    const conversationId = routeParam(request, 'id');
    const participant = await prisma.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId: request.auth!.userId } } });
    if (!participant) throw new HttpError(403, 'Access denied');
    const p = pagination(request);
    const messages = await prisma.message.findMany({ where: { conversationId }, include: { sender: { select: { id: true, fullName: true, role: true } } }, skip: p.skip, take: p.pageSize, orderBy: { sentAt: 'asc' } });
    response.json({ success: true, message: 'Messages retrieved', data: messages });
  } catch (error) { next(error); }
});

router.put('/support/tickets/:id/status', requireRole('SYSTEM_ADMIN'), async (request, response, next) => {
  try {
    const input = z.object({ status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_FOR_RESPONSE', 'RESOLVED', 'CLOSED']), assignedToId: z.string().optional() }).parse(request.body);
    const ticket = await prisma.supportTicket.update({ where: { id: routeParam(request, 'id') }, data: { status: input.status, assignedToId: input.assignedToId } });
    response.json({ success: true, message: 'Support ticket updated', data: ticket });
  } catch (error) { next(error); }
});

router.post('/support/tickets/:id/messages', async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ content: z.string().trim().min(1).max(5000) }).parse(request.body);
    const ticket = await prisma.supportTicket.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!ticket) throw new HttpError(404, 'Support ticket not found');
    if (request.auth!.role !== 'SYSTEM_ADMIN' && ticket.createdById !== request.auth!.userId) throw new HttpError(403, 'Access denied');
    const message = await prisma.supportMessage.create({ data: { ticketId: ticket.id, senderId: request.auth!.userId, content: input.content } });
    response.status(201).json({ success: true, message: 'Support response added', data: message });
  } catch (error) { next(error); }
});

router.get('/tutor/earnings', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const [earnings, payouts, total] = await Promise.all([
      prisma.tutorEarning.findMany({ where: { tutorId: tutor.id }, orderBy: { earnedAt: 'desc' } }),
      prisma.tutorPayout.findMany({ where: { tutorId: tutor.id, status: { not: 'FAILED' } }, orderBy: { createdAt: 'desc' } }),
      prisma.tutorEarning.aggregate({ where: { tutorId: tutor.id, currency: 'ETB' }, _sum: { amount: true } }),
    ]);
    const reserved = payouts.reduce((sum, payout) => sum.add(payout.amount), new Prisma.Decimal(0));
    const totalAmount = new Prisma.Decimal(total._sum.amount ?? 0);
    response.json({
      success: true,
      message: 'Earnings retrieved',
      data: { earnings, payouts, total: totalAmount.toString(), available: Prisma.Decimal.max(totalAmount.sub(reserved), 0).toString(), currency: 'ETB' },
    });
  } catch (error) { next(error); }
});

router.get('/tutor/progress', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const reports = await prisma.progressReport.findMany({
      where: { tutorId: tutor.id },
      include: { student: { include: { gradeLevel: true } } },
      orderBy: { createdAt: 'desc' },
    });
    response.json({ success: true, message: 'Tutor progress reports retrieved', data: reports });
  } catch (error) { next(error); }
});

router.get('/family/progress', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const reports = await prisma.progressReport.findMany({
      where: { student: { familyId: family.id } },
      include: { student: true, tutor: { include: { user: { select: { id: true, fullName: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    response.json({ success: true, message: 'Student progress retrieved', data: reports });
  } catch (error) { next(error); }
});

router.get('/admin/reports/summary', requireRole('SYSTEM_ADMIN'), async (_request, response, next) => {
  try {
    const [payments, commissions, outstanding, failed, popular] = await Promise.all([
      prisma.payment.aggregate({ where: { status: 'PAID' }, _sum: { amount: true } }),
      prisma.platformCommission.aggregate({ _sum: { amount: true } }),
      prisma.payment.aggregate({ where: { status: 'PENDING' }, _sum: { amount: true } }),
      prisma.payment.count({ where: { status: 'FAILED' } }),
      prisma.tutoringRequest.groupBy({ by: ['subjectId'], _count: { _all: true }, orderBy: { _count: { subjectId: 'desc' } }, take: 10 }),
    ]);
    response.json({
      success: true,
      message: 'Reports retrieved',
      data: {
        collected: payments._sum.amount?.toString() ?? '0',
        commissions: commissions._sum.amount?.toString() ?? '0',
        outstanding: outstanding._sum.amount?.toString() ?? '0',
        failedTransactions: failed,
        popularSubjectIds: popular.map((item) => ({ subjectId: item.subjectId, requests: item._count._all })),
      },
    });
  } catch (error) { next(error); }
});

router.get('/admin/tutor-applications/:id/history', requireRole('SYSTEM_ADMIN'), async (request, response, next) => {
  try {
    const application = await prisma.tutorApplication.findUnique({ where: { id: routeParam(request, 'id') }, include: { history: { orderBy: { createdAt: 'desc' } } } });
    if (!application) throw new HttpError(404, 'Application not found');
    response.json({ success: true, message: 'Application history retrieved', data: application.history });
  } catch (error) { next(error); }
});

router.put('/admin/settings/:key', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ value: z.string().min(1) }).parse(request.body);
    const key = routeParam(request, 'key');
    if (key === 'platform.commissionRate') {
      const rate = Number(input.value);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new HttpError(400, 'Commission rate must be between 0 and 100 percent');
    }
    const setting = await prisma.systemSetting.upsert({ where: { key }, update: { value: input.value }, create: { key, value: input.value } });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_SYSTEM_SETTING', entity: 'SystemSetting', entityId: key, metadata: { value: input.value }, ipAddress: request.ip });
    response.json({ success: true, message: 'Setting updated', data: setting });
  } catch (error) { next(error); }
});

router.get('/admin/settings', requireRole('SYSTEM_ADMIN'), async (_request, response, next) => {
  try {
    const settings = await prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
    response.json({ success: true, message: 'Settings retrieved', data: settings });
  } catch (error) { next(error); }
});

router.get('/admin/audit-logs', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const p = pagination(request);
    const action = typeof request.query.action === 'string' ? request.query.action.trim() : undefined;
    const entity = typeof request.query.entity === 'string' ? request.query.entity.trim() : undefined;
    const where: Prisma.AuditLogWhereInput = {
      ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
      ...(entity ? { entity: { contains: entity, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip: p.skip,
        take: p.pageSize,
        include: { user: { select: { id: true, fullName: true, email: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.auditLog.count({ where }),
    ]);
    response.json({ success: true, message: 'Audit logs retrieved', data: { items, pagination: { page: p.page, pageSize: p.pageSize, total } } });
  } catch (error) { next(error); }
});

router.get('/tutor/availability', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const availability = await prisma.tutorAvailability.findMany({ where: { tutorId: tutor.id }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] });
    response.json({ success: true, message: 'Availability retrieved', data: availability });
  } catch (error) { next(error); }
});

router.put('/tutor/availability', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ slots: z.array(z.object({
      dayOfWeek: z.number().int().min(0).max(6),
      startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    })).max(100) }).superRefine(({ slots }, context) => {
      slots.forEach((slot, index) => {
        if (slot.startTime >= slot.endTime) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ['slots', index, 'endTime'], message: 'End time must be after start time' });
        }
        slots.slice(0, index).forEach((previous) => {
          if (previous.dayOfWeek === slot.dayOfWeek && slot.startTime < previous.endTime && slot.endTime > previous.startTime) {
            context.addIssue({ code: z.ZodIssueCode.custom, path: ['slots', index], message: 'Availability slots on the same day cannot overlap' });
          }
        });
      });
    }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    await prisma.$transaction(async (tx) => {
      await tx.tutorAvailability.deleteMany({ where: { tutorId: tutor.id } });
      await tx.tutorAvailability.createMany({ data: input.slots.map((slot) => ({ tutorId: tutor.id, ...slot })) });
    });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_AVAILABILITY', entity: 'TutorAvailability', metadata: { count: input.slots.length }, ipAddress: request.ip });
    response.json({ success: true, message: 'Availability updated', data: null });
  } catch (error) { next(error); }
});

router.get('/terms/current', async (request: AuthRequest, response, next) => {
  try {
    const documents = await prisma.termsDocument.findMany({
      where: { publishedAt: { not: null } },
      orderBy: [{ type: 'asc' }, { publishedAt: 'desc' }],
      distinct: ['type'],
      include: { acceptances: { where: { userId: request.auth!.userId }, select: { acceptedAt: true } } },
    });
    response.json({
      success: true,
      message: 'Published terms retrieved',
      data: documents.map(({ acceptances, ...document }) => ({
        ...document,
        acceptedAt: acceptances[0]?.acceptedAt ?? null,
        requiredForTutorApplication: REQUIRED_TUTOR_TERM_TYPES.includes(document.type as typeof REQUIRED_TUTOR_TERM_TYPES[number]),
      })),
    });
  } catch (error) { next(error); }
});

router.get('/admin/terms', requireRole('SYSTEM_ADMIN'), async (_request, response, next) => {
  try {
    const documents = await prisma.termsDocument.findMany({ include: { _count: { select: { acceptances: true } } }, orderBy: { createdAt: 'desc' } });
    response.json({ success: true, message: 'Terms documents retrieved', data: documents });
  } catch (error) { next(error); }
});

router.post('/admin/terms', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      type: z.string().trim().min(2),
      version: z.string().trim().min(1),
      title: z.string().trim().min(2),
      content: z.string().trim().min(20),
      publish: z.boolean().default(false),
    }).parse(request.body);
    const document = await prisma.$transaction(async (tx) => {
      if (input.publish) await tx.termsDocument.updateMany({ where: { type: input.type, publishedAt: { not: null } }, data: { publishedAt: null } });
      return tx.termsDocument.create({
        data: {
          type: input.type,
          version: input.version,
          title: input.title,
          content: input.content,
          publishedAt: input.publish ? new Date() : null,
        },
      });
    });
    await auditLog({ userId: request.auth!.userId, action: 'CREATE_TERMS_DOCUMENT', entity: 'TermsDocument', entityId: document.id, metadata: { type: document.type, version: document.version, published: input.publish }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Terms document created', data: document });
  } catch (error) { next(error); }
});

router.put('/admin/terms/:id', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      title: z.string().trim().min(2).optional(),
      content: z.string().trim().min(20).optional(),
      publish: z.boolean().optional(),
    }).parse(request.body);
    const current = await prisma.termsDocument.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!current) throw new HttpError(404, 'Terms document not found');
    if (input.title !== undefined || input.content !== undefined) {
      const acceptanceCount = await prisma.termsAcceptance.count({ where: { termsDocumentId: current.id } });
      if (current.publishedAt || acceptanceCount > 0) throw new HttpError(409, 'Published or accepted terms are immutable; create a new version instead');
    }
    const document = await prisma.$transaction(async (tx) => {
      if (input.publish === true) {
        await tx.termsDocument.updateMany({ where: { type: current.type, id: { not: current.id }, publishedAt: { not: null } }, data: { publishedAt: null } });
      }
      return tx.termsDocument.update({
        where: { id: current.id },
        data: {
          title: input.title,
          content: input.content,
          publishedAt: input.publish === true ? current.publishedAt ?? new Date() : input.publish === false ? null : undefined,
        },
      });
    });
    await auditLog({ userId: request.auth!.userId, action: 'UPDATE_TERMS_DOCUMENT', entity: 'TermsDocument', entityId: document.id, metadata: { published: document.publishedAt !== null }, ipAddress: request.ip });
    response.json({ success: true, message: 'Terms document updated', data: document });
  } catch (error) { next(error); }
});

router.post('/terms/accept', async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ documentId: z.string() }).parse(request.body);
    const document = await prisma.termsDocument.findUnique({ where: { id: input.documentId } });
    if (!document) throw new HttpError(404, 'Terms document not found');
    if (!document.publishedAt) throw new HttpError(409, 'Only published terms documents can be accepted');
    const existing = await prisma.termsAcceptance.findUnique({
      where: { userId_termsDocumentId: { userId: request.auth!.userId, termsDocumentId: document.id } },
    });
    await prisma.termsAcceptance.upsert({
      where: { userId_termsDocumentId: { userId: request.auth!.userId, termsDocumentId: document.id } },
      update: {},
      create: { userId: request.auth!.userId, termsDocumentId: document.id, ipAddress: request.ip },
    });
    if (!existing) {
      await auditLog({ userId: request.auth!.userId, action: 'ACCEPT_TERMS', entity: 'TermsDocument', entityId: document.id, metadata: { version: document.version }, ipAddress: request.ip });
    }
    response.status(existing ? 200 : 201).json({ success: true, message: existing ? 'Terms already accepted' : 'Terms accepted', data: null });
  } catch (error) { next(error); }
});

router.post('/homework/:id/submissions', requireRole('FAMILY'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ studentId: z.string(), content: z.string().optional() }).parse(request.body);
    const family = await prisma.family.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const student = await prisma.student.findFirst({ where: { id: input.studentId, familyId: family.id } });
    if (!student) throw new HttpError(403, 'Student not found');
    const homework = await prisma.homework.findUnique({
      where: { id: routeParam(request, 'id') },
      include: {
        lesson: {
          include: {
            engagement: { select: { studentId: true, request: { select: { familyId: true } } } },
          },
        },
      },
    });
    if (!homework || homework.lesson.engagement.request.familyId !== family.id) throw new HttpError(404, 'Homework not found');
    if (homework.lesson.engagement.studentId !== student.id) throw new HttpError(400, 'Submission student does not match the assigned learner');
    const submission = await prisma.homeworkSubmission.create({ data: { homeworkId: homework.id, studentId: student.id, content: input.content } });
    await auditLog({ userId: request.auth!.userId, action: 'SUBMIT_HOMEWORK', entity: 'HomeworkSubmission', entityId: submission.id, metadata: { homeworkId: homework.id, studentId: student.id }, ipAddress: request.ip });
    response.status(201).json({ success: true, message: 'Homework submitted', data: submission });
  } catch (error) { next(error); }
});

router.put('/homework/submissions/:id/grade', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ grade: z.string().min(1), feedback: z.string().optional() }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const submission = await prisma.homeworkSubmission.findFirst({
      where: { id: routeParam(request, 'id'), homework: { lesson: { engagement: { tutorId: tutor.id } } } },
    });
    if (!submission) throw new HttpError(404, 'Submission not found');
    const updated = await prisma.homeworkSubmission.update({ where: { id: submission.id }, data: { grade: input.grade, feedback: input.feedback } });
    await auditLog({ userId: request.auth!.userId, action: 'GRADE_HOMEWORK', entity: 'HomeworkSubmission', entityId: updated.id, metadata: { grade: input.grade }, ipAddress: request.ip });
    response.json({ success: true, message: 'Submission graded', data: updated });
  } catch (error) { next(error); }
});

router.post('/engagements/:id/series', requireRole('TUTOR'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      title: z.string().min(2),
      startAt: z.string().datetime(),
      endAt: z.string().datetime(),
      recurrenceRule: z.string().min(1).max(500),
      timezone: z.string().default('UTC'),
    }).parse(request.body);
    const tutor = await prisma.tutor.findUniqueOrThrow({ where: { userId: request.auth!.userId } });
    const engagement = await prisma.tutoringEngagement.findFirst({ where: { id: routeParam(request, 'id'), tutorId: tutor.id } });
    if (!engagement) throw new HttpError(404, 'Engagement not found');
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: input.timezone }).format();
    } catch {
      throw new HttpError(400, 'Invalid timezone');
    }
    const start = new Date(input.startAt);
    const end = new Date(input.endAt);
    const occurrences = recurrenceOccurrences(start, end, input.recurrenceRule, input.timezone);
    const created = await prisma.$transaction(async (tx) => {
      const conflict = await tx.lesson.findFirst({
        where: {
          status: { not: 'CANCELLED' },
          engagement: { tutorId: tutor.id },
          OR: occurrences.map(({ scheduledStart, scheduledEnd }) => ({
            scheduledStart: { lt: scheduledEnd },
            scheduledEnd: { gt: scheduledStart },
          })),
        },
      });
      if (conflict) throw new HttpError(409, 'Tutor already has a lesson overlapping one of the recurring dates');
      const series = await tx.lessonSeries.create({
        data: {
          engagementId: engagement.id,
          title: input.title,
          startAt: start,
          endAt: end,
          recurrenceRule: input.recurrenceRule,
          timezone: input.timezone,
        },
      });
      await tx.lesson.createMany({
        data: occurrences.map((occurrence) => ({ engagementId: engagement.id, seriesId: series.id, ...occurrence })),
      });
      return series;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.status(201).json({
      success: true,
      message: `${occurrences.length} recurring lessons scheduled`,
      data: { ...created, lessonsCreated: occurrences.length },
    });
  } catch (error) { next(error); }
});

router.get('/admin/tutor-payouts', requireRole('SYSTEM_ADMIN'), async (_request, response, next) => {
  try {
    const [items, tutors] = await Promise.all([
      prisma.tutorPayout.findMany({
        include: { tutor: { include: { user: { select: { fullName: true, email: true } } } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.tutor.findMany({
        where: { applicationStatus: 'APPROVED' },
        include: {
          user: { select: { fullName: true, email: true } },
          earnings: { where: { currency: 'ETB' }, select: { amount: true, currency: true } },
          payouts: { where: { status: { not: 'FAILED' } }, select: { amount: true } },
        },
      }),
    ]);
    const balances = tutors.map((tutor) => {
      const earned = tutor.earnings.reduce((total, earning) => total.add(earning.amount), new Prisma.Decimal(0));
      const reserved = tutor.payouts.reduce((total, payout) => total.add(payout.amount), new Prisma.Decimal(0));
      return {
        tutorId: tutor.id,
        fullName: tutor.user.fullName,
        email: tutor.user.email,
        currency: tutor.earnings[0]?.currency ?? 'ETB',
        available: Prisma.Decimal.max(earned.sub(reserved), 0).toString(),
      };
    });
    response.json({ success: true, message: 'Tutor payouts retrieved', data: { items, balances } });
  } catch (error) { next(error); }
});

router.post('/admin/tutor-payouts', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ tutorId: z.string(), amount: z.number().positive() }).parse(request.body);
    const tutor = await prisma.tutor.findUnique({ where: { id: input.tutorId }, include: { user: true } });
    if (!tutor) throw new HttpError(404, 'Tutor not found');
    const payout = await prisma.$transaction(async (tx) => {
      const [earned, reserved] = await Promise.all([
        tx.tutorEarning.aggregate({ where: { tutorId: tutor.id, currency: 'ETB' }, _sum: { amount: true } }),
        tx.tutorPayout.aggregate({ where: { tutorId: tutor.id, status: { not: 'FAILED' } }, _sum: { amount: true } }),
      ]);
      const available = new Prisma.Decimal(earned._sum.amount ?? 0).sub(reserved._sum.amount ?? 0);
      if (new Prisma.Decimal(input.amount).gt(available)) throw new HttpError(400, 'Payout exceeds the tutor’s available earned balance');
      const created = await tx.tutorPayout.create({ data: { tutorId: tutor.id, amount: input.amount, status: 'PENDING' } });
      await tx.auditLog.create({ data: { userId: request.auth!.userId, action: 'CREATE_TUTOR_PAYOUT', entity: 'TutorPayout', entityId: created.id, metadata: JSON.stringify({ amount: input.amount }) } });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.status(201).json({ success: true, message: 'Tutor payout created', data: payout });
  } catch (error) { next(error); }
});

router.put('/admin/tutor-payouts/:id/status', requireRole('SYSTEM_ADMIN'), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({
      status: z.enum(['PROCESSING', 'PAID', 'FAILED']),
      payoutReference: z.string().trim().min(2).optional(),
    }).parse(request.body);
    if (input.status === 'PAID' && !input.payoutReference) throw new HttpError(400, 'A transfer reference is required to mark a payout as paid');
    const payout = await prisma.tutorPayout.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!payout) throw new HttpError(404, 'Payout not found');
    if (!['PENDING', 'PROCESSING'].includes(payout.status)) throw new HttpError(409, 'This payout is already finalized');
    const allowedStatuses = payout.status === 'PENDING' ? ['PROCESSING', 'FAILED'] : ['PAID', 'FAILED'];
    if (!allowedStatuses.includes(input.status)) throw new HttpError(409, `Cannot move a ${payout.status.toLowerCase()} payout to ${input.status.toLowerCase()}`);
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.tutorPayout.updateMany({
        where: { id: payout.id, status: payout.status },
        data: { status: input.status, payoutReference: input.payoutReference, processedAt: input.status === 'PAID' ? new Date() : null },
      });
      if (!changed.count) throw new HttpError(409, 'Payout status changed; refresh and try again');
      const result = await tx.tutorPayout.findUniqueOrThrow({ where: { id: payout.id } });
      await tx.auditLog.create({
        data: {
          userId: request.auth!.userId,
          action: 'UPDATE_TUTOR_PAYOUT',
          entity: 'TutorPayout',
          entityId: payout.id,
          metadata: JSON.stringify({ status: input.status, payoutReference: input.payoutReference }),
          ipAddress: request.ip,
        },
      });
      return result;
    });
    response.json({ success: true, message: 'Payout status updated', data: updated });
  } catch (error) { next(error); }
});

router.post('/admin/sms/test', requireRole('SYSTEM_ADMIN'), async (request, response, next) => {
  try {
    const input = z.object({ to: z.string().min(5), message: z.string().min(1).max(160) }).parse(request.body);
    const sent = await sendSms(input.to, input.message);
    if (!sent) throw new HttpError(503, 'SMS provider is not configured');
    response.json({ success: true, message: 'SMS sent', data: null });
  } catch (error) { next(error); }
});

router.get('/admin/reports/payments.csv', requireRole('SYSTEM_ADMIN'), async (_request, response, next) => {
  try {
    const payments = await prisma.payment.findMany({ include: { family: { include: { user: true } } }, orderBy: { createdAt: 'desc' } });
    const rows = [
      'id,createdAt,amount,currency,status,method,familyEmail',
      ...payments.map((payment) => [
        payment.id,
        payment.createdAt.toISOString(),
        payment.amount.toString(),
        payment.currency,
        payment.status,
        payment.method,
        `"${payment.family.user.email.replaceAll('"', '""')}"`,
      ].join(',')),
    ];
    response.setHeader('Content-Type', 'text/csv');
    response.setHeader('Content-Disposition', 'attachment; filename="payments.csv"');
    response.send(rows.join('\n'));
  } catch (error) { next(error); }
});

router.get('/admin/reports/payments.pdf', requireRole('SYSTEM_ADMIN'), async (_request, response, next) => {
  try {
    const payments = await prisma.payment.findMany({ include: { family: { include: { user: true } } }, orderBy: { createdAt: 'desc' }, take: 500 });
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', 'attachment; filename="payments.pdf"');
    const document = new PDFDocument({ margin: 36 });
    document.pipe(response);
    document.fontSize(18).text('Melihik Tutor - Payment Report');
    document.moveDown();
    payments.forEach((payment) => {
      document.fontSize(10).text(`${payment.createdAt.toISOString()} | ${payment.family.user.email} | ${payment.amount} ${payment.currency} | ${payment.status}`);
    });
    document.end();
  } catch (error) { next(error); }
});

export default router;
