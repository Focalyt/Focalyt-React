import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { resolveMediaUrl } from "../../../../utils/resolveMediaUrl";
import { hasAcademicCoordinatorFlag } from "../../../../utils/trainingRoles";

/* ---------------------------------------------------------------
   Tokens (§7 of the design note)
---------------------------------------------------------------- */
const T = {
  ink: "#1e293b",
  mute: "#64748b",
  line: "#e8eef5",
  paper: "#ffffff",
  page: "#f6f8fc",
  coral: "#fa5579",
  coralTint: "#fff1f4",
  sky: "#3b82f6",
  skyTint: "#dbeafe",
  amber: "#d97706",
  amberTint: "#fef3c7",
  lilac: "#7c3aed",
  lilacTint: "#ede9fe",
  mint: "#059669",
  mintTint: "#d1fae5",
};

const TOT_PASS_PERCENT_DEFAULT = 40;
const TOT_MAX_ATTEMPTS_DEFAULT = 3;
const TOT_MAX_ATTEMPTS_CAP = 20;
const TOT_MARKS_MAX = 100;

const toPositiveMarks = (value, emptyValue = 0) => {
  if (value === "" || value == null) return emptyValue;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : emptyValue;
};

const toPassPercentage = (value, emptyValue = TOT_PASS_PERCENT_DEFAULT) => {
  if (value === "" || value == null) return emptyValue;
  const n = Number(value);
  if (!Number.isFinite(n)) return emptyValue;
  return Math.min(100, Math.max(1, Math.round(n)));
};

const toMaxAttempts = (value, emptyValue = TOT_MAX_ATTEMPTS_DEFAULT) => {
  if (value === "" || value == null) return emptyValue;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return emptyValue;
  return Math.min(TOT_MAX_ATTEMPTS_CAP, Math.max(1, Math.round(n)));
};

const sumTotMarks = (questions = []) =>
  (questions || []).reduce((sum, question) => sum + toPositiveMarks(question?.marks, 0), 0);

const STATUS_STYLE = {
  Scheduled: { fg: T.sky, bg: T.skyTint, dot: T.sky },
  "Sent to Senior Trainer": { fg: T.amber, bg: T.amberTint, dot: T.amber },
  Assigned: { fg: T.lilac, bg: T.lilacTint, dot: T.lilac },
  "In Progress": { fg: "#0d9488", bg: "#ccfbf1", dot: "#0d9488" },
  Completed: { fg: T.mint, bg: T.mintTint, dot: T.mint },
};

const BACKEND_URL = process.env.REACT_APP_MIPIE_BACKEND_URL ;
const COURSE_STORAGE_KEY = "ac.selectedCourseId";

const getAuthToken = () => {
  try {
    const user = JSON.parse(sessionStorage.getItem("user") || "{}");
    return user.token || sessionStorage.getItem("token");
  } catch (_) {
    return sessionStorage.getItem("token");
  }
};

const authHeaders = (token) => ({ "x-auth": token });

const fetchCoursesApi = async (token) => {
  const res = await axios.get(`${BACKEND_URL}/college/all_courses`, {
    headers: authHeaders(token),
  });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

const fetchActivityTypesApi = async (token, courseId) => {
  if (!courseId) return [];
  const res = await axios.get(`${BACKEND_URL}/college/course-activities`, {
    headers: authHeaders(token),
    params: { courseId },
  });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

const saveActivityTypesApi = async (token, courseId, types) => {
  const res = await axios.put(
    `${BACKEND_URL}/college/course-activities`,
    { courseId, types },
    { headers: authHeaders(token) }
  );
  return Array.isArray(res.data?.data) ? res.data.data : types;
};

const fetchSessionsApi = async (token, courseId) => {
  const res = await axios.get(`${BACKEND_URL}/college/session-plans`, {
    headers: authHeaders(token),
    params: courseId ? { course: courseId } : {},
  });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

const fetchCourseBatchesApi = async (token, courseId) => {
  const res = await axios.get(`${BACKEND_URL}/college/get_batches`, {
    headers: authHeaders(token),
    params: courseId ? { courseId } : {},
  });
  const rows = Array.isArray(res.data?.data) ? res.data.data : [];
  const seen = new Set();
  return rows
    .filter((row) => {
      const id = row._id ? String(row._id) : "";
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map((row) => ({
      id: String(row._id),
      name: row.name || "Batch",
      status: row.status || "",
      startDate: row.startDate || "",
      endDate: row.endDate || "",
    }));
};


const COURSE_STRUCTURE_PATHS = {
  "unit-chapter-session": { unit: true, chapter: true, session: true, path: "unit-chapter-session", pathLabel: "Unit → Chapter → Session" },
  "unit-session": { unit: true, chapter: false, session: true, path: "unit-session", pathLabel: "Unit → Session" },
  "chapter-session": { unit: false, chapter: true, session: true, path: "chapter-session", pathLabel: "Chapter → Session" },
  session: { unit: false, chapter: false, session: true, path: "session", pathLabel: "Session" },
};

const normalizeCourseStructure = (structure) => {
  if (structure?.path && COURSE_STRUCTURE_PATHS[structure.path]) {
    return { ...COURSE_STRUCTURE_PATHS[structure.path] };
  }
  const unit = structure?.unit === true;
  const chapter = structure?.chapter === true;
  if (structure?.unit === undefined && structure?.chapter === undefined) {
    return { ...COURSE_STRUCTURE_PATHS["unit-chapter-session"] };
  }
  if (unit && chapter) return { ...COURSE_STRUCTURE_PATHS["unit-chapter-session"] };
  if (unit) return { ...COURSE_STRUCTURE_PATHS["unit-session"] };
  if (chapter) return { ...COURSE_STRUCTURE_PATHS["chapter-session"] };
  return { ...COURSE_STRUCTURE_PATHS.session };
};

const createSessionApi = async (token, payload) => {
  const res = await axios.post(`${BACKEND_URL}/college/session-plans`, payload, {
    headers: authHeaders(token),
  });
  if (!res.data?.status) throw new Error(res.data?.message || "Failed to create session");
  return res.data.data;
};

const updateSessionApi = async (token, sessionId, payload) => {
  const res = await axios.put(`${BACKEND_URL}/college/session-plans/${sessionId}`, payload, {
    headers: authHeaders(token),
  });
  if (!res.data?.status) throw new Error(res.data?.message || "Failed to update session");
  return res.data.data;
};

const patchSessionApi = async (token, sessionId, payload) => {
  const res = await axios.patch(`${BACKEND_URL}/college/session-plans/${sessionId}`, payload, {
    headers: authHeaders(token),
  });
  if (!res.data?.status) throw new Error(res.data?.message || "Failed to refer session");
  return res.data.data;
};

const fetchBatchFieldTrainersApi = async (token, batchId) => {
  if (!batchId) return [];
  const res = await axios.get(`${BACKEND_URL}/college/batches/${batchId}/training-team`, {
    headers: authHeaders(token),
  });
  const rows = Array.isArray(res.data?.trainers) ? res.data.trainers : [];
  return rows
    .filter((row) => row._id)
    .map((row) => ({
      id: String(row._id),
      name: row.name || row.email || "Trainer",
    }));
};

const deleteSessionApi = async (token, sessionId) => {
  const res = await axios.delete(`${BACKEND_URL}/college/session-plans/${sessionId}`, {
    headers: authHeaders(token),
  });
  if (!res.data?.status) throw new Error(res.data?.message || "Failed to delete session");
};

const fetchCourseTotsApi = async (token, courseId) => {
  if (!courseId) return [];
  const res = await axios.get(`${BACKEND_URL}/college/course-tots`, {
    headers: authHeaders(token),
    params: { courseId },
  });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

const saveCourseTotApi = async (token, courseId, tot) => {
  const payload = {
    courseId,
    name: tot.name,
    totTrainingMethod: tot.totTrainingMethod || "",
    totPassPercentage: tot.totPassPercentage,
    totMaxAttempts: tot.totMaxAttempts,
    totQuestionBank: tot.totQuestionBank || [],
  };
  const res = tot?.id
    ? await axios.put(`${BACKEND_URL}/college/course-tots/${tot.id}`, payload, { headers: authHeaders(token) })
    : await axios.post(`${BACKEND_URL}/college/course-tots`, payload, { headers: authHeaders(token) });
  if (!res.data?.status) throw new Error(res.data?.message || "Failed to save TOT");
  return res.data;
};

const assignCourseTotApi = async (token, totId, sessionIds, mode) => {
  const res = await axios.post(
    `${BACKEND_URL}/college/course-tots/${totId}/assign`,
    { sessionIds, mode },
    { headers: authHeaders(token) }
  );
  if (!res.data?.status) throw new Error(res.data?.message || "Failed to assign TOT");
  return res.data;
};

const deleteCourseTotApi = async (token, totId) => {
  const res = await axios.delete(`${BACKEND_URL}/college/course-tots/${totId}`, {
    headers: authHeaders(token),
  });
  if (!res.data?.status) throw new Error(res.data?.message || "Failed to delete TOT");
  return res.data;
};

const splitList = (value) =>
  String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const mapApiSessionToUi = (api = {}) => {
  const activities = Array.isArray(api.sessionActivities) ? api.sessionActivities : [];
  const activityIds = (Array.isArray(api.activityIds) && api.activityIds.length
    ? api.activityIds
    : activities.map((a) => a.id).filter(Boolean)
  ).map(String);
  const unitParts = [api.unitNumber ? `Unit ${api.unitNumber}` : "", api.unitName].filter(Boolean);
  const chapterParts = [api.chapterNumber ? `Ch. ${api.chapterNumber}` : "", api.chapterName].filter(Boolean);
  const agenda = Array.isArray(api.subSessionItems) && api.subSessionItems.length
    ? api.subSessionItems.map((item, i) => ({
        id: item._id || item.id || `agenda-${i}`,
        duration: item.duration || "",
        topic: item.name || item.topic || "",
      }))
    : splitList(api.topicCovered).map((topic, i) => ({
        id: `topic-${i}`,
        duration: "",
        topic,
      }));
  const withIds = (items = []) =>
    (Array.isArray(items) ? items : []).map((item, i) => ({
      id: item.id || item._id || `item-${i}`,
      name: item.name || "",
      type: item.type || "Document",
      fileUrl: item.fileUrl || "",
      fileName: item.fileName || "",
      status: item.status || "",
      uploadedAt: item.uploadedAt || "",
    }));

  return {
    id: String(api.id || api._id),
    number: api.sessionNumber || "",
    unit: unitParts.length ? unitParts.join(" · ") : null,
    chapter: chapterParts.length ? chapterParts.join(" · ") : null,
    unitNumber: api.unitNumber || "",
    unitName: api.unitName || "",
    chapterNumber: api.chapterNumber || "",
    chapterName: api.chapterName || "",
    name: api.title || "",
    status: api.workflowStatus || "Scheduled",
    activityIds,
    tot: api.includeTot === true,
    hours: api.hours || "",
    method: api.trainingMethod || "",
    duration: api.duration || (api.hours ? `${api.hours} hrs` : ""),
    topics: agenda.map((a) => a.topic).filter(Boolean),
    subTopics: splitList(api.subTopics),
    materials: {
      documents: (api.evidenceDocs || []).filter((item) => item?.name).length,
      learning: (api.learningMaterials || []).filter((item) => item?.name).length,
    },
    notes: api.notes || "",
    fieldTrainer: api.fieldTrainerName || null,
    fieldTrainerId: api.fieldTrainerId || "",
    totTrainer: api.totTrainerName || null,
    totTrainerId: api.totTrainerId || "",
    seniorTrainer: api.seniorTrainerName || null,
    seniorTrainerId: api.seniorTrainerId || "",
    batch: api.batch ? String(api.batch) : "",
    batchCode: api.batchCode || "",
    courseName: api.courseName || api.courseTrade || "",
    totTopic: api.totTopicCovered || "",
    totMethod: api.totTrainingMethod || "",
    totUseSameTopic: api.totUseSameTopics !== false,
    totPassPercentage: toPassPercentage(api.totPassPercentage, TOT_PASS_PERCENT_DEFAULT),
    totMaxAttempts: toMaxAttempts(api.totMaxAttempts, 0),
    sourceTotId: api.sourceTotId ? String(api.sourceTotId) : "",
    sourceTotName: api.sourceTotName || "",
    totQuestions: Array.isArray(api.totQuestionBank)
      ? api.totQuestionBank.map((q, i) => ({
          id: q.id || q._id || `totq-${i}`,
          question: q.question || "",
          options: Array.isArray(q.options) && q.options.length ? q.options : ["", "", "", ""],
          correctIndex: Number(q.correctIndex) || 0,
          marks: toPositiveMarks(q.marks, 1),
        }))
      : [],
    studentMaterial: withIds(api.learningMaterials),
    requiredDocuments: withIds(api.evidenceDocs),
    standardTlm: withIds(api.standardTlm),
    trainerTlm: withIds(api.trainerBasedTlm),
    totCompletionProofs: withIds(api.totCompletionProofs),
    agendaBlocks: agenda,
    resources: api.classroomLabResources || "",
  };
};



/* ---------------------------------------------------------------
   Session payload helpers (TOT / TLM are saved on an existing session)
---------------------------------------------------------------- */
const MATERIAL_TYPE_OPTIONS = ["PDF", "Image", "Video", "Document", "Presentation"];

const createListItem = (type = "Document") => ({
  id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  name: "",
  type,
});

const addListItem = (setter, type = "Document") => {
  setter((prev) => [...prev, createListItem(type)]);
};

const updateListItem = (setter, index, field, value) => {
  setter((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
};

const removeListItem = (setter, index) => {
  setter((prev) => prev.filter((_, i) => i !== index));
};

const namedItems = (items) => (items || []).filter((item) => item.name?.trim()).map((item) => ({
  id: item.id,
  name: item.name.trim(),
  type: item.type || "Document",
}));

const packTlmItems = (items) => (items || []).filter((item) => item.name?.trim()).map((item) => ({
  id: item.id,
  name: item.name.trim(),
  type: item.type || "Document",
  fileUrl: item.fileUrl || "",
  fileName: item.fileName || "",
  status: item.status || "",
  uploadedAt: item.uploadedAt || "",
}));

const collectTlmFiles = (items, field) => (items || [])
  .filter((item) => item.file && item.name?.trim() && item.id)
  .map((item) => ({ field, id: item.id, file: item.file }));

const RESOURCE_UPLOAD_TYPES = ["Image", "PDF", "Video", "Document", "Presentation"];

const RESOURCE_FILE_RULES = {
  Image: { accept: "image/jpeg,image/png,image/gif,image/webp,image/bmp,.jpg,.jpeg,.png,.gif,.webp,.bmp", extensions: ["jpg", "jpeg", "png", "gif", "bmp", "webp"] },
  PDF: { accept: ".pdf,application/pdf", extensions: ["pdf"] },
  Video: { accept: "video/mp4,video/quicktime,video/x-msvideo,.mp4,.mkv,.mov,.avi,.wmv", extensions: ["mp4", "mkv", "mov", "avi", "wmv"] },
  Document: { accept: ".pdf,.doc,.docx,application/pdf", extensions: ["pdf", "doc", "docx"] },
  Presentation: { accept: ".ppt,.pptx,.pdf", extensions: ["ppt", "pptx", "pdf"] },
};

const fileExtension = (name = "") => String(name).split(".").pop().trim().toLowerCase();

const resourceFileAllowed = (uploadType, file) => {
  if (!file) return true;
  const rule = RESOURCE_FILE_RULES[uploadType] || RESOURCE_FILE_RULES.PDF;
  return rule.extensions.includes(fileExtension(file.name));
};

const isStoredResourceId = (id) => /^[a-f\d]{24}$/i.test(String(id || ""));

const resourceDisplayName = (item) => {
  const typed = String(item?.name || "").trim();
  if (typed) return typed;
  if (item?.file?.name) return item.file.name.replace(/\.[^.]+$/, "");
  return "";
};

const mapCourseResources = (items = []) =>
  (Array.isArray(items) ? items : [])
    .filter((item) => item && item.status !== false)
    .map((item, index) => ({
      id: item._id || `res-${index}`,
      name: item.Name || item.name || "",
      description: item.description || "",
      uploadType: RESOURCE_UPLOAD_TYPES.includes(item.uploadType) ? item.uploadType : "PDF",
      fileUrl: item.fileUrl || "",
      file: null,
      mandatory: !!item.mandatory,
    }));

const createResourceItem = () => ({
  id: `res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  name: "",
  description: "",
  uploadType: "PDF",
  fileUrl: "",
  file: null,
  mandatory: false,
});

const updateResourceItem = (setter, index, field, value) => {
  setter((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
};

const buildResourceFormData = (classResources, labResources) => {
  const form = new FormData();
  const pack = (items, filePrefix) => {
    const rows = [];
    (items || []).forEach((item) => {
      const name = resourceDisplayName(item);
      if (!name) return;
      const index = rows.length;
      rows.push({
        ...(isStoredResourceId(item.id) ? { _id: item.id } : {}),
        Name: name,
        description: item.description?.trim() || "",
        uploadType: RESOURCE_UPLOAD_TYPES.includes(item.uploadType) ? item.uploadType : "PDF",
        fileUrl: item.file ? "" : (item.fileUrl || ""),
        mandatory: !!item.mandatory,
        status: true,
      });
      if (item.file) form.append(`${filePrefix}_${index}`, item.file);
    });
    return rows;
  };
  form.append("classResourcesRequired", JSON.stringify(pack(classResources, "classFile")));
  form.append("labResourcesRequired", JSON.stringify(pack(labResources, "labFile")));
  return form;
};

const countNamedResources = (items = []) =>
  (Array.isArray(items) ? items : []).filter((item) => item && item.status !== false && String(item.Name || item.name || "").trim()).length;

const EMPTY_SESSION_ADDONS = {
  learningMaterials: [],
  evidenceDocs: [],
  standardTlm: [],
  trainerBasedTlm: [],
  sessionActivities: [],
  includeTot: false,
  totUseSameTopics: false,
  totTopicCovered: "",
  totTrainingMethod: "",
  totCompletionProofs: [],
  totQuestionBank: [],
};

// Rebuilds the API payload from a session already mapped for the UI, so a PUT keeps every existing field.
const buildSessionPayload = (session, activityTypes = []) => {
  const selectedTypes = (activityTypes || []).filter((a) => (session.activityIds || []).includes(a.id));
  const hasTot = session.tot === true;
  return {
    title: session.name,
    sessionNumber: String(session.number || ""),
    hours: String(session.hours || ""),
    duration: session.duration || "",
    trainingMethod: session.method || "",
    classroomLabResources: session.resources || "",
    unitNumber: session.unitNumber || "",
    unitName: session.unitName || "",
    chapterNumber: session.chapterNumber || "",
    chapterName: session.chapterName || "",
    subTopics: (session.subTopics || []).join(", "),
    topicCovered: (session.agendaBlocks || []).map((block) => block.topic).filter(Boolean).join(", "),
    subSessionItems: (session.agendaBlocks || [])
      .filter((block) => block.topic?.trim())
      .map((block) => ({ name: block.topic.trim(), duration: String(block.duration || "") })),
    sessionActivities: selectedTypes.map((a) => ({ id: a.id, name: a.name, color: a.color })),
    learningMaterials: namedItems(session.studentMaterial),
    evidenceDocs: namedItems(session.requiredDocuments),
    standardTlm: namedItems(session.standardTlm),
    trainerBasedTlm: namedItems(session.trainerTlm),
    includeTot: hasTot,
    totUseSameTopics: hasTot ? session.totUseSameTopic !== false : false,
    totTopicCovered: hasTot && session.totUseSameTopic === false ? session.totTopic || "" : "",
    totTrainingMethod: hasTot ? session.totMethod || "" : "",
    totCompletionProofs: hasTot ? namedItems(session.totCompletionProofs) : [],
    totQuestionBank: hasTot
      ? (session.totQuestions || [])
          .filter((q) => q.question?.trim())
          .map((q) => ({
            question: q.question.trim(),
            options: q.options || [],
            correctIndex: q.correctIndex || 0,
            marks: toPositiveMarks(q.marks, 1),
          }))
      : [],
    totPassPercentage: hasTot ? toPassPercentage(session.totPassPercentage, TOT_PASS_PERCENT_DEFAULT) : undefined,
    totMaxAttempts: hasTot ? toMaxAttempts(session.totMaxAttempts, 0) : undefined,
    notes: session.notes || "",
    workflowStatus: session.status || "Scheduled",
  };
};

/* ---------------------------------------------------------------
   Syllabus outline (units / chapters) helpers
   Units and chapters that have no session yet are kept in the browser
   (per course). Units/chapters that already have sessions come from the
   sessions themselves.
---------------------------------------------------------------- */
const OUTLINE_KEY = (courseId) => `ac.outline.${courseId}`;

const loadOutline = (courseId) => {
  try {
    const raw = localStorage.getItem(OUTLINE_KEY(courseId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
};

const saveOutline = (courseId, outline) => {
  try {
    localStorage.setItem(OUTLINE_KEY(courseId), JSON.stringify(outline));
  } catch (_) {
    /* ignore storage errors */
  }
};

const keyOf = (number, name) => `${String(number || "").trim()}|${String(name || "").trim()}`;
const unitLabel = (u) => [u?.number ? `Unit ${u.number}` : "", u?.name].filter(Boolean).join(" · ");
const chapterLabel = (c) => [c?.number ? `Ch. ${c.number}` : "", c?.name].filter(Boolean).join(" · ");
const byNumber = (a, b) =>
  String(a.number || "").localeCompare(String(b.number || ""), undefined, { numeric: true });
const nextNumberFrom = (items = []) =>
  String(items.reduce((max, item) => Math.max(max, parseInt(item.number, 10) || 0), 0) + 1);

const buildSyllabusTree = (outline, sessions, hideEmpty) => {
  const units = new Map();
  const ensureUnit = (number, name) => {
    const key = keyOf(number, name);
    if (!units.has(key)) {
      units.set(key, { key, number: String(number || ""), name: name || "", chapters: new Map(), sessions: [] });
    }
    return units.get(key);
  };
  const ensureChapter = (unit, number, name) => {
    const key = keyOf(number, name);
    if (!unit.chapters.has(key)) {
      unit.chapters.set(key, { key, number: String(number || ""), name: name || "", sessions: [] });
    }
    return unit.chapters.get(key);
  };

  (outline || []).forEach((u) => {
    const unit = ensureUnit(u.number, u.name);
    (u.chapters || []).forEach((c) => ensureChapter(unit, c.number, c.name));
  });

  (sessions || []).forEach((sess) => {
    const unit = ensureUnit(sess.unitNumber, sess.unitName);
    if (sess.chapterNumber || sess.chapterName) {
      ensureChapter(unit, sess.chapterNumber, sess.chapterName).sessions.push(sess);
    } else {
      unit.sessions.push(sess);
    }
  });

  let list = Array.from(units.values())
    .map((u) => ({
      ...u,
      sessions: [...u.sessions].sort(byNumber),
      chapters: Array.from(u.chapters.values())
        .sort(byNumber)
        .map((c) => ({ ...c, sessions: [...c.sessions].sort(byNumber) })),
    }))
    .sort(byNumber);

  if (hideEmpty) {
    list = list
      .map((u) => ({ ...u, chapters: u.chapters.filter((c) => c.sessions.length > 0) }))
      .filter((u) => u.sessions.length > 0 || u.chapters.length > 0);
  }
  return list;
};

const outlineFromSessions = (sessions = []) => {
  const units = [];
  const byUnit = new Map();
  (sessions || []).forEach((sess) => {
    const hasUnit = Boolean(String(sess.unitNumber || "").trim() || String(sess.unitName || "").trim());
    const hasChapter = Boolean(String(sess.chapterNumber || "").trim() || String(sess.chapterName || "").trim());
    if (!hasUnit && !hasChapter) return;
    const unitKey = keyOf(sess.unitNumber, sess.unitName);
    if (!byUnit.has(unitKey)) {
      const unit = {
        number: String(sess.unitNumber || ""),
        name: sess.unitName || "",
        chapters: [],
      };
      byUnit.set(unitKey, unit);
      units.push(unit);
    }
    if (hasChapter) {
      const unit = byUnit.get(unitKey);
      const chapterKey = keyOf(sess.chapterNumber, sess.chapterName);
      if (!unit.chapters.some((chapter) => keyOf(chapter.number, chapter.name) === chapterKey)) {
        unit.chapters.push({
          number: String(sess.chapterNumber || ""),
          name: sess.chapterName || "",
        });
      }
    }
  });
  return units;
};

const mergeOutline = (outline = [], extra = []) => {
  const next = (Array.isArray(outline) ? outline : []).map((unit) => ({
    number: unit.number || "",
    name: unit.name || "",
    chapters: Array.isArray(unit.chapters)
      ? unit.chapters.map((chapter) => ({ number: chapter.number || "", name: chapter.name || "" }))
      : [],
  }));
  (extra || []).forEach((unit) => {
    const unitKey = keyOf(unit.number, unit.name);
    let existing = next.find((item) => keyOf(item.number, item.name) === unitKey);
    if (!existing) {
      existing = { number: unit.number || "", name: unit.name || "", chapters: [] };
      next.push(existing);
    }
    (unit.chapters || []).forEach((chapter) => {
      const chapterKey = keyOf(chapter.number, chapter.name);
      if (!existing.chapters.some((item) => keyOf(item.number, item.name) === chapterKey)) {
        existing.chapters.push({ number: chapter.number || "", name: chapter.name || "" });
      }
    });
  });
  return next;
};

/* ---------------------------------------------------------------
   Small building blocks
---------------------------------------------------------------- */
const IconTile = ({ children, tint, ink, size = 40 }) => {
  return (
    <div
      style={{
        width: size, height: size, borderRadius: size * 0.32,
        background: tint, color: ink, display: "flex", alignItems: "center",
        justifyContent: "center", flexShrink: 0, fontSize: size * 0.42, fontWeight: 700,
      }}
    >
      {children}
    </div>
  );
};

const StatusPill = ({ status }) => {
  const s = STATUS_STYLE[status] || STATUS_STYLE.Scheduled;
  return (
    <span
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px",
        borderRadius: 999, background: s.bg, color: s.fg, fontSize: 12, fontWeight: 600,
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: 999, background: s.dot }} />
      {status}
    </span>
  );
};

const Toast = ({ toast }) => {
  if (!toast) return null;
  const good = toast.type === "success";
  return createPortal(
    <div
      style={{
        position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)",
        background: good ? "#065f46" : "#7f1d1d", color: "#fff", padding: "10px 18px",
        borderRadius: 12, fontSize: 13, fontWeight: 600, boxShadow: "0 6px 20px rgba(0,0,0,0.15)",
        zIndex: 10100, maxWidth: 360, textAlign: "center",
      }}
    >
      {toast.message}
    </div>,
    document.body
  );
};

/* ---------------------------------------------------------------
   Main component
---------------------------------------------------------------- */
const AcademicCoordinatorMockup = () => {
  const [sessions, setSessions] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState(null); // 'create' | 'activity'
  const [createStep, setCreateStep] = useState(0);
  const [editingSession, setEditingSession] = useState(null);
  const [savingSession, setSavingSession] = useState(false);
  const [referOpen, setReferOpen] = useState(false);
  const [referSaving, setReferSaving] = useState(false);
  const [assignTargets, setAssignTargets] = useState([]);
  const [pickedIds, setPickedIds] = useState(() => new Set());
  const [activityTypes, setActivityTypes] = useState([]);
  const [typesLoading, setTypesLoading] = useState(true);
  const [courses, setCourses] = useState([]);
  const [selectedCourseId, setSelectedCourseId] = useState(() => sessionStorage.getItem(COURSE_STORAGE_KEY) || "");
  const [incomingBatchId] = useState(() => new URLSearchParams(window.location.search).get("batchId") || "");
  const [toast, setToast] = useState(null);
  const persistTimer = useRef(null);
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;
  const bucketUrl = process.env.REACT_APP_MIPIE_BUCKET_URL;
  const [permissions, setPermissions] = useState();
  const [user] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("user") || "{}");
    } catch (_) {
      return {};
    }
  });
  const token = user?.token;
  const [outline, setOutline] = useState([]);
  const [outlineModal, setOutlineModal] = useState(null); // { kind: 'unit' | 'chapter', ... }
  const [preset, setPreset] = useState(null);
  const [savingResources, setSavingResources] = useState(false);
  const [courseTots, setCourseTots] = useState([]);
  const [totLibrary, setTotLibrary] = useState(null);
  const [savingTot, setSavingTot] = useState(false);


  const updatedPermission = async () => {
    try {
      const respose = await axios.get(`${backendUrl}/college/permission`, {
        headers: { 'x-auth': token }
      });
      if (respose.data.status) {
        setPermissions(respose.data.permissions);
      }
    } catch (error) {
      console.error('Error fetching permissions:', error);
    }
  }

  useEffect(() => {
    console.log('user', user)
    console.log("permissions", permissions)
  }, [permissions])
  useEffect(() => {
    if (!selectedCourseId) {
      setOutline([]);
      return;
    }
    const course = courses.find((item) => String(item._id) === String(selectedCourseId));
    const fromCourse = Array.isArray(course?.syllabusOutline) ? course.syllabusOutline : [];
    const merged = mergeOutline(loadOutline(selectedCourseId), fromCourse);
    setOutline(merged);
    saveOutline(selectedCourseId, merged);
  }, [selectedCourseId, courses]);

  useEffect(() => {
    const token = getAuthToken();
    if (!token || !BACKEND_URL) return undefined;
    axios.get(`${BACKEND_URL}/college/permission`, {
      headers: { "x-auth": token },
    }).then((res) => {
      if (res.data.status) setPermissions(res.data.permissions);
    }).catch((err) => {
      console.error("Failed to load academic coordinator permissions", err);
    });
    return undefined;
  }, []);

  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600&display=swap";
    document.head.appendChild(link);
    return () => document.head.removeChild(link);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const token = getAuthToken();
      if (!token) {
        if (!cancelled) {
          setCourses([]);
          setActivityTypes([]);
          setSessions([]);
          setTypesLoading(false);
        }
        return;
      }
      try {
        const courseRows = await fetchCoursesApi(token);
        if (cancelled) return;
        setCourses(courseRows);
        const params = new URLSearchParams(window.location.search);
        const queryCourseId = params.get("courseId") || "";
        const querySessionId = params.get("sessionId") || "";
        const storedCourseId = sessionStorage.getItem(COURSE_STORAGE_KEY) || "";
        const preferredCourseId = queryCourseId || storedCourseId;
        const validStored = courseRows.some((course) => String(course._id) === preferredCourseId);
        const nextCourseId = validStored
          ? preferredCourseId
          : (courseRows[0] ? String(courseRows[0]._id) : "");
        if (nextCourseId !== selectedCourseId) {
          setSelectedCourseId(nextCourseId);
          setPickedIds(new Set());
        }
        if (nextCourseId) sessionStorage.setItem(COURSE_STORAGE_KEY, nextCourseId);
        if (!nextCourseId) {
          setActivityTypes([]);
          setSessions([]);
          setTypesLoading(false);
          return;
        }
        const [types, sessionRows, totRows] = await Promise.all([
          fetchActivityTypesApi(token, nextCourseId),
          fetchSessionsApi(token, nextCourseId),
          fetchCourseTotsApi(token, nextCourseId),
        ]);
        if (!cancelled) {
          const mapped = sessionRows.map(mapApiSessionToUi);
          setActivityTypes(types);
          setSessions(mapped);
          setCourseTots(totRows);
          if (nextCourseId) {
            const courseRow = courseRows.find((course) => String(course._id) === String(nextCourseId));
            const fromCourse = Array.isArray(courseRow?.syllabusOutline) ? courseRow.syllabusOutline : [];
            const mergedOutline = mergeOutline(
              mergeOutline(loadOutline(nextCourseId), fromCourse),
              outlineFromSessions(mapped)
            );
            saveOutline(nextCourseId, mergedOutline);
            setOutline(mergedOutline);
          }
          if (querySessionId && mapped.some((session) => session.id === String(querySessionId))) {
            setSelectedId(String(querySessionId));
          }
        }
      } catch (err) {
        console.error("Failed to load academic coordinator data", err);
        if (!cancelled) {
          setActivityTypes([]);
          setSessions([]);
          setToast({ type: "error", message: err.response?.data?.message || "Failed to load data" });
        }
      } finally {
        if (!cancelled) setTypesLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(persistTimer.current);
    };
  }, []);

  const persistActivityTypes = useCallback(async (nextTypes) => {
    const token = getAuthToken();
    if (!token) {
      setToast({ type: "error", message: "Please sign in to save activity types" });
      return;
    }
    if (!selectedCourseId) {
      setToast({ type: "error", message: "Select a course first" });
      return;
    }
    try {
      const saved = await saveActivityTypesApi(token, selectedCourseId, nextTypes);
      setActivityTypes(saved);
    } catch (err) {
      console.error("Failed to save activity types", err);
      setToast({ type: "error", message: err.response?.data?.message || "Failed to save activity types" });
    }
  }, [selectedCourseId]);

  const handleActivityTypesChange = useCallback((nextTypes, options = {}) => {
    const persistNow = options.persist !== false;
    setActivityTypes(nextTypes);
    clearTimeout(persistTimer.current);
    if (persistNow) {
      persistActivityTypes(nextTypes);
    } else {
      persistTimer.current = setTimeout(() => persistActivityTypes(nextTypes), 450);
    }
  }, [persistActivityTypes]);

  const saveCourseResources = async (payload) => {
    const token = getAuthToken();
    if (!token) {
      setToast({ type: "error", message: "Please sign in to save resources" });
      return;
    }
    if (!selectedCourseId || savingResources) {
      if (!selectedCourseId) setToast({ type: "error", message: "Select a course first" });
      return;
    }
    setSavingResources(true);
    try {
      const res = await axios.patch(
        `${BACKEND_URL}/college/courses/${selectedCourseId}/required-resources`,
        payload,
        { headers: authHeaders(token) }
      );
      const data = res.data?.data || {};
      setCourses((prev) => prev.map((course) => (
        String(course._id) === String(selectedCourseId)
          ? {
              ...course,
              classResourcesRequired: data.classResourcesRequired || [],
              labResourcesRequired: data.labResourcesRequired || [],
            }
          : course
      )));
      setToast({ type: "success", message: "Resources saved" });
      setModal(null);
    } catch (err) {
      console.error("Failed to save course resources", err);
      setToast({ type: "error", message: err.response?.data?.message || "Failed to save resources" });
    } finally {
      setSavingResources(false);
    }
  };

  const display = { fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" };
  const body = { fontFamily: "'Inter', system-ui, sans-serif" };

  useEffect(() => {
    if (!selectedId) return undefined;
    const row = document.querySelector(`[data-ac-session="${CSS.escape(String(selectedId))}"]`);
    row?.scrollIntoView({ block: "center" });
    return undefined;
  }, [selectedId, sessions]);

  const selected = sessions.find((s) => s.id === selectedId) || null;
  const selectedCourse = useMemo(
    () => courses.find((course) => String(course._id) === String(selectedCourseId)) || null,
    [courses, selectedCourseId]
  );
  const courseStructure = useMemo(
    () => normalizeCourseStructure(selectedCourse?.courseStructure),
    [selectedCourse]
  );

  const distribution = useMemo(() => {
    const counts = {};
    sessions.forEach((s) => (s.activityIds || []).forEach((id) => (counts[id] = (counts[id] || 0) + 1)));
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    return (activityTypes || [])
      .map((a) => ({ ...a, count: counts[a.id] || 0, pct: ((counts[a.id] || 0) / total) * 100 }))
      .filter((a) => a.count > 0);
  }, [sessions, activityTypes]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (search && !(s.name.toLowerCase().includes(search.toLowerCase()))) return false;
      return true;
    });
  }, [sessions, search]);

  const tree = useMemo(
    () => buildSyllabusTree(outline, filteredSessions, Boolean(search)),
    [outline, filteredSessions, search]
  );


  const openCreate = (existing, presetArg = null) => {
    if (!selectedCourseId) {
      setToast({ type: "error", message: "Select a course first" });
      return;
    }
    setEditingSession(existing || null);
    setPreset(presetArg);
    setCreateStep(presetArg ? 1 : 0);
    setModal("create");
  };

  const saveSession = async (draft) => {
    const token = getAuthToken();
    if (!token) {
      setToast({ type: "error", message: "Please sign in to save sessions" });
      return;
    }
    if (!selectedCourseId) {
      setToast({ type: "error", message: "Select a course first" });
      return;
    }
    if (!draft?.title?.trim()) {
      setToast({ type: "error", message: "Please enter a session name" });
      return;
    }
    setSavingSession(true);
    try {
      // Edit keeps the session's existing TOT / TLM; a new session starts without them.
      const base = editingSession?.id
        ? buildSessionPayload(editingSession, activityTypes)
        : EMPTY_SESSION_ADDONS;
      const merged = { ...base, ...draft };
      const payload = {
        ...merged,
        course: selectedCourseId,
        activityIds: (merged.sessionActivities || []).map((item) => item.id).filter(Boolean),
      };
      const saved = editingSession?.id
        ? await updateSessionApi(token, editingSession.id, payload)
        : await createSessionApi(token, payload);
      const mapped = mapApiSessionToUi(saved);
      setSessions((prev) => {
        const exists = prev.some((s) => s.id === mapped.id);
        return exists ? prev.map((s) => (s.id === mapped.id ? mapped : s)) : [...prev, mapped];
      });
      setSelectedId(mapped.id);
      setModal(null);
      setToast({ type: "success", message: editingSession ? "Session plan updated" : "Session plan created" });
      const types = await fetchActivityTypesApi(token, selectedCourseId);
      setActivityTypes(types);
    } catch (err) {
      console.error("Failed to save session", err);
      setToast({ type: "error", message: err.response?.data?.message || err.message || "Failed to save session" });
    } finally {
      setSavingSession(false);
    }
  };

  const saveSessionAddon = async (values, message) => {
    const token = getAuthToken();
    if (!token || !selected?.id) {
      setToast({ type: "error", message: "Select a session first" });
      return;
    }
    setSavingSession(true);
    try {
      const { tlmFiles, ...addonValues } = values || {};
      const base = buildSessionPayload(selected, activityTypes);
      const merged = { ...base, ...addonValues };
      const payload = {
        ...merged,
        course: selectedCourseId,
        activityIds: (merged.sessionActivities || []).map((item) => item.id).filter(Boolean),
      };
      let saved = await updateSessionApi(token, selected.id, payload);
      const files = (Array.isArray(tlmFiles) ? tlmFiles : []).filter((row) => row?.file && row.id && row.field);
      for (const row of files) {
        const form = new FormData();
        form.append("file", row.file);
        const res = await axios.post(
          `${BACKEND_URL}/college/session-plans/${selected.id}/material-file/${row.field}/${encodeURIComponent(row.id)}`,
          form,
          { headers: authHeaders(token) }
        );
        if (!res.data?.status) throw new Error(res.data?.message || "Failed to upload file");
        saved = res.data.data;
      }
      const mapped = mapApiSessionToUi(saved);
      setSessions((prev) => prev.map((item) => (item.id === mapped.id ? mapped : item)));
      setModal(null);
      setToast({ type: "success", message });
    } catch (err) {
      console.error("Failed to save session details", err);
      setToast({ type: "error", message: err.response?.data?.message || err.message || "Failed to save" });
    } finally {
      setSavingSession(false);
    }
  };

  const openAssign = (targets) => {
    const list = (targets || []).filter((item) => item?.id);
    if (!list.length) {
      setToast({ type: "error", message: "Tick at least one session" });
      return;
    }
    setAssignTargets(list);
    setReferOpen(true);
  };

  const togglePicked = (id, on) => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const togglePickedMany = (ids, on) => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      (ids || []).forEach((id) => {
        if (on) next.add(id);
        else next.delete(id);
      });
      return next;
    });
  };

  const referSessions = async (trainer, batch) => {
    const token = getAuthToken();
    const list = assignTargets;
    if (!token || !list.length) {
      setToast({ type: "error", message: "Tick at least one session" });
      return;
    }
    if (!batch?.id) {
      setToast({ type: "error", message: "Select a batch" });
      return;
    }
    if (!trainer?.id) {
      setToast({ type: "error", message: "Select a trainer" });
      return;
    }
    setReferSaving(true);
    try {
      const results = await Promise.all(list.map(async (session) => {
        try {
          const keepProgress = session.status === "In Progress" || session.status === "Completed";
          const saved = await patchSessionApi(token, session.id, {
            fieldTrainerId: trainer.id,
            fieldTrainerName: trainer.name,
            workflowStatus: keepProgress ? session.status : "Assigned",
            batch: batch.id,
            batchCode: batch.name,
          });
          return { ok: true, mapped: mapApiSessionToUi(saved) };
        } catch (err) {
          return {
            ok: false,
            id: session.id,
            name: session.name || "Session",
            message: err.response?.data?.message || err.message || "Failed to assign session",
          };
        }
      }));
      const savedRows = results.filter((row) => row.ok).map((row) => row.mapped);
      const failed = results.filter((row) => !row.ok);
      if (savedRows.length) {
        const savedById = new Map(savedRows.map((row) => [row.id, row]));
        setSessions((prev) => prev.map((item) => savedById.get(item.id) || item));
        setPickedIds((prev) => {
          const next = new Set(prev);
          savedRows.forEach((row) => next.delete(row.id));
          return next;
        });
      }
      if (!failed.length) {
        setReferOpen(false);
        setAssignTargets([]);
        setToast({
          type: "success",
          message: list.length === 1
            ? `Session assigned to ${trainer.name} for ${batch.name}`
            : `${savedRows.length} sessions assigned to ${trainer.name} for ${batch.name}`,
        });
      } else if (savedRows.length) {
        setAssignTargets(list.filter((session) => failed.some((row) => row.id === session.id)));
        setToast({
          type: "error",
          message: `Assigned ${savedRows.length} of ${list.length}. ${failed[0].name}: ${failed[0].message}`,
        });
      } else {
        setToast({ type: "error", message: failed[0].message });
      }
    } finally {
      setReferSaving(false);
    }
  };

  const deleteSession = async (id) => {
    const session = sessions.find((item) => item.id === id);
    const name = session?.name || "this session";
    const confirmMessage = sessionIsLocked(session)
      ? `This session is already assigned. Do you really want to delete "${name}"?`
      : `Delete "${name}"?`;
    if (!window.confirm(confirmMessage)) return;
    const token = getAuthToken();
    if (!token) {
      setToast({ type: "error", message: "Please sign in to delete sessions" });
      return;
    }
    try {
      await deleteSessionApi(token, id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setPickedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      if (selectedId === id) setSelectedId(null);
      setToast({ type: "success", message: "Session plan deleted" });
    } catch (err) {
      console.error("Failed to delete session", err);
      setToast({ type: "error", message: err.response?.data?.message || "Failed to delete session" });
    }
  };

  const mergeSavedSessions = (rows = []) => {
    const mapped = (Array.isArray(rows) ? rows : []).map(mapApiSessionToUi);
    if (!mapped.length) return;
    const byId = new Map(mapped.map((row) => [row.id, row]));
    setSessions((prev) => prev.map((item) => byId.get(item.id) || item));
  };

  const upsertCourseTot = (tot) => {
    if (!tot?.id) return;
    setCourseTots((prev) => {
      const exists = prev.some((item) => item.id === tot.id);
      return exists ? prev.map((item) => (item.id === tot.id ? tot : item)) : [...prev, tot];
    });
  };

  const saveSharedTot = async (draft) => {
    const token = getAuthToken();
    if (!token) {
      setToast({ type: "error", message: "Please sign in to save a TOT" });
      return;
    }
    if (!selectedCourseId || savingTot) return;
    setSavingTot(true);
    try {
      const res = await saveCourseTotApi(token, selectedCourseId, draft);
      upsertCourseTot(res.data);
      mergeSavedSessions(res.sessions);
      if (draft?.id) {
        setTotLibrary({ view: "list" });
        setToast({ type: "success", message: res.message || "TOT updated" });
      } else {
        setTotLibrary({ view: "assign", tot: res.data, sessionIds: totLibrary?.sessionIds || [] });
        setToast({ type: "success", message: "TOT saved. Choose the sessions that should use it." });
      }
    } catch (err) {
      console.error("Failed to save shared TOT", err);
      setToast({ type: "error", message: err.response?.data?.message || err.message || "Failed to save TOT" });
    } finally {
      setSavingTot(false);
    }
  };

  const applySharedTot = async (tot, sessionIds, mode) => {
    const token = getAuthToken();
    if (!token || !tot?.id || savingTot) return;
    setSavingTot(true);
    try {
      const res = await assignCourseTotApi(token, tot.id, sessionIds, mode);
      upsertCourseTot(res.data);
      mergeSavedSessions(res.sessions);
      setTotLibrary(null);
      setToast({ type: "success", message: res.message || "TOT assigned" });
    } catch (err) {
      console.error("Failed to assign shared TOT", err);
      setToast({ type: "error", message: err.response?.data?.message || err.message || "Failed to assign TOT" });
    } finally {
      setSavingTot(false);
    }
  };

  const deleteSharedTot = async (tot) => {
    const token = getAuthToken();
    if (!token || !tot?.id || savingTot) return;
    if (!window.confirm(`Delete "${tot.name}"? Sessions keep the questions already copied onto them.`)) return;
    setSavingTot(true);
    try {
      const res = await deleteCourseTotApi(token, tot.id);
      setCourseTots((prev) => prev.filter((item) => item.id !== tot.id));
      mergeSavedSessions(res.sessions);
      setToast({ type: "success", message: "TOT deleted" });
    } catch (err) {
      console.error("Failed to delete shared TOT", err);
      setToast({ type: "error", message: err.response?.data?.message || err.message || "Failed to delete TOT" });
    } finally {
      setSavingTot(false);
    }
  };

  /* ---- syllabus outline: units -> chapters -> sessions ---- */
  const fullTree = () => buildSyllabusTree(outline, sessions, false);

  const persistOutline = (next) => {
    setOutline(next);
    if (!selectedCourseId) return;
    saveOutline(selectedCourseId, next);
    const token = getAuthToken();
    if (!token) return;
    axios.patch(
      `${BACKEND_URL}/college/courses/${selectedCourseId}/syllabus-outline`,
      { outline: next },
      { headers: authHeaders(token) }
    ).then((res) => {
      const saved = Array.isArray(res.data?.data) ? res.data.data : next;
      setCourses((prev) => prev.map((course) => (
        String(course._id) === String(selectedCourseId)
          ? { ...course, syllabusOutline: saved }
          : course
      )));
    }).catch((err) => {
      console.error("Failed to save syllabus outline", err);
    });
  };

  const openAddUnit = () => {
    const units = fullTree().filter((u) => u.key !== "|");
    setOutlineModal({ kind: "unit", suggestedNumber: nextNumberFrom(units) });
  };

  const openAddChapter = (unitNode) => {
    const full = fullTree().find((u) => u.key === unitNode.key) || unitNode;
    setOutlineModal({
      kind: "chapter",
      unitKey: full.key,
      parentLabel: full.key === "|" ? "" : unitLabel(full),
      suggestedNumber: nextNumberFrom(full.chapters),
    });
  };

  const openAddSession = (unitNode, chapterNode) => {
    const full = fullTree().find((u) => u.key === unitNode.key) || unitNode;
    const fullChapter = chapterNode ? full.chapters.find((c) => c.key === chapterNode.key) || chapterNode : null;
    const siblings = fullChapter ? fullChapter.sessions : full.sessions;
    openCreate(null, {
      unitNumber: full.number,
      unitName: full.name,
      chapterNumber: fullChapter?.number || "",
      chapterName: fullChapter?.name || "",
      sessionNumber: siblings.length ? nextNumberFrom(siblings) : "1",
    });
  };

  const addUnit = ({ number, name }) => {
    const key = keyOf(number, name);
    if (fullTree().some((u) => u.key === key)) {
      setToast({ type: "error", message: "This unit already exists" });
      return;
    }
    persistOutline([...outline, { number, name, chapters: [] }]);
    setOutlineModal(null);
    setToast({ type: "success", message: "Unit added" });
  };

  const addChapter = (unitKey, { number, name }) => {
    const unitNode = fullTree().find((u) => u.key === unitKey);
    const chapterKey = keyOf(number, name);
    if (unitNode?.chapters.some((c) => c.key === chapterKey)) {
      setToast({ type: "error", message: "This chapter already exists in the unit" });
      return;
    }
    const inOutline = outline.some((u) => keyOf(u.number, u.name) === unitKey);
    const next = inOutline
      ? outline.map((u) =>
          keyOf(u.number, u.name) === unitKey
            ? { ...u, chapters: [...(u.chapters || []), { number, name }] }
            : u
        )
      : [
          ...outline,
          { number: unitNode?.number || "", name: unitNode?.name || "", chapters: [{ number, name }] },
        ];
    persistOutline(next);
    setOutlineModal(null);
    setToast({ type: "success", message: "Chapter added" });
  };

  const removeOutlineUnit = (unitKey) => {
    persistOutline(outline.filter((u) => keyOf(u.number, u.name) !== unitKey));
  };

  const removeOutlineChapter = (unitKey, chapterKey) => {
    persistOutline(
      outline.map((u) =>
        keyOf(u.number, u.name) === unitKey
          ? { ...u, chapters: (u.chapters || []).filter((c) => keyOf(c.number, c.name) !== chapterKey) }
          : u
      )
    );
  };

  const showNewPlan = !courseStructure.unit && !courseStructure.chapter;
  const canAssignTrainer =
    permissions?.permission_type === "Admin" ||
    (permissions?.permission_type === "Custom" && permissions?.custom_permissions?.can_be_senior_trainer);
  const pickedSessions = sessions.filter((session) => pickedIds.has(session.id));

  const isCustom = permissions?.permission_type === "Custom";
  const canOpenSessionScreen =
    permissions?.permission_type === "Admin" ||
    (isCustom && (
      hasAcademicCoordinatorFlag(permissions?.custom_permissions) ||
      permissions?.custom_permissions?.can_be_senior_trainer
    ));

  if (permissions && !canOpenSessionScreen) {
    return (
      <div style={{ ...body, background: T.page, minHeight: 600, borderRadius: 16, padding: 48, textAlign: "center", color: T.ink }}>
        <div style={{ fontSize: 32, marginBottom: 12 }}>🔒</div>
        <div style={{ ...display, fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Access denied</div>
        <div style={{ color: T.mute }}>
          You need <strong>Academic Coordinator</strong>, <strong>MIS</strong>, or <strong>Senior Trainer</strong> permission (or Admin) to use this module.
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        ...body, background: T.page, minHeight: 600, borderRadius: 16, position: "relative",
        color: T.ink, display: "flex", flexDirection: "column", overflow: "hidden",
      }}
    >
      <style>{`
        .ac-card-btn { transition: transform 150ms ease, border-color 150ms ease; cursor: pointer; }
        .ac-card-btn:hover { transform: translateY(-2px); border-color: ${T.coral} !important; }
        .ac-toc-row:hover { background: #fbeef1 !important; }
        .ac-pill-btn { transition: background 120ms ease, color 120ms ease; cursor: pointer; }
        .ac-input { border: 1px solid ${T.line}; border-radius: 12px; padding: 10px 12px; font-size: 14px; font-family: inherit; outline: none; width: 100%; box-sizing: border-box; }
        .ac-input:focus { border-color: ${T.coral}; }
        .ac-marks-input { -moz-appearance: textfield; appearance: textfield; }
        .ac-marks-input::-webkit-outer-spin-button,
        .ac-marks-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .ac-scroll::-webkit-scrollbar { width: 6px; }
        .ac-scroll::-webkit-scrollbar-thumb { background: #d8dee8; border-radius: 6px; }
        .ac-collapse-btn:hover { border-color: ${T.coral} !important; color: ${T.coral} !important; }
      `}</style>

      {/* HEADER */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 24px", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <IconTile tint={T.coralTint} ink={T.coral}>◐</IconTile>
          <div>
            <div style={{ ...display, fontSize: 19, fontWeight: 700 }}>Academic Coordinator</div>
          </div>
        </div>
      </div>

      {/* BODY */}
      <div style={{ flex: 1, padding: "0 24px 24px", overflow: "auto" }} className="ac-scroll">
        <Workspace
          display={display}
          distribution={distribution}
          search={search}
          setSearch={setSearch}
          tree={tree}
          courseStructure={courseStructure}
          showNewPlan={showNewPlan}
          onAddUnit={openAddUnit}
          onAddChapter={openAddChapter}
          onAddSession={openAddSession}
          onRemoveUnit={removeOutlineUnit}
          onRemoveChapter={removeOutlineChapter}
          onDeleteSession={deleteSession}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          selected={selected}
          activityTypes={activityTypes}
          onNewPlan={() => openCreate(null)}
          onEdit={() => openCreate(selected)}
          onDelete={() => deleteSession(selected.id)}
          onRefer={() => openAssign(selected ? [selected] : [])}
          onReferPicked={() => openAssign(pickedSessions)}
          pickedIds={pickedIds}
          pickedCount={pickedSessions.length}
          onTogglePick={togglePicked}
          onTogglePickedMany={togglePickedMany}
          canAssignTrainer={canAssignTrainer}
          permissions={permissions}
          onSetActivity={() => setModal("sessionActivity")}
          onAddTot={() => setModal("tot")}
          onOpenTotLibrary={() => setTotLibrary({ view: "list" })}
          onApplyTotPicked={() => setTotLibrary({ view: "pick", sessionIds: [...pickedIds] })}
          courseTotCount={courseTots.length}
          onAddTlm={() => setModal("tlm")}
          onManageResources={() => {
            if (!selectedCourseId) {
              setToast({ type: "error", message: "No course available" });
              return;
            }
            setModal("resources");
          }}
          resourceCount={
            countNamedResources(selectedCourse?.classResourcesRequired) +
            countNamedResources(selectedCourse?.labResourcesRequired)
          }
          onManageActivities={() => {
            if (!selectedCourseId) {
              setToast({ type: "error", message: "No course available" });
              return;
            }
            setModal("activity");
          }}
        />
      </div>

      {/* MODALS */}
      {modal === "create" && (
        <CreateModal
          display={display}
          step={createStep}
          setStep={setCreateStep}
          onClose={() => setModal(null)}
          onSave={saveSession}
          saving={savingSession}
          editing={editingSession}
          activityTypes={activityTypes}
          courseStructure={courseStructure}
          preset={preset}
        />
      )}
      {modal === "sessionActivity" && selected && (
        <SessionActivityModal
          display={display}
          session={selected}
          activityTypes={activityTypes}
          saving={savingSession}
          onClose={() => setModal(null)}
          onManage={() => setModal("activity")}
          onSave={(values) => saveSessionAddon(values, "Activity type saved")}
        />
      )}
      {modal === "tot" && selected && (
        <TotModal
          display={display}
          session={selected}
          saving={savingSession}
          onClose={() => setModal(null)}
          onSave={(values) => saveSessionAddon(values, values.includeTot ? "TOT saved" : "TOT removed")}
        />
      )}
      {modal === "tlm" && selected && (
        <TlmModal
          display={display}
          session={selected}
          saving={savingSession}
          onClose={() => setModal(null)}
          onSave={(values) => saveSessionAddon(values, "TLM saved")}
        />
      )}
      {modal === "activity" && (
        <ActivityModal
          display={display}
          types={activityTypes}
          loading={typesLoading}
          onChange={handleActivityTypesChange}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "resources" && (
        <CourseResourcesModal
          display={display}
          course={selectedCourse}
          saving={savingResources}
          onClose={() => { if (!savingResources) setModal(null); }}
          onSave={saveCourseResources}
        />
      )}

      {totLibrary && (
        <TotLibraryModal
          display={display}
          library={totLibrary}
          tots={courseTots}
          sessions={sessions}
          saving={savingTot}
          onClose={() => { if (!savingTot) setTotLibrary(null); }}
          onChangeView={setTotLibrary}
          onSave={saveSharedTot}
          onDelete={deleteSharedTot}
          onApply={applySharedTot}
        />
      )}

      {referOpen && assignTargets.length > 0 && (
        <ReferSessionModal
          sessions={assignTargets}
          courseId={selectedCourseId}
          preferredBatchId={incomingBatchId}
          saving={referSaving}
          onClose={() => { if (!referSaving) { setReferOpen(false); setAssignTargets([]); } }}
          onConfirm={referSessions}
        />
      )}

      {outlineModal && (
        <OutlineModal
          kind={outlineModal.kind}
          parentLabel={outlineModal.parentLabel}
          suggestedNumber={outlineModal.suggestedNumber}
          onClose={() => setOutlineModal(null)}
          onSave={(values) =>
            outlineModal.kind === "unit"
              ? addUnit(values)
              : addChapter(outlineModal.unitKey, values)
          }
        />
      )}

      <Toast toast={toast} />
    </div>
  );
};

/* ---------------------------------------------------------------
   Workspace (§5.3–5.8)
---------------------------------------------------------------- */
const Workspace = (props) => {
  const {
    display, distribution, search, setSearch, tree, courseStructure, showNewPlan,
    onAddUnit, onAddChapter, onAddSession, onRemoveUnit, onRemoveChapter, onDeleteSession,
    selectedId, setSelectedId, selected, activityTypes, onNewPlan, onEdit,
    onDelete, onRefer, onReferPicked, pickedIds, pickedCount, onTogglePick, onTogglePickedMany,
    canAssignTrainer, permissions, onSetActivity, onAddTot, onAddTlm, onManageActivities,
    onManageResources, resourceCount, onOpenTotLibrary, onApplyTotPicked, courseTotCount = 0,
  } = props;

  return (
    <div>
      {/* Toolbar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
        <div style={{ display: "flex", gap: 8, position: "relative" }}>
          <button
            onClick={onManageResources}
            style={{ height: 40, padding: "0 16px", borderRadius: 999, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, color: T.ink, cursor: "pointer" }}
          >
            Class & lab resources{resourceCount > 0 ? ` (${resourceCount})` : ""}
          </button>
          <button
            onClick={onOpenTotLibrary}
            style={{ height: 40, padding: "0 16px", borderRadius: 999, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, color: T.ink, cursor: "pointer" }}
          >
            TOT library{courseTotCount > 0 ? ` (${courseTotCount})` : ""}
          </button>
          <button
            onClick={onManageActivities}
            style={{ height: 40, padding: "0 16px", borderRadius: 999, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, color: T.ink, cursor: "pointer" }}
          >
            Activity types
          </button>
          {showNewPlan && (
            <button
              onClick={onNewPlan}
              style={{ height: 40, padding: "0 18px", borderRadius: 999, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
            >
              + New plan
            </button>
          )}
        </div>
      </div>

      {/* Color distribution */}
      <div style={{ marginBottom: 18 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: T.ink, marginBottom: 12 }}>📋 Activity Plan</div>
        <div style={{ display: "flex", height: 10, borderRadius: 8, overflow: "hidden", marginBottom: 10 }}>
          {distribution.map((d) => (
            <div key={d.id} style={{ width: `${d.pct}%`, background: d.color }} />
          ))}
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          {distribution.map((d) => (
            <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: T.ink, background: T.page, padding: "8px 12px", borderRadius: 8 }}>
              <span style={{ width: 10, height: 10, borderRadius: 999, background: d.color }} />
              <span style={{ fontWeight: 600 }}>{d.name}</span>
              <span style={{ color: T.mute, fontSize: 12 }}>({d.count})</span>
            </div>
          ))}
        </div>
      </div>

      {/* Search */}
      <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: "1 1 220px", minWidth: 200 }}>
          <input
            className="ac-input"
            placeholder="Search sessions"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 34, height: 20 }}
          />
          <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: T.mute, fontSize: 13 }}>⌕</span>
        </div>
      </div>

      {/* Master-detail */}
      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 0.9fr", gap: 16 }}>
        <TocPanel
          display={display}
          tree={tree}
          courseStructure={courseStructure}
          searching={Boolean(search)}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          onCreateFirst={onNewPlan}
          onAddUnit={onAddUnit}
          onAddChapter={onAddChapter}
          onAddSession={onAddSession}
          onRemoveUnit={onRemoveUnit}
          onRemoveChapter={onRemoveChapter}
          onDeleteSession={onDeleteSession}
          activityTypes={activityTypes || []}
          pickedIds={pickedIds}
          onTogglePick={onTogglePick}
          onToggleMany={onTogglePickedMany}
          onAssignPicked={onReferPicked}
          onApplyTotPicked={onApplyTotPicked}
          canAssign={canAssignTrainer}
        />
        <DetailPanel
          display={display}
          session={selected}
          onEdit={onEdit}
          onDelete={onDelete}
          onRefer={onRefer}
          onReferPicked={onReferPicked}
          pickedCount={pickedCount}
          permissions={permissions}
          onSetActivity={onSetActivity}
          onAddTot={onAddTot}
          onAddTlm={onAddTlm}
          activityTypes={activityTypes}
        />
      </div>
    </div>
  );
};

const TickBox = ({ checked, indeterminate = false, title, onChange }) => (
  <input
    type="checkbox"
    checked={checked}
    ref={(el) => { if (el) el.indeterminate = Boolean(indeterminate) && !checked; }}
    title={title}
    aria-label={title}
    onClick={(e) => e.stopPropagation()}
    onChange={(e) => onChange(e.target.checked)}
    style={{ width: 16, height: 16, margin: 0, accentColor: T.coral, cursor: "pointer", flexShrink: 0 }}
  />
);

const sessionIsLocked = (session) =>
  session?.status === "Assigned" || session?.status === "In Progress" || session?.status === "Completed";

const SessionRow = ({ s, selectedId, setSelectedId, activityTypes = [], picked = false, onTogglePick, onDelete }) => {
  const isSel = selectedId === s.id;
  const barColor = activityTypes.find((a) => a.id === (s.activityIds || [])[0])?.color || T.mute;
  return (
    <div
      className="ac-toc-row"
      data-ac-session={s.id}
      onClick={() => setSelectedId(s.id)}
      style={{
        display: "flex", alignItems: "center", gap: 10, padding: "9px 10px 9px 8px",
        borderRadius: 10, cursor: "pointer", marginBottom: 2,
        background: isSel ? "#fdeef1" : picked ? "#fff7f9" : "transparent",
        borderLeft: isSel ? `3px solid ${T.coral}` : "3px solid transparent",
      }}
    >
      {onTogglePick && (
        <TickBox
          checked={picked}
          title={picked ? "Untick session" : "Tick session"}
          onChange={(on) => onTogglePick(s.id, on)}
        />
      )}
      {onDelete && (
        <RowAction
          danger
          title="Delete session"
          onClick={() => onDelete(s.id)}
        >
          ×
        </RowAction>
      )}
      <span style={{ width: 5, height: 22, borderRadius: 3, background: barColor, flexShrink: 0 }} />
      <span style={{ fontSize: 12, color: T.mute, width: 18, flexShrink: 0 }}>{s.number ? String(s.number).padStart(2, "0") : "—"}</span>
      <span style={{ fontSize: 13, fontWeight: 500, flex: 1 }}>{s.name}</span>
      {s.tot && (
        <span style={{ fontSize: 10, fontWeight: 700, background: T.mintTint, color: T.mint, padding: "2px 7px", borderRadius: 999 }}>TOT</span>
      )}
      <span style={{ width: 7, height: 7, borderRadius: 999, background: STATUS_STYLE[s.status].dot, flexShrink: 0 }} />
    </div>
  );
};

const RowAction = ({ title, onClick, danger = false, label = "", disabled = false, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    disabled={disabled}
    onClick={(e) => { e.stopPropagation(); if (!disabled) onClick(); }}
    style={{
      height: 24, minWidth: 24, borderRadius: 999, border: "none", cursor: disabled ? "not-allowed" : "pointer", flexShrink: 0,
      display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
      fontSize: label ? 12 : 15, fontWeight: 700, lineHeight: 1,
      padding: label ? "0 10px" : 0, whiteSpace: "nowrap",
      background: danger ? "#fee2e2" : T.coralTint, color: danger ? "#b91c1c" : T.coral,
      opacity: disabled ? 0.45 : 1,
    }}
  >
    {children}
    {label && <span>{label}</span>}
  </button>
);

const Chevron = ({ open }) => (
  <span
    style={{
      display: "inline-block", width: 14, flexShrink: 0, fontSize: 11, color: T.mute,
      transform: open ? "rotate(90deg)" : "none", transition: "transform 120ms ease",
    }}
  >
    ▸
  </span>
);

// Explicit, visible collapse / expand button for a unit or chapter row.
const CollapseBtn = ({ open, onClick, title, disabled = false }) => (
  <button
    type="button"
    className="ac-collapse-btn"
    title={title}
    aria-label={title}
    aria-expanded={open}
    disabled={disabled}
    onClick={(e) => { e.stopPropagation(); onClick(); }}
    style={{
      height: 24, padding: "0 10px", borderRadius: 999, border: `1px solid ${T.line}`,
      background: "#fff", color: T.mute, fontSize: 12, fontWeight: 600,
      cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1,
      display: "flex", alignItems: "center", gap: 4, flexShrink: 0, whiteSpace: "nowrap",
      transition: "border-color 120ms ease, color 120ms ease",
    }}
  >
    <span
      style={{
        display: "inline-block", fontSize: 10,
        transform: open ? "rotate(90deg)" : "none", transition: "transform 120ms ease",
      }}
    >
      ▸
    </span>
    {open ? "Collapse" : "Expand"}
  </button>
);

const countSessions = (node) =>
  (node.sessions || []).length + (node.chapters || []).reduce((sum, c) => sum + c.sessions.length, 0);

const nodeSessionIds = (node) => [
  ...(node.sessions || []).map((session) => session.id),
  ...(node.chapters || []).flatMap((chapter) => (chapter.sessions || []).map((session) => session.id)),
];

const pickStateFor = (ids, pickedIds) => {
  const count = ids.filter((id) => pickedIds?.has(id)).length;
  return {
    checked: ids.length > 0 && count === ids.length,
    indeterminate: count > 0 && count < ids.length,
  };
};

const TocPanel = ({
  display, tree, courseStructure, searching, selectedId, setSelectedId, onCreateFirst,
  onAddUnit, onAddChapter, onAddSession, onRemoveUnit, onRemoveChapter, onDeleteSession, activityTypes = [],
  pickedIds, onTogglePick, onToggleMany, onAssignPicked, onApplyTotPicked, canAssign = false,
}) => {
  const [collapsed, setCollapsed] = useState({});
  const hasUnits = courseStructure?.unit === true;
  const hasChapters = courseStructure?.chapter === true;
  const empty = tree.length === 0;

  // Units and chapters start collapsed. `false` means the user expanded that row.
  // The "|" bucket has no header of its own, so it stays open and its chapters collapse instead.
  // While searching, everything stays open so matches are never hidden.
  const rowIsCollapsed = (key) => key !== "|" && collapsed[key] !== false;
  const isCollapsed = (key) => !searching && rowIsCollapsed(key);
  const toggleCollapsed = (key) =>
    setCollapsed((prev) => ({ ...prev, [key]: prev[key] === false }));
  const allKeys = tree.flatMap((u) => [u.key, ...u.chapters.map((c) => `${u.key}::${c.key}`)]);
  const allCollapsed = allKeys.length > 0 && allKeys.every(rowIsCollapsed);
  const toggleAll = () =>
    setCollapsed(Object.fromEntries(allKeys.map((k) => [k, !allCollapsed])));
  const topAddLabel = hasUnits ? "+ Unit" : hasChapters ? "+ Chapter" : null;

  const handleTopAdd = () => {
    if (hasUnits) {
      onAddUnit();
    } else {
      onAddChapter(tree.find((u) => u.key === "|") || { key: "|", number: "", name: "", chapters: [], sessions: [] });
    }
  };

  const emptyText = searching
    ? "No sessions match your search."
    : hasUnits
      ? "No units yet. Start by adding your first unit."
      : hasChapters
        ? "No chapters yet. Start by adding your first chapter."
        : "No sessions yet.";

  const emptyButton = hasUnits ? "Add first unit" : hasChapters ? "Add first chapter" : "Create first plan";
  const emptyAction = hasUnits || hasChapters ? handleTopAdd : onCreateFirst;

  const mutedNote = { fontSize: 12, color: T.mute, fontStyle: "italic", padding: "4px 8px" };

  return (
    <div style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 16, padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <div style={{ ...display, fontSize: 15, fontWeight: 700 }}>Syllabus</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {canAssign && pickedIds?.size > 0 && (
            <button
              type="button"
              onClick={onApplyTotPicked}
              style={{ height: 30, padding: "0 12px", borderRadius: 999, border: `1px solid ${T.line}`, background: "#fff", color: T.ink, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              Apply TOT {pickedIds.size}
            </button>
          )}
          {canAssign && pickedIds?.size > 0 && (
            <button
              type="button"
              onClick={onAssignPicked}
              style={{ height: 30, padding: "0 12px", borderRadius: 999, border: "none", background: T.coral, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              Assign {pickedIds.size}
            </button>
          )}
          {!empty && !searching && allKeys.length > 0 && (
            <button
              type="button"
              onClick={toggleAll}
              style={{ height: 30, padding: "0 12px", borderRadius: 999, border: `1px solid ${T.line}`, background: "#fff", color: T.ink, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
            >
              {allCollapsed ? "Expand all" : "Collapse all"}
            </button>
          )}
          {topAddLabel && (
            <button
              type="button"
              onClick={handleTopAdd}
              style={{ height: 30, padding: "0 12px", borderRadius: 999, border: "none", background: T.coralTint, color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              {topAddLabel}
            </button>
          )}
        </div>
      </div>

      {empty ? (
        <div style={{ textAlign: "center", padding: "40px 16px" }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>📘</div>
          <div style={{ fontSize: 13, color: T.mute, marginBottom: 14 }}>{emptyText}</div>
          {!searching && (
            <button
              onClick={emptyAction}
              style={{ border: "none", background: T.coral, color: "#fff", borderRadius: 999, padding: "9px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
            >
              {emptyButton}
            </button>
          )}
        </div>
      ) : (
        <div>
          {tree.map((unit) => {
            const isVirtual = unit.key === "|";
            const unitEmpty = unit.sessions.length === 0 && unit.chapters.length === 0;
            const unitIds = nodeSessionIds(unit);
            const unitPick = pickStateFor(unitIds, pickedIds);
            return (
              <div key={unit.key} style={{ marginBottom: 8 }}>
                {!isVirtual ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "10px 0 4px", borderTop: `1px solid ${T.line}`, paddingTop: 10 }}>
                    {canAssign && unitIds.length > 0 && (
                      <TickBox
                        checked={unitPick.checked}
                        indeterminate={unitPick.indeterminate}
                        title={unitPick.checked ? "Untick unit sessions" : "Tick unit sessions"}
                        onChange={(on) => onToggleMany(unitIds, on)}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => toggleCollapsed(unit.key)}
                      style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, border: "none", background: "transparent", padding: 0, cursor: "pointer", textAlign: "left", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: T.ink }}
                    >
                      <Chevron open={!isCollapsed(unit.key)} />
                      <span>{unitLabel(unit)}</span>
                      {isCollapsed(unit.key) && (
                        <span style={{ fontSize: 11, fontWeight: 600, color: T.mute }}>
                          ({countSessions(unit)} session{countSessions(unit) === 1 ? "" : "s"})
                        </span>
                      )}
                    </button>
                    {/* Unit collapse / expand button */}
                    <CollapseBtn
                      open={!isCollapsed(unit.key)}
                      disabled={searching}
                      title={isCollapsed(unit.key) ? "Expand unit" : "Collapse unit"}
                      onClick={() => toggleCollapsed(unit.key)}
                    />
                    {unitEmpty && !searching && (
                      <RowAction danger title="Remove unit" onClick={() => onRemoveUnit(unit.key)}>×</RowAction>
                    )}
                    {!searching && (
                      <RowAction
                        title={hasChapters ? "Add chapter" : "Add session"}
                        label={hasChapters ? "Add chapter" : "Add session"}
                        onClick={() => (hasChapters ? onAddChapter(unit) : onAddSession(unit, null))}
                      >
                        +
                      </RowAction>
                    )}
                  </div>
                ) : (
                  hasUnits && unit.sessions.length > 0 && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0" }}>
                      {canAssign && (
                        <TickBox
                          checked={unitPick.checked}
                          indeterminate={unitPick.indeterminate}
                          title={unitPick.checked ? "Untick sessions" : "Tick sessions"}
                          onChange={(on) => onToggleMany(unit.sessions.map((session) => session.id), on)}
                        />
                      )}
                      <div style={{ fontSize: 11, fontWeight: 700, color: T.mute, textTransform: "uppercase", letterSpacing: 0.3 }}>
                        Sessions without unit
                      </div>
                    </div>
                  )
                )}

                {!isCollapsed(unit.key) && unit.sessions.length > 0 && (
                  <div style={{ paddingLeft: isVirtual ? 0 : 10 }}>
                    {unit.sessions.map((s) => (
                      <SessionRow
                        key={s.id}
                        s={s}
                        selectedId={selectedId}
                        setSelectedId={setSelectedId}
                        activityTypes={activityTypes}
                        picked={Boolean(pickedIds?.has(s.id))}
                        onTogglePick={canAssign ? onTogglePick : undefined}
                        onDelete={onDeleteSession}
                      />
                    ))}
                  </div>
                )}

                {!isCollapsed(unit.key) && unit.chapters.map((chapter) => {
                  const chapterKey = `${unit.key}::${chapter.key}`;
                  const chapterIds = chapter.sessions.map((session) => session.id);
                  const chapterPick = pickStateFor(chapterIds, pickedIds);
                  return (
                    <div key={chapter.key} style={{ paddingLeft: isVirtual ? 0 : 10, marginBottom: 4 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "4px 0" }}>
                        {canAssign && chapterIds.length > 0 && (
                          <TickBox
                            checked={chapterPick.checked}
                            indeterminate={chapterPick.indeterminate}
                            title={chapterPick.checked ? "Untick chapter sessions" : "Tick chapter sessions"}
                            onChange={(on) => onToggleMany(chapterIds, on)}
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => toggleCollapsed(chapterKey)}
                          style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, border: "none", background: "transparent", padding: 0, cursor: "pointer", textAlign: "left", fontFamily: "inherit", fontSize: 12, fontWeight: 600, color: T.mute }}
                        >
                          <Chevron open={!isCollapsed(chapterKey)} />
                          <span>{chapterLabel(chapter)}</span>
                          {isCollapsed(chapterKey) && (
                            <span style={{ fontSize: 11, fontWeight: 600 }}>
                              ({chapter.sessions.length} session{chapter.sessions.length === 1 ? "" : "s"})
                            </span>
                          )}
                        </button>
                        {/* Chapter collapse / expand button */}
                        <CollapseBtn
                          open={!isCollapsed(chapterKey)}
                          disabled={searching}
                          title={isCollapsed(chapterKey) ? "Expand chapter" : "Collapse chapter"}
                          onClick={() => toggleCollapsed(chapterKey)}
                        />
                        {chapter.sessions.length === 0 && !searching && (
                          <RowAction danger title="Remove chapter" onClick={() => onRemoveChapter(unit.key, chapter.key)}>×</RowAction>
                        )}
                        {!searching && (
                          <RowAction title="Add session" label="Add session" onClick={() => onAddSession(unit, chapter)}>+</RowAction>
                        )}
                      </div>
                      <div style={{ paddingLeft: 6, display: isCollapsed(chapterKey) ? "none" : "block" }}>
                        {chapter.sessions.length === 0 ? (
                          <div style={mutedNote}>No sessions yet. Use Add session to add one.</div>
                        ) : (
                          chapter.sessions.map((s) => (
                            <SessionRow
                              key={s.id}
                              s={s}
                              selectedId={selectedId}
                              setSelectedId={setSelectedId}
                              activityTypes={activityTypes}
                              picked={Boolean(pickedIds?.has(s.id))}
                              onTogglePick={canAssign ? onTogglePick : undefined}
                              onDelete={onDeleteSession}
                            />
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}

                {!isCollapsed(unit.key) && !isVirtual && unitEmpty && (
                  <div style={{ ...mutedNote, paddingLeft: 10 }}>
                    {hasChapters ? "No chapters yet. Use Add chapter to add one." : "No sessions yet. Use Add session to add one."}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const ReferSessionModal = ({ sessions = [], courseId, preferredBatchId = "", saving, onClose, onConfirm }) => {
  const list = (sessions || []).filter((item) => item?.id);
  const session = list[0] || {};
  const many = list.length > 1;
  const sharedTrainerId = list.length > 0 && list.every((item) => item.fieldTrainerId && item.fieldTrainerId === list[0].fieldTrainerId)
    ? list[0].fieldTrainerId
    : "";
  const sharedBatch = list.length > 0 && list.every((item) => item.batch && item.batch === list[0].batch)
    ? list[0].batch
    : "";
  const [trainerId, setTrainerId] = useState(sharedTrainerId);
  const [batchId, setBatchId] = useState(preferredBatchId || sharedBatch);
  const [trainers, setTrainers] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const chosen = trainers.find((item) => item.id === trainerId);
  const batch = batches.find((item) => item.id === batchId);
  const batchLocked = Boolean(preferredBatchId);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const token = getAuthToken();
      if (!token || !batchId) {
        setTrainers([]);
        setTrainerId("");
        return;
      }
      setLoading(true);
      try {
        const rows = await fetchBatchFieldTrainersApi(token, batchId);
        if (cancelled) return;
        setTrainers(rows);
        setTrainerId((current) => {
          if (rows.some((item) => item.id === current)) return current;
          if (rows.some((item) => item.id === sharedTrainerId)) return sharedTrainerId;
          return "";
        });
      } catch (err) {
        console.error("Failed to load batch trainers", err);
        if (!cancelled) {
          setTrainers([]);
          setTrainerId("");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [batchId, sharedTrainerId]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const token = getAuthToken();
      if (!token || !courseId) return;
      setBatchesLoading(true);
      try {
        const rows = await fetchCourseBatchesApi(token, courseId);
        if (cancelled) return;
        setBatches(rows);
        setBatchId((current) => {
          const preferred = preferredBatchId && rows.some((item) => item.id === String(preferredBatchId))
            ? String(preferredBatchId)
            : "";
          if (preferred) return preferred;
          if (rows.some((item) => item.id === current)) return current;
          return sharedBatch && rows.some((item) => item.id === sharedBatch) ? sharedBatch : "";
        });
      } catch (err) {
        console.error("Failed to load batches", err);
        if (!cancelled) setBatches([]);
      } finally {
        if (!cancelled) setBatchesLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [courseId, sharedBatch, preferredBatchId]);

  return (
    <ModalShell onClose={onClose} width={480}>
      <div style={{ padding: "18px 20px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: T.coral, textTransform: "uppercase" }}>
          {many ? "Assign sessions" : "Assign session"}
        </div>
        <div style={{ fontSize: 18, fontWeight: 700, color: T.ink, marginTop: 4 }}>
          {many
            ? `${list.length} sessions`
            : `${session.number ? `Session ${session.number}` : "Session"} · ${session.name || "Untitled session"}`}
        </div>
        {!many && (session.unit || session.chapter) && (
          <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
            {[session.unit, session.chapter].filter(Boolean).join("  ›  ")}
          </div>
        )}
        {many && (
          <div className="ac-scroll" style={{ maxHeight: 120, overflow: "auto", marginTop: 8 }}>
            {list.map((item) => (
              <div key={item.id} style={{ fontSize: 12, color: T.mute, padding: "2px 0" }}>
                {[item.unit, item.chapter, item.number ? `Session ${item.number}` : "", item.name].filter(Boolean).join(" · ")}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="ac-scroll" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14, overflow: "auto", flex: 1, minHeight: 0 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 700, color: T.mute }}>
          Batch
          <select
            className="ac-input"
            value={batchId}
            disabled={batchesLoading || batchLocked}
            onChange={(e) => { if (!batchLocked) setBatchId(e.target.value); }}
            style={batchLocked ? { background: T.page, color: T.ink, cursor: "not-allowed", opacity: 1 } : undefined}
          >
            <option value="">{batchesLoading ? "Loading batches..." : "Select batch"}</option>
            {batches.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
          {batchLocked && (
            <span style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>
              Locked to the batch you referred from.
            </span>
          )}
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 700, color: T.mute }}>
          Trainer
          <select
            className="ac-input"
            value={trainerId}
            disabled={loading}
            onChange={(e) => setTrainerId(e.target.value)}
          >
            <option value="">{loading ? "Loading trainers..." : "Select trainer"}</option>
            {trainers.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </label>
        {batch && !loading && trainers.length === 0 && (
          <div style={{ background: T.amberTint, borderRadius: 12, padding: "10px 12px", fontSize: 13, color: T.amber }}>
            No trainer is assigned on this batch yet. Assign a trainer on the batch first.
          </div>
        )}
        <div style={{ background: T.page, borderRadius: 12, padding: "10px 12px", fontSize: 13, color: T.ink }}>
          {chosen && batch
            ? many
              ? <>Assigning <strong>{list.length} sessions</strong> of batch <strong>{batch.name}</strong> to trainer <strong>{chosen.name}</strong>.</>
              : <>Assigning <strong>{session.name || "this session"}</strong> of batch <strong>{batch.name}</strong> to trainer <strong>{chosen.name}</strong>.</>
            : batchLocked
              ? "This batch is fixed. Choose the trainer already assigned on it."
              : "Choose the batch, then the trainer already assigned on that batch."}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}`, flexShrink: 0 }}>
        <button type="button" onClick={onClose} disabled={saving} style={{ flex: 1, height: 40, borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontWeight: 600, cursor: "pointer" }}>
          Cancel
        </button>
        <button
          type="button"
          disabled={saving || !chosen || !batch}
          onClick={() => onConfirm(chosen, batch)}
          style={{ flex: 1, height: 40, borderRadius: 12, border: "none", background: chosen && batch ? T.coral : T.page, color: chosen && batch ? "#fff" : T.mute, fontWeight: 700, cursor: chosen && batch ? "pointer" : "not-allowed" }}
        >
          {saving ? "Assigning..." : many ? `Assign ${list.length} sessions` : "Assign session"}
        </button>
      </div>
    </ModalShell>
  );
};

const DetailPanel = ({ display, session, onEdit, onDelete, onRefer, onReferPicked, pickedCount = 0, permissions, onSetActivity, onAddTot, onAddTlm, activityTypes }) => {
  if (!session) {
    return (
      <div style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 16, padding: 30, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: 260, textAlign: "center" }}>
        <div style={{ fontSize: 32, marginBottom: 10 }}>📖</div>
        <div style={{ fontSize: 13, color: T.mute }}>Pick a session from the syllabus to see its plan.</div>
      </div>
    );
  }

  const colors = (session.activityIds || []).map((id) => (activityTypes || []).find((a) => a.id === id)?.color || T.mute);
  const gradient = colors.length > 1 ? `linear-gradient(90deg, ${colors.join(",")})` : colors[0];
  const isAssigned = sessionIsLocked(session);
  const eligibilityTotal = sumTotMarks(session.totQuestions);
  const eligibilityPassPercent = toPassPercentage(session.totPassPercentage, TOT_PASS_PERCENT_DEFAULT);
  const eligibilityPass = eligibilityTotal > 0 ? Math.ceil((eligibilityTotal * eligibilityPassPercent) / 100) : 0;
  const eligibilityAttempts = toMaxAttempts(session.totMaxAttempts, 0);
  const studentCount = namedItems(session.studentMaterial).length;
  const standardCount = namedItems(session.standardTlm).length;
  const trainerCount = namedItems(session.trainerTlm).length;
  const hasTlm = studentCount + standardCount + trainerCount > 0;
  const sessionActivities = (session.activityIds || [])
    .map((id) => (activityTypes || []).find((a) => a.id === id))
    .filter(Boolean);

  return (
    <div style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 16, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={{ height: 56, background: gradient }} />
      <div style={{ padding: "0 20px", marginTop: -22 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ ...display, fontSize: 18, fontWeight: 700, color: "#fff", textShadow: "0 1px 3px rgba(0,0,0,0.25)" }}>
            {session.name}
          </div>
        </div>
      </div>
      <div style={{ padding: "14px 20px 0" }}>
        <StatusPill status={session.status} />
      </div>

      <div style={{ padding: "14px 20px", flex: 1, overflow: "auto" }} className="ac-scroll">
        <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
          {[
            { label: session.duration, },
            { label: session.method },
            { label: session.tot ? "TOT included" : "No TOT" },
          ].map((c, i) => (
            <span key={i} style={{ fontSize: 12, fontWeight: 600, color: T.ink, background: T.page, padding: "6px 12px", borderRadius: 999 }}>
              {c.label}
            </span>
          ))}
        </div>

        {(session.unit || session.chapter) && (
          <div style={{ fontSize: 12, color: T.mute, marginBottom: 14 }}>
            {[session.unit, session.chapter, `Session ${session.number}`].filter(Boolean).join("  ›  ")}
          </div>
        )}

        {(session.subTopics || []).length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.mute, marginBottom: 6, textTransform: "uppercase" }}>Sub topics</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(session.subTopics || []).map((t) => (
                <span key={t} style={{ fontSize: 12, background: T.page, borderRadius: 999, padding: "5px 10px" }}>{t}</span>
              ))}
            </div>
          </div>
        )}

        {/* Activity type of this session */}
        <div style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: "10px 12px", marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.mute, textTransform: "uppercase" }}>Activity type</div>
              {sessionActivities.length === 0 ? (
                <div style={{ fontSize: 13, fontWeight: 600, color: T.mute, marginTop: 2 }}>Not set yet</div>
              ) : (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                  {sessionActivities.map((a) => (
                    <span key={a.id} style={{ fontSize: 12, fontWeight: 600, padding: "4px 10px", borderRadius: 999, background: a.color + "22", color: a.color, border: `1px solid ${a.color}55` }}>
                      {a.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onSetActivity}
              style={{ flexShrink: 0, height: 30, padding: "0 12px", borderRadius: 999, border: "none", background: T.coralTint, color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              {sessionActivities.length > 0 ? "Change" : "+ Set activity"}
            </button>
          </div>
        </div>

        {/* TOT */}
        <div style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: "10px 12px", marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.mute, textTransform: "uppercase" }}>TOT</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: session.tot ? "#065f46" : T.mute, marginTop: 2 }}>
                {!session.tot
                  ? "Not added yet"
                  : (session.totQuestions || []).length > 0
                    ? `${session.totQuestions.length} question${session.totQuestions.length === 1 ? "" : "s"} · ${eligibilityTotal} mark${eligibilityTotal === 1 ? "" : "s"} · pass ${eligibilityPass} (${eligibilityPassPercent}%)${eligibilityAttempts > 0 ? ` · ${eligibilityAttempts} attempt${eligibilityAttempts === 1 ? "" : "s"}` : ""}`
                    : "Added, no MCQ yet"}
              </div>
              {session.sourceTotName ? (
                <div style={{ fontSize: 11, fontWeight: 700, color: T.mint, marginTop: 2 }}>Shared · {session.sourceTotName}</div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onAddTot}
              style={{ flexShrink: 0, height: 30, padding: "0 12px", borderRadius: 999, border: "none", background: T.coralTint, color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              {session.tot ? "Edit TOT" : "+ Add TOT"}
            </button>
          </div>
        </div>

        {/* Step 3: TLM */}
        <div style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: "10px 12px", marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.mute, textTransform: "uppercase" }}>TLM</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: hasTlm ? T.ink : T.mute, marginTop: 2 }}>
                {hasTlm
                  ? `Student material ${studentCount} · Standard TLM ${standardCount} · Trainer TLM ${trainerCount}`
                  : "Not added yet"}
              </div>
            </div>
            <button
              type="button"
              onClick={onAddTlm}
              style={{ flexShrink: 0, height: 30, padding: "0 12px", borderRadius: 999, border: "none", background: T.coralTint, color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              {hasTlm ? "Edit TLM" : "+ Add TLM"}
            </button>
          </div>
        </div>

        <div style={{ marginBottom: 16, border: `1px solid ${T.line}`, borderRadius: 12, overflow: "hidden" }}>
                   <div style={{ padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
            {[
              { role: "Batch", name: session.batchCode, empty: "Not selected" },
              { role: "Field trainer", name: session.fieldTrainer, empty: "Not referred yet" },
              { role: "Senior trainer", name: session.seniorTrainer, empty: "Not referred yet" },
              ...(session.tot ? [{ role: "TOT trainer", name: session.totTrainer, empty: "Not referred yet" }] : []),
            ].map((row) => (
              <div key={row.role} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13 }}>
                <span style={{ color: T.mute }}>{row.role}</span>
                <strong style={{ color: row.name ? T.ink : T.amber, textAlign: "right" }}>
                  {row.name || row.empty}
                </strong>
              </div>
            ))}
          </div>
        </div>

        {session.notes && (
          <div style={{ borderLeft: `3px solid ${T.coral}`, paddingLeft: 12, fontSize: 13, color: T.mute, fontStyle: "italic" }}>
            {session.notes}
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}` }}>
        <button
          disabled={isAssigned}
          onClick={onEdit}
          style={{ flex: 1, height: 40, borderRadius: 12, border: `1px solid ${T.line}`, background: isAssigned ? T.page : "#fff", color: isAssigned ? T.mute : T.ink, fontSize: 13, fontWeight: 600, cursor: isAssigned ? "not-allowed" : "pointer" }}
        >
          Edit
        </button>
        {((permissions?.permission_type === 'Custom' && (permissions?.custom_permissions?.can_be_senior_trainer)) || permissions?.permission_type === 'Admin') && (
              <button
              type="button"
              onClick={pickedCount > 0 ? onReferPicked : onRefer}
              style={{ flex: 1, height: 40, borderRadius: 12, border: `1px solid ${T.line}`, background: pickedCount > 0 ? T.coral : "#fff", color: pickedCount > 0 ? "#fff" : T.ink, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              {pickedCount > 0 ? `Assign ${pickedCount}` : "Assign"}
            </button>
              )}
        
        <button
          onClick={onDelete}
          style={{ flex: 1, height: 40, borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", color: "#b91c1c", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
        >
          Delete
        </button>
      </div>
    </div>
  );
};

/* ---------------------------------------------------------------
   Modal shell — viewport overlay (portaled so layout overflow cannot clip it)
---------------------------------------------------------------- */
const ModalShell = ({ children, onClose, width = 560 }) => {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15,23,42,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10050,
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{
          background: "#fff",
          borderRadius: 20,
          width: "100%",
          maxWidth: width,
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 24px 64px rgba(15, 23, 42, 0.28)",
        }}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};

/* ---------------------------------------------------------------
   Add unit / chapter modal
---------------------------------------------------------------- */
const OutlineModal = ({ kind, parentLabel, suggestedNumber, onClose, onSave }) => {
  const isUnit = kind === "unit";
  const [number, setNumber] = useState(suggestedNumber || "");
  const [name, setName] = useState("");
  const canSave = name.trim().length > 0;

  const submit = () => {
    if (!canSave) return;
    onSave({ number: String(number || "").trim(), name: name.trim() });
  };

  const onEnter = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <ModalShell onClose={onClose} width={420}>
      <div style={{ padding: "18px 20px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: T.coral, textTransform: "uppercase" }}>
          {isUnit ? "New unit" : "New chapter"}
        </div>
        {!isUnit && parentLabel && (
          <div style={{ fontSize: 13, color: T.mute, marginTop: 4 }}>in {parentLabel}</div>
        )}
      </div>
      <div style={{ padding: 20, display: "grid", gridTemplateColumns: "1fr 2fr", gap: 12 }}>
        <div>
          <label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>{isUnit ? "Unit number" : "Chapter number"}</label>
          <input className="ac-input" placeholder="1" value={number} onChange={(e) => setNumber(e.target.value)} onKeyDown={onEnter} />
        </div>
        <div>
          <label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>{isUnit ? "Unit name *" : "Chapter name *"}</label>
          <input
            className="ac-input"
            autoFocus
            placeholder={isUnit ? "Foundation Skills" : "Introduction to Retail"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={onEnter}
          />
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}`, flexShrink: 0 }}>
        <button type="button" onClick={onClose} style={{ flex: 1, height: 40, borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontWeight: 600, cursor: "pointer" }}>
          Cancel
        </button>
        <button
          type="button"
          disabled={!canSave}
          onClick={submit}
          style={{ flex: 1, height: 40, borderRadius: 12, border: "none", background: canSave ? T.coral : T.page, color: canSave ? "#fff" : T.mute, fontWeight: 700, cursor: canSave ? "pointer" : "not-allowed" }}
        >
          {isUnit ? "Add unit" : "Add chapter"}
        </button>
      </div>
    </ModalShell>
  );
};

/* ---------------------------------------------------------------
   Create / Edit modal (§5.9) — 4-step stepper
---------------------------------------------------------------- */
const CREATE_STEPS = ["Place in the course", "Session"];

/* ---------------------------------------------------------------
   Activity type for one session
---------------------------------------------------------------- */
const SessionActivityModal = ({ display, session, activityTypes = [], saving, onClose, onSave, onManage }) => {
  const [selectedActivityIds, setSelectedActivityIds] = useState(session?.activityIds || []);
  const toggleActivity = (id) => {
    setSelectedActivityIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSave = () => {
    if (saving) return;
    const selectedTypes = (activityTypes || []).filter((a) => selectedActivityIds.includes(a.id));
    onSave({ sessionActivities: selectedTypes.map((a) => ({ id: a.id, name: a.name, color: a.color })) });
  };

  return (
    <ModalShell onClose={onClose} width={520}>
      <div style={{ padding: "18px 22px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>
            {(session?.activityIds || []).length > 0 ? "Change activity type" : "Set activity type"}
          </div>
          <span onClick={onClose} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
        </div>
        <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
          {session?.number ? `Session ${session.number} · ` : ""}{session?.name || "Untitled session"}
        </div>
      </div>

      <div style={{ padding: "16px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Activity types for this session</label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                {(activityTypes || []).length === 0 ? (
                  <span style={{ fontSize: 12, color: T.mute }}>No activities on this course yet. Add them from Activity types. Sessions can still be created without one.</span>
                ) : (activityTypes || []).map((a) => {
                  const on = selectedActivityIds.includes(a.id);
                  return (
                    <span
                      key={a.id}
                      onClick={() => toggleActivity(a.id)}
                      style={{
                        fontSize: 12, fontWeight: 600, padding: "7px 12px", borderRadius: 999, cursor: "pointer",
                        background: on ? a.color : a.color + "22",
                        color: on ? "#fff" : a.color,
                        border: `1.5px solid ${on ? a.color : a.color + "55"}`,
                      }}
                    >
                      {a.name}
                    </span>
                  );
                })}
              </div>
            </div>
        <button
          type="button"
          onClick={onManage}
          style={{ marginTop: 14, border: "none", background: "transparent", color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer", padding: 0 }}
        >
          Manage activity types
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}`, flexShrink: 0 }}>
        <button type="button" onClick={onClose} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          style={{ height: 40, padding: "0 20px", borderRadius: 12, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.5 : 1 }}
        >
          {saving ? "Saving..." : "Save activity"}
        </button>
      </div>
    </ModalShell>
  );
};

const TotModal = ({ display, session, onClose, onSave, saving }) => {
  const [includeTot, setIncludeTot] = useState(true);
  const [totUseSameTopic, setTotUseSameTopic] = useState(session?.totUseSameTopic !== false);
  const [totTopic, setTotTopic] = useState(session?.totTopic || "");
  const [totMethod, setTotMethod] = useState(session?.totMethod || "");
  const [totPassPercentage, setTotPassPercentage] = useState(
    toPassPercentage(session?.totPassPercentage, TOT_PASS_PERCENT_DEFAULT)
  );
  const [totMaxAttempts, setTotMaxAttempts] = useState(
    toMaxAttempts(session?.totMaxAttempts, TOT_MAX_ATTEMPTS_DEFAULT)
  );
  const [totCompletionProofs, setTotCompletionProofs] = useState(session?.totCompletionProofs || []);

  const createTotQuestion = () => ({
    id: `totq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    question: "",
    options: ["", "", "", ""],
    correctIndex: 0,
    marks: 1,
  });

  const [totQuestions, setTotQuestions] = useState(
    session?.totQuestions && session.totQuestions.length
      ? session.totQuestions.map((q) => ({ ...q, marks: toPositiveMarks(q.marks, 1) }))
      : []
  );

  const updateTotQuestion = (index, field, value) => {
    setTotQuestions((prev) =>
      prev.map((q, i) => (i === index ? { ...q, [field]: value } : q))
    );
  };

  const updateTotOption = (questionIndex, optionIndex, value) => {
    setTotQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== questionIndex) return q;
        const options = [...q.options];
        options[optionIndex] = value;
        return { ...q, options };
      })
    );
  };

  const addTotQuestion = () => {
    setTotQuestions((prev) => [...prev, createTotQuestion()]);
  };

  const removeTotQuestion = (questionIndex) => {
    setTotQuestions((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== questionIndex)));
  };

  const replaceAllQuestions = () => {
    setTotQuestions([createTotQuestion()]);
  };

  const handleTotMarksChange = (questionIndex, raw) => {
    if (raw === "") {
      updateTotQuestion(questionIndex, "marks", "");
      return;
    }
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    updateTotQuestion(questionIndex, "marks", Math.min(TOT_MARKS_MAX, Math.max(1, parsed)));
  };

  const bumpTotMarks = (questionIndex, delta) => {
    setTotQuestions((prev) => prev.map((q, i) => (
      i === questionIndex
        ? { ...q, marks: Math.min(TOT_MARKS_MAX, Math.max(1, toPositiveMarks(q.marks, 1) + delta)) }
        : q
    )));
  };

  const totMarksTotal = sumTotMarks(totQuestions);
  const totPassPercentValue = toPassPercentage(totPassPercentage, 0);
  const totPassMarks = totMarksTotal > 0 && totPassPercentValue > 0
    ? Math.ceil((totMarksTotal * totPassPercentValue) / 100)
    : 0;

  const handleTotPassPercentageChange = (raw) => {
    if (raw === "") {
      setTotPassPercentage("");
      return;
    }
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    setTotPassPercentage(Math.min(100, Math.max(1, parsed)));
  };

  const bumpTotPassPercentage = (delta) => {
    setTotPassPercentage((prev) => Math.min(100, Math.max(1, toPassPercentage(prev, TOT_PASS_PERCENT_DEFAULT) + delta)));
  };

  const handleSave = () => {
    if (saving) return;
    onSave({
      includeTot,
      totUseSameTopics: includeTot ? totUseSameTopic : false,
      totTopicCovered: includeTot && !totUseSameTopic ? totTopic.trim() : "",
      totTrainingMethod: includeTot ? totMethod.trim() : "",
      totCompletionProofs: includeTot ? namedItems(totCompletionProofs) : [],
      totQuestionBank: includeTot
        ? totQuestions
            .filter((q) => q.question?.trim())
            .map((q) => ({
              question: q.question.trim(),
              options: q.options || [],
              correctIndex: q.correctIndex || 0,
              marks: toPositiveMarks(q.marks, 1),
            }))
        : [],
      totPassPercentage: includeTot ? toPassPercentage(totPassPercentage, TOT_PASS_PERCENT_DEFAULT) : undefined,
      totMaxAttempts: includeTot ? toMaxAttempts(totMaxAttempts, TOT_MAX_ATTEMPTS_DEFAULT) : undefined,
      detachSourceTot: true,
    });
  };

  return (
    <ModalShell onClose={onClose} width={640}>
      <style>{`
        .ac-marks-input { -moz-appearance: textfield; appearance: textfield; }
        .ac-marks-input::-webkit-outer-spin-button,
        .ac-marks-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
      `}</style>
      <div style={{ padding: "18px 22px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>{session?.tot ? "Edit TOT" : "Add TOT"}</div>
          <span onClick={onClose} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
        </div>
        <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
          {session?.number ? `Session ${session.number} · ` : ""}{session?.name || "Untitled session"}
        </div>
        {session?.sourceTotName ? (
          <div style={{ fontSize: 12, color: "#065f46", marginTop: 6 }}>
            This session uses the shared TOT "{session.sourceTotName}". Saving here keeps a separate copy on this session only.
          </div>
        ) : null}
      </div>

      <div style={{ padding: "16px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div
              onClick={() => setIncludeTot((v) => !v)}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: T.mintTint, borderRadius: 14, padding: 14, cursor: "pointer" }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#065f46" }}>Also plan TOT for trainers</div>
              </div>
              <div style={{ width: 40, height: 22, borderRadius: 999, background: includeTot ? T.mint : "#cbd5e1", position: "relative", flexShrink: 0 }}>
                <div style={{ width: 18, height: 18, borderRadius: 999, background: "#fff", position: "absolute", top: 2, left: includeTot ? 20 : 2, transition: "left 120ms" }} />
              </div>
            </div>
            {includeTot && (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", background: "#f8fafc", borderRadius: 12, border: `1px solid ${T.line}` }}>
                  <input
                    type="checkbox"
                    checked={totUseSameTopic}
                    onChange={() => setTotUseSameTopic((v) => !v)}
                    style={{ accentColor: T.mint }}
                  />
                  <span style={{ fontSize: 13, fontWeight: 600, color: T.ink }}>Use same topic as student session</span>
                </div>

                {!totUseSameTopic && (
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>TOT topic</label>
                    <input className="ac-input" value={totTopic} onChange={(e) => setTotTopic(e.target.value)} placeholder="Same as student topic, or specify" />
                  </div>
                )}

                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>TOT method</label>
                  <input className="ac-input" value={totMethod} onChange={(e) => setTotMethod(e.target.value)} placeholder="Demonstration + practice" />
                </div>

                {totCompletionProofs.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => addListItem(setTotCompletionProofs, "PDF")}
                    style={{ width: "100%", textAlign: "left", border: `1px dashed ${T.line}`, borderRadius: 12, padding: "10px 14px", fontSize: 13, color: T.mute, cursor: "pointer", background: "#fff" }}
                  >
                    + Add completion proof
                  </button>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {totCompletionProofs.map((item, index) => (
                      <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <input
                          className="ac-input"
                          value={item.name}
                          onChange={(e) => updateListItem(setTotCompletionProofs, index, "name", e.target.value)}
                          placeholder="Enter proof name"
                          style={{ flex: 1 }}
                        />
                        <select
                          value={item.type}
                          onChange={(e) => updateListItem(setTotCompletionProofs, index, "type", e.target.value)}
                          style={{ minWidth: 120, border: `1px solid ${T.line}`, borderRadius: 10, padding: "9px 10px", fontSize: 13, fontWeight: 600, background: "#fff", color: T.ink }}
                        >
                          {MATERIAL_TYPE_OPTIONS.map((option) => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeListItem(setTotCompletionProofs, index)}
                          style={{ border: "none", background: "transparent", color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => addListItem(setTotCompletionProofs, "PDF")}
                      style={{ width: "100%", textAlign: "left", border: `1px dashed ${T.line}`, borderRadius: 12, padding: "10px 14px", fontSize: 13, color: T.mute, cursor: "pointer", background: "#fff" }}
                    >
                      + Add completion proof
                    </button>
                  </div>
                )}

                <div style={{ marginTop: 4 }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: T.mute }}>Trainer eligibility MCQ</div>
                      <div style={{ fontSize: 11, color: T.mute, marginTop: 3, lineHeight: 1.45 }}>
                        Set marks on each question, the pass percentage, and how many times the trainer can attempt this TOT.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={replaceAllQuestions}
                      style={{ border: `1px solid ${T.line}`, background: "#fff", color: T.ink, fontSize: 11, fontWeight: 700, borderRadius: 999, padding: "6px 10px", cursor: "pointer", whiteSpace: "nowrap" }}
                    >
                      Replace all questions
                    </button>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: T.mute }}>Pass %</span>
                      <div style={{ display: "flex", alignItems: "center", border: `1px solid ${T.line}`, borderRadius: 10, overflow: "hidden", background: "#fff" }}>
                        <button
                          type="button"
                          onClick={() => bumpTotPassPercentage(-1)}
                          aria-label="Decrease passing percentage"
                          style={{ width: 28, height: 32, border: "none", background: T.page, color: T.ink, fontWeight: 700, cursor: "pointer" }}
                        >
                          −
                        </button>
                        <input
                          className="ac-marks-input"
                          type="number"
                          min={1}
                          max={100}
                          value={totPassPercentage === "" ? "" : toPassPercentage(totPassPercentage, TOT_PASS_PERCENT_DEFAULT)}
                          onChange={(e) => handleTotPassPercentageChange(e.target.value)}
                          style={{ width: 44, height: 32, border: "none", textAlign: "center", fontWeight: 700, fontSize: 13, outline: "none", color: T.ink }}
                        />
                        <button
                          type="button"
                          onClick={() => bumpTotPassPercentage(1)}
                          aria-label="Increase passing percentage"
                          style={{ width: 28, height: 32, border: "none", background: T.page, color: T.ink, fontWeight: 700, cursor: "pointer" }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700, background: T.page, color: T.ink, borderRadius: 999, padding: "5px 10px" }}>
                      {totQuestions.length} question{totQuestions.length === 1 ? "" : "s"}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, background: T.mintTint, color: T.mint, borderRadius: 999, padding: "5px 10px" }}>
                      Total {totMarksTotal} mark{totMarksTotal === 1 ? "" : "s"}
                    </span>
                    {totMarksTotal > 0 && totPassPercentValue > 0 && (
                      <span style={{ fontSize: 11, fontWeight: 700, background: T.amberTint, color: "#92400e", borderRadius: 999, padding: "5px 10px" }}>
                        Pass {totPassMarks}+ ({totPassPercentValue}%)
                      </span>
                    )}
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: T.mute }}>Attempts</span>
                      <div style={{ display: "flex", alignItems: "center", border: `1px solid ${T.line}`, borderRadius: 10, overflow: "hidden", background: "#fff" }}>
                        <button
                          type="button"
                          onClick={() => setTotMaxAttempts((prev) => Math.max(1, toMaxAttempts(prev, TOT_MAX_ATTEMPTS_DEFAULT) - 1))}
                          aria-label="Decrease TOT attempts"
                          style={{ width: 28, height: 32, border: "none", background: T.page, color: T.ink, fontWeight: 700, cursor: "pointer" }}
                        >
                          −
                        </button>
                        <input
                          className="ac-marks-input"
                          type="number"
                          min={1}
                          max={TOT_MAX_ATTEMPTS_CAP}
                          value={totMaxAttempts === "" ? "" : toMaxAttempts(totMaxAttempts, TOT_MAX_ATTEMPTS_DEFAULT)}
                          onChange={(e) => {
                            if (e.target.value === "") {
                              setTotMaxAttempts("");
                              return;
                            }
                            const parsed = parseInt(e.target.value, 10);
                            if (!Number.isFinite(parsed)) return;
                            setTotMaxAttempts(Math.min(TOT_MAX_ATTEMPTS_CAP, Math.max(1, parsed)));
                          }}
                          style={{ width: 44, height: 32, border: "none", textAlign: "center", fontWeight: 700, fontSize: 13, outline: "none", color: T.ink }}
                        />
                        <button
                          type="button"
                          onClick={() => setTotMaxAttempts((prev) => Math.min(TOT_MAX_ATTEMPTS_CAP, toMaxAttempts(prev, TOT_MAX_ATTEMPTS_DEFAULT) + 1))}
                          aria-label="Increase TOT attempts"
                          style={{ width: 28, height: 32, border: "none", background: T.page, color: T.ink, fontWeight: 700, cursor: "pointer" }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {totQuestions.length === 0 && (
                    <div style={{ border: `1px dashed ${T.line}`, borderRadius: 12, padding: "14px 12px", background: "#f8fafc", color: T.mute, fontSize: 12, fontWeight: 600 }}>
                      No eligibility questions yet. Add an MCQ and assign marks.
                    </div>
                  )}
                  {totQuestions.map((question, questionIndex) => (
                    <div key={question.id} style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: 12, background: "#fff" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>Q{questionIndex + 1}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <span style={{ fontSize: 11, fontWeight: 700, color: T.mute }}>Marks</span>
                            <div style={{ display: "flex", alignItems: "center", border: `1px solid ${T.line}`, borderRadius: 10, overflow: "hidden", background: "#fff" }}>
                              <button
                                type="button"
                                onClick={() => bumpTotMarks(questionIndex, -1)}
                                aria-label={`Decrease marks for question ${questionIndex + 1}`}
                                style={{ width: 28, height: 32, border: "none", background: T.page, color: T.ink, fontWeight: 700, cursor: "pointer" }}
                              >
                                −
                              </button>
                              <input
                                className="ac-marks-input"
                                type="number"
                                min={1}
                                max={TOT_MARKS_MAX}
                                value={question.marks === "" ? "" : toPositiveMarks(question.marks, 1)}
                                onChange={(e) => handleTotMarksChange(questionIndex, e.target.value)}
                                style={{ width: 44, height: 32, border: "none", textAlign: "center", fontWeight: 700, fontSize: 13, outline: "none", color: T.ink }}
                              />
                              <button
                                type="button"
                                onClick={() => bumpTotMarks(questionIndex, 1)}
                                aria-label={`Increase marks for question ${questionIndex + 1}`}
                                style={{ width: 28, height: 32, border: "none", background: T.page, color: T.ink, fontWeight: 700, cursor: "pointer" }}
                              >
                                +
                              </button>
                            </div>
                          </div>
                          {totQuestions.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeTotQuestion(questionIndex)}
                              style={{ border: "none", background: "transparent", color: T.coral, fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>

                      <input
                        className="ac-input"
                        value={question.question}
                        onChange={(e) => updateTotQuestion(questionIndex, "question", e.target.value)}
                        placeholder="Type the question"
                        style={{ marginBottom: 8 }}
                      />

                      {question.options.map((option, optionIndex) => (
                        <div key={`${question.id}-option-${optionIndex}`} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                          <input
                            type="radio"
                            name={`tot-correct-${question.id}`}
                            checked={question.correctIndex === optionIndex}
                            onChange={() => updateTotQuestion(questionIndex, "correctIndex", optionIndex)}
                            style={{ accentColor: T.mint }}
                          />
                          <input
                            className="ac-input"
                            value={option}
                            onChange={(e) => updateTotOption(questionIndex, optionIndex, e.target.value)}
                            placeholder={`Option ${String.fromCharCode(65 + optionIndex)}`}
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={addTotQuestion}
                  style={{ border: `1px dashed ${T.line}`, background: "#f8fafc", color: T.ink, fontSize: 13, fontWeight: 600, borderRadius: 12, padding: "10px 12px", cursor: "pointer" }}
                >
                  + Add MCQ question
                </button>
              </>
            )}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}`, flexShrink: 0 }}>
        <button type="button" onClick={onClose} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          style={{ height: 40, padding: "0 20px", borderRadius: 12, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.5 : 1 }}
        >
          {saving ? "Saving..." : "Save TOT"}
        </button>
      </div>
    </ModalShell>
  );
};

const blankTotQuestion = () => ({
  id: `totq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  question: "",
  options: ["", "", "", ""],
  correctIndex: 0,
  marks: 1,
});

const questionsFromTot = (tot) => (
  Array.isArray(tot?.totQuestionBank) && tot.totQuestionBank.length
    ? tot.totQuestionBank.map((question, index) => ({
        id: question._id || question.id || `totq-${index}`,
        question: question.question || "",
        options: Array.isArray(question.options) && question.options.length ? question.options : ["", "", "", ""],
        correctIndex: Number(question.correctIndex) || 0,
        marks: toPositiveMarks(question.marks, 1),
      }))
    : [blankTotQuestion()]
);

const TotEditorForm = ({ display, tot, saving, onCancel, onSave }) => {
  const [name, setName] = useState(tot?.name || "");
  const [method, setMethod] = useState(tot?.totTrainingMethod || "");
  const [passPercentage, setPassPercentage] = useState(
    toPassPercentage(tot?.totPassPercentage, TOT_PASS_PERCENT_DEFAULT)
  );
  const [maxAttempts, setMaxAttempts] = useState(
    toMaxAttempts(tot?.totMaxAttempts, TOT_MAX_ATTEMPTS_DEFAULT)
  );
  const [questions, setQuestions] = useState(() => questionsFromTot(tot));
  const [error, setError] = useState("");
  const marksTotal = sumTotMarks(questions);
  const passPercent = toPassPercentage(passPercentage, 0);
  const passMarks = marksTotal > 0 && passPercent > 0 ? Math.ceil((marksTotal * passPercent) / 100) : 0;

  const updateQuestion = (index, field, value) => {
    setQuestions((prev) => prev.map((question, i) => (i === index ? { ...question, [field]: value } : question)));
  };

  const updateOption = (questionIndex, optionIndex, value) => {
    setQuestions((prev) => prev.map((question, i) => {
      if (i !== questionIndex) return question;
      const options = [...question.options];
      options[optionIndex] = value;
      return { ...question, options };
    }));
  };

  const handleSave = () => {
    if (saving) return;
    const bank = questions
      .filter((question) => question.question?.trim() && (question.options || []).some((option) => option.trim()))
      .map((question) => ({
        question: question.question.trim(),
        options: question.options || [],
        correctIndex: question.correctIndex || 0,
        marks: toPositiveMarks(question.marks, 1),
      }));
    if (!name.trim()) {
      setError("Enter a name for this TOT");
      return;
    }
    if (!bank.length) {
      setError("Add at least one question with an option");
      return;
    }
    setError("");
    onSave({
      id: tot?.id,
      name: name.trim(),
      totTrainingMethod: method.trim(),
      totPassPercentage: toPassPercentage(passPercentage, TOT_PASS_PERCENT_DEFAULT),
      totMaxAttempts: toMaxAttempts(maxAttempts, TOT_MAX_ATTEMPTS_DEFAULT),
      totQuestionBank: bank,
    });
  };

  return (
    <>
      <div style={{ padding: "18px 22px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>{tot?.id ? "Edit shared TOT" : "New shared TOT"}</div>
          <span onClick={onCancel} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
        </div>
        <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
          One TOT can be assigned to as many sessions as you choose. Set how many times a trainer can attempt to pass.
        </div>
      </div>
      <div style={{ padding: "16px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>TOT name</label>
            <input className="ac-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Induction TOT" />
          </div>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Method</label>
            <input className="ac-input" value={method} onChange={(e) => setMethod(e.target.value)} placeholder="Demonstration + practice" />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: T.mute }}>Pass %</span>
            <input
              className="ac-marks-input ac-input"
              type="number"
              min={1}
              max={100}
              value={passPercentage}
              onChange={(e) => {
                const parsed = parseInt(e.target.value, 10);
                if (e.target.value === "") setPassPercentage("");
                else if (Number.isFinite(parsed)) setPassPercentage(Math.min(100, Math.max(1, parsed)));
              }}
              style={{ width: 88 }}
            />
            <span style={{ fontSize: 11, fontWeight: 700, color: T.mute }}>Attempts</span>
            <input
              className="ac-marks-input ac-input"
              type="number"
              min={1}
              max={TOT_MAX_ATTEMPTS_CAP}
              value={maxAttempts}
              onChange={(e) => {
                const parsed = parseInt(e.target.value, 10);
                if (e.target.value === "") setMaxAttempts("");
                else if (Number.isFinite(parsed)) setMaxAttempts(Math.min(TOT_MAX_ATTEMPTS_CAP, Math.max(1, parsed)));
              }}
              style={{ width: 88 }}
            />
            <span style={{ fontSize: 11, fontWeight: 700, background: T.page, borderRadius: 999, padding: "5px 10px" }}>
              {questions.length} question{questions.length === 1 ? "" : "s"} · {marksTotal} marks
              {passMarks > 0 ? ` · pass ${passMarks}+` : ""}
              {toMaxAttempts(maxAttempts, 0) > 0 ? ` · ${toMaxAttempts(maxAttempts)} attempt${toMaxAttempts(maxAttempts) === 1 ? "" : "s"}` : ""}
            </span>
          </div>
          {questions.map((question, questionIndex) => (
            <div key={question.id} style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Q{questionIndex + 1}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: T.mute }}>Marks</span>
                  <input
                    className="ac-marks-input ac-input"
                    type="number"
                    min={1}
                    max={TOT_MARKS_MAX}
                    value={question.marks}
                    onChange={(e) => {
                      const parsed = parseInt(e.target.value, 10);
                      if (e.target.value === "") updateQuestion(questionIndex, "marks", "");
                      else if (Number.isFinite(parsed)) updateQuestion(questionIndex, "marks", Math.min(TOT_MARKS_MAX, Math.max(1, parsed)));
                    }}
                    style={{ width: 72 }}
                  />
                  {questions.length > 1 && (
                    <button type="button" onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== questionIndex))} style={{ border: "none", background: "transparent", color: T.coral, fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                      Remove
                    </button>
                  )}
                </div>
              </div>
              <input className="ac-input" value={question.question} onChange={(e) => updateQuestion(questionIndex, "question", e.target.value)} placeholder="Type the question" style={{ marginBottom: 8 }} />
              {question.options.map((option, optionIndex) => (
                <div key={`${question.id}-${optionIndex}`} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <input type="radio" name={`shared-tot-${question.id}`} checked={question.correctIndex === optionIndex} onChange={() => updateQuestion(questionIndex, "correctIndex", optionIndex)} style={{ accentColor: T.mint }} />
                  <input className="ac-input" value={option} onChange={(e) => updateOption(questionIndex, optionIndex, e.target.value)} placeholder={`Option ${String.fromCharCode(65 + optionIndex)}`} />
                </div>
              ))}
            </div>
          ))}
          <button type="button" onClick={() => setQuestions((prev) => [...prev, blankTotQuestion()])} style={{ border: `1px dashed ${T.line}`, background: "#f8fafc", color: T.ink, fontSize: 13, fontWeight: 600, borderRadius: 12, padding: "10px 12px", cursor: "pointer" }}>
            + Add MCQ question
          </button>
          {error ? <div style={{ fontSize: 12, fontWeight: 600, color: "#7f1d1d" }}>{error}</div> : null}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}`, flexShrink: 0 }}>
        <button type="button" onClick={onCancel} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Back</button>
        <div style={{ flex: 1 }} />
        <button type="button" disabled={saving} onClick={handleSave} style={{ height: 40, padding: "0 20px", borderRadius: 12, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.5 : 1 }}>
          {saving ? "Saving..." : "Save TOT"}
        </button>
      </div>
    </>
  );
};

const TotAssignForm = ({ display, tot, sessions, presetIds = [], saving, onCancel, onApply }) => {
  const [picked, setPicked] = useState(() => {
    const next = new Set(presetIds);
    (sessions || [])
      .filter((session) => session.sourceTotId && session.sourceTotId === tot.id)
      .forEach((session) => next.add(session.id));
    return next;
  });
  const [query, setQuery] = useState("");
  const rows = [...(sessions || [])]
    .sort((a, b) => (
      String(a.unitNumber || "").localeCompare(String(b.unitNumber || ""), undefined, { numeric: true })
      || String(a.chapterNumber || "").localeCompare(String(b.chapterNumber || ""), undefined, { numeric: true })
      || String(a.number || "").localeCompare(String(b.number || ""), undefined, { numeric: true })
    ))
    .filter((session) => {
      if (!query.trim()) return true;
      const hay = `${session.unit || ""} ${session.chapter || ""} ${session.name || ""} ${session.number || ""}`.toLowerCase();
      return hay.includes(query.trim().toLowerCase());
    });
  const visibleIds = rows.map((session) => session.id);
  const allVisible = visibleIds.length > 0 && visibleIds.every((id) => picked.has(id));

  const toggleVisible = (on) => {
    setPicked((prev) => {
      const next = new Set(prev);
      visibleIds.forEach((id) => { if (on) next.add(id); else next.delete(id); });
      return next;
    });
  };

  return (
    <>
      <div style={{ padding: "18px 22px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>Assign {tot.name}</div>
          <span onClick={onCancel} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
        </div>
        <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
          Tick the sessions that should use this TOT. Unticking a session that already uses it removes the test from that session.
        </div>
      </div>
      <div style={{ padding: "16px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
        <input className="ac-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search sessions" style={{ marginBottom: 12 }} />
        <button type="button" onClick={() => toggleVisible(!allVisible)} style={{ border: "none", background: "transparent", color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer", marginBottom: 8, padding: 0 }}>
          {allVisible ? "Clear visible" : "Select visible"}
        </button>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {rows.length === 0 && <div style={{ fontSize: 13, color: T.mute }}>No sessions to assign.</div>}
          {rows.map((session) => {
            const place = [session.unit, session.chapter].filter(Boolean).join(" · ");
            const otherTot = session.sourceTotName && session.sourceTotId !== tot.id ? session.sourceTotName : "";
            return (
              <label key={session.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", border: `1px solid ${T.line}`, borderRadius: 12, padding: "10px 12px", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={picked.has(session.id)}
                  onChange={(e) => {
                    setPicked((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(session.id); else next.delete(session.id);
                      return next;
                    });
                  }}
                  style={{ marginTop: 3, accentColor: T.coral }}
                />
                <span>
                  <span style={{ display: "block", fontSize: 13, fontWeight: 700 }}>{session.number ? `Session ${session.number} · ` : ""}{session.name || "Untitled session"}</span>
                  {place ? <span style={{ display: "block", fontSize: 12, color: T.mute, marginTop: 2 }}>{place}</span> : null}
                  {otherTot ? <span style={{ display: "block", fontSize: 11, fontWeight: 700, color: T.amber, marginTop: 2 }}>Currently {otherTot}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}`, flexShrink: 0 }}>
        <button type="button" onClick={onCancel} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Back</button>
        <div style={{ flex: 1 }} />
        <button type="button" disabled={saving} onClick={() => onApply(tot, [...picked], "set")} style={{ height: 40, padding: "0 20px", borderRadius: 12, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.5 : 1 }}>
          {saving ? "Saving..." : `Assign to ${picked.size}`}
        </button>
      </div>
    </>
  );
};

const TotLibraryModal = ({ display, library, tots, sessions, saving, onClose, onChangeView, onSave, onDelete, onApply }) => {
  const view = library?.view || "list";
  const width = view === "edit" || view === "assign" ? 680 : 560;
  return (
    <ModalShell onClose={onClose} width={width}>
      {view === "edit" && (
        <TotEditorForm
          key={library.tot?.id || "new"}
          display={display}
          tot={library.tot}
          saving={saving}
          onCancel={() => onChangeView({ view: "list" })}
          onSave={onSave}
        />
      )}
      {view === "assign" && library.tot && (
        <TotAssignForm
          key={library.tot.id}
          display={display}
          tot={library.tot}
          sessions={sessions}
          presetIds={library.sessionIds || []}
          saving={saving}
          onCancel={() => onChangeView({ view: "list" })}
          onApply={onApply}
        />
      )}
      {view === "pick" && (
        <>
          <div style={{ padding: "18px 22px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>Apply a TOT</div>
              <span onClick={onClose} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
            </div>
            <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
              Adds one saved TOT to the {(library.sessionIds || []).length} ticked session{(library.sessionIds || []).length === 1 ? "" : "s"}.
            </div>
          </div>
          <div style={{ padding: "16px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
            {tots.length === 0 ? (
              <div style={{ fontSize: 13, color: T.mute }}>No saved TOTs yet. Create one, then come back to apply it.</div>
            ) : tots.map((tot) => (
              <div key={tot.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, border: `1px solid ${T.line}`, borderRadius: 12, padding: "12px 14px", marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{tot.name}</div>
                  <div style={{ fontSize: 12, color: T.mute, marginTop: 2 }}>
                    {(tot.totQuestionBank || []).length} questions · pass {toPassPercentage(tot.totPassPercentage, TOT_PASS_PERCENT_DEFAULT)}%{toMaxAttempts(tot.totMaxAttempts, 0) > 0 ? ` · ${toMaxAttempts(tot.totMaxAttempts)} attempt${toMaxAttempts(tot.totMaxAttempts) === 1 ? "" : "s"}` : ""}
                  </div>
                </div>
                <button type="button" disabled={saving} onClick={() => onApply(tot, library.sessionIds || [], "add")} style={{ height: 32, padding: "0 12px", borderRadius: 999, border: "none", background: T.coral, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                  Use this
                </button>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}` }}>
            <button type="button" onClick={() => onChangeView({ view: "edit", tot: null })} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: "none", background: T.coralTint, color: T.coral, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
              + New TOT
            </button>
          </div>
        </>
      )}
      {view === "list" && (
        <>
          <div style={{ padding: "18px 22px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>TOT library</div>
              <span onClick={onClose} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
            </div>
            <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
              Create a TOT once, then assign it to the sessions you want.
            </div>
          </div>
          <div style={{ padding: "16px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
            {tots.length === 0 && (
              <div style={{ fontSize: 13, color: T.mute }}>No shared TOTs on this course yet.</div>
            )}
            {tots.map((tot) => (
              <div key={tot.id} style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: "12px 14px", marginBottom: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{tot.name}</div>
                <div style={{ fontSize: 12, color: T.mute, marginTop: 2 }}>
                  {(tot.totQuestionBank || []).length} questions · pass {toPassPercentage(tot.totPassPercentage, TOT_PASS_PERCENT_DEFAULT)}%{toMaxAttempts(tot.totMaxAttempts, 0) > 0 ? ` · ${toMaxAttempts(tot.totMaxAttempts)} attempt${toMaxAttempts(tot.totMaxAttempts) === 1 ? "" : "s"}` : ""} · {tot.sessionCount || 0} session{(tot.sessionCount || 0) === 1 ? "" : "s"}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button type="button" onClick={() => onChangeView({ view: "assign", tot })} style={{ height: 30, padding: "0 12px", borderRadius: 999, border: "none", background: T.coral, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Assign</button>
                  <button type="button" onClick={() => onChangeView({ view: "edit", tot })} style={{ height: 30, padding: "0 12px", borderRadius: 999, border: `1px solid ${T.line}`, background: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Edit</button>
                  <button type="button" onClick={() => onDelete(tot)} style={{ height: 30, padding: "0 12px", borderRadius: 999, border: "none", background: "transparent", color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Delete</button>
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}` }}>
            <button type="button" onClick={() => onChangeView({ view: "edit", tot: null })} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
              + New TOT
            </button>
          </div>
        </>
      )}
    </ModalShell>
  );
};

const TlmModal = ({ display, session, onClose, onSave, saving }) => {
  const [studentMaterial, setStudentMaterial] = useState(session?.studentMaterial || []);
  const [standardTlm, setStandardTlm] = useState(session?.standardTlm || []);
  const [trainerTlm, setTrainerTlm] = useState(session?.trainerTlm || []);

  const handleSave = () => {
    if (saving) return;
    onSave({
      learningMaterials: packTlmItems(studentMaterial),
      standardTlm: packTlmItems(standardTlm),
      trainerBasedTlm: packTlmItems(trainerTlm),
      tlmFiles: [
        ...collectTlmFiles(studentMaterial, "learningMaterials"),
        ...collectTlmFiles(standardTlm, "standardTlm"),
        ...collectTlmFiles(trainerTlm, "trainerBasedTlm"),
      ],
    });
  };

  return (
    <ModalShell onClose={onClose} width={640}>
      <div style={{ padding: "18px 22px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>
            {namedItems(session?.studentMaterial).length + namedItems(session?.standardTlm).length + namedItems(session?.trainerTlm).length > 0 ? "Edit TLM" : "Add TLM"}
          </div>
          <span onClick={onClose} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
        </div>
        <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
          {session?.number ? `Session ${session.number} · ` : ""}{session?.name || "Untitled session"}
        </div>
      </div>

      <div style={{ padding: "16px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {[
            { label: "Student learning material", items: studentMaterial, setter: setStudentMaterial, type: "PDF" },
            { label: "Senior Trainer (Standard TLM)", items: standardTlm, setter: setStandardTlm, type: "PDF" },
            { label: "Flexible (Trainer-based TLM)", items: trainerTlm, setter: setTrainerTlm, type: "PDF" },
          ].map(({ label, items, setter, type }) => (
              <div key={label} style={{ border: `1px dashed ${T.line}`, borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: T.mute, marginBottom: 8 }}>{label}</div>

                {items.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => addListItem(setter, type)}
                    style={{ width: "100%", textAlign: "left", border: "none", background: "transparent", color: T.mute, fontSize: 13, fontWeight: 600, cursor: "pointer", padding: "4px 0" }}
                  >
                    + Add item
                  </button>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {items.map((item, index) => (
                      <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <input
                          className="ac-input"
                          value={item.name}
                          onChange={(e) => updateListItem(setter, index, "name", e.target.value)}
                          placeholder="Enter item name"
                          style={{ flex: 1, minWidth: 0 }}
                        />
                        <select
                          value={item.type}
                          onChange={(e) => {
                            const nextType = e.target.value;
                            setter((prev) => prev.map((row, i) => {
                              if (i !== index) return row;
                              const keepFile = row.file && resourceFileAllowed(nextType, row.file);
                              return { ...row, type: nextType, file: keepFile ? row.file : null };
                            }));
                          }}
                          style={{ width: 110, flexShrink: 0, border: `1px solid ${T.line}`, borderRadius: 10, padding: "9px 10px", fontSize: 13, fontWeight: 600, background: "#fff", color: T.ink }}
                        >
                          {MATERIAL_TYPE_OPTIONS.map((option) => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                        </select>
                        <label
                          title={item.file?.name || (item.fileUrl ? "Change file" : "Upload file")}
                          style={{ height: 38, maxWidth: 140, flexShrink: 0, padding: "0 12px", borderRadius: 10, border: `1px solid ${T.line}`, background: item.file ? "#eef6ff" : T.page, color: item.file ? T.sky : T.ink, fontSize: 12, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", overflow: "hidden" }}
                        >
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {item.file ? item.file.name : item.fileUrl ? "Change file" : "Upload file"}
                          </span>
                          <input
                            type="file"
                            accept={(RESOURCE_FILE_RULES[item.type] || RESOURCE_FILE_RULES.PDF).accept}
                            style={{ display: "none" }}
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              if (file && !resourceFileAllowed(item.type, file)) {
                                const rule = RESOURCE_FILE_RULES[item.type] || RESOURCE_FILE_RULES.PDF;
                                window.alert(`This type accepts ${rule.extensions.join(", ")} files.`);
                                e.target.value = "";
                                return;
                              }
                              setter((prev) => prev.map((row, i) => {
                                if (i !== index) return row;
                                const nextName = row.name?.trim() || (file ? file.name.replace(/\.[^.]+$/, "") : "");
                                return { ...row, file, name: nextName || row.name };
                              }));
                              e.target.value = "";
                            }}
                          />
                        </label>
                        {!item.file && item.fileUrl ? (
                          <a
                            href={resolveMediaUrl(undefined, item.fileUrl)}
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: 12, fontWeight: 700, color: T.sky, textDecoration: "none", whiteSpace: "nowrap" }}
                          >
                            View
                          </a>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => removeListItem(setter, index)}
                          style={{ border: "none", background: "transparent", color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => addListItem(setter, type)}
                      style={{ width: "100%", textAlign: "left", border: "none", background: "transparent", color: T.mute, fontSize: 13, fontWeight: 600, cursor: "pointer", padding: "4px 0" }}
                    >
                      + Add item
                    </button>
                  </div>
                )}
              </div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}`, flexShrink: 0 }}>
        <button type="button" onClick={onClose} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          style={{ height: 40, padding: "0 20px", borderRadius: 12, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.5 : 1 }}
        >
          {saving ? "Saving..." : "Save TLM"}
        </button>
      </div>
    </ModalShell>
  );
};

const CreateModal = ({ display, step, setStep, onClose, onSave, saving, editing, activityTypes, courseStructure, preset }) => {
  const showUnit = courseStructure?.unit === true;
  const showChapter = courseStructure?.chapter === true;
  const planningPath = courseStructure?.pathLabel || "Session";
  const [name, setName] = useState(editing?.name || "");
  const [sessionNumber, setSessionNumber] = useState(editing?.number || preset?.sessionNumber || "");
  const [hours, setHours] = useState(editing?.hours || "");
  const [method, setMethod] = useState(editing?.method || "");
  const [resources, setResources] = useState(editing?.resources || "");
  const [unitNumber, setUnitNumber] = useState(editing?.unitNumber || preset?.unitNumber || "");
  const [unitName, setUnitName] = useState(editing?.unitName || preset?.unitName || "");
  const [chapterNumber, setChapterNumber] = useState(editing?.chapterNumber || preset?.chapterNumber || "");
  const [chapterName, setChapterName] = useState(editing?.chapterName || preset?.chapterName || "");
  const [subTopicsStr, setSubTopicsStr] = useState((editing?.subTopics || []).join(", "));
  const [notes, setNotes] = useState(editing?.notes || "");
  const [agendaBlocks, setAgendaBlocks] = useState(editing?.agendaBlocks || []);

  const createAgendaBlock = () => ({
    id: `agenda-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    duration: "",
    topic: "",
  });

  const addAgendaBlock = () => {
    setAgendaBlocks((prev) => [...prev, createAgendaBlock()]);
  };

  const updateAgendaBlock = (index, field, value) => {
    setAgendaBlocks((prev) => prev.map((block, i) => (i === index ? { ...block, [field]: value } : block)));
  };

  const removeAgendaBlock = (index) => {
    setAgendaBlocks((prev) => prev.filter((_, i) => i !== index));
  };

  // Only the session itself is saved here. TOT and TLM are added later from the session detail panel.
  const handleSave = () => {
    if (!name.trim() || saving) return;
    onSave({
      title: name.trim(),
      sessionNumber: String(sessionNumber || "").trim(),
      hours: String(hours || "").trim(),
      duration: hours ? `${hours} hrs` : "",
      trainingMethod: method.trim(),
      classroomLabResources: resources.trim(),
      unitNumber: showUnit ? String(unitNumber || "").trim() : "",
      unitName: showUnit ? unitName.trim() : "",
      chapterNumber: showChapter ? String(chapterNumber || "").trim() : "",
      chapterName: showChapter ? chapterName.trim() : "",
      subTopics: showChapter ? subTopicsStr.trim() : "",
      topicCovered: agendaBlocks.map((block) => block.topic).filter(Boolean).join(", "),
      subSessionItems: agendaBlocks
        .filter((block) => block.topic?.trim())
        .map((block) => ({ name: block.topic.trim(), duration: String(block.duration || "") })),
      notes: notes.trim(),
      workflowStatus: editing?.status || "Scheduled",
    });
  };

  return (
    <ModalShell onClose={onClose} width={640}>
      <style>{`
        .ac-marks-input { -moz-appearance: textfield; appearance: textfield; }
        .ac-marks-input::-webkit-outer-spin-button,
        .ac-marks-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
      `}</style>
      <div style={{ padding: "18px 22px 0" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>{editing ? "Edit session plan" : "New session plan"}</div>
          <span onClick={onClose} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
        </div>
        <div style={{ display: "flex", gap: 6, margin: "14px 0" }}>
          {CREATE_STEPS.map((s, i) => (
            <div key={s} style={{ flex: 1, textAlign: "center" }}>
              <div style={{ height: 4, borderRadius: 4, background: i <= step ? T.coral : T.line, marginBottom: 6 }} />
              <div style={{ fontSize: 11, fontWeight: 600, color: i === step ? T.ink : T.mute }}>{s}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ padding: "4px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
        {step === 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ background: T.page, border: `1px solid ${T.line}`, borderRadius: 12, padding: "10px 12px" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.mute, letterSpacing: 0.4, textTransform: "uppercase" }}>Planning path</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.ink, marginTop: 2 }}>{planningPath}</div>
              {!showUnit && !showChapter && (
                <div style={{ fontSize: 12, color: T.mute, marginTop: 6 }}>This course is session-only. Unit and chapter were not allocated, so those fields are not available.</div>
              )}
              {showUnit && !showChapter && (
                <div style={{ fontSize: 12, color: T.mute, marginTop: 6 }}>Chapter was not allocated for this course.</div>
              )}
              {!showUnit && showChapter && (
                <div style={{ fontSize: 12, color: T.mute, marginTop: 6 }}>Unit was not allocated for this course.</div>
              )}
            </div>
            {preset && (
              <div style={{ background: T.mintTint, borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#065f46", letterSpacing: 0.4, textTransform: "uppercase" }}>Adding session to</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#065f46", marginTop: 2 }}>
                  {[
                    unitLabel({ number: preset.unitNumber, name: preset.unitName }),
                    chapterLabel({ number: preset.chapterNumber, name: preset.chapterName }),
                  ].filter(Boolean).join("  ›  ") || "This course"}
                </div>
              </div>
            )}
            {!preset && (showUnit || showChapter) && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              {showUnit && (
                <>
                  <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Unit number</label><input className="ac-input" placeholder="1" value={unitNumber} onChange={(e) => setUnitNumber(e.target.value)} /></div>
                  <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Unit name</label><input className="ac-input" placeholder="Foundation Skills" value={unitName} onChange={(e) => setUnitName(e.target.value)} /></div>
                </>
              )}
              {showChapter && (
                <>
                  <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Chapter number</label><input className="ac-input" placeholder="1" value={chapterNumber} onChange={(e) => setChapterNumber(e.target.value)} /></div>
                  <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Chapter name</label><input className="ac-input" placeholder="Introduction to Retail" value={chapterName} onChange={(e) => setChapterName(e.target.value)} /></div>
                </>
              )}
            </div>
            )}
            {showChapter && (
              <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Sub topics</label><input className="ac-input" placeholder="Store layout, greeting" value={subTopicsStr} onChange={(e) => setSubTopicsStr(e.target.value)} /></div>
            )}
          </div>
        )}

        {step === 1 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 12 }}>
              <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Session number</label><input className="ac-input" placeholder="2" value={sessionNumber} onChange={(e) => setSessionNumber(e.target.value)} /></div>
              <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Session name *</label><input className="ac-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Store orientation" /></div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Duration (hrs)</label><input className="ac-input" placeholder="3" value={hours} onChange={(e) => setHours(e.target.value)} /></div>
              <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Teaching method</label><input className="ac-input" placeholder="Demonstration" value={method} onChange={(e) => setMethod(e.target.value)} /></div>
            </div>
            <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Classroom / lab resources</label><input className="ac-input" placeholder="Projector, mock store shelf" value={resources} onChange={(e) => setResources(e.target.value)} /></div>
            <div style={{ border: `1px dashed ${T.line}`, borderRadius: 12, padding: "10px 12px" }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: T.mute, marginBottom: 8 }}>Topics covered</div>
              <p style={{ fontSize: 12, color: T.mute, marginBottom: 8 }}>Add each topic with duration in minutes</p>
              {agendaBlocks.length === 0 ? (
                <button
                  type="button"
                  onClick={addAgendaBlock}
                  style={{ width: "100%", textAlign: "left", border: "none", background: "transparent", color: T.mute, fontSize: 13, fontWeight: 600, cursor: "pointer", padding: "4px 0" }}
                >
                  + Add topic
                </button>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {agendaBlocks.map((block, index) => (
                    <div key={block.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        type="number"
                        className="ac-input"
                        value={block.duration}
                        onChange={(e) => updateAgendaBlock(index, "duration", e.target.value)}
                        placeholder="Mins"
                        style={{ width: 70 }}
                        min="0"
                      />
                      <input
                        className="ac-input"
                        value={block.topic}
                        onChange={(e) => updateAgendaBlock(index, "topic", e.target.value)}
                        placeholder="Topic name"
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        onClick={() => removeAgendaBlock(index)}
                        style={{ border: "none", background: "transparent", color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={addAgendaBlock}
                    style={{ width: "100%", textAlign: "left", border: "none", background: "transparent", color: T.mute, fontSize: 13, fontWeight: 600, cursor: "pointer", padding: "4px 0" }}
                  >
                    + Add topic
                  </button>
                </div>
              )}
            </div>
            <div><label style={{ fontSize: 12, fontWeight: 600, color: T.mute }}>Planning notes</label><textarea className="ac-input" rows={3} placeholder="Anything the Senior Trainer or field trainer should know" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          </div>
        )}

      </div>

      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}` }}>
        <button onClick={onClose} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
        {step > 0 && (
          <button onClick={() => setStep(step - 1)} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Back</button>
        )}
        <div style={{ flex: 1 }} />
        {step < CREATE_STEPS.length - 1 ? (
          <button onClick={() => setStep(step + 1)} style={{ height: 40, padding: "0 20px", borderRadius: 12, border: "none", background: T.ink, color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Next</button>
        ) : (
          <button
            type="button"
            disabled={!name.trim() || saving}
            onClick={handleSave}
            style={{ height: 40, padding: "0 20px", borderRadius: 12, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: !name.trim() || saving ? "not-allowed" : "pointer", opacity: !name.trim() || saving ? 0.5 : 1 }}
          >
            {saving ? "Saving..." : "Save plan"}
          </button>
        )}
      </div>
    </ModalShell>
  );
};

const CourseResourcesModal = ({ display, course, onClose, onSave, saving }) => {
  const [classResources, setClassResources] = useState(() => mapCourseResources(course?.classResourcesRequired));
  const [labResources, setLabResources] = useState(() => mapCourseResources(course?.labResourcesRequired));

  const handleSave = () => {
    if (saving) return;
    const invalid = [...classResources, ...labResources].find(
      (item) => item.file && !resourceFileAllowed(item.uploadType, item.file)
    );
    if (invalid) {
      const rule = RESOURCE_FILE_RULES[invalid.uploadType] || RESOURCE_FILE_RULES.PDF;
      window.alert(`Choose a ${invalid.uploadType} file (${rule.extensions.join(", ")}).`);
      return;
    }
    onSave(buildResourceFormData(classResources, labResources));
  };

  const sections = [
    { label: "Class Resource Required", items: classResources, setter: setClassResources, placeholder: "e.g. Projector, Whiteboard" },
    { label: "Lab Resource Required", items: labResources, setter: setLabResources, placeholder: "e.g. Lab kit, Tools" },
  ];

  return (
    <ModalShell onClose={onClose} width={820}>
      <div style={{ padding: "18px 22px", borderBottom: `1px solid ${T.line}`, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ ...display, fontSize: 18, fontWeight: 700 }}>Class & lab resources</div>
          <span onClick={onClose} style={{ cursor: "pointer", color: T.mute, fontSize: 18 }}>×</span>
        </div>
        <div style={{ fontSize: 12, color: T.mute, marginTop: 4 }}>
          {course?.name || "Selected course"}
        </div>
      </div>

      <div style={{ padding: "16px 22px 20px", overflow: "auto", flex: 1 }} className="ac-scroll">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {sections.map(({ label, items, setter, placeholder }) => (
            <div key={label} style={{ border: `1px solid ${T.line}`, borderRadius: 14, padding: 14, background: "#fff" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                <span style={{ width: 4, height: 16, borderRadius: 4, background: T.coral, flexShrink: 0 }} />
                <div style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>{label}</div>
              </div>

              {items.map((item, index) => (
                <div key={item.id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: `1px solid ${T.line}` }}>
                <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1.2fr 0.8fr 0.7fr auto", gap: 8, alignItems: "end" }}>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: T.mute }}>Document name</label>
                    <input
                      className="ac-input"
                      value={item.name}
                      placeholder={placeholder}
                      onChange={(e) => updateResourceItem(setter, index, "name", e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: T.mute }}>Description</label>
                    <input
                      className="ac-input"
                      value={item.description}
                      placeholder="Short description"
                      onChange={(e) => updateResourceItem(setter, index, "description", e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: T.mute }}>Upload type</label>
                    <select
                      value={item.uploadType}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        setter((prev) => prev.map((row, i) => {
                          if (i !== index) return row;
                          const file = row.file && resourceFileAllowed(nextType, row.file) ? row.file : null;
                          return { ...row, uploadType: nextType, file };
                        }));
                      }}
                      style={{ width: "100%", border: `1px solid ${T.line}`, borderRadius: 12, padding: "10px 12px", fontSize: 13, fontWeight: 600, background: "#fff", color: T.ink }}
                    >
                      {RESOURCE_UPLOAD_TYPES.map((type) => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: T.mute }}>Mandatory</label>
                    <select
                      value={String(!!item.mandatory)}
                      onChange={(e) => updateResourceItem(setter, index, "mandatory", e.target.value === "true")}
                      style={{ width: "100%", border: `1px solid ${T.line}`, borderRadius: 12, padding: "10px 12px", fontSize: 13, fontWeight: 600, background: "#fff", color: T.ink }}
                    >
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => setter((prev) => prev.filter((_, i) => i !== index))}
                    style={{ height: 40, border: "none", background: "transparent", color: T.coral, fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
                  >
                    Remove
                  </button>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
                  <label style={{ height: 34, padding: "0 12px", borderRadius: 10, border: `1px solid ${T.line}`, background: T.page, color: T.ink, fontSize: 12, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center" }}>
                    {item.file || item.fileUrl ? "Change file" : "Upload file"}
                    <input
                      type="file"
                      accept={(RESOURCE_FILE_RULES[item.uploadType] || RESOURCE_FILE_RULES.PDF).accept}
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        if (file && !resourceFileAllowed(item.uploadType, file)) {
                          const rule = RESOURCE_FILE_RULES[item.uploadType] || RESOURCE_FILE_RULES.PDF;
                          window.alert(`This upload type accepts ${rule.extensions.join(", ")} files.`);
                          e.target.value = "";
                          return;
                        }
                        setter((prev) => prev.map((row, i) => {
                          if (i !== index) return row;
                          const nextName = row.name?.trim() || (file ? file.name.replace(/\.[^.]+$/, "") : "");
                          return { ...row, file, name: nextName || row.name };
                        }));
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {item.file ? (
                    <span style={{ fontSize: 12, fontWeight: 600, color: T.ink }}>{item.file.name}</span>
                  ) : item.fileUrl ? (
                    <a
                      href={resolveMediaUrl(undefined, item.fileUrl)}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 12, fontWeight: 700, color: T.sky, textDecoration: "none" }}
                    >
                      View uploaded file
                    </a>
                  ) : (
                    <span style={{ fontSize: 12, color: T.mute }}>No file uploaded</span>
                  )}
                </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() => setter((prev) => [...prev, createResourceItem()])}
                style={{ height: 36, padding: "0 14px", borderRadius: 10, border: "none", background: T.mint, color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
              >
                {items.length > 0 ? "Add Another" : "Add Document"}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, padding: 16, borderTop: `1px solid ${T.line}`, flexShrink: 0 }}>
        <button type="button" onClick={onClose} style={{ height: 40, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          style={{ height: 40, padding: "0 20px", borderRadius: 12, border: "none", background: T.coral, color: "#fff", fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.5 : 1 }}
        >
          {saving ? "Saving..." : "Save resources"}
        </button>
      </div>
    </ModalShell>
  );
};

/* ---------------------------------------------------------------
   Activity types manager (§5.11)
---------------------------------------------------------------- */
const SWATCHES = ["#3b82f6", "#10b981", "#f97316", "#8b5cf6", "#ec4899", "#eab308", "#06b6d4", "#ef4444", "#84cc16", "#6366f1", "#14b8a6", "#f43f5e"];

const ActivityModal = ({ display, types = [], loading, onChange, onClose }) => {
  const [newName, setNewName] = useState("");
  const [colorFor, setColorFor] = useState(null);
  const list = types || [];

  const addType = () => {
    const name = newName.trim();
    if (!name) return;
    const next = [
      ...list,
      { id: "a" + Date.now(), name, color: SWATCHES[list.length % SWATCHES.length] },
    ];
    setNewName("");
    onChange(next);
  };

  const renameType = (id, name) => {
    onChange(list.map((x) => (x.id === id ? { ...x, name } : x)), { persist: false });
  };

  const recolorType = (id, color) => {
    onChange(list.map((x) => (x.id === id ? { ...x, color } : x)));
    setColorFor(null);
  };

  const removeType = (id) => {
    onChange(list.filter((x) => x.id !== id));
  };

  return (
    <ModalShell onClose={onClose} width={460}>
      <div style={{ padding: 22 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 }}>
          <div style={{ ...display, fontSize: 17, fontWeight: 700 }}>Course activities</div>
          <span onClick={onClose} style={{ cursor: "pointer", color: T.mute, fontSize: 18, lineHeight: 1 }}>×</span>
        </div>
        <div style={{ fontSize: 12, color: T.mute, marginBottom: 14 }}>
          Activities belong to this course. Attach them to one or more sessions, or leave them unused. The same activity can be reused across sessions.
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflow: "auto" }}>
          {loading && list.length === 0 && (
            <div style={{ fontSize: 13, color: T.mute, padding: "12px 4px" }}>Loading activity types…</div>
          )}
          {!loading && list.length === 0 && (
            <div style={{ fontSize: 13, color: T.mute, padding: "12px 4px" }}>No activities yet. Type a name below and click + Add type.</div>
          )}
          {list.map((a) => (
            <div key={a.id} style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: "8px 10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <button
                  type="button"
                  title="Change color"
                  onClick={() => setColorFor((id) => (id === a.id ? null : a.id))}
                  style={{ width: 22, height: 22, borderRadius: 999, background: a.color, flexShrink: 0, border: colorFor === a.id ? `2px solid ${T.ink}` : "2px solid transparent", cursor: "pointer", padding: 0 }}
                />
                <input
                  className="ac-input"
                  value={a.name}
                  onChange={(e) => renameType(a.id, e.target.value)}
                  style={{ flex: 1, height: 34, padding: "6px 10px", fontSize: 13, fontWeight: 600 }}
                />
                <span style={{ fontSize: 11, fontWeight: 600, background: a.color + "22", color: a.color, padding: "3px 9px", borderRadius: 999, whiteSpace: "nowrap", maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis" }}>{a.name || "Preview"}</span>
                <span style={{ fontSize: 10, fontWeight: 700, color: (a.sessionCount || 0) ? T.mint : T.mute, whiteSpace: "nowrap" }}>
                  {(a.sessionCount || 0) ? `${a.sessionCount} session${a.sessionCount === 1 ? "" : "s"}` : "Unused"}
                </span>
                <span
                  onClick={() => removeType(a.id)}
                  title="Delete"
                  style={{ cursor: "pointer", color: T.mute, fontSize: 14 }}
                >
                  🗑
                </span>
              </div>
              {colorFor === a.id && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10, paddingLeft: 32 }}>
                  {SWATCHES.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => recolorType(a.id, color)}
                      style={{
                        width: 18, height: 18, borderRadius: 999, background: color, cursor: "pointer", padding: 0,
                        border: a.color === color ? "2px solid #0f172a" : "2px solid transparent",
                      }}
                      aria-label={`Use ${color}`}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <input
            className="ac-input"
            placeholder="New activity type name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addType();
              }
            }}
            style={{ flex: 1, minWidth: 0 }}
          />
          <button
            type="button"
            onClick={addType}
            disabled={!newName.trim()}
            style={{ height: 40, padding: "0 16px", borderRadius: 12, border: "none", background: T.ink, color: "#fff", fontSize: 13, fontWeight: 700, cursor: newName.trim() ? "pointer" : "not-allowed", whiteSpace: "nowrap", opacity: newName.trim() ? 1 : 0.45, flexShrink: 0 }}
          >
            + Add type
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

export default AcademicCoordinatorMockup;