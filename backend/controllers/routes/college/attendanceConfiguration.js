const { Router } = require('express');
const { isValidObjectId } = require('mongoose');
const { AttendanceConfiguration } = require('../../models');

const router = Router();

const asIdList = (value) => {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((id) => String(id || '').trim()).filter((id) => isValidObjectId(id)))];
};

const batchKeyFor = (batchIds) => (
  [...batchIds].map(String).filter(Boolean).sort().join(',') || 'unscoped'
);

const mapItem = (doc) => ({
  id: String(doc._id),
  name: doc.name || 'Batch',
  scope: doc.scope || '',
  savedAt: doc.updatedAt ? new Date(doc.updatedAt).getTime() : 0,
  batchIds: (doc.batchIds || []).map(String),
  config: doc.config && typeof doc.config === 'object' ? doc.config : {},
});

router.get('/', async (req, res) => {
  try {
    const college = req.college?._id;
    if (!college) {
      return res.status(403).json({ status: false, message: 'College context required.' });
    }
    const filter = { college };
    const batchId = String(req.query.batchId || '').trim();
    if (batchId) {
      if (!isValidObjectId(batchId)) {
        return res.status(400).json({ status: false, message: 'Invalid batch.' });
      }
      filter.batchIds = batchId;
    }
    const rows = await AttendanceConfiguration.find(filter).sort({ updatedAt: -1 }).lean();
    return res.json({ status: true, data: rows.map(mapItem) });
  } catch (error) {
    console.error('Failed to list attendance configurations', error);
    return res.status(500).json({ status: false, message: 'Unable to load attendance configurations.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const college = req.college?._id;
    if (!college) {
      return res.status(403).json({ status: false, message: 'College context required.' });
    }
    const config = req.body?.config && typeof req.body.config === 'object' ? req.body.config : {};
    const batchIds = asIdList(config.batchIds || req.body?.batchIds);
    if (!batchIds.length) {
      return res.status(400).json({ status: false, message: 'Select at least one batch.' });
    }
    const batchKey = batchKeyFor(batchIds);
    const name = String(req.body?.name || 'Batch').trim() || 'Batch';
    const scope = String(req.body?.scope || '').trim();
    const editingId = String(req.body?.id || '').trim();

    if (editingId) {
      if (!isValidObjectId(editingId)) {
        return res.status(400).json({ status: false, message: 'Invalid configuration.' });
      }
      const existing = await AttendanceConfiguration.findOne({ _id: editingId, college });
      if (!existing) {
        return res.status(404).json({ status: false, message: 'Configuration not found.' });
      }
      const conflict = await AttendanceConfiguration.findOne({
        college,
        batchKey,
        _id: { $ne: existing._id },
      }).select('_id');
      if (conflict) {
        return res.status(409).json({ status: false, message: 'A configuration already exists for this batch.' });
      }
      existing.name = name;
      existing.scope = scope;
      existing.batchKey = batchKey;
      existing.batchIds = batchIds;
      existing.config = { ...config, batchIds };
      existing.updatedBy = req.user?._id || null;
      await existing.save();
      return res.json({ status: true, message: 'Attendance configuration saved.', data: mapItem(existing) });
    }

    const saved = await AttendanceConfiguration.findOneAndUpdate(
      { college, batchKey },
      {
        $set: {
          name,
          scope,
          batchIds,
          config: { ...config, batchIds },
          updatedBy: req.user?._id || null,
        },
        $setOnInsert: {
          college,
          batchKey,
          createdBy: req.user?._id || null,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return res.json({ status: true, message: 'Attendance configuration saved.', data: mapItem(saved) });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ status: false, message: 'A configuration already exists for this batch.' });
    }
    console.error('Failed to save attendance configuration', error);
    return res.status(500).json({ status: false, message: 'Unable to save attendance configuration.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const college = req.college?._id;
    const id = String(req.params.id || '').trim();
    if (!college) {
      return res.status(403).json({ status: false, message: 'College context required.' });
    }
    if (!isValidObjectId(id)) {
      return res.status(400).json({ status: false, message: 'Invalid configuration.' });
    }
    const deleted = await AttendanceConfiguration.findOneAndDelete({ _id: id, college });
    if (!deleted) {
      return res.status(404).json({ status: false, message: 'Configuration not found.' });
    }
    return res.json({ status: true, message: 'Attendance configuration deleted.' });
  } catch (error) {
    console.error('Failed to delete attendance configuration', error);
    return res.status(500).json({ status: false, message: 'Unable to delete attendance configuration.' });
  }
});

module.exports = router;
