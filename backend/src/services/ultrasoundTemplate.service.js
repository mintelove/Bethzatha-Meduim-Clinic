import UltrasoundTemplate from '../models/UltrasoundTemplate.js';
import Setting, { getOrCreateGlobalSettings } from '../models/Setting.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';
import { seedDefaultUltrasoundTemplates } from '../seeds/ultrasoundTemplateSeed.js';

const slugifyCode = (text) =>
  String(text || 'US_TPL')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'US_TPL';

const slugifyKey = (text, fallback = 'item') =>
  String(text || fallback)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || fallback;

const normalizeSectionsAndMeasurements = (sections = [], measurements = []) => {
  const seenSectionKeys = new Set();
  const cleanSections = (sections || []).map((sec, idx) => {
    const rawKey = sec.key?.trim() || slugifyKey(sec.title, `section_${idx + 1}`);
    if (seenSectionKeys.has(rawKey)) {
      throw new ApiError(400, 'DUPLICATE_SECTION_KEY', `Duplicate section key "${rawKey}".`);
    }
    seenSectionKeys.add(rawKey);
    return {
      key: rawKey,
      title: String(sec.title || '').trim(),
      placeholder:
        String(sec.placeholder || '').trim() ||
        'Enter finding — describe appearance, size, echogenicity, and abnormalities',
      accentColor: sec.accentColor || 'cyan',
      required: Boolean(sec.required),
      sortOrder: Number.isFinite(Number(sec.sortOrder)) ? Number(sec.sortOrder) : idx + 1,
    };
  });

  const seenMeasKeys = new Set();
  const cleanMeasurements = (measurements || []).map((m, idx) => {
    const rawKey = m.key?.trim() || slugifyKey(m.label, `measurement_${idx + 1}`);
    if (seenMeasKeys.has(rawKey)) {
      throw new ApiError(400, 'DUPLICATE_MEASUREMENT_KEY', `Duplicate measurement key "${rawKey}".`);
    }
    seenMeasKeys.add(rawKey);
    return {
      key: rawKey,
      label: String(m.label || '').trim(),
      unit: String(m.unit || '').trim(),
      placeholder: String(m.placeholder || '').trim() || 'Enter measurement',
      referenceNote: String(m.referenceNote || '').trim(),
      required: Boolean(m.required),
      sortOrder: Number.isFinite(Number(m.sortOrder)) ? Number(m.sortOrder) : idx + 1,
    };
  });

  return { cleanSections, cleanMeasurements };
};

const syncExamTypeToSettings = async (examinationType, actor) => {
  const trimmed = String(examinationType || '').trim();
  if (!trimmed || /^other\s*\/\s*custom/i.test(trimmed)) return;
  const settings = await getOrCreateGlobalSettings();
  const current = Array.isArray(settings.ultrasoundExamTypes) ? settings.ultrasoundExamTypes : [];
  const exists = current.some((item) => item.trim().toLowerCase() === trimmed.toLowerCase());
  if (!exists) {
    settings.ultrasoundExamTypes = [...current, trimmed];
    if (actor?._id) settings.updatedBy = actor._id;
    await settings.save();
  }
};

export const listUltrasoundTemplates = async ({
  activeOnly = false,
  examinationType,
  q,
} = {}) => {
  const totalCount = await UltrasoundTemplate.estimatedDocumentCount();
  if (totalCount === 0) {
    await seedDefaultUltrasoundTemplates();
  }

  const filter = {};
  if (activeOnly) filter.isActive = true;
  if (examinationType && examinationType.trim() && examinationType !== 'ALL') {
    filter.examinationType = examinationType.trim();
  }
  if (q && q.trim()) {
    const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { name: regex },
      { code: regex },
      { examinationType: regex },
      { reportTitle: regex },
      { description: regex },
    ];
  }

  return UltrasoundTemplate.find(filter)
    .sort({ examinationType: 1, isDefaultForType: -1, name: 1 })
    .populate('createdBy updatedBy', 'username displayName')
    .lean();
};

export const getUltrasoundTemplateById = async (id, { activeOnly = false } = {}) => {
  const filter = { _id: id };
  if (activeOnly) filter.isActive = true;
  const template = await UltrasoundTemplate.findOne(filter)
    .populate('createdBy updatedBy', 'username displayName')
    .lean();
  if (!template) {
    throw new ApiError(404, 'ULTRASOUND_TEMPLATE_NOT_FOUND', 'Ultrasound report template not found.');
  }
  return template;
};

export const createUltrasoundTemplate = async (payload, actor, reqMeta = {}) => {
  const baseCode = payload.code?.trim()
    ? slugifyCode(payload.code)
    : `${slugifyCode(payload.examinationType)}_${Date.now().toString().slice(-4)}`;

  const duplicateCode = await UltrasoundTemplate.findOne({ code: baseCode }).select('_id').lean();
  if (duplicateCode) {
    throw new ApiError(409, 'TEMPLATE_CODE_EXISTS', `Template code "${baseCode}" already exists.`);
  }

  const { cleanSections, cleanMeasurements } = normalizeSectionsAndMeasurements(
    payload.sections,
    payload.measurements
  );

  if (payload.isDefaultForType) {
    await UltrasoundTemplate.updateMany(
      { examinationType: payload.examinationType.trim(), isDefaultForType: true },
      { $set: { isDefaultForType: false } }
    );
  }

  const created = await UltrasoundTemplate.create({
    code: baseCode,
    name: payload.name.trim(),
    examinationType: payload.examinationType.trim(),
    reportTitle: payload.reportTitle.trim(),
    accentColor: payload.accentColor || 'cyan',
    description: payload.description || '',
    indicationPlaceholder: payload.indicationPlaceholder || 'Enter clinical indication / presenting symptoms',
    techniquePlaceholder:
      payload.techniquePlaceholder ||
      'Enter examination technique, transducer type, and patient positioning',
    sections: cleanSections,
    measurements: cleanMeasurements,
    impressionPlaceholder: payload.impressionPlaceholder || 'Enter concise sonographic impression / conclusion',
    recommendationsPlaceholder:
      payload.recommendationsPlaceholder || 'Enter follow-up recommendations or clinical correlation',
    isDefaultForType: Boolean(payload.isDefaultForType),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true,
    version: 1,
    createdBy: actor._id,
    updatedBy: actor._id,
  });

  await syncExamTypeToSettings(created.examinationType, actor);

  await recordAuditLog({
    actor,
    action: 'ULTRASOUND_TEMPLATE_CREATED',
    entityType: 'UltrasoundTemplate',
    entityId: created._id,
    metadata: {
      code: created.code,
      name: created.name,
      examinationType: created.examinationType,
      sectionCount: cleanSections.length,
      measurementCount: cleanMeasurements.length,
    },
    reqMeta,
  });

  return getUltrasoundTemplateById(created._id);
};

export const updateUltrasoundTemplate = async (id, payload, actor, reqMeta = {}) => {
  const template = await UltrasoundTemplate.findById(id);
  if (!template) {
    throw new ApiError(404, 'ULTRASOUND_TEMPLATE_NOT_FOUND', 'Ultrasound report template not found.');
  }

  if (payload.name !== undefined) template.name = payload.name.trim();
  if (payload.examinationType !== undefined) template.examinationType = payload.examinationType.trim();
  if (payload.reportTitle !== undefined) template.reportTitle = payload.reportTitle.trim();
  if (payload.accentColor !== undefined) template.accentColor = payload.accentColor;
  if (payload.description !== undefined) template.description = payload.description;
  if (payload.indicationPlaceholder !== undefined) template.indicationPlaceholder = payload.indicationPlaceholder;
  if (payload.techniquePlaceholder !== undefined) template.techniquePlaceholder = payload.techniquePlaceholder;
  if (payload.impressionPlaceholder !== undefined) template.impressionPlaceholder = payload.impressionPlaceholder;
  if (payload.recommendationsPlaceholder !== undefined) {
    template.recommendationsPlaceholder = payload.recommendationsPlaceholder;
  }

  if (payload.sections !== undefined || payload.measurements !== undefined) {
    const { cleanSections, cleanMeasurements } = normalizeSectionsAndMeasurements(
      payload.sections !== undefined ? payload.sections : template.sections,
      payload.measurements !== undefined ? payload.measurements : template.measurements
    );
    if (payload.sections !== undefined) template.sections = cleanSections;
    if (payload.measurements !== undefined) template.measurements = cleanMeasurements;
  }

  if (payload.isDefaultForType !== undefined) {
    template.isDefaultForType = Boolean(payload.isDefaultForType);
    if (template.isDefaultForType) {
      await UltrasoundTemplate.updateMany(
        {
          _id: { $ne: template._id },
          examinationType: template.examinationType,
          isDefaultForType: true,
        },
        { $set: { isDefaultForType: false } }
      );
    }
  }
  if (payload.isActive !== undefined) template.isActive = Boolean(payload.isActive);

  template.version = Number(template.version || 1) + 1;
  template.updatedBy = actor._id;
  await template.save();

  await syncExamTypeToSettings(template.examinationType, actor);

  await recordAuditLog({
    actor,
    action: 'ULTRASOUND_TEMPLATE_UPDATED',
    entityType: 'UltrasoundTemplate',
    entityId: template._id,
    metadata: {
      code: template.code,
      name: template.name,
      examinationType: template.examinationType,
      version: template.version,
    },
    reqMeta,
  });

  return getUltrasoundTemplateById(template._id);
};

export const toggleUltrasoundTemplateStatus = async (id, isActive, actor, reqMeta = {}) => {
  const template = await UltrasoundTemplate.findById(id);
  if (!template) {
    throw new ApiError(404, 'ULTRASOUND_TEMPLATE_NOT_FOUND', 'Ultrasound report template not found.');
  }

  template.isActive = Boolean(isActive);
  template.updatedBy = actor._id;
  await template.save();

  await recordAuditLog({
    actor,
    action: 'ULTRASOUND_TEMPLATE_STATUS_CHANGED',
    entityType: 'UltrasoundTemplate',
    entityId: template._id,
    metadata: {
      code: template.code,
      isActive: template.isActive,
    },
    reqMeta,
  });

  return getUltrasoundTemplateById(template._id);
};
